/** Reads the Mermaid diagrams that can be drawn without the Mermaid library: flows, states, relations and sequences. */

export type NodeShape = "box" | "round" | "store" | "decision";

export interface DiagramNode {
  id: string;
  label: string;
  shape: NodeShape;
  group?: string;
}
export interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  dashed: boolean;
  arrow: boolean;
}
export interface DiagramGroup {
  id: string;
  label: string;
  parentId?: string;
}
export interface FlowDiagram {
  kind: "flow";
  direction: "lr" | "tb";
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  groups: DiagramGroup[];
}

export type SequenceItem =
  | { kind: "message"; from: string; to: string; text: string; dashed: boolean }
  | { kind: "note"; over: string[]; text: string }
  | { kind: "divider"; text: string };
export interface SequenceDiagram {
  kind: "sequence";
  actors: Array<{ id: string; label: string }>;
  items: SequenceItem[];
}

const MAX_NODES = 120;
const MAX_ITEMS = 300;

const cleanLabel = (s: string) =>
  s
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/<br\s*\/?>|\\n/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/#(\w+);/g, (all, n) => ({ quot: '"', amp: "&", lt: "<", gt: ">", 35: "#" })[n as string] ?? all)
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\*\*/g, "")
    .trim();

const SHAPES: Array<[open: string, close: string, shape: NodeShape]> = [
  ["(((", ")))", "round"],
  ["[(", ")]", "store"],
  ["([", "])", "round"],
  ["((", "))", "round"],
  ["{{", "}}", "box"],
  ["[[", "]]", "box"],
  ["[/", "/]", "box"],
  ["[\\", "\\]", "box"],
  ["{", "}", "decision"],
  ["[", "]", "box"],
  ["(", ")", "round"],
  [">", "]", "box"],
];

/** Reads `id["label"]:::class` at the start of `s`. */
function readNode(s: string): { id: string; label: string | null; shape: NodeShape; rest: string } | null {
  const id = /^\s*([\p{L}\p{N}_](?:[\p{L}\p{N}_.]|-(?![-.>]))*)/u.exec(s);
  if (!id) return null;
  let rest = s.slice(id[0].length);
  let label: string | null = null;
  let shape: NodeShape = "box";
  const modern = /^@\{([^}]*)\}/.exec(rest);
  if (modern) {
    label = /label:\s*"([^"]*)"/.exec(modern[1])?.[1] ?? null;
    if (/shape:\s*(cyl|db|database|cylinder)/.test(modern[1])) shape = "store";
    rest = rest.slice(modern[0].length);
  } else {
    for (const [open, close, kind] of SHAPES) {
      if (!rest.startsWith(open)) continue;
      // A quoted label may contain the closing bracket.
      const quote = /^\s*"/.test(rest.slice(open.length)) ? rest.indexOf('"', rest.indexOf('"') + 1) : open.length;
      const end = rest.indexOf(close, quote);
      if (quote === -1 || end === -1) continue;
      label = rest.slice(open.length, end);
      shape = kind;
      rest = rest.slice(end + close.length);
      break;
    }
  }
  return { id: id[1], label, shape, rest: rest.replace(/^:::[\w-]+/, "") };
}

const LINK = /^\s*(?:[<ox])?(?:(--|==|-\.)\s+([^-=.|][^|]*?)\s+(-{2,}[>ox]?|={2,}[>ox]?|\.-+[>ox]?)|(-{2,}[>ox]?|={2,}[>ox]?|-\.+-[>ox]?|~~~))\s*(?:\|([^|]*)\|)?/;

