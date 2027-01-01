/**
 * Turns the text of a document into HTML for `docRender`, which decides what of it is shown.
 *
 * Components of MDX and Astro cannot run here. Each becomes a numbered `<doc-slot>` whose properties and
 * content are kept beside the HTML, so that known ones (notes, tabs, cards, steps) can be drawn.
 */
import { Marked } from "marked";
import type { DocFormat } from "../../bridge/types";
import { apiSpecToMarkdown, asciidocToMarkdown, dedent, notebookToMarkdown, orgToMarkdown, rstToMarkdown } from "./docConvert";

export interface Slot {
  name: string;
  props: Record<string, string>;
  html: string;
}

export interface PreparedDoc {
  html: string;
  slots: Slot[];
  /** Front matter, in the order of the file. */
  meta: Array<[string, string]>;
  title: string | null;
  description: string | null;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const marked = new Marked({
  gfm: true,
  renderer: {
    code({ text, lang }) {
      const info = lang ?? "";
      const name = /^\{?\.?([\w+#-]+)/.exec(info)?.[1] ?? "";
      const title = /(?:title|filename|name)=["']([^"']+)["']/.exec(info)?.[1] ?? /\[([^\]]+)\]/.exec(info)?.[1] ?? "";
      return `<pre data-lang="${escapeHtml(name)}" data-title="${escapeHtml(title)}"><code>${escapeHtml(text)}</code></pre>\n`;
    },
  },
  extensions: [
    {
      name: "footnote",
      level: "block",
      start: (src) => /^\[\^/m.exec(src)?.index,
      tokenizer(src) {
        const m = /^\[\^([^\]\s]+)\]:[ \t]+([^\n]+(?:\n(?!\n|\[\^)[^\n]+)*)(?:\n|$)/.exec(src);
        if (!m) return undefined;
        return { type: "footnote", raw: m[0], id: m[1], tokens: this.lexer.inlineTokens(m[2]) };
      },
      renderer(t) {
        return `<div data-note="${escapeHtml(t.id)}">${this.parser.parseInline(t.tokens ?? [])}</div>\n`;
      },
    },
    {
      name: "footnoteRef",
      level: "inline",
      start: (src) => src.indexOf("[^"),
      tokenizer(src) {
        const m = /^\[\^([^\]\s]+)\]/.exec(src);
        return m ? { type: "footnoteRef", raw: m[0], id: m[1] } : undefined;
      },
      renderer: (t) => `<sup><a href="#note-${escapeHtml(t.id)}">${escapeHtml(t.id)}</a></sup>`,
    },
    {
      name: "wikiLink",
      level: "inline",
      start: (src) => src.indexOf("[["),
      tokenizer(src) {
        const m = /^\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/.exec(src);
        return m ? { type: "wikiLink", raw: m[0], to: m[1].trim(), label: (m[2] ?? m[1]).trim() } : undefined;
      },
      renderer: (t) => `<a href="${escapeHtml(encodeURI(t.to))}">${escapeHtml(t.label)}</a>`,
    },
  ],
});

/** `title: x` lines between `---`, or `title = "x"` lines between `+++`. Nested values are left out. */
export function splitFrontMatter(raw: string): { meta: Array<[string, string]>; body: string } {
  const m = /^(---|\+\+\+)[ \t]*\n([\s\S]*?)\n\1[ \t]*(?:\n|$)/.exec(raw);
  if (!m) return { meta: [], body: raw };
  const meta: Array<[string, string]> = [];
  const lines = m[2].split("\n");
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([\w-]+)\s*[:=]\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let value = kv[2].trim();
    if (!value || /^[>|][+-]?$/.test(value)) {
      const nested: string[] = [];
      while (/^\s+\S/.test(lines[i + 1] ?? "")) nested.push(lines[++i].trim());
      // A folded text or a plain list. A map, such as Starlight `sidebar`, only steers the site.
      if (value) value = nested.join(" ");
      else if (nested.length && nested.every((l) => l.startsWith("- "))) value = nested.map((l) => l.slice(2)).join(", ");
    }
    value = value.replace(/^["']|["']$/g, "").trim();
    if (value) meta.push([kv[1], value]);
  }
  return { meta, body: raw.slice(m[0].length) };
}

interface Tag {
  name: string;
  props: Record<string, string>;
  selfClosing: boolean;
  /** A property holds code, so the tag cannot be used as it is. */
  hasCode: boolean;
  end: number;
}

/** End of the `{…}` that starts at `i`, or -1. Brackets in strings do not count. */
function closingBrace(text: string, i: number): number {
  let depth = 0;
  const limit = Math.min(text.length, i + 20_000);
  for (let j = i; j < limit; j++) {
    const c = text[j];
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return j;
    else if (c === '"' || c === "'" || c === "`") {
      // An apostrophe in text opens no string, so look no further than the line.
      const end = text.indexOf(c, j + 1);
      const newline = text.indexOf("\n", j + 1);
      if (end !== -1 && (c === "`" || newline === -1 || end < newline)) j = end;
    }
  }
  return -1;
}

const FENCE = /^[ \t]*(?:>[ \t]*|[-*+][ \t]+|\d+[.)][ \t]+)?(`{3,}|~{3,})/;

/** When code starts at `i`, returns its end; otherwise returns `i`. */
function skipCode(text: string, i: number): number {
  if (i === 0 || text[i - 1] === "\n") {
    const lineEnd = text.indexOf("\n", i);
    const open = FENCE.exec(text.slice(i, lineEnd === -1 ? text.length : lineEnd));
    if (open) {
      let at = lineEnd;
      while (at !== -1) {
        const next = text.indexOf("\n", at + 1);
        const line = text.slice(at + 1, next === -1 ? text.length : next).trim();
        if (line.startsWith(open[1]) && /^(`+|~+)$/.test(line)) return next === -1 ? text.length : next;
        at = next;
      }
      return text.length;
    }
  }
  if (text[i] === "`") {
    let n = 1;
    while (text[i + n] === "`") n++;
    const para = text.indexOf("\n\n", i);
    const limit = para === -1 ? text.length : para;
    for (let j = i + n; j < limit; j++) {
      if (text[j] !== "`") continue;
      let run = 1;
      while (text[j + run] === "`") run++;
      if (run === n) return j + run;
      j += run - 1;
    }
    return i + n;
  }
  return i;
}

