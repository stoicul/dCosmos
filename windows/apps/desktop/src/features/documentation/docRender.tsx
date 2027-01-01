/**
 * Draws the HTML of a document with React elements.
 *
 * Documents come from whatever project is opened, so nothing in them is trusted. The HTML is parsed into
 * a document that runs no scripts and loads nothing, and only the tags and attributes listed here are
 * drawn. Styles, classes, ids, event handlers, frames and forms are left out, links do nothing on their
 * own, and pictures on other servers are not loaded.
 */
import React from "react";
import { AlertTriangle, Flame, Info, Lightbulb, OctagonAlert } from "lucide-react";
import { createLowlight, common } from "lowlight";
import { DocDiagram } from "./DocDiagram";
import { DocCode, DocImage, DocLink, DocTabs } from "./DocParts";
import type { PreparedDoc } from "./docSource";

export interface TocItem {
  id: string;
  text: string;
  level: number;
}

export interface RenderedDoc {
  nodes: React.ReactNode;
  toc: TocItem[];
  /** The text starts with its own title. */
  hasTitle: boolean;
}

const lowlight = createLowlight(common);
const LANGUAGE_ALIAS: Record<string, string> = {
  astro: "xml", vue: "xml", svelte: "xml", mdx: "markdown", jsonc: "json", json5: "json", console: "shell",
  terminal: "shell", powershell: "shell", ps1: "shell", bat: "shell", cmd: "shell", dockerfile: "bash", toml: "ini", tf: "ini", hcl: "ini",
};

/** Ids of headings are prefixed, so a document cannot use the id of a part of the app. */
export const ANCHOR_PREFIX = "doc-";

const KEEP = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "dl", "dt", "dd", "table", "thead", "tbody", "tfoot", "tr", "th", "td",
  "caption", "blockquote", "strong", "b", "em", "i", "u", "s", "del", "ins", "mark", "small", "sub", "sup", "kbd", "samp", "var",
  "abbr", "cite", "q", "br", "hr", "details", "summary", "figure", "figcaption", "section", "article", "div", "span", "code", "time",
]);
const DROP = new Set([
  "script", "style", "template", "noscript", "object", "embed", "svg", "math", "form", "select", "textarea", "audio", "canvas", "head",
  "title", "link", "meta", "base", "nav", "slot", "portal",
]);
const TABLE_PARTS = new Set(["table", "thead", "tbody", "tfoot", "tr"]);
const INLINE_SLOTS = new Set(["Badge", "Icon", "LinkButton", "Expression", "Kbd", "Image", "Link"]);

const CALLOUT_KIND: Record<string, "note" | "tip" | "warning" | "danger"> = {
  note: "note", info: "note", seealso: "note", abstract: "note", question: "note", example: "note", quote: "note", important: "note",
  tip: "tip", hint: "tip", success: "tip", check: "tip",
  warning: "warning", warn: "warning", caution: "warning", attention: "warning",
  danger: "danger", error: "danger", failure: "danger", bug: "danger",
};
const CALLOUT_ICON = { note: Info, tip: Lightbulb, warning: AlertTriangle, danger: Flame } as const;
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " ");

const Callout: React.FC<{ type: string; title?: string; collapse?: string; children: React.ReactNode }> = ({
  type,
  title,
  collapse,
  children,
}) => {
  const kind = CALLOUT_KIND[type.toLowerCase()] ?? "note";
  const Icon = type.toLowerCase() === "important" ? OctagonAlert : CALLOUT_ICON[kind];
  const head = (
    <>
      <Icon size={14} /> {title || sentence(type)}
    </>
  );
  return collapse ? (
    <details className={`doc-callout is-${kind}`} open={collapse === "open"}>
      <summary className="doc-callout-title">{head}</summary>
      {children}
    </details>
  ) : (
    <div className={`doc-callout is-${kind}`}>
      <div className="doc-callout-title">{head}</div>
      {children}
    </div>
  );
};

interface HastNode {
  type: string;
  value?: string;
  children?: HastNode[];
  properties?: { className?: string[] };
}

