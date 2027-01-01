/** Where each card of the System view runs: the cloud, company or device that its frame stands for. */
import type { DeployTarget, Deployment, InfraComponent, InfraEvidence, SystemInventory } from "../../bridge/types";
import { groupOf, PROVIDERS, runsCode } from "../cloud/cloudModel";
import { componentForNode } from "./infraTopology";
import type { SysNode } from "./sysCanvasRenderer";

export interface Place {
  id: string;
  label: string;
  color: string;
}

const COLORS: Record<string, string> = {
  cloudflare: "#f6821f",
  aws: "#fbbf24",
  gcp: "#60a5fa",
  azure: "#38bdf8",
  vercel: "#94a3b8",
  netlify: "#2dd4bf",
  fly: "#a78bfa",
  railway: "#c084fc",
  supabase: "#34d399",
  kubernetes: "#818cf8",
  "self-hosted": "#4ade80",
  saas: "#f472b6",
  devices: "#facc15",
  shared: "#94a3b8",
  unknown: "#94a3b8",
};
const LABELS: Record<string, string> = {
  ...PROVIDERS,
  "self-hosted": "Own servers",
  saas: "External services",
  devices: "People and their devices",
  shared: "Shared code",
  unknown: "Place unknown",
  looking: "Looking for the place…",
};

const place = (id: string, label = LABELS[id] ?? id): Place => ({ id, label, color: COLORS[id] ?? "#94a3b8" });
const pathKey = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** Folder that a card stands for. */
export const pathOfNode = (n: Pick<SysNode, "repoPath" | "scopePath">): string | null =>
  n.repoPath ? (n.scopePath ? `${n.repoPath.replace(/[\\/]+$/, "")}/${n.scopePath}` : n.repoPath) : null;

function isHost(t: DeployTarget): boolean {
  if (t.id === "compose" && t.environments.length > 0 && t.environments.every((e) => e === "development")) return false;
  // Code for one cloud, such as CDK or Bicep, says where it runs. Terraform alone does not.
  return runsCode(t) || (t.kind === "iac" && t.provider !== "iac");
}

/** Places each folder is deployed to, the most certain one first. */
export function hostsByPath(deployments: Deployment[]): Map<string, DeployTarget[]> {
  const configures = (d: Deployment, t: DeployTarget) => t.items.some((i) => pathKey(i.evidence.repoPath) === pathKey(d.path));
  const pipelines = (t: DeployTarget) => t.routes.filter((r) => r.pipeline).map((r) => `${pathKey(r.evidence.repoPath)}|${r.pipeline}`);
  // One pipeline can deploy several projects. A target that another project configures belongs to that one,
  // and a project that configures its own target does not take the others of the same pipeline.
  const belongsToOther = (d: Deployment, t: DeployTarget) => {
    const mine = new Set(pipelines(t));
    const shared = deployments.filter((o) => o !== d).flatMap((o) => o.targets.filter((x) => pipelines(x).some((p) => mine.has(p))).map((x) => ({ o, x })));
    return shared.some(({ o, x }) => x.id === t.id && configures(o, x)) || (shared.length > 0 && d.targets.some((x) => isHost(x) && configures(d, x)));
  };
  const rank = (d: Deployment, t: DeployTarget) => (configures(d, t) ? 0 : 2) + (runsCode(t) ? 0 : 1);
  return new Map(
    deployments.map((d) => [
      pathKey(d.path),
      d.targets.filter((t) => isHost(t) && (configures(d, t) || !belongsToOther(d, t))).sort((a, b) => rank(d, a) - rank(d, b)),
    ])
  );
}

/** Words of a diagram that name a place. */
const TEXT_PLACES: Array<[RegExp, string]> = [
  [/\b(cloudflare|workers? kv|wrangler)\b/, "cloudflare"],
  [/\b(aws|amazon|lambda|fargate|ecs|ec2|s3|sqs|sns|rds|dynamodb|cloudfront|eventbridge)\b/, "aws"],
  [/\b(gcp|google cloud|cloud run|bigquery|firestore|firebase)\b/, "gcp"],
  [/\b(azure|cosmos ?db)\b/, "azure"],
  [/\bvercel\b/, "vercel"],
  [/\bnetlify\b/, "netlify"],
  [/\bfly\.io\b/, "fly"],
  [/\brailway\b/, "railway"],
  [/\bsupabase\b/, "supabase"],
  [/\bgithub\b/, "github"],
  [/\b(kubernetes|k8s|helm)\b/, "kubernetes"],
  [/\b(vps|docker|compose|own server|on-prem|hetzner)\b/, "self-hosted"],
];
const placeInText = (text: string) => TEXT_PLACES.find(([re]) => re.test(text.toLowerCase()))?.[1];

/**
 * Cards with the place they run in, and the targets a project is deployed to.
 * `deployments` is null while they are being read.
 */
export function placeNodes(nodes: SysNode[], deployments: Deployment[] | null, inventory: SystemInventory | null): SysNode[] {
  const hosts = hostsByPath(deployments ?? []);
  // A database in the Compose file of a deployed app runs on that server. One in another file is for local work.
  const own = [...hosts.values()].flat().filter((t) => t.provider === "self-hosted");
  const fileKey = (e: InfraEvidence) => `${pathKey(e.repoPath)}/${e.file}`;
  const deployedFiles = new Set(own.flatMap((t) => t.items.map((i) => fileKey(i.evidence))));
  const serverRepos = new Set(own.filter((t) => t.id === "server").flatMap((t) => t.evidence.map((e) => pathKey(e.repoPath))));
  const isDeployed = (c: InfraComponent) => c.evidence.some((e) => deployedFiles.has(fileKey(e)) || serverRepos.has(pathKey(e.repoPath)));
  const kinds = new Map((inventory?.units ?? []).map((u) => [pathKey(pathOfNode(u)!), u.kind]));

  const placeOf = (n: SysNode, targets: DeployTarget[]): Place => {
    const path = pathOfNode(n);
    if (path) {
      const kind = kinds.get(pathKey(path));
      if (kind === "library") return place("shared");
      if (kind === "desktop" || kind === "mobile" || kind === "cli") return place("devices");
      if (targets.length) return place(targets[0].provider);
    }
    const named = placeInText(`${n.label} ${n.subtitle}`);
    const component = n.infra ?? (path || named || !inventory ? undefined : componentForNode(inventory, n));
    if (component?.kind === "ci") return place("github");
    if (component) {
      const g = groupOf(component, isDeployed(component));
      return g.id === "unplaced" ? place("unknown") : place(g.id, LABELS[g.id] ?? g.label);
    }
    const around = named ?? placeInText(n.subgraphLabel ?? "");
    if (around) return place(around);
    if (path) return place(deployments ? "unknown" : "looking");
    if (n.role === "client") return place("devices");
    return place(n.zone === "external" ? "saas" : "unknown");
  };

  return nodes.map((n) => {
    const path = pathOfNode(n);
    const found = path ? hosts.get(pathKey(path)) ?? [] : [];
    const p = placeOf(n, found);
    // An app on people's devices is not run by the platforms that its repository also deploys to.
    const targets = p.id === "devices" || p.id === "shared" ? [] : found;
    return {
      ...n,
      place: p,
      deployments: targets,
      // "Cloudflare Workers" already says "Cloudflare Worker".
      subtitle: [targets.map((t) => t.name).slice(0, 2).join(" + "), targets[0]?.name.startsWith(n.subtitle) ? "" : n.subtitle].filter(Boolean).join(" · "),
    };
  });
}
