import type { DeployTarget, InfraComponent, Pipeline, PipelineJob, ProjectCloud, StepKind } from "../../bridge/types";

export interface CloudGroup {
  id: string;
  label: string;
  hint?: string;
  targets: DeployTarget[];
  components: InfraComponent[];
}

export const PROVIDERS: Record<string, string> = {
  cloudflare: "Cloudflare",
  aws: "AWS",
  gcp: "Google Cloud",
  azure: "Microsoft Azure",
  vercel: "Vercel",
  netlify: "Netlify",
  fly: "Fly.io",
  render: "Render",
  railway: "Railway",
  heroku: "Heroku",
  digitalocean: "DigitalOcean",
  supabase: "Supabase",
  github: "GitHub",
  kubernetes: "Kubernetes",
};

/** Targets that run the project. The others store, publish or create something. */
export const runsCode = (t: DeployTarget) => t.kind === "hosting" || t.kind === "containers" || t.kind === "server";

/** The company or place that runs a detected component. */
export function groupOf(c: InfraComponent, hasContainers: boolean): { id: string; label: string; hint?: string } {
  const from = (part: string) => c.evidence.some((e) => e.file.toLowerCase().split("/").pop()!.includes(part));
  if (c.kind === "cron" && from("wrangler")) return { id: "cloudflare", label: PROVIDERS.cloudflare };
  if (PROVIDERS[c.provider]) return { id: c.provider, label: PROVIDERS[c.provider] };
  if (c.provider === "saas") return { id: "saas", label: "External services", hint: "Run by other companies and called from the code" };
  if (c.provider === "embedded") return { id: "embedded", label: "Inside the app", hint: "Stored next to the app, not in the cloud" };
  if (c.declared && from("compose")) {
    return hasContainers
      ? { id: "self-hosted", label: "Own servers and containers" }
      : { id: "local", label: "Local containers", hint: "The Compose file starts only databases and helpers, so it is probably for development" };
  }
  if (c.declared) return { id: "self-hosted", label: "Own servers and containers" };
  return { id: "unplaced", label: "Used in code, place unknown", hint: "No file says where these run" };
}

const ORDER = ["self-hosted", "unplaced", "saas", "local", "embedded"];

/** Everything the project runs on, by the company or place that runs it. */
export function groupByPlace(cloud: ProjectCloud): CloudGroup[] {
  const groups = new Map<string, CloudGroup>();
  const at = (id: string, label: string, hint?: string) => {
    let g = groups.get(id);
    if (!g) groups.set(id, (g = { id, label, hint, targets: [], components: [] }));
    return g;
  };
  const running = cloud.targets.filter(runsCode);
  const hasContainers = running.some((t) => t.id === "compose" || t.id === "server");
  for (const t of running) {
    const id = t.provider === "self-hosted" ? "self-hosted" : t.provider;
    at(id, PROVIDERS[id] ?? "Own servers and containers").targets.push(t);
  }
  for (const c of cloud.inventory.components) {
    const g = groupOf(c, hasContainers);
    at(g.id, g.label, g.hint).components.push(c);
  }
  const rank = (g: CloudGroup) => ORDER.indexOf(g.id);
  const size = (g: CloudGroup) => g.targets.length * 100 + g.components.length;
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || size(b) - size(a));
}

/** Jobs in columns. A job stands to the right of every job it waits for. */
export function jobColumns(jobs: PipelineJob[]): PipelineJob[][] {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const depth = new Map<string, number>();
  const visit = (j: PipelineJob, path: Set<string>): number => {
    const known = depth.get(j.id);
    if (known !== undefined) return known;
    if (path.has(j.id)) return 0;
    const next = new Set(path).add(j.id);
    const before = j.needs.map((n) => byId.get(n)).filter((n): n is PipelineJob => !!n);
    const d = before.length ? Math.max(...before.map((n) => visit(n, next))) + 1 : 0;
    depth.set(j.id, d);
    return d;
  };
  const columns: PipelineJob[][] = [];
  for (const j of jobs) (columns[visit(j, new Set())] ??= []).push(j);
  return columns.filter(Boolean);
}

const KIND_ORDER: StepKind[] = ["check", "test", "build", "migrate", "deploy"];

export function jobKinds(job: PipelineJob): StepKind[] {
  return KIND_ORDER.filter((k) => job.steps.some((s) => s.kinds.includes(k)));
}

export const jobTargets = (job: PipelineJob): string[] => [...new Set(job.steps.flatMap((s) => s.targets))];
export const deploys = (p: Pipeline) => p.jobs.some((j) => jobTargets(j).length > 0);

function testedBefore(p: Pipeline, job: PipelineJob, seen = new Set<string>()): boolean {
  if (seen.has(job.id)) return false;
  seen.add(job.id);
  return (
    jobKinds(job).includes("test") ||
    p.jobs.some((j) => job.needs.includes(j.id) && testedBefore(p, j, seen))
  );
}

/** Things in the deployment that are worth a look. Each one follows from the files alone. */
export function cloudNotes(cloud: ProjectCloud): string[] {
  const notes: string[] = [];
  const own = cloud.pipelines.filter((p) => p.related);
  const silent = cloud.targets.filter(
    (t) => t.routes.length === 0 && !(t.id === "compose" && (t.environments.every((e) => e === "development") || cloud.targets.some((s) => s.id === "server")))
  );
  if (silent.length) {
    notes.push(
      `Nothing in this repository deploys to ${silent.map((t) => t.name).join(" or ")}. That happens by hand or through the platform's own Git connection.`
    );
  }
  if (own.length && !own.some(deploys)) {
    notes.push(
      `No step that publishes or deploys was recognized in ${own.length === 1 ? `the pipeline ${own[0].name}` : "the pipelines"}, so the result is probably delivered by hand.`
    );
  }
  for (const p of own) {
    const waits = p.triggers.some((t) => t.startsWith("after "));
    // A pipeline without a known kind of start is only read line by line, so its order is not known.
    if (waits || p.triggers.length === 0) continue;
    const untested = p.jobs.filter((j) => jobTargets(j).length > 0 && !testedBefore(p, j));
    if (untested.length) {
      const names = untested.map((j) => j.name).slice(0, 3).join(", ");
      const elsewhere = own.some((o) => o !== p && o.jobs.some((j) => jobKinds(j).includes("test")));
      notes.push(
        `${p.name} deploys without running tests first (${names}).${elsewhere ? " Another pipeline runs tests, but this one does not wait for it." : ""}`
      );
    }
  }
  const live = cloud.targets.flatMap((t) =>
    t.routes.some((r) => r.kind === "pipeline")
      ? t.routes.filter((r) => r.kind === "command" && r.environment === "production").map((r) => `${r.label} (${t.name})`)
      : []
  );
  if (live.length) notes.push(`Production can also be changed from any computer, past the pipeline: ${live.join(", ")}.`);
  return notes;
}

/** Ids of targets, jobs, components and units that belong with the selected one. */
export function related(cloud: ProjectCloud, selected: string | null): Set<string> {
  const out = new Set<string>();
  if (!selected) return out;
  out.add(selected);
  for (const p of cloud.pipelines) {
    for (const j of p.jobs) {
      const key = jobKey(p, j);
      for (const t of jobTargets(j)) {
        if (key === selected) out.add(t);
        if (t === selected && p.related) out.add(key);
      }
    }
  }
  for (const l of cloud.inventory.links) {
    if (l.from === selected) out.add(l.to);
    if (l.to === selected) out.add(l.from);
  }
  return out;
}

export const jobKey = (p: Pipeline, j: PipelineJob) => `${p.id}/${j.id}`;
