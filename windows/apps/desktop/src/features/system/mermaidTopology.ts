import type { ExecutionZone } from "../../bridge/types";
import { inferServiceIcon, parseIconDirectives, type ServiceIconKind } from "./serviceIcons";
import { inferExecutionZone, normalizeZoneKind, parseZoneDirectives, ZONE_STYLE } from "./systemTopology";
import { ROLE_META, type SysEdge, type SysGroup, type SysNode, type SysRole } from "./sysCanvasRenderer";

export function splitRichLabel(raw: string): { title: string; subtitle: string | null } {
  const normalized = raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"');
  const parts = normalized
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { title: raw.trim(), subtitle: null };
  const cleanedTitle = parts[0].replace(/^[^\p{L}\p{N}_(/]+/u, "").trim() || parts[0];
  // "Rust engine (scan, watch, diff)" reads better as a title with a second line.
  const aside = parts.length === 1 ? /^(.{3,}?)\s+\(([^()]+)\)$/.exec(cleanedTitle) : null;
  if (aside) return { title: aside[1], subtitle: aside[2] };
  return {
    title: cleanedTitle,
    subtitle: parts.length > 1 ? parts.slice(1).join(" · ") : null,
  };
}

export function roleColorForNode(role: SysRole, icon: ServiceIconKind): string {
  if (role === "client" || role === "trigger") return "#facc15";
  if (role === "queue") return "#fb923c";
  if (role === "database") {
    if (icon === "kv") return "#22d3ee";
    if (icon === "storage") return "#2dd4bf";
    return "#34d399";
  }
  if (role === "service" || role === "step") {
    if (icon === "api" || icon === "worker") return "#38bdf8";
    if (icon === "auth") return "#f472b6";
    if (icon === "ai") return "#a78bfa";
    if (icon === "mail") return "#fb923c";
    return "#818cf8";
  }
  return ROLE_META[role].color;
}

const MESSAGING =
  /\b(?:queue|queues|sqs|sns|eventbridge|event\s+bridge|kinesis|step\s+functions?|service\s+bus|kafka|rabbitmq|pubsub|pub\/sub|nats|bullmq|dlq|topic|stream|broker)\b/;

/** "Sentry · error reporting" is a service, not a failure. */
const ERROR_SERVICE = /\berrors?\s+(?:reports?|reporting|tracking|monitoring|logs?|logging)\b/g;

export function classifyRole(label: string, shape: string): { role: SysRole; layer: 0 | 1 | 2 } {
  const low = label.toLowerCase();
  // An explicit shape wins over words in the label: a cylinder called "Client data" is a store.
  if (shape.startsWith("{{") || shape === "hexagon") return { role: "queue", layer: 2 };
  if (shape.startsWith("[(") || shape === "cylinder") return { role: "database", layer: 2 };
  if (shape.startsWith("([") || shape === "stadium") return { role: "client", layer: 0 };
  if (shape.startsWith("{") || shape === "diamond") {
    // Older generated maps drew queues as diamonds.
    return !low.includes("?") && MESSAGING.test(low) ? { role: "queue", layer: 2 } : { role: "decision", layer: 0 };
  }
  if (
    /\b(?:users?|developers?|clients?|browsers?|portals?|frontends?|admin\s+ui|cloudfront|cdn|triggers?|incoming)\b/.test(low) ||
    /\bedge(?:\s+entry|\s+client)?\b/.test(low)
  ) {
    return { role: "client", layer: 0 };
  }
  if (/\b(?:errors?|reject|fail(?:ure)?|catch)\b/.test(low.replace(ERROR_SERVICE, ""))) {
    return { role: "error", layer: 2 };
  }
  if (
    MESSAGING.test(low) ||
    /\b(?:event|message)[\s_-]?bus\b/.test(low)
  ) {
    return { role: "queue", layer: 2 };
  }
  if (
    /\b(?:db|database|postgres(?:ql)?|rds|aurora|mysql|sqlite|redis|elasticache|memcached|mongo(?:db)?|dynamodb|cosmosdb|cosmos\s+db|clickhouse|olap|snowflake|bigquery|redshift|athena|opensearch|elasticsearch|warehouse|cache|symbol-cache|kv|d1|r2|s3|gcs|blob|bucket|storage|jsonl|log)\b/.test(
      low
    )
  ) {
    return { role: "database", layer: 2 };
  }
  if (/\b(?:cli|executable|terminal|pulumi|terraform|cdk|github\s+actions?|ci\/cd|pipeline|codex|claude code|gemini cli|mcp)\b/.test(low)) {
    return { role: "cli", layer: 1 };
  }
  if (/\b(?:docs?|markdown|mdx|mermaid|wiki|toml|config)\b/.test(low)) {
    return { role: "docs", layer: 2 };
  }
  if (
    /\b(?:stripe|resend|sendgrid|openai|anthropic|twilio|datadog|sentry|external|saas|3rd[\s-]?party)\b/.test(low) ||
    (/\bapi\b/.test(low) && /\b(?:3rd|ext|external)\b/.test(low))
  ) {
    return { role: "cloud", layer: 2 };
  }
  return { role: "service", layer: 1 };
}

export interface MermaidTopology {
  nodes: SysNode[];
  edges: SysEdge[];
  groups: SysGroup[];
}

export function parseMermaidTopology(rawMd: string): MermaidTopology {
  const cleanedMd = rawMd.replace(/[\u200B\uFEFF]/g, "");
  const start = cleanedMd.indexOf("```mermaid");
  if (start === -1) return { nodes: [], edges: [], groups: [] };
  const after = cleanedMd.indexOf("\n", start);
  const end = cleanedMd.indexOf("```", after);
  if (after === -1 || end === -1) return { nodes: [], edges: [], groups: [] };
  const block = cleanedMd.slice(after + 1, end);
  const iconOverrides = parseIconDirectives(block);
  const zoneOverrides = parseZoneDirectives(block);
  const bindPaths = new Map<string, string>();
  const bindRe = /%%\s*@dcosmos-bind\s+([a-zA-Z0-9_-]+)([^\n\r]*)/gi;
  let bm: RegExpExecArray | null;
  while ((bm = bindRe.exec(block)) !== null) {
    const pMatch = /path="([^"]+)"/i.exec(bm[2]);
    if (pMatch?.[1]) bindPaths.set(bm[1].trim(), pMatch[1].trim());
  }

  const nodeMap = new Map<string, SysNode>();
  const edges: SysEdge[] = [];
  const groups = new Map<string, SysGroup>();
  // Frames that are open at the current line, outermost first.
  const open: Array<{ id: string; kind: ExecutionZone; label: string }> = [];
  let activeSubgraph: { id: string; kind: ExecutionZone; label: string } | undefined;

  const cleanShapeLabel = (s: string) =>
    s
      .replace(/^\[\(/, "")
      .replace(/\)\]$/, "")
      .replace(/^\(\[/, "")
      .replace(/\]\)$/, "")
      .replace(/^\{\{/, "")
      .replace(/\}\}$/, "")
      .replace(/^\[\[/, "")
      .replace(/\]\]$/, "")
      .replace(/^\{/, "")
      .replace(/\}$/, "")
      .replace(/^\[/, "")
      .replace(/\]$/, "")
      .replace(/^\(/, "")
      .replace(/\)$/, "")
      .replace(/^["']|["']$/g, "")
      .trim();

  const ensureNode = (rawId: string, rawLabel?: string, shape = ""): string => {
    const id = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
    if (!id) return "";
    const rich = rawLabel ? splitRichLabel(rawLabel) : null;
    if (!nodeMap.has(id)) {
      const label = rich?.title || id;
      const hintText = `${label} ${rich?.subtitle ?? ""}`;
      const { role, layer } = classifyRole(hintText, shape);
      const meta = ROLE_META[role];
      const zone = activeSubgraph?.kind ?? inferExecutionZone(label, rich?.subtitle ?? "", role);
      const zoneLabel = activeSubgraph?.label ?? ZONE_STYLE[zone].label;
      const subtitle = rich?.subtitle ?? (activeSubgraph?.label || (role === "client" ? "entry" : meta.label.toLowerCase()));
      const icon = iconOverrides.get(id) ?? inferServiceIcon(label, subtitle, role);
      nodeMap.set(id, {
        id,
        label,
        subtitle,
        layer,
        role,
        zone,
        zoneLabel,
        subgraphId: activeSubgraph?.id,
        subgraphLabel: activeSubgraph?.label,
        boundPath: bindPaths.get(id),
        icon,
        color: roleColorForNode(role, icon),
      });
    } else {
      const existing = nodeMap.get(id)!;
      if (rich?.title && existing.label === existing.id) {
        const hintText = `${rich.title} ${rich.subtitle ?? ""}`;
        const { role, layer } = classifyRole(hintText, shape);
        const icon = iconOverrides.get(id) ?? inferServiceIcon(rich.title, rich.subtitle ?? "", role);
        existing.label = rich.title;
        if (rich.subtitle) existing.subtitle = rich.subtitle;
        existing.role = role;
        existing.layer = layer;
        existing.icon = icon;
        existing.color = roleColorForNode(role, icon);
      }
      if (activeSubgraph && !existing.subgraphId) {
        existing.zone = activeSubgraph.kind;
        existing.zoneLabel = activeSubgraph.label;
        existing.subgraphId = activeSubgraph.id;
        existing.subgraphLabel = activeSubgraph.label;
      }
    }
    return id;
  };

  // Quoted labels come first: they may contain brackets, as in `[("Orders (prod)")]`.
  const SHAPE_PAT =
    '\\(\\["[^"]*"\\]\\)|\\[\\("[^"]*"\\)\\]|\\{\\{"[^"]*"\\}\\}|\\["[^"]*"\\]|\\{"[^"]*"\\}|\\("[^"]*"\\)|' +
    "\\(\\[[^\\]]*\\]\\)|\\[\\([^\\)]*\\)\\]|\\{\\{[^\\}]*\\}\\}|\\[\\[[^\\]]*\\]\\]|\\{[^\\}]*\\}|\\[[^\\]]*\\]|\\([^\\)]*\\)";
  const edgeRe = new RegExp(
    `^([a-zA-Z0-9_-]+)(?:\\s*(${SHAPE_PAT}))?\\s*(-->|-.->|==>)(?:\\|([^|]*)\\|)?\\s*([a-zA-Z0-9_-]+)(?:\\s*(${SHAPE_PAT}))?`
  );
  const standaloneRe = new RegExp(`^([a-zA-Z0-9_-]+)\\s*(${SHAPE_PAT})$`);

  let edgeIdx = 0;
  for (const line of block.split(/\r?\n/)) {
    // `a -. text .-> b` and `a -- text --> b` mean the same as `a -.->|text| b` and `a -->|text| b`.
    const trimmed = line
      .trim()
      .replace(/\s-\.\s+(.+?)\s+\.->\s/, " -.->|$1| ")
      .replace(/\s--\s+(.+?)\s+-->\s/, " -->|$1| ");
    const low = trimmed.toLowerCase();
    if (
      !trimmed ||
      trimmed.startsWith("%%") ||
      low.startsWith("flowchart") ||
      low.startsWith("graph ") ||
      low.startsWith("direction ") ||
      low.startsWith("classdef ") ||
      low.startsWith("class ") ||
      low.startsWith("style ") ||
      low.startsWith("linkstyle ") ||
      low.startsWith("click ")
    ) {
      continue;
    }
    if (trimmed.startsWith("subgraph ")) {
      const rest = trimmed.slice("subgraph ".length).trim();
      const sgMatch = /^([a-zA-Z0-9_-]+)(?:\s*\[\s*(?:"([^"]*)"|([^\]]*))\s*\])?/.exec(rest);
      {
        const title = rest.replace(/^"|"$/g, "");
        const sgId = sgMatch ? sgMatch[1] : title.replace(/[^a-zA-Z0-9_-]+/g, "_");
        const quoted = sgMatch ? (sgMatch[2] ?? sgMatch[3])?.trim() : title;
        const rawLabel = quoted ? splitRichLabel(quoted).title : undefined;
        const ov = zoneOverrides.get(sgId);
        const kind =
          ov?.kind ??
          normalizeZoneKind(rawLabel ?? "") ??
          normalizeZoneKind(sgId) ??
          inferExecutionZone(rawLabel ?? sgId);
        activeSubgraph = {
          id: sgId,
          kind,
          label: ov?.label ?? rawLabel ?? ZONE_STYLE[kind].label,
        };
        const parentId = open[open.length - 1]?.id;
        open.push(activeSubgraph);
        if (!groups.has(sgId)) groups.set(sgId, { id: sgId, label: activeSubgraph.label, parentId, zone: kind });
      }
      continue;
    }
    if (trimmed === "end") {
      open.pop();
      activeSubgraph = open[open.length - 1];
      continue;
    }
    const edgeMatch = edgeRe.exec(trimmed);
    if (edgeMatch) {
      const [, aId, aShape = "", arrow, eLabel, bId, bShape = ""] = edgeMatch;
      const from = ensureNode(aId, aShape ? cleanShapeLabel(aShape) : undefined, aShape);
      const to = ensureNode(bId, bShape ? cleanShapeLabel(bShape) : undefined, bShape);
      if (from && to) {
        const lbl = eLabel?.trim().replace(/^"|"$/g, "") || undefined;
        const lowLbl = lbl?.toLowerCase().replace(ERROR_SERVICE, "") ?? "";
        const kind =
          lowLbl.includes("err") || lowLbl.includes("reject")
            ? "error"
            : lowLbl === "yes" || lowLbl === "true"
            ? "branch_true"
            : lowLbl === "no" || lowLbl === "false"
            ? "branch_false"
            : arrow === "-.->"
            ? "async"
            : "flow";
        edges.push({ id: `m_${edgeIdx++}_${from}_${to}`, from, to, label: lbl, kind });
      }
      continue;
    }
    const soloMatch = standaloneRe.exec(trimmed);
    if (soloMatch) {
      const [, nId, nShape] = soloMatch;
      ensureNode(nId, cleanShapeLabel(nShape), nShape);
    }
  }

  // An arrow can point at a whole frame.
  for (const g of groups.values()) {
    const node = nodeMap.get(g.id);
    if (!node) continue;
    const parent = g.parentId ? groups.get(g.parentId) : undefined;
    Object.assign(node, {
      label: g.label,
      subtitle: "everything in this group",
      role: "service",
      layer: 1,
      isGroup: true,
      zone: g.zone,
      zoneLabel: g.label,
      subgraphId: parent?.id,
      subgraphLabel: parent?.label,
      tag: "GROUP",
    } satisfies Partial<SysNode>);
  }

  return { nodes: Array.from(nodeMap.values()), edges, groups: Array.from(groups.values()) };
}