const CALLOUTS = "note|tip|hint|info|important|warning|caution|danger|attention|error|seealso|success|abstract|question|failure|bug|example|quote";
const CONTAINER = /^([ \t]*):{3,}[ \t]*([\w-]+)[ \t]*(?:\[(.*?)\]|([^{\n]*?))[ \t]*(?:\{.*\})?[ \t]*$/;
const CONTAINER_END = /^[ \t]*:{3,}[ \t]*$/;
const MKDOCS_NOTE = new RegExp(`^([ \\t]*)(!!!|\\?\\?\\?\\+?)[ \\t]+(${CALLOUTS})\\b[^"\\n]*(?:"(.*)")?[ \\t]*$`);
const MKDOCS_TAB = /^([ \t]*)===[+!]?[ \t]+"(.+)"[ \t]*$/;

class Preparer {
  slots: Slot[] = [];
  vars = new Map<string, string>();

  constructor(
    /** Text between components is Markdown. */
    private readonly markdown: boolean,
    /** `{…}` is code. */
    private readonly jsx: boolean
  ) {}

  slot(name: string, props: Record<string, string>, html: string): string {
    this.slots.push({ name, props, html });
    return `<doc-slot data-i="${this.slots.length - 1}"></doc-slot>`;
  }

  toHtml(text: string): string {
    const withSlots = this.components(this.markdown ? this.containers(text) : text);
    return this.markdown ? (marked.parse(withSlots, { async: false }) as string) : withSlots;
  }

  /** `:::note`, and the indented `!!! note` and `=== "Tab"` of MkDocs. */
  private containers(text: string): string {
    if (!/^[ \t]*(:::|!!!|\?\?\?|===[+! \t])/m.test(text)) return text;
    const lines = text.split("\n");
    const out: string[] = [];
    let code: string | null = null;
    const indented = (i: number, indent: number) => {
      let end = i + 1;
      const deeper = (l: string) => !l.trim() || l.length - l.trimStart().length >= indent + 2;
      while (end < lines.length && deeper(lines[end])) end++;
      return { body: dedent(lines.slice(i + 1, end).join("\n")), end };
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const mark = FENCE.exec(line)?.[1];
      if (mark) {
        if (!code) code = mark;
        else if (line.trim().startsWith(code) && /^(`+|~+)$/.test(line.trim())) code = null;
      }
      if (code || mark) {
        out.push(line);
        continue;
      }
      const open = CONTAINER.exec(line);
      if (open) {
        let depth = 1;
        let end = i + 1;
        for (; end < lines.length; end++) {
          if (CONTAINER_END.test(lines[end])) {
            if (--depth === 0) break;
          } else if (CONTAINER.test(lines[end])) depth++;
        }
        if (end < lines.length) {
          const title = (open[3] ?? open[4] ?? "").trim();
          const body = this.toHtml(dedent(lines.slice(i + 1, end).join("\n")));
          out.push("", open[1] + this.slot(open[2], title ? { title } : {}, body), "");
          i = end;
          continue;
        }
      }
      const note = MKDOCS_NOTE.exec(line);
      if (note) {
        const { body, end } = indented(i, note[1].length);
        const props: Record<string, string> = { type: note[3] };
        if (note[4]) props.title = note[4];
        if (note[2] !== "!!!") props.collapse = note[2] === "???+" ? "open" : "closed";
        out.push("", note[1] + this.slot("Callout", props, this.toHtml(body)), "");
        i = end - 1;
        continue;
      }
      if (MKDOCS_TAB.test(line)) {
        const indent = MKDOCS_TAB.exec(line)![1];
        let tabs = "";
        let at = i;
        for (let tab = MKDOCS_TAB.exec(lines[at]); tab; tab = MKDOCS_TAB.exec(lines[at] ?? "")) {
          const { body, end } = indented(at, tab[1].length);
          tabs += this.slot("TabItem", { label: tab[2] }, this.toHtml(body));
          at = end;
        }
        out.push("", indent + this.slot("Tabs", {}, tabs), "");
        i = at - 1;
        continue;
      }
      out.push(line);
    }
    return out.join("\n");
  }

  /** The text of a simple expression, or null when it would have to run. */
  private value(code: string): string | null {
    const c = code.trim();
    const quoted = /^(["'`])([\s\S]*)\1$/.exec(c);
    if (quoted && !quoted[2].includes("${") && !quoted[2].includes(quoted[1])) return quoted[2];
    if (/^(-?[\d.]+|true|false)$/.test(c)) return c;
    return this.vars.get(c.replace(/^(?:frontmatter|Astro\.props|props|data|entry\.data)\./, "").replace(/\.src$/, "")) ?? null;
  }

  private tag(text: string, at: number): Tag | null {
    const open = /^<([A-Za-z][\w.:-]*)/.exec(text.slice(at, at + 80));
    if (!open) return null;
    const tag: Tag = { name: open[1], props: {}, selfClosing: false, hasCode: false, end: -1 };
    let i = at + open[0].length;
    while (i < text.length) {
      const c = text[i];
      if (/\s/.test(c)) i++;
      else if (c === ">") return { ...tag, end: i + 1 };
      else if (c === "/" && text[i + 1] === ">") return { ...tag, selfClosing: true, end: i + 2 };
      else if (c === "{") {
        // `{...props}`
        const end = closingBrace(text, i);
        if (end === -1) return null;
        tag.hasCode = true;
        i = end + 1;
      } else {
        const name = /^[A-Za-z_@:][\w.:@-]*/.exec(text.slice(i, i + 80))?.[0];
        if (!name) return null;
        i += name.length;
        if (text[i] !== "=") {
          tag.props[name] = "true";
          continue;
        }
        const q = text[++i];
        if (q === '"' || q === "'") {
          const end = text.indexOf(q, i + 1);
          if (end === -1) return null;
          tag.props[name] = text.slice(i + 1, end);
          i = end + 1;
        } else if (q === "{") {
          const end = closingBrace(text, i);
          if (end === -1) return null;
          tag.hasCode = true;
          const value = this.value(text.slice(i + 1, end));
          if (value !== null) tag.props[name] = value;
          i = end + 1;
        } else {
          const bare = /^[^\s>]+/.exec(text.slice(i, i + 200))?.[0];
          if (!bare) return null;
          tag.props[name] = bare;
          i += bare.length;
        }
      }
    }
    return null;
  }

  /** Start and end of the `</name>` that closes the tag which ends at `from`. */
  private closing(text: string, name: string, from: number): { start: number; end: number } | null {
    let depth = 1;
    for (let i = from; i < text.length; i++) {
      const after = this.markdown ? skipCode(text, i) : i;
      if (after > i) {
        i = after - 1;
        continue;
      }
      if (text[i] !== "<") continue;
      if (text.startsWith(`</${name}`, i) && /^\s*>/.test(text.slice(i + name.length + 2, i + name.length + 8))) {
        if (--depth === 0) return { start: i, end: text.indexOf(">", i) + 1 };
      } else if (text.startsWith(`<${name}`, i) && /[\s/>]/.test(text[i + name.length + 1] ?? "")) {
        const inner = this.tag(text, i);
        if (inner && !inner.selfClosing) depth++;
        if (inner) i = inner.end - 1;
      }
    }
    return null;
  }

  private components(text: string): string {
    if (!/<[A-Z>]/.test(text) && !(this.jsx && text.includes("{"))) return text;
    let out = "";
    let i = 0;
    // Names without a closing tag further on, so that a text full of `List<T>` is read once.
    const unclosed = new Set<string>();
    while (i < text.length) {
      const after = this.markdown ? skipCode(text, i) : i;
      if (after > i) {
        out += text.slice(i, after);
        i = after;
        continue;
      }
      const c = text[i];
      if (c === "<" && this.jsx && (text.startsWith("<>", i) || text.startsWith("</>", i))) {
        i = text.indexOf(">", i) + 1;
        continue;
      }
      if (c === "<" && /[A-Z]/.test(text[i + 1] ?? "")) {
        const tag = this.tag(text, i);
        const close = tag && !tag.selfClosing && !unclosed.has(tag.name) ? this.closing(text, tag.name, tag.end) : null;
        if (tag && !tag.selfClosing && !close) unclosed.add(tag.name);
        if (tag && (tag.selfClosing || close)) {
          const inner = close ? dedent(text.slice(tag.end, close.start).replace(/^[ \t]*\n/, "")) : "";
          const inline = this.markdown && !inner.includes("\n");
          const html = this.toHtml(inner);
          out += this.slot(tag.name, tag.props, inline ? html.replace(/^<p>([\s\S]*)<\/p>\n?$/, "$1") : html);
          i = close ? close.end : tag.end;
          // Text right after a component on its own line starts a new paragraph.
          if (text[i] === "\n" && /(^|\n)[ \t]*<doc-slot[^>]*><\/doc-slot>$/.test(out.slice(-120))) out += "\n";
          continue;
        }
        // Not a component but text such as `Vec<String>`.
        out += "&lt;";
        i++;
        continue;
      }
      if (c === "<" && this.jsx && /[a-z]/.test(text[i + 1] ?? "")) {
        const tag = this.tag(text, i);
        if (tag?.hasCode) {
          const attrs = Object.entries(tag.props).map(([k, v]) => ` ${k}="${escapeHtml(v)}"`);
          out += `<${tag.name}${attrs.join("")}${tag.selfClosing ? " /" : ""}>`;
          i = tag.end;
          continue;
        }
      }
      if (c === "{" && this.jsx && text[i + 1] !== "#") {
        const end = closingBrace(text, i);
        if (end !== -1) {
          const code = text.slice(i + 1, end).trim();
          const value = this.value(code);
          if (value !== null) out += escapeHtml(value);
          else if (code && !code.startsWith("/*")) out += this.slot("Expression", { code }, "");
          i = end + 1;
          continue;
        }
      }
      out += c;
      i++;
    }
    return out;
  }

  /** Takes names of texts and images from the script of an MDX or Astro file. */
  readScript(script: string): void {
    for (const m of script.matchAll(/^\s*import\s+(\w+)\s+from\s+["']([^"']+\.(?:png|jpe?g|gif|svg|webp|avif))["']/gim)) {
      this.vars.set(m[1], m[2]);
    }
    for (const m of script.matchAll(/^\s*(?:export\s+)?const\s+(\w+)\s*(?::\s*string\s*)?=\s*(["'`])([^\n]*?)\2\s*;?\s*$/gm)) {
      if (!m[3].includes("${")) this.vars.set(m[1], m[3]);
    }
  }

  /** Takes `import` and `export` out of an MDX body. */
  stripScript(body: string): string {
    const kept: string[] = [];
    const script: string[] = [];
    const lines = body.split("\n");
    let code: string | null = null;
    for (let i = 0; i < lines.length; i++) {
      const mark = FENCE.exec(lines[i])?.[1];
      if (mark) code = code ? null : mark;
      if (!code && /^import\s+[\w*{"']/.test(lines[i])) {
        let end = i;
        while (end < lines.length && end < i + 40 && !/["'][^"']+["'];?\s*$/.test(lines[end])) end++;
        if (end < lines.length && /["']/.test(lines[end])) {
          script.push(...lines.slice(i, end + 1));
          i = end;
          continue;
        }
      }
      if (!code && /^export\s+(const|let|function|default|async)\b/.test(lines[i])) {
        let end = i;
        while (end + 1 < lines.length && lines[end + 1].trim()) end++;
        script.push(...lines.slice(i, end + 1));
        i = end;
        continue;
      }
      kept.push(lines[i]);
    }
    this.readScript(script.join("\n"));
    return kept.join("\n");
  }
}

export function prepareDoc(format: DocFormat, content: string, relPath = ""): PreparedDoc {
  // Slots are only made here; one written in a document is text.
  const raw = content.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "").replace(/<(\/?)doc-slot/gi, "&lt;$1doc-slot");
  const isMarkdown = !["astro", "html"].includes(format);
  const p = new Preparer(isMarkdown, format === "mdx" || format === "astro");
  let meta: Array<[string, string]> = [];
  let body = raw;

  if (format === "astro") {
    const m = /^\s*---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(raw);
    if (m) {
      p.readScript(m[1]);
      body = raw.slice(m[0].length);
    }
    body = body.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "");
    const named = p.vars.get("title") ?? /<[A-Z]\w*\s[^>]*?\btitle="([^"]+)"/.exec(body)?.[1];
    meta = named ? [["title", named]] : [];
  } else if (format === "markdown" || format === "mdx") {
    ({ meta, body } = splitFrontMatter(raw));
    meta.forEach(([k, v]) => p.vars.set(k, v));
    if (format === "mdx") body = p.stripScript(body);
  } else if (format === "rst") body = rstToMarkdown(raw);
  else if (format === "asciidoc") body = asciidocToMarkdown(raw);
  else if (format === "org") body = orgToMarkdown(raw);
  else if (format === "notebook") body = notebookToMarkdown(raw);
  else if (format === "apiSpec") body = apiSpecToMarkdown(raw, relPath);

  const find = (key: string) => meta.find(([k]) => k === key)?.[1] ?? null;
  return { html: p.toHtml(body), slots: p.slots, meta, title: find("title"), description: find("description") };
}

/** Front matter worth showing above the text. Keys that only steer the site are left out. */
const SHOWN_META = new Set(["author", "authors", "date", "updated", "lastupdated", "last_updated", "version", "status", "tags", "category", "categories", "owner", "deciders", "since"]);

export function shownMeta(meta: Array<[string, string]>): Array<[string, string]> {
  return meta
    .filter(([k]) => SHOWN_META.has(k.toLowerCase()))
    .map(([k, v]) => [k.replace(/_/g, " "), v.replace(/^\[|\]$/g, "").replace(/["']/g, "")]);
}
