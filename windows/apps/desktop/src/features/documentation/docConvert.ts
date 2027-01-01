/**
 * Rewrites reStructuredText, AsciiDoc, Org, notebooks and API specs as Markdown, so every format is
 * shown by one renderer. Each covers what documentation normally uses; the rest stays readable text.
 */

const indentOf = (line: string) => line.length - line.trimStart().length;

export function dedent(text: string): string {
  const lines = text.split("\n");
  const min = Math.min(...lines.filter((l) => l.trim()).map(indentOf));
  return Number.isFinite(min) && min > 0 ? lines.map((l) => l.slice(Math.min(min, indentOf(l)))).join("\n") : text;
}

const pad = (text: string, by: string) =>
  text
    .split("\n")
    .map((l) => (l ? by + l : l))
    .join("\n");

/** A fence longer than any run of backticks in the code. */
function fence(code: string, lang = "", title = ""): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((r) => r.length));
  const ticks = "`".repeat(longest + 1);
  const info = title ? `${lang || "text"} title="${title.replace(/"/g, "'")}"` : lang;
  return `${ticks}${info}\n${code.replace(/\n+$/, "")}\n${ticks}`;
}

/** Lines after `start` that are blank or indented deeper than `base`, without blank lines at the ends. */
function indentedBlock(lines: string[], start: number, base: number): { body: string; end: number } {
  let end = start;
  while (end < lines.length && (!lines[end].trim() || indentOf(lines[end]) > base)) end++;
  const body = dedent(lines.slice(start, end).join("\n").replace(/^(\s*\n)+/, "").trimEnd());
  return { body, end };
}

// ---------------------------------------------------------------- reStructuredText

const RST_NOTES = new Set([
  "note", "tip", "hint", "important", "warning", "caution", "danger", "attention", "error", "seealso", "admonition",
  "versionadded", "versionchanged", "deprecated",
]);

