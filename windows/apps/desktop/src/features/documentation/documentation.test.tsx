// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DocFormat, LibraryEntry } from "../../bridge/types";
import { parseDiagram, wrapLabel } from "./mermaidParse";
import { DocIndex, imageCandidates } from "./docLinks";
import { renderDoc } from "./docRender";
import { prepareDoc } from "./docSource";
import { buildDocTree, readingOrder, startDoc } from "./docTree";

const show = (format: DocFormat, text: string, path = "") => {
  const doc = renderDoc(prepareDoc(format, text, path));
  const html = renderToStaticMarkup(<>{doc.nodes}</>);
  const page = new DOMParser().parseFromString(html, "text/html").body;
  return { ...doc, html, page, text: (page.textContent ?? "").replace(/\s+/g, " ").trim() };
};
const entry = (relPath: string, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  relPath, title: relPath, description: null, format: "markdown", order: null, sizeBytes: 1, modifiedMs: 0, ...extra,
});

describe("untrusted documents", () => {
  it("draws no scripts, handlers, styles, frames or forms", () => {
    const evil = [
      '<script>alert(1)</script><img src=x onerror="alert(1)"><svg onload=alert(1)><a href="javascript:alert(1)">x</a></svg>',
      '<a href="javascript:alert(1)" onclick="alert(1)">link text</a> [md](javascript:alert(1)) [d](data:text/html,hi)',
      '<div style="position:fixed;inset:0" class="modal-backdrop" id="root">cover</div>',
      '<iframe src="https://evil.example"></iframe><form action="https://evil.example"><input name=p type=password></form>',
      '<base href="https://evil.example"><link rel=stylesheet href="https://evil.example/x.css"><style>*{display:none}</style>',
      '<math><mtext><img src=x onerror=alert(1)></mtext></math>',
    ].join("\n\n");
    for (const format of ["markdown", "mdx", "astro", "html"] as const) {
      const { page } = show(format, evil);
      for (const e of page.querySelectorAll("*")) {
        for (const a of e.attributes) expect(`${a.name}=${a.value}`).not.toMatch(/^on|javascript:|position|modal-backdrop|^id=root/i);
      }
      expect(page.querySelector("script, style, iframe, form, base, link, [href], [src], input")).toBeNull();
    }
  });

  it("does not load pictures from the web", () => {
    const { page } = show("markdown", "![Build status](https://img.example/badge.svg)");
    expect(page.querySelector("img")).toBeNull();
    expect(page.textContent).toContain("Build status");
  });

  it("cannot name or repeat a component slot", () => {
    const { text } = show("mdx", '<Card title="A">\n<doc-slot data-i="0"></doc-slot>\n</Card>');
    expect(text.match(/A/g)).toHaveLength(1);
  });

  it("stays fast and finishes on hostile input", () => {
    const start = Date.now();
    show("mdx", "<A>".repeat(3000));
    show("mdx", "<A>\n".repeat(150) + "</A>\n".repeat(150));
    show("markdown", "Vec<String> ".repeat(5000));
    show("mdx", "{".repeat(3000));
    show("html", "<div>".repeat(1000));
    show("markdown", ":::note\n".repeat(400));
    expect(Date.now() - start).toBeLessThan(8000);
  });
});