function parseFlow(lines: string[], direction: "lr" | "tb", state: boolean): FlowDiagram | null {
  const nodes = new Map<string, DiagramNode>();
  const groups = new Map<string, DiagramGroup>();
  const edges: DiagramEdge[] = [];
  const open: string[] = [];
  const add = (id: string, label: string | null, shape: NodeShape): string => {
    const group = open[open.length - 1];
    const known = nodes.get(id);
    if (!known) nodes.set(id, { id, label: cleanLabel(label ?? id), shape, group });
    else {
      if (label !== null) Object.assign(known, { label: cleanLabel(label), shape });
      if (group && !known.group) known.group = group;
    }
    return id;
  };
  const link = (from: string, to: string, label: string | undefined, dashed: boolean, arrow: boolean) =>
    edges.push({ id: `e${edges.length}`, from, to, label: label ? cleanLabel(label) : undefined, dashed, arrow });

  for (const line of lines) {
    if (/^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr|hide|note)\b/.test(line)) continue;
    const sub = state ? /^state\s+(?:"([^"]+)"\s+as\s+)?(\w+)\s*\{$/.exec(line) : /^subgraph\s+(.+)$/.exec(line);
    if (sub) {
      const head = state ? { id: sub[2], label: sub[1] ?? null } : readNode(sub[1]);
      const plain = !state && (!head || (head.label === null && "rest" in head && !!(head as { rest: string }).rest.trim()));
      const id = plain ? `group ${groups.size}` : head!.id;
      groups.set(id, { id, label: cleanLabel(plain ? sub[1] : head!.label ?? head!.id), parentId: open[open.length - 1] });
      open.push(id);
      continue;
    }
    if (line === "end" || line === "}") {
      open.pop();
      continue;
    }
    if (state) {
      const e = /^(\[\*\]|[\w.-]+)\s*-->\s*(\[\*\]|[\w.-]+)\s*(?::\s*(.*))?$/.exec(line);
      const named = /^state\s+"([^"]+)"\s+as\s+(\w+)$/.exec(line) ?? /^(\w+)\s*:\s*(.+)$/.exec(line);
      if (e) {
        const from = e[1] === "[*]" ? add("start*", "Start", "round") : add(e[1], null, "box");
        const to = e[2] === "[*]" ? add("end*", "End", "round") : add(e[2], null, "box");
        link(from, to, e[3], false, true);
      } else if (named) {
        if (line.startsWith("state")) add(named[2], named[1], "box");
        else add(named[1], named[2], "box");
      } else if (/^state\s+\w+(\s+<<\w+>>)?$/.test(line)) add(line.split(/\s+/)[1], null, line.includes("<<choice>>") ? "decision" : "box");
      else return null;
      continue;
    }
    // `a & b --> c -->|text| d`
    let rest = line.replace(/;$/, "");
    const readSide = (): string[] | null => {
      const ids: string[] = [];
      for (;;) {
        const n = readNode(rest);
        if (!n) return null;
        ids.push(groups.has(n.id) ? n.id : add(n.id, n.label, n.shape));
        rest = n.rest;
        if (!/^\s*&/.test(rest)) return ids;
        rest = rest.replace(/^\s*&/, "");
      }
    };
    let side = readSide();
    if (!side) return null;
    while (rest.trim()) {
      const m = LINK.exec(rest);
      if (!m) return null;
      rest = rest.slice(m[0].length);
      const next = readSide();
      if (!next) return null;
      const arrow = m[3] ?? m[4];
      if (arrow !== "~~~") {
        for (const a of side) for (const b of next) link(a, b, m[2] ?? m[5], arrow.includes("."), /[>ox]$/.test(arrow));
      }
      side = next;
    }
  }
  // A frame that was linked before it was opened is not a card.
  for (const id of groups.keys()) nodes.delete(id);
  if (!nodes.size || nodes.size > MAX_NODES || edges.length > MAX_ITEMS) return null;
  return { kind: "flow", direction, nodes: [...nodes.values()], edges, groups: [...groups.values()] };
}