function rstInline(text: string): string {
  return text
    .split(/(``[^`]+``)/)
    .map((part, i) =>
      i % 2
        ? part.slice(1, -1)
        : part
            .replace(/:(doc|ref|download):`([^`<]+?)\s*<([^>`]+)>`/g, (_, role, label, target) =>
              role === "ref" ? label : `[${label}](<${target}>)`
            )
            .replace(/:(doc|download):`([^`]+)`/g, "[$2](<$2>)")
            .replace(/:[\w:+-]+:`~?([^`]+)`/g, "`$1`")
            .replace(/`([^`<]+?)\s*<([^>`]+)>`__?/g, "[$1](<$2>)")
            .replace(/`([^`]+)`__?/g, "$1")
            .replace(/(^|[\s(])`([^`]+)`(?=$|[\s).,;:])/g, "$1*$2*")
            .replace(/\b([A-Za-z][\w-]*)_(?=$|[\s).,;:])/g, "$1")
    )
    .join("");
}

export function rstToMarkdown(src: string): string {
  const lines = src.split("\n");
  const out: string[] = [];
  const levels: string[] = [];
  const isRule = (l: string | undefined) => !!l && /^([^\w\s])\1{2,}\s*$/.test(l);
  const heading = (mark: string, text: string) => {
    if (!levels.includes(mark)) levels.push(mark);
    out.push("", `${"#".repeat(Math.min(6, levels.indexOf(mark) + 1))} ${rstInline(text.trim())}`, "");
  };

  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    const next = lines[i + 1];
    if (isRule(line) && next?.trim() && isRule(lines[i + 2]) && lines[i + 2][0] === line[0]) {
      heading(line[0] + line[0], next);
      i += 3;
      continue;
    }
    if (line.trim() && !/^\s/.test(line) && !isRule(line) && isRule(next) && next!.trim().length >= line.trim().length - 1) {
      heading(next![0], line);
      i += 2;
      continue;
    }
    // Simple and grid tables keep their drawn shape.
    if (/^\s*(=+(\s+=+)+|\+[-=+]+\+)\s*$/.test(line)) {
      let end = i + 1;
      while (end < lines.length && lines[end].trim()) end++;
      out.push("", fence(dedent(lines.slice(i, end).join("\n"))), "");
      i = end;
      continue;
    }
    if (isRule(line)) {
      out.push("", "---", "");
      i++;
      continue;
    }
    const base = indentOf(line);
    const by = " ".repeat(base);
    const dir = /^\s*\.\.\s+(?:\|[^|]+\|\s+)?([\w:+-]+?)::\s*(.*)$/.exec(line);
    if (dir) {
      const [, name, arg] = dir;
      const block = indentedBlock(lines, i + 1, base);
      i = block.end;
      const options = new Map<string, string>();
      const bodyLines = block.body.split("\n");
      while (bodyLines.length) {
        const o = /^:([\w-]+):\s*(.*)$/.exec(bodyLines[0]);
        if (!o) break;
        options.set(o[1], o[2]);
        bodyLines.shift();
      }
      const body = bodyLines.join("\n").trim();
      const push = (md: string) => out.push("", pad(md, by), "");
      if (["code-block", "code", "sourcecode", "highlight"].includes(name)) {
        if (body) push(fence(dedent(bodyLines.join("\n").replace(/^(\s*\n)+/, "")), arg, options.get("caption")));
      } else if (RST_NOTES.has(name)) {
        const version = name.startsWith("version") || name === "deprecated";
        const title = name === "admonition" ? arg : version ? `${name.replace("version", "Version ")} ${arg}` : "";
        const text = name === "admonition" || version ? body : [arg, body].filter(Boolean).join("\n\n");
        push(`:::${name === "admonition" || version ? "note" : name}${title ? `[${title}]` : ""}\n\n${rstToMarkdown(text)}\n\n:::`);
      } else if (name === "image" || name === "figure") {
        push(`![${options.get("alt") ?? ""}](<${arg.trim()}>)${body ? `\n\n*${rstInline(body.split("\n\n")[0])}*` : ""}`);
      } else if (name === "toctree") {
        const items = body.split("\n").map((l) => l.trim()).filter(Boolean);
        push(items.map((l) => l.replace(/^(.*?)\s*<(.+)>$/, "- [$1](<$2>)").replace(/^(?!- \[)(.+)$/, "- [$1](<$1>)")).join("\n"));
      } else if (name === "math") {
        push(fence([arg, body].filter(Boolean).join("\n"), "latex"));
      } else if (!["contents", "index", "meta", "highlight", "default-role", "currentmodule", "only", "raw"].includes(name)) {
        push([`\`${name}${arg ? ` ${arg}` : ""}\``, rstToMarkdown(body)].filter(Boolean).join("\n\n"));
      }
      continue;
    }
    // A label or a comment.
    if (/^\s*\.\.(\s|$)/.test(line)) {
      i = indentedBlock(lines, i + 1, base).end;
      continue;
    }
    if (/::\s*$/.test(line) && !next?.trim()) {
      const block = indentedBlock(lines, i + 1, base);
      if (block.body) {
        const text = line.replace(/\s*::\s*$/, "");
        if (text.trim()) out.push(`${rstInline(text)}:`);
        out.push("", pad(fence(block.body), by), "");
        i = block.end;
        continue;
      }
    }
    const field = /^(\s*):([^:`]+):\s+(.*)$/.exec(line);
    if (field) out.push(`${field[1]}- **${field[2]}**: ${rstInline(field[3])}`);
    else out.push(rstInline(line.replace(/^(\s*)#\.\s/, "$11. ").replace(/^(\s*)\|\s(.*)$/, "$1$2  ")));
    i++;
  }
  return out.join("\n");
}

// ---------------------------------------------------------------- AsciiDoc

function adocInline(text: string, attrs: Map<string, string>): string {
  return text
    .split(/(`[^`]+`)/)
    .map((part, i) =>
      i % 2
        ? part.replace(/^`\+(.*)\+`$/, "`$1`")
        : part
            .replace(/\{([\w-]+)\}/g, (all, name) => attrs.get(name.toLowerCase()) ?? all)
            .replace(/image::?([^\s[]+)\[([^\],]*)[^\]]*\]/g, "![$2](<$1>)")
            .replace(/(?:xref:|link:)([^\s[]+)\[([^\]]*)\]/g, (_, to, label) => `[${label.replace(/\^$/, "") || to}](<${to}>)`)
            .replace(/(^|[\s(])(https?:\/\/[^\s[\]]+)\[([^\]]*)\]/g, (_, b, to, label) => `${b}[${label.replace(/\^$/, "") || to}](<${to}>)`)
            .replace(/<<([^,>]+)(?:,([^>]+))?>>/g, (_, id, label) => `[${(label ?? id).trim()}](<${id.includes("#") || /\.adoc$/.test(id) ? id : `#${id}`}>)`)
            .replace(/(?:kbd|btn|menu):\[?([^\]\s]+)\]?/g, "`$1`")
            .replace(/(^|[\s(])\*([^\s*][^*]*)\*(?=$|[\s).,;:!?])/g, "$1**$2**")
    )
    .join("");
}

