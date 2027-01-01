import type { InfraComponent, InfraUnit, SystemInventory } from "../../bridge/types";
import { roleColorForNode } from "./mermaidTopology";
import type { ServiceIconKind } from "./serviceIcons";
import type { SysEdge, SysNode, SysRole } from "./sysCanvasRenderer";
import { ZONE_STYLE } from "./systemTopology";

interface KindStyle {
  role: SysRole;
  icon: ServiceIconKind;
  tag: string;
  group: string;
}

const kind = (role: SysRole, icon: ServiceIconKind, tag: string, group: string): KindStyle => ({
  role,
  icon,
  tag,
  group,
});

/** How each kind of infrastructure is drawn: stores are cylinders, messaging is a hexagon. */
export const COMPONENT_KINDS: Record<string, KindStyle> = {
  database: kind("database", "database", "DATABASE", "Data"),
  cache: kind("database", "kv", "CACHE", "Data"),
  storage: kind("database", "storage", "STORAGE", "Data"),
  search: kind("database", "database", "SEARCH", "Data"),
  queue: kind("queue", "queue", "QUEUE", "Messaging"),
  topic: kind("queue", "queue", "TOPIC", "Messaging"),
  stream: kind("queue", "queue", "STREAM", "Messaging"),
  cron: kind("service", "cron", "SCHEDULE", "Triggers"),
  compute: kind("service", "worker", "COMPUTE", "Compute"),
  gateway: kind("service", "api", "GATEWAY", "Edge"),
  cdn: kind("service", "web", "CDN", "Edge"),
  email: kind("cloud", "mail", "EMAIL", "External services"),
  auth: kind("cloud", "auth", "AUTH", "External services"),
  ai: kind("cloud", "ai", "AI", "External services"),
  payment: kind("cloud", "billing", "PAYMENTS", "External services"),
  monitoring: kind("cloud", "cloud", "MONITORING", "External services"),
  secrets: kind("cloud", "auth", "SECRETS", "External services"),
  external: kind("cloud", "cloud", "EXTERNAL API", "External services"),
  ci: kind("cli", "git", "CI / CD", "Delivery"),
};

const UNIT_KINDS: Record<InfraUnit["kind"], KindStyle> = {
  web: kind("client", "web", "WEB APP", "Apps"),
  mobile: kind("client", "mobile", "MOBILE APP", "Apps"),
  desktop: kind("client", "desktop", "DESKTOP APP", "Apps"),
  api: kind("service", "api", "API", "Services"),
  worker: kind("service", "worker", "WORKER", "Services"),
  service: kind("service", "service", "SERVICE", "Services"),
  cli: kind("cli", "cli", "CLI", "Services"),
  library: kind("service", "service", "LIBRARY", "Shared code"),
};

/** Kinds that only wrangler bindings use. */
const BINDING_KINDS: Record<string, string> = { d1: "database", db: "database", kv: "cache", r2: "storage" };

/** Drawing style for a runtime binding, or null for plain values such as environment variables. */
export function bindingStyle(bindingKind: string): KindStyle | null {
  return COMPONENT_KINDS[BINDING_KINDS[bindingKind] ?? bindingKind] ?? null;
}

const layerOf = (role: SysRole): 0 | 1 | 2 =>
  role === "client" ? 0 : role === "service" || role === "cli" ? 1 : 2;