describe("formats", () => {
  it("reads Markdown with GitHub notes, tasks, tables, footnotes and code", () => {
    const { page, toc, hasTitle } = show(
      "markdown",
      "# Title\n\n> [!WARNING]\n> Careful **now**\n\n- [x] done\n- [ ] open\n\n| a | b |\n|---|:-:|\n| 1 | `x|y` |\n\n## Same\n\n## Same\n\nText[^1] and `List<T>` and Map<String>\n\n[^1]: The note\n\n```ts\nconst a = 1;\n```\n"
    );
    expect(hasTitle).toBe(true);
    expect(toc.map((t) => t.id)).toEqual(["doc-title", "doc-same", "doc-same-1"]);
    expect(page.querySelector(".doc-callout.is-warning")?.textContent).toContain("Careful now");
    expect(page.querySelectorAll(".doc-task")).toHaveLength(2);
    expect(page.querySelector(".doc-table td:first-child")?.textContent).toBe("1");
    expect(page.querySelector(".doc-footnote")?.textContent).toContain("The note");
    expect(page.querySelector(".hljs-keyword")?.textContent).toBe("const");
    expect(page.textContent).toContain("Map<String>");
  });

  it("draws MDX components and keeps code as it is", () => {
    const { page, text } = show(
      "mdx",
      `---
title: Guide
---
import { Tabs, TabItem } from '@astrojs/starlight/components';
import diagram from './flow.png';
export const product = "Orbit";

Welcome to {product}. {/* hidden */}

<Aside type="caution" title="Mind this">
  Run **once**.

  \`\`\`sh
  npm run <Task> {x}
  \`\`\`
</Aside>

<Tabs>
  <TabItem label="npm">
    Use npm.
  </TabItem>
  <TabItem label="pnpm">Use pnpm.</TabItem>
</Tabs>

<Steps>
1. First

   <Card title="Inside" href="/start/">Body</Card>

2. Second
</Steps>

<Chart data={rows.map((r) => r.total > 0)} />
<Image src={diagram} alt="Flow" />
`
    );
    expect(text).toContain("Welcome to Orbit.");
    expect(text).not.toMatch(/hidden|import \{|export const/);
    const note = page.querySelector(".doc-callout.is-warning")!;
    expect(note.querySelector(".doc-callout-title")?.textContent).toContain("Mind this");
    expect(note.querySelector("strong")?.textContent).toBe("once");
    expect(note.querySelector("pre")?.textContent).toBe("npm run <Task> {x}");
    expect([...page.querySelectorAll("[role=tab]")].map((t) => t.textContent)).toEqual(["npm", "pnpm"]);
    expect(page.querySelector("[role=tabpanel]")?.textContent).toContain("Use npm.");
    expect(page.querySelectorAll(".doc-steps > ol > li")).toHaveLength(2);
    expect(page.querySelector(".doc-steps li .doc-card .doc-link")?.textContent).toBe("Inside");
    expect(text).toContain("<Chart>");
  });

  it("reads the notes, tabs and blocks of Docusaurus, VitePress and MkDocs", () => {
    const { page } = show(
      "markdown",
      ':::tip[Nice]\nA tip\n\n:::danger\nInner\n:::\n:::\n\n??? note "More"\n    Hidden **text**\n\n=== "One"\n    First\n=== "Two"\n    Second\n\nAfter'
    );
    expect(page.querySelector(".doc-callout.is-tip .doc-callout.is-danger")?.textContent).toContain("Inner");
    expect(page.querySelector("details.doc-callout strong")?.textContent).toBe("text");
    expect(page.querySelectorAll("[role=tab]")).toHaveLength(2);
    expect(page.textContent).toContain("After");
  });

  it("reads an Astro page without running it", () => {
    const doc = prepareDoc(
      "astro",
      '---\nimport Layout from "../Layout.astro";\nconst title = "About";\nconst items = await load();\n---\n<Layout title={title}>\n  <h1>{title}</h1>\n  <p class="x">We build <a href={"/team"}>things</a>.</p>\n  <ul>{items.map((i) => <li>{i.name}</li>)}</ul>\n</Layout>\n<style>p { color: red }</style>\n<script>run()</script>'
    );
    expect(doc.title).toBe("About");
    expect(renderDoc(doc).hasTitle).toBe(true);
    const page = new DOMParser().parseFromString(renderToStaticMarkup(<>{renderDoc(doc).nodes}</>), "text/html").body;
    expect(page.querySelector("h1")?.textContent).toBe("About");
    expect(page.querySelector("p")?.textContent).toBe("We build things.");
    expect(page.textContent).not.toMatch(/color|run\(\)|load\(\)|=>/);
  });

  it("reads reStructuredText", () => {
    const { page, toc } = show(
      "rst",
      "=====\nGuide\n=====\n\nInstall\n-------\n\nUse ``pip`` or see `the site <https://x.example>`_ and :doc:`setup`.\n\n.. code-block:: python\n   :linenos:\n\n   def f():\n       return 1\n\n.. warning:: Not yet\n   stable\n\n.. toctree::\n   :maxdepth: 2\n\n   intro\n   Setup <setup/index>\n\nExample::\n\n    raw *text*\n"
    );
    expect(toc.map((t) => [t.text, t.level])).toEqual([["Guide", 1], ["Install", 2]]);
    expect(page.querySelector("pre")?.textContent).toBe("def f():\n    return 1");
    expect(page.querySelector(".doc-callout.is-warning")?.textContent).toContain("Not yet");
    expect([...page.querySelectorAll("li")].map((l) => l.textContent)).toEqual(["intro", "Setup"]);
    expect(page.querySelectorAll("pre")[1].textContent).toBe("raw *text*");
  });

  it("reads AsciiDoc, Org, notebooks and API specs", () => {
    const adoc = show("asciidoc", '= Ops\n:app: Orbit\n\n== Run {app}\n\nNOTE: Read *this* first.\n\n. One\n.. Nested\n\n[source,sh]\n----\nmake run\n----\n\n|===\n|Name |Use\n\n|a |b\n|===\n\nSee xref:other.adoc[the other].');
    expect(adoc.toc.map((t) => t.text)).toEqual(["Ops", "Run Orbit"]);
    expect(adoc.page.querySelector(".doc-callout strong")?.textContent).toBe("this");
    expect(adoc.page.querySelector("ol ol li")?.textContent).toBe("Nested");
    expect(adoc.page.querySelector("td")?.textContent).toBe("a");
    expect(adoc.page.querySelector(".doc-link")?.textContent).toBe("the other");

    const org = show("org", "#+TITLE: Plan\n* TODO Ship :work:\nSee [[file:a.org][notes]] and ~code~.\n#+BEGIN_SRC js\nlet a;\n#+END_SRC");
    expect(org.toc.map((t) => t.text)).toEqual(["Plan", "TODO Ship"]);
    expect(org.page.querySelector("pre")?.textContent).toBe("let a;");

    const book = show("notebook", JSON.stringify({ cells: [
      { cell_type: "markdown", source: ["# Model\n", "text"] },
      { cell_type: "code", source: "print(1)", outputs: [{ output_type: "stream", text: ["1\n"] }] },
    ] }));
    expect([...book.page.querySelectorAll("pre")].map((p) => p.textContent)).toEqual(["print(1)", "1"]);

    const api = show("apiSpec", "openapi: 3.0.0\ninfo:\n  title: Orders\npaths:\n  /orders/{id}:\n    get:\n      summary: One order\n      responses:\n        '200':\n          description: ok\n    delete:\n      operationId: removeOrder\ncomponents:\n  schemas: {}\n", "openapi.yaml");
    expect([...api.page.querySelectorAll("tbody tr")].map((r) => r.textContent)).toEqual(["GET/orders/{id}One order", "DELETE/orders/{id}removeOrder"]);
  });
});

describe("links", () => {
  const index = new DocIndex(
    ["README.md", "docs/index.md", "docs/01-setup.md", "docs/adr/ADR-001-stack.md", "web/src/content/docs/guides/deploy.mdx", "web/src/content/docs/index.mdx"].map((p) => entry(p))
  );
  const to = (from: string, href: string) => {
    const t = index.resolve(from, href);
    return t.kind === "doc" ? t.relPath + (t.anchor ? `#${t.anchor}` : "") : t.kind;
  };

  it("finds the document behind relative, site and wiki links", () => {
    expect(to("README.md", "docs/01-setup.md#run")).toBe("docs/01-setup.md#run");
    expect(to("docs/01-setup.md", "../README.md")).toBe("README.md");
    expect(to("docs/index.md", "./setup")).toBe("docs/01-setup.md");
    expect(to("README.md", "docs/")).toBe("docs/index.md");
    expect(to("web/src/content/docs/index.mdx", "/guides/deploy/")).toBe("web/src/content/docs/guides/deploy.mdx");
    expect(to("web/src/content/docs/guides/deploy.mdx", "/")).toBe("web/src/content/docs/index.mdx");
    expect(to("docs/index.md", "ADR-001-stack")).toBe("docs/adr/ADR-001-stack.md");
  });

  it("separates anchors, web links and everything else", () => {
    expect(to("README.md", "#top")).toBe("anchor");
    expect(to("README.md", "https://x.example")).toBe("web");
    expect(to("README.md", "//x.example")).toBe("web");
    for (const bad of ["../../etc/passwd", "file:///c:/x.md", "src/main.rs", "docs/%E0%A4%A"]) expect(to("README.md", bad)).toBe("missing");
  });

  it("looks for images next to the document first and never outside the project", () => {
    expect(imageCandidates("docs/a.md", "img/x.png")[0]).toBe("docs/img/x.png");
    expect(imageCandidates("web/src/content/docs/a.mdx", "/x.png")).toContain("web/public/x.png");
    expect(imageCandidates("docs/a.md", "../../x.png").every((p) => !p.startsWith(".."))).toBe(true);
  });
});

describe("tree", () => {
  it("groups by folder in reading order, and starts at the README", () => {
    const tree = buildDocTree([
      entry(".github/CONTRIBUTING.md"), entry("crates/core/NOTES.md"), entry("CHANGELOG.md"), entry("README.md"),
      entry("docs/10-last.md"), entry("docs/2-second.md"), entry("docs/z-first.md", { order: 1 }), entry("docs/index.md"),
    ]);
    expect(readingOrder(tree).map((d) => d.relPath)).toEqual([
      "README.md", "CHANGELOG.md", "docs/index.md", "docs/z-first.md", "docs/2-second.md", "docs/10-last.md", "crates/core/NOTES.md", ".github/CONTRIBUTING.md",
    ]);
    expect(tree.folders.map((f) => f.label)).toEqual(["Docs", "Crates / Core", ".github"]);
    expect(startDoc(tree)?.relPath).toBe("README.md");
  });
});

describe("diagrams", () => {
  it("reads chains, groups, shapes and labels of a flowchart", () => {
    const d = parseDiagram('flowchart LR\n  %% c\n  subgraph vps["Server"]\n    api["API (v2)"] --> db[("Orders")]\n  end\n  user([User]) -->|HTTPS| api & web\n  api -. events .-> q{{Queue}}\n  ci --> vps');
    if (d?.kind !== "flow") throw new Error("not a flow");
    expect(d.nodes.map((n) => [n.id, n.label, n.shape, n.group])).toEqual([
      ["api", "API (v2)", "box", "vps"], ["db", "Orders", "store", "vps"], ["user", "User", "round", undefined],
      ["web", "web", "box", undefined], ["q", "Queue", "box", undefined], ["ci", "ci", "box", undefined],
    ]);
    expect(d.edges.map((e) => [e.from, e.to, e.label, e.dashed])).toEqual([
      ["api", "db", undefined, false], ["user", "api", "HTTPS", false], ["user", "web", "HTTPS", false],
      ["api", "q", "events", true], ["ci", "vps", undefined, false],
    ]);
  });

  it("reads sequences, states and relations, and leaves other kinds as source", () => {
    const s = parseDiagram("sequenceDiagram\n  participant A as App\n  A->>B: hi\n  loop each\n  B-->>A: ok\n  end\n  Note over A,B: done");
    expect(s).toMatchObject({ kind: "sequence", actors: [{ id: "A", label: "App" }, { id: "B" }] });
    expect(s?.kind === "sequence" && s.items).toHaveLength(4);
    const st = parseDiagram("stateDiagram-v2\n  [*] --> Idle\n  Idle --> Busy : start");
    expect(st?.kind === "flow" && st.edges[1]).toMatchObject({ from: "Idle", to: "Busy", label: "start" });
    const er = parseDiagram("erDiagram\n  USER ||--o{ ORDER : places\n  ORDER {\n    int id PK\n    string name\n  }");
    expect(er?.kind === "flow" && er.nodes.find((n) => n.id === "ORDER")?.label).toBe("ORDER\n2 fields");
    expect(parseDiagram("gantt\n  title x")).toBeNull();
    expect(parseDiagram("flowchart LR\n  a -->")).toBeNull();
  });

  it("draws them, and wraps long labels", () => {
    for (const src of ["graph TD\n a[One] --> b\n b --> a\n a --> a", "flowchart LR\n subgraph g\n a --> b\n end\n g --> c", "sequenceDiagram\n A->>A: self"]) {
      expect(show("markdown", `\`\`\`mermaid\n${src}\n\`\`\``).page.querySelector("svg[role=img]"), src).not.toBeNull();
    }
    expect(wrapLabel("one two three four", 8, 2)).toEqual(["one two", "three…"]);
  });
});