const ADOC_NOTES = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION)$/;

export function asciidocToMarkdown(src: string): string {
  const lines = src.split("\n");
  const attrs = new Map<string, string>();
  const out: string[] = [];
  let style = "";
  let title = "";

  const block = (start: number, mark: string) => {
    let end = start;
    while (end < lines.length && lines[end].trim() !== mark) end++;
    return { body: lines.slice(start, end).join("\n"), end: end + 1 };
  };
  const table = (body: string) => {
    const rows: string[][] = [];
    let columns = 0;
    for (const raw of body.split("\n")) {
      const l = raw.trim();
      if (!l) continue;
      if (!l.startsWith("|")) {
        const last = rows[rows.length - 1];
        if (last?.length) last[last.length - 1] += ` ${l}`;
        continue;
      }
      const cells = l.slice(1).split(/(?<!\\)\s*(?:[\d.+*<^>]*[a-z]?)\|/).map((c) => c.trim());
      if (!columns) columns = cells.length;
      const last = rows[rows.length - 1];
      if (last && last.length < columns) last.push(...cells);
      else rows.push(cells);
    }
    if (!rows.length) return "";
    // One cell per line: the number of columns comes from `cols`.
    const cols = /cols="?([^"\]]+)"?/.exec(style)?.[1];
    const star = cols && /^(\d+)\*/.exec(cols);
    const width = star ? Number(star[1]) : cols ? cols.split(",").length : columns;
    const flat = rows.flat();
    const grid = Array.from({ length: Math.ceil(flat.length / width) }, (_, r) => flat.slice(r * width, (r + 1) * width));
    const row = (cells: string[]) => `| ${cells.map((c) => adocInline(c, attrs).replace(/\|/g, "\\|")).join(" | ")} |`;
    return [row(grid[0]), `|${" --- |".repeat(width)}`, ...grid.slice(1).map(row)].join("\n");
  };

  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    const t = line.trim();
    const attr = /^:(!?[\w-]+!?):\s*(.*)$/.exec(t);
    if (attr) {
      attrs.set(attr[1].toLowerCase(), attr[2]);
      i++;
      continue;
    }
    if (/^\/{4,}$/.test(t)) {
      i = block(i + 1, t).end;
      continue;
    }
    if (/^\/\/(?!\/)/.test(t) || /^\[\[.*\]\]$/.test(t)) {
      i++;
      continue;
    }
    if (/^\[[^\]]*\]$/.test(t)) {
      style = t.slice(1, -1);
      i++;
      continue;
    }
    if (/^\.[^\s.]/.test(t)) {
      title = t.slice(1);
      i++;
      continue;
    }
    const caption = title ? `**${adocInline(title, attrs)}**\n\n` : "";
    if (/^(-{4,}|\.{4,}|```.*)$/.test(t)) {
      const b = block(i + 1, t.startsWith("```") ? "```" : t);
      const lang = t.startsWith("```") ? t.slice(3) : /^source\s*,\s*([\w+#-]+)/.exec(style)?.[1] ?? (style === "mermaid" ? "mermaid" : "");
      out.push("", fence(b.body, lang, title), "");
      i = b.end;
    } else if (/^(={4,}|\*{4,}|_{4,}|--)$/.test(t)) {
      const b = block(i + 1, t);
      const inner = asciidocToMarkdown(b.body);
      if (ADOC_NOTES.test(style)) out.push("", `:::${style.toLowerCase()}${title ? `[${title}]` : ""}`, "", inner, "", ":::", "");
      else if (/^(_{4,}|\*{4,})$/.test(t)) out.push("", caption + pad(inner, "> ").replace(/^$/gm, ">"), "");
      else out.push("", caption + inner, "");
      i = b.end;
    } else if (/^[|,!]===$/.test(t)) {
      const b = block(i + 1, t);
      out.push("", caption + table(b.body), "");
      i = b.end;
    } else {
      const head = /^(={1,6})\s+(.*)$/.exec(t);
      const note = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):\s+(.*)$/.exec(t);
      const list = /^(\*{1,5}|\.{1,5}|-)\s+(.*)$/.exec(t);
      const term = /^(\S.*?)::\s*(.*)$/.exec(t);
      if (head) {
        out.push("", `${"#".repeat(head[1].length)} ${adocInline(head[2], attrs)}`, "");
      } else if (note || ADOC_NOTES.test(style)) {
        const text = [note ? note[2] : t];
        while (lines[i + 1]?.trim()) text.push(lines[++i].trim());
        out.push("", `:::${(note ? note[1] : style).toLowerCase()}`, "", adocInline(text.join("\n"), attrs), "", ":::", "");
      } else if (t === "'''") {
        out.push("", "---", "");
      } else if (list) {
        const depth = list[1] === "-" ? 0 : list[1].length - 1;
        if (title) out.push("", caption);
        out.push(`${"   ".repeat(depth)}${list[1][0] === "." ? "1." : "-"} ${adocInline(list[2], attrs)}`);
      } else if (/^include::(.+)\[/.test(t)) {
        const file = /^include::(.+)\[/.exec(t)![1];
        out.push("", `[${file}](<${file}>)`, "");
      } else if (/^(ifdef|ifndef|endif|ifeval|toc)::/.test(t)) {
        // Only steers the AsciiDoc tools.
      } else if (term && !/^(image|video|link|https?)$/.test(term[1])) {
        out.push("", `**${adocInline(term[1], attrs)}**${term[2] ? `: ${adocInline(term[2], attrs)}` : ""}`, "");
      } else if (t === "+") {
        out.push("");
      } else {
        if (title && t) out.push("", caption);
        out.push(adocInline(t, attrs).replace(/\s\+$/, "  "));
      }
      i++;
    }
    if (t) {
      style = "";
      title = "";
    }
  }
  return out.join("\n");
}