function componentSubtitle(c: InfraComponent): string {
  const fact = (name: string) => c.facts.find((f) => f.startsWith(name))?.slice(name.length);
  const version = fact("Version ") ?? fact("Engine version ");
  const engine = c.facts.find((f) => /^Engine (?!version )/.test(f))?.slice("Engine ".length);
  const parts = [
    c.tech !== c.name ? c.tech : null,
    [engine, version && `v${version}`].filter(Boolean).join(" ") || null,
    c.items.length > 0 ? `${c.items.length} ${c.kind === "ci" ? "workflow" : "table"}${c.items.length === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  if (parts.length > 0) return parts.join(" · ");
  return c.declared ? "declared in config" : "used in code";
}

/** Draws the detected system: people, apps, services, and everything they store, send and call. */
export function buildInventoryTopology(inv: SystemInventory): { nodes: SysNode[]; edges: SysEdge[] } {
  const unitNodes = inv.units.map((u): SysNode => {
    const s = UNIT_KINDS[u.kind];
    return {
      id: u.id,
      label: u.name,
      subtitle: u.runtime,
      layer: layerOf(s.role),
      role: s.role,
      tag: s.tag,
      zone: u.zone,
      zoneLabel: ZONE_STYLE[u.zone].label,
      subgraphId: s.group,
      subgraphLabel: s.group,
      icon: s.icon,
      color: roleColorForNode(s.role, s.icon),
      repoPath: u.repoPath,
      scopePath: u.scopePath,
      boundPath: u.scopePath ? `${u.repoPath.split(/[\\/]/).filter(Boolean).pop()}/${u.scopePath}` : undefined,
    };
  });
  const componentNodes = inv.components.map((c): SysNode => {
    const s = COMPONENT_KINDS[c.kind] ?? COMPONENT_KINDS.external;
    return {
      id: c.id,
      label: c.name,
      subtitle: componentSubtitle(c),
      layer: layerOf(s.role),
      role: s.role,
      tag: s.tag,
      zone: c.zone,
      zoneLabel: ZONE_STYLE[c.zone].label,
      subgraphId: s.group,
      subgraphLabel: s.group,
      icon: s.icon,
      color: roleColorForNode(s.role, s.icon),
      infra: c,
    };
  });
  const edges: SysEdge[] = inv.links.map((l) => ({
    id: l.id,
    from: l.from,
    to: l.to,
    label: l.label,
    kind: l.kind,
  }));

  const apps = unitNodes.filter((n) => n.role === "client");
  if (apps.length === 0) return { nodes: [...unitNodes, ...componentNodes], edges };
  const users: SysNode = {
    id: "users",
    label: "Users",
    subtitle: "people using the apps",
    layer: 0,
    role: "client",
    tag: "PEOPLE",
    zone: "local",
    zoneLabel: ZONE_STYLE.local.label,
    subgraphId: "Apps",
    subgraphLabel: "Apps",
    icon: "web",
    color: roleColorForNode("client", "web"),
  };
  return {
    nodes: [users, ...unitNodes, ...componentNodes],
    edges: [...apps.map((n) => ({ id: `users->${n.id}`, from: "users", to: n.id, kind: "flow" })), ...edges],
  };
}

const GENERIC = new Set([
  "amazon", "aws", "azure", "google", "cloudflare", "cloud", "server", "service", "api", "apis", "for", "the",
  "storage", "queue", "queues", "db", "database", "dev", "sql", "push", "broker",
]);
const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** The first word of a name that tells it apart. "Postgres" and "PostgreSQL" are the same store. */
function mentions(text: { words: Set<string>; joined: string }, name: string): boolean {
  const all = wordsOf(name);
  const key = all.find((w) => !GENERIC.has(w));
  return key
    ? text.words.has(key) || (key.length >= 5 && text.joined.includes(key.replace(/ql$/, "")))
    : text.joined.includes(all.join(""));
}

function textOf(n: Pick<SysNode, "label" | "subtitle">) {
  const words = wordsOf(`${n.label} ${n.subtitle}`);
  return { words: new Set(words), joined: words.join("") };
}

/** Detected components that no card of a written diagram mentions by name or technology. */
export function missingFromDiagram(
  inv: SystemInventory,
  nodes: Array<Pick<SysNode, "label" | "subtitle">>
): InfraComponent[] {
  const texts = nodes.map(textOf);
  const mentioned = (name: string) => texts.some((t) => mentions(t, name));
  return inv.components.filter((c) => !mentioned(c.name) && !mentioned(c.tech));
}

/** The detected component that a card of a written diagram is about. A declared one wins. */
export function componentForNode(inv: SystemInventory, n: Pick<SysNode, "label" | "subtitle">): InfraComponent | undefined {
  const text = textOf(n);
  const hits = inv.components.filter((c) => c.kind !== "ci" && (mentions(text, c.name) || mentions(text, c.tech)));
  return hits.find((c) => c.declared) ?? hits[0];
}