function parseRelations(lines: string[]): FlowDiagram | null {
  const fields = new Map<string, number>();
  const labels = new Map<string, string>();
  const edges: DiagramEdge[] = [];
  let entity: string | null = null;
  const name = '([\\w.-]+|"[^"]+")';
  const relation = new RegExp(`^${name}\\s+([|}o{]{1,2})(--|\\.\\.)([|}o{]{1,2})\\s+${name}\\s*(?::\\s*(.*))?$`);
  const clean = (s: string) => s.replace(/"/g, "");
  for (const line of lines) {
    if (entity) {
      if (line === "}") entity = null;
      else fields.set(entity, fields.get(entity)! + 1);
      continue;
    }
    const open = /^([\w.-]+|"[^"]+")(?:\[(.+)\])?\s*\{$/.exec(line);
    const rel = relation.exec(line);
    if (open) {
      entity = clean(open[1]);
      fields.set(entity, 0);
      if (open[2]) labels.set(entity, clean(open[2]));
    } else if (rel) {
      const [from, to] = [clean(rel[1]), clean(rel[5])];
      for (const id of [from, to]) if (!fields.has(id)) fields.set(id, 0);
      edges.push({ id: `e${edges.length}`, from, to, label: rel[6] ? cleanLabel(rel[6]) : undefined, dashed: rel[3] === "..", arrow: /[{}]/.test(rel[4]) });
    } else if (/^[\w.-]+$/.test(line)) {
      if (!fields.has(line)) fields.set(line, 0);
    } else return null;
  }
  if (!fields.size || fields.size > MAX_NODES) return null;
  const nodes = [...fields].map(([id, n]): DiagramNode => ({
    id,
    label: `${labels.get(id) ?? id}${n ? `\n${n} field${n === 1 ? "" : "s"}` : ""}`,
    shape: "store",
  }));
  return { kind: "flow", direction: "lr", nodes, edges, groups: [] };
}

function parseSequence(lines: string[]): SequenceDiagram | null {
  const actors = new Map<string, string>();
  const items: SequenceItem[] = [];
  const actor = (id: string) => {
    const key = id.trim();
    if (!actors.has(key)) actors.set(key, key);
    return key;
  };
  for (const line of lines) {
    const who = /^(?:create\s+)?(?:participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/.exec(line);
    const note = /^note\s+(?:over|left of|right of)\s+([^:]+):\s*(.*)$/i.exec(line);
    const msg = /^([^:]+?)\s*(<<)?(-->>|->>|-->|->|--x|-x|--\)|-\))\s*[+-]?\s*([^:]+?)\s*(?::\s*(.*))?$/.exec(line);
    const part = /^(alt|else|opt|loop|par|and|critical|option|break|rect)\b\s*(.*)$/.exec(line);
    if (who) actors.set(who[1].trim(), cleanLabel(who[2] ?? who[1]));
    else if (note) items.push({ kind: "note", over: note[1].split(",").map(actor), text: cleanLabel(note[2]) });
    else if (part) {
      if (part[1] !== "rect") items.push({ kind: "divider", text: `${part[1]} ${cleanLabel(part[2])}`.trim() });
    } else if (/^(end|autonumber|activate|deactivate|destroy|title|box|link|links|accTitle|accDescr)\b/.test(line)) continue;
    else if (msg) items.push({ kind: "message", from: actor(msg[1]), to: actor(msg[4]), text: cleanLabel(msg[5] ?? ""), dashed: msg[3].startsWith("--") });
    else return null;
  }
  if (!actors.size || actors.size > 24 || items.length > MAX_ITEMS) return null;
  return { kind: "sequence", actors: [...actors].map(([id, label]) => ({ id, label })), items };
}

/** Returns null for a diagram that cannot be drawn faithfully, so its source is shown instead. */
export function parseDiagram(src: string): FlowDiagram | SequenceDiagram | null {
  const lines = src
    .replace(/^\s*---\n[\s\S]*?\n\s*---\n/, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("%%"));
  const head = lines.shift() ?? "";
  const flow = /^(?:flowchart|graph)(?:-elk)?(?:\s+(TB|TD|BT|LR|RL))?\s*;?$/.exec(head);
  if (flow) return parseFlow(lines, flow[1] === "LR" || flow[1] === "RL" ? "lr" : "tb", false);
  if (/^stateDiagram(-v2)?$/.test(head)) return parseFlow(lines, lines.some((l) => /^direction\s+LR$/.test(l)) ? "lr" : "tb", true);
  if (head === "erDiagram") return parseRelations(lines);
  if (head === "sequenceDiagram") return parseSequence(lines);
  return null;
}

/** Breaks a label into lines that fit a card. */
export function wrapLabel(label: string, chars: number, maxLines: number): string[] {
  const out: string[] = [];
  for (const part of label.split("\n")) {
    let line = "";
    for (const word of part.split(/\s+/)) {
      if (line && line.length + word.length + 1 > chars) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
  }
  const shown = out.slice(0, maxLines).map((l) => (l.length > chars + 2 ? `${l.slice(0, chars)}…` : l));
  if (out.length > maxLines) shown[maxLines - 1] = `${shown[maxLines - 1].replace(/…$/, "").slice(0, chars - 1)}…`;
  return shown;
}
