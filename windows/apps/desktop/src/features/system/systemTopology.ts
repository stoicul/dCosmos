import type { ExecutionZone } from "../../bridge/types";

export interface ZoneMeta {
  id: string;
  kind: ExecutionZone;
  label: string;
  color: string;
  fill: string;
  stroke: string;
}

export const ZONE_STYLE: Record<
  ExecutionZone,
  { label: string; color: string; fill: string; stroke: string; plane: 0 | 1 | 2 }
> = {
  local: {
    label: "Local / Clients",
    color: "#34d399",
    fill: "rgba(52, 211, 153, 0.06)",
    stroke: "rgba(52, 211, 153, 0.40)",
    plane: 0,
  },
  edge: {
    label: "Edge",
    color: "#38bdf8",
    fill: "rgba(56, 189, 248, 0.06)",
    stroke: "rgba(56, 189, 248, 0.42)",
    plane: 1,
  },
  cloud: {
    label: "Cloud",
    color: "#818cf8",
    fill: "rgba(129, 140, 248, 0.07)",
    stroke: "rgba(129, 140, 248, 0.42)",
    plane: 1,
  },
  ci: {
    label: "CI / Actions",
    color: "#c084fc",
    fill: "rgba(192, 132, 252, 0.06)",
    stroke: "rgba(192, 132, 252, 0.38)",
    plane: 1,
  },
  external: {
    label: "External SaaS",
    color: "#facc15",
    fill: "rgba(250, 204, 21, 0.05)",
    stroke: "rgba(250, 204, 21, 0.36)",
    plane: 2,
  },
};

export function inferExecutionZone(label: string, subtitle = "", role = ""): ExecutionZone {
  const text = `${label} ${subtitle}`.toLowerCase();
  if (
    /\b(?:cloudflare|workers?|wrangler|cdn|deno deploy)\b/.test(text) ||
    /\bedge(?:\s+network|\s+runtime|\s+function|\s+worker)?\b/.test(text)
  ) {
    return "edge";
  }
  if (/\b(?:github actions?|ci\/cd|ci|workflows?|pipelines?|pulumi|terraform|cdk|iac)\b/.test(text)) {
    return "ci";
  }
  if (
    /\b(?:stripe|resend|sendgrid|openai|anthropic|twilio|datadog|sentry|github api|github rest|external|3rd[\s-]?party|saas)\b/.test(
      text
    ) ||
    role === "cloud"
  ) {
    return "external";
  }
  if (
    /\b(?:tauri|electron|desktop|macos|windows|swift|swiftui|appkit|webview2?|localhost|local|in-process|stdio|executable|cli|terminal|mcp|git|worktrees?|docs?|markdown|mdx|user|developer|browser|sqlite|symbol-cache|agent-intents|toml|netstat|codex|claude code|gemini cli|installed)\b/.test(
      text
    ) ||
    role === "client" ||
    role === "docs" ||
    role === "cli"
  ) {
    return "local";
  }
  if (
    /\b(?:aws|gcp|azure|lambda|ecs|fargate|s3|rds|aurora|dynamodb|cosmosdb|clickhouse|olap|elasticache|eventbridge|sns|sqs|service bus|postgres(?:ql)?|mysql|redis|mongo(?:db)?|kafka|rabbitmq|pubsub|kubernetes|k8s|docker|supabase|firebase|vercel|netlify|railway|fly\.io|render|heroku|backend)\b/.test(
      text
    )
  ) {
    return "cloud";
  }
  return "local";
}

export function normalizeZoneKind(raw: string): ExecutionZone | null {
  const low = raw.trim().toLowerCase();
  if (low === "edge" || low.includes("cloudflare") || low.includes("worker")) return "edge";
  if (low === "cloud" || low.includes("prod") || low.includes("server") || low.includes("backend")) {
    return "cloud";
  }
  if (low === "local" || low.includes("desktop") || low.includes("dev") || low.includes("machine")) {
    return "local";
  }
  if (low === "ci" || low.includes("action") || low.includes("pipeline")) return "ci";
  if (low === "external" || low.includes("saas") || low.includes("3rd") || low.includes("third")) {
    return "external";
  }
  return null;
}

/** Parses `%% @dcosmos-zone id="z1" kind="edge" label="Cloudflare Edge"` directives. */
export function parseZoneDirectives(
  mermaidBlock: string
): Map<string, { kind: ExecutionZone; label: string }> {
  const out = new Map<string, { kind: ExecutionZone; label: string }>();
  const re = /%%\s*@dcosmos-zone\s+([^\n\r]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(mermaidBlock)) !== null) {
    const body = m[1];
    const id = /id="([^"]+)"/i.exec(body)?.[1]?.trim();
    const kindRaw = /kind="([^"]+)"/i.exec(body)?.[1]?.trim() ?? "";
    const label = /label="([^"]+)"/i.exec(body)?.[1]?.trim();
    if (!id) continue;
    const kind = normalizeZoneKind(kindRaw) ?? normalizeZoneKind(label ?? "") ?? "cloud";
    out.set(id, { kind, label: label || ZONE_STYLE[kind].label });
  }
  return out;
}

export interface SliceableEdge {
  id: string;
  from: string;
  to: string;
}

export interface SystemSliceResult {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
}

/**
 * Multi-hop BFS system slicer isolating upstream & downstream dependencies
 * around one or more seed nodes (1 hop, 2 hops, or full chain).
 */
export function computeSystemSlice(
  seedIds: string[],
  edges: SliceableEdge[],
  hops: 1 | 2 | "full"
): SystemSliceResult {
  const nodeIds = new Set<string>(seedIds);
  const edgeIds = new Set<string>();
  const maxDepth = hops === "full" ? 64 : hops;

  const incoming = new Map<string, SliceableEdge[]>();
  const outgoing = new Map<string, SliceableEdge[]>();
  for (const e of edges) {
    const out = outgoing.get(e.from) ?? [];
    out.push(e);
    outgoing.set(e.from, out);

    const inc = incoming.get(e.to) ?? [];
    inc.push(e);
    incoming.set(e.to, inc);
  }

  const walk = (adj: Map<string, SliceableEdge[]>, nextOf: (e: SliceableEdge) => string) => {
    const dist = new Map<string, number>();
    const queue: string[] = [];
    for (const s of seedIds) {
      dist.set(s, 0);
      queue.push(s);
    }
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const d = dist.get(cur) ?? 0;
      if (d >= maxDepth) continue;
      for (const e of adj.get(cur) ?? []) {
        const nxt = nextOf(e);
        nodeIds.add(nxt);
        edgeIds.add(e.id);
        if (!dist.has(nxt)) {
          dist.set(nxt, d + 1);
          queue.push(nxt);
        }
      }
    }
  };

  walk(outgoing, (e) => e.to);
  walk(incoming, (e) => e.from);

  // Also include edges connecting any two nodes inside the resulting slice
  for (const e of edges) {
    if (nodeIds.has(e.from) && nodeIds.has(e.to)) {
      edgeIds.add(e.id);
    }
  }

  return { nodeIds, edgeIds };
}