// ---------------------------------------------------------------- Org

export function orgToMarkdown(src: string): string {
  const inline = (t: string) =>
    t
      .replace(/\[\[(?:file:)?([^\]]+)\]\[([^\]]+)\]\]/g, "[$2](<$1>)")
      .replace(/\[\[(?:file:)?([^\]]+)\]\]/g, (_, to) => (/\.(png|jpe?g|gif|svg|webp)$/i.test(to) ? `![](<${to}>)` : `[${to}](<${to}>)`))
      .replace(/(^|[\s(])[=~]([^=~\s][^=~]*)[=~](?=$|[\s).,;:!?])/g, "$1`$2`")
      .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=$|[\s).,;:!?])/g, "$1**$2**")
      .replace(/(^|[\s(])\/([^/\s][^/]*)\/(?=$|[\s).,;:!?])/g, "$1*$2*");
  const lines = src.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const begin = /^\s*#\+begin_(\w+)\s*(\S*)/i.exec(line);
    if (begin) {
      const kind = begin[1].toLowerCase();
      let end = i + 1;
      while (end < lines.length && !new RegExp(`^\\s*#\\+end_${kind}`, "i").test(lines[end])) end++;
      const body = lines.slice(i + 1, end).join("\n");
      out.push("", kind === "quote" ? pad(orgToMarkdown(body), "> ") : fence(dedent(body), kind === "src" ? begin[2] : ""), "");
      i = end;
      continue;
    }
    const title = /^#\+title:\s*(.*)$/i.exec(line);
    const head = /^(\*+)\s+(?:(TODO|DONE)\s+)?(.*?)(?:\s+:[\w:]+:)?\s*$/.exec(line);
    if (title) out.push(`# ${inline(title[1])}`, "");
    else if (/^\s*(#\+|# |:[\w-]+:)/.test(line)) continue;
    else if (head) out.push("", `${"#".repeat(Math.min(6, head[1].length + 1))} ${head[2] ? `\`${head[2]}\` ` : ""}${inline(head[3])}`, "");
    else if (/^\s*\|[-+]+\|\s*$/.test(line)) out.push(line.replace(/\+/g, "|"));
    else out.push(inline(line));
  }
  return out.join("\n");
}

// ---------------------------------------------------------------- Notebooks

export function notebookToMarkdown(src: string): string {
  const joined = (v: unknown) => (Array.isArray(v) ? v.join("") : typeof v === "string" ? v : "");
  const book = JSON.parse(src);
  const lang = String(book?.metadata?.kernelspec?.language ?? book?.metadata?.language_info?.name ?? "python");
  const out: string[] = [];
  for (const cell of Array.isArray(book?.cells) ? book.cells : []) {
    const source = joined(cell?.source);
    if (cell?.cell_type === "markdown") out.push(source);
    else if (cell?.cell_type === "code" && source.trim()) {
      out.push(fence(source, lang));
      for (const o of Array.isArray(cell.outputs) ? cell.outputs : []) {
        const data = o?.data ?? {};
        for (const mime of ["image/png", "image/jpeg"]) {
          const image = joined(data[mime]).replace(/\s/g, "");
          if (/^[A-Za-z0-9+/=]+$/.test(image)) out.push(`![Output](data:${mime};base64,${image})`);
        }
        // Terminal colors are left out.
        const text = (joined(o?.text) || joined(data["text/plain"]) || joined(o?.evalue)).replace(/\u001b\[[\d;]*m/g, "");
        if (text.trim() && !data["image/png"]) out.push(fence(text, "text", "Output"));
      }
    }
  }
  return out.join("\n\n");
}

// ---------------------------------------------------------------- API specs

interface Operation {
  path: string;
  method: string;
  summary: string;
}

const METHOD = /^(get|post|put|patch|delete|head|options|trace|publish|subscribe)$/;

/** Reads the endpoints of an OpenAPI file by its indentation, which needs no YAML parser. */
function yamlOperations(src: string): Operation[] {
  const ops: Operation[] = [];
  let inPaths = false;
  let path: { name: string; indent: number } | null = null;
  let op: { at: Operation; indent: number; child: number | null } | null = null;
  for (const line of src.split("\n")) {
    const m = /^(\s*)(["']?)([^\s#"'][^"']*?)\2\s*:(?:\s+(.*))?$/.exec(line);
    if (!m) continue;
    const indent = m[1].length;
    const [key, value] = [m[3], m[4] ?? ""];
    if (indent === 0) {
      inPaths = key === "paths" || key === "channels";
      path = null;
      op = null;
    } else if (inPaths && (!path || indent <= path.indent)) {
      path = { name: key, indent };
      op = null;
    } else if (path && METHOD.test(key) && (!op || indent <= op.indent)) {
      op = { at: { path: path.name, method: key, summary: "" }, indent, child: null };
      ops.push(op.at);
    } else if (op && indent > op.indent) {
      op.child ??= indent;
      if (indent === op.child && (key === "summary" || (key === "operationId" && !op.at.summary))) {
        op.at.summary = value.replace(/^["']|["']$/g, "");
      }
    }
  }
  return ops;
}

export function apiSpecToMarkdown(src: string, relPath: string): string {
  const isJson = /\.json$/i.test(relPath);
  let ops: Operation[] = [];
  let title = "";
  let about = "";
  if (isJson) {
    const spec = JSON.parse(src);
    title = String(spec?.info?.title ?? "");
    about = String(spec?.info?.description ?? "");
    for (const [path, item] of Object.entries<Record<string, { summary?: string; operationId?: string }>>(spec?.paths ?? spec?.channels ?? {})) {
      for (const [method, o] of Object.entries(item ?? {})) {
        if (METHOD.test(method)) ops.push({ path, method, summary: String(o?.summary ?? o?.operationId ?? "") });
      }
    }
  } else {
    title = /^\s+title:\s*["']?(.*?)["']?\s*$/m.exec(src)?.[1] ?? "";
    ops = yamlOperations(src);
  }
  const cell = (t: string) => t.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const rows = ops.map((o) => `| \`${o.method.toUpperCase()}\` | \`${cell(o.path)}\` | ${cell(o.summary)} |`);
  return [
    `# ${title || "API"}`,
    about,
    rows.length ? ["## Endpoints", "", "| Method | Path | Summary |", "| --- | --- | --- |", ...rows].join("\n") : "",
    "## Full specification",
    fence(src, isJson ? "json" : "yaml"),
  ]
    .filter(Boolean)
    .join("\n\n");
}