function highlight(code: string, lang: string): React.ReactNode {
  const name = LANGUAGE_ALIAS[lang.toLowerCase()] ?? lang.toLowerCase();
  if (!name || code.length > 60_000 || !lowlight.registered(name)) return code;
  const draw = (n: HastNode, key: number): React.ReactNode =>
    n.type === "text" ? (
      n.value
    ) : (
      <span key={key} className={n.properties?.className?.join(" ")}>
        {n.children?.map(draw)}
      </span>
    );
  return (lowlight.highlight(name, code) as unknown as HastNode).children?.map(draw);
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

const MAX_DEPTH = 80;

export function renderDoc(doc: PreparedDoc): RenderedDoc {
  const toc: TocItem[] = [];
  const ids = new Set<string>();
  const drawn = new Set<number>();
  let hasTitle = false;
  let sawText = false;

  const parse = (html: string) => new DOMParser().parseFromString(html, "text/html").body;
  const uniqueId = (base: string) => {
    let id = base || "section";
    for (let n = 1; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    return ANCHOR_PREFIX + id;
  };
  const el = (tag: React.ElementType, props: Record<string, unknown> | null, children: React.ReactNode[]) =>
    React.createElement(tag, props, ...children);
  const html = (source: string, depth: number) => <>{kids(parse(source), depth)}</>;

  function kids(parent: Node, depth: number): React.ReactNode[] {
    if (depth > MAX_DEPTH) return [parent.textContent];
    const tag = parent.nodeName.toLowerCase();
    const out: React.ReactNode[] = [];
    parent.childNodes.forEach((n, i) => {
      if (n.nodeType === 3) {
        if (TABLE_PARTS.has(tag) && !n.textContent?.trim()) return;
        out.push(n.textContent);
        if (n.textContent?.trim()) sawText = true;
      } else if (n.nodeType === 1) {
        const drawnNode = element(n as Element, depth + 1);
        out.push(React.isValidElement(drawnNode) ? <React.Fragment key={i}>{drawnNode}</React.Fragment> : drawnNode);
      }
    });
    return out;
  }

  function slot(index: number, depth: number): React.ReactNode {
    const s = doc.slots[index];
    // Each is drawn once, so content that names its own slot cannot repeat without end.
    if (!s || drawn.has(index)) return null;
    drawn.add(index);
    const name = s.name.split(".").pop()!;
    const p = s.props;
    const body = () => html(s.html, depth);
    const low = name.toLowerCase();

    if (low === "expression") {
      return (
        <code className="doc-expression" title={p.code.slice(0, 600)}>
          {"{…}"}
        </code>
      );
    }
    if (["aside", "callout", "admonition", "alert"].includes(low)) {
      return (
        <Callout type={p.type ?? p.variant ?? p.kind ?? "note"} title={p.title} collapse={p.collapse}>
          {body()}
        </Callout>
      );
    }
    if (low in CALLOUT_KIND) {
      return (
        <Callout type={low} title={p.title}>
          {body()}
        </Callout>
      );
    }
    if (["details", "accordion", "accordionitem", "collapsible", "expandable", "collapse"].includes(low)) {
      return (
        <details className="doc-details">
          <summary>{p.title ?? p.summary ?? p.label ?? "Details"}</summary>
          {body()}
        </details>
      );
    }
    if (["cardgrid", "cards", "cardgroup", "linkgrid", "columns"].includes(low)) return <div className="doc-cards">{body()}</div>;
    if (["card", "linkcard"].includes(low)) {
      const href = p.href ?? p.to ?? p.link;
      const title = p.title ?? p.label;
      return (
        <div className="doc-card">
          {title && <div className="doc-card-title">{href ? <DocLink href={href}>{title}</DocLink> : title}</div>}
          {p.description && <p>{p.description}</p>}
          {body()}
        </div>
      );
    }
    if (["tabs", "codegroup", "code-group", "packagemanagers"].includes(low)) {
      const tabs: Array<{ label: string; content: React.ReactNode }> = [];
      const at = parse(s.html);
      at.querySelectorAll("doc-slot").forEach((e) => {
        const i = Number(e.getAttribute("data-i"));
        const t = doc.slots[i];
        if (!t || drawn.has(i) || !/^(TabItem|Tab|Tabs\.(Tab|Item))$/.test(t.name)) return;
        drawn.add(i);
        tabs.push({ label: t.props.label ?? t.props.title ?? t.props.value ?? `Tab ${tabs.length + 1}`, content: html(t.html, depth + 1) });
      });
      if (!tabs.length) {
        at.querySelectorAll("pre").forEach((pre) => {
          const label = pre.getAttribute("data-title") || pre.getAttribute("data-lang") || `Tab ${tabs.length + 1}`;
          tabs.push({ label, content: element(pre, depth + 1) });
        });
      }
      return tabs.length ? <DocTabs tabs={tabs} /> : body();
    }
    if (low === "steps") return <div className="doc-steps">{body()}</div>;
    if (low === "step") {
      return (
        <div className="doc-step">
          {p.title && <strong>{p.title}</strong>}
          {body()}
        </div>
      );
    }
    if (low === "filetree") return <div className="doc-filetree">{body()}</div>;
    if (low === "badge") return <span className="doc-badge">{p.text ?? body()}</span>;
    if (low === "kbd") return <kbd>{body()}</kbd>;
    if (low === "icon") return null;
    if (["image", "img", "picture"].includes(low)) return p.src ? <DocImage src={p.src} alt={p.alt ?? ""} /> : null;
    if (["linkbutton", "link", "button"].includes(low) && (p.href ?? p.to)) return <DocLink href={p.href ?? p.to}>{body()}</DocLink>;
    if (low === "code" && p.code) return <DocCode code={p.code} lang={p.lang ?? ""} title={p.title ?? ""} />;
    if (s.html.trim()) {
      return (
        <div>
          {p.title && !/layout/i.test(name) && <p className="doc-part-title">{p.title}</p>}
          {body()}
        </div>
      );
    }
    return (
      <code className="doc-expression" title="This component is only drawn on the built site">
        {`<${s.name}>`}
      </code>
    );
  }

  function element(e: Element, depth: number): React.ReactNode {
    const tag = e.tagName.toLowerCase();
    const attr = (name: string) => e.getAttribute(name) ?? "";
    if (depth > MAX_DEPTH) return e.textContent;
    if (tag === "doc-slot") return slot(Number(attr("data-i")), depth);
    if (DROP.has(tag)) return null;

    if (tag === "pre") {
      const code = (e.textContent ?? "").replace(/\n$/, "");
      const inner = e.querySelector("code");
      const lang = attr("data-lang") || /(?:language|lang)-([\w+#-]+)/.exec(`${inner?.className ?? ""} ${e.className}`)?.[1] || "";
      if (/^(mermaid)$/i.test(lang) || e.classList.contains("mermaid")) return <DocDiagram source={code} />;
      return (
        <DocCode code={code} lang={lang} title={attr("data-title")}>
          {highlight(code, lang)}
        </DocCode>
      );
    }
    if (tag === "a") {
      const id = attr("id") || attr("name");
      const href = attr("href");
      const children = kids(e, depth);
      if (!href) return id ? <span id={uniqueId(id)}>{children}</span> : <>{children}</>;
      return (
        <DocLink href={href} title={attr("title")}>
          {children}
        </DocLink>
      );
    }
    if (tag === "img") {
      const size = (name: string) => {
        const n = parseInt(attr(name), 10);
        return n > 0 && n < 4000 && !attr(name).includes("%") ? n : undefined;
      };
      return attr("src") ? <DocImage src={attr("src")} alt={attr("alt")} title={attr("title")} width={size("width")} /> : null;
    }
    if (tag === "picture") {
      const img = e.querySelector("img");
      return img ? element(img, depth) : null;
    }
    if (tag === "iframe" || tag === "video") {
      const src = attr("src") || e.querySelector("source")?.getAttribute("src") || "";
      return src ? (
        <p>
          <DocLink href={src}>{attr("title") || (tag === "video" ? "Video" : "Embedded page")}</DocLink>
        </p>
      ) : null;
    }
    if (tag === "input") {
      return attr("type") === "checkbox" ? <input type="checkbox" checked={e.hasAttribute("checked")} disabled readOnly /> : null;
    }

    const heading = /^h([1-6])$/.exec(tag);
    if (heading) {
      const level = Number(heading[1]);
      if (!sawText && !toc.length && level === 1) hasTitle = true;
      let children = kids(e, depth);
      let text = (e.textContent ?? "").trim();
      // Docusaurus and others name a heading with `{#id}`.
      const named = /\s*\{#([\w-]+)\}\s*$/.exec(text);
      if (named) {
        text = text.slice(0, named.index);
        children = children.map((c) => (typeof c === "string" ? c.replace(/\s*\{#[\w-]+\}\s*$/, "") : c));
      }
      // Sphinx and others end a heading with a ¶ that links to itself.
      text = text.replace(/[¶#]$/, "").trim();
      const id = uniqueId(named?.[1] || attr("id") || slugify(text));
      if (text) toc.push({ id, text, level });
      const align = attr("align") === "center" ? "doc-center" : undefined;
      return el(tag as React.ElementType, { id, className: align, tabIndex: -1 }, children);
    }

    if (tag === "blockquote") {
      // GitHub: `> [!NOTE]`
      const first = e.querySelector("p");
      const alert = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*([^\n]*)\n?/i.exec(first?.textContent ?? "");
      if (alert && first?.firstChild?.nodeType === 3) {
        first.firstChild.textContent = (first.firstChild.textContent ?? "").replace(/^\s*\[![A-Za-z]+\][ \t]*[^\n]*\n?/, "");
        if (!first.textContent?.trim() && !first.children.length) first.remove();
        return (
          <Callout type={alert[1].toLowerCase()} title={alert[2].trim() || undefined}>
            {kids(e, depth)}
          </Callout>
        );
      }
    }

    const props: Record<string, unknown> = {};
    const align = attr("align").toLowerCase();
    if (tag === "center" || align === "center") props.className = "doc-center";
    else if (align === "right") props.className = "doc-right";
    for (const [from, to] of [["colspan", "colSpan"], ["rowspan", "rowSpan"], ["start", "start"]] as const) {
      const n = parseInt(attr(from), 10);
      if (n >= 0 && n < 1000) props[to] = n;
    }
    if (tag === "details" && e.hasAttribute("open")) props.open = true;
    if (tag === "abbr" && attr("title")) props.title = attr("title");
    if (attr("data-note")) {
      props.id = uniqueId(`note-${attr("data-note")}`);
      props.className = "doc-footnote";
      return el("div", props, [<sup key="n">{attr("data-note")}</sup>, " ", ...kids(e, depth)]);
    }
    if (attr("id")) props.id = uniqueId(attr("id"));

    if (tag === "br" || tag === "hr") return React.createElement(tag);
    if (tag === "details") props.className = "doc-details";
    if (tag === "li" && e.querySelector(":scope > input[type=checkbox], :scope > p:first-child > input[type=checkbox]")) props.className = "doc-task";
    if (tag === "table") {
      return <div className="doc-table">{el("table", props, kids(e, depth))}</div>;
    }
    if (tag === "p") {
      const holdsBlock = Array.from(e.querySelectorAll("doc-slot")).some((s) => !INLINE_SLOTS.has(doc.slots[Number(s.getAttribute("data-i"))]?.name));
      if (holdsBlock) return el("div", props, kids(e, depth));
    }
    if (KEEP.has(tag)) return el(tag as React.ElementType, props, kids(e, depth));
    // Blocks without a meaning of their own here, such as <main> and <center>.
    const block = ["main", "header", "footer", "aside", "center", "address", "hgroup"].includes(tag);
    return block ? el("div", props, kids(e, depth)) : <>{kids(e, depth)}</>;
  }

  return { nodes: kids(parse(doc.html), 0), toc, hasTitle };
}
