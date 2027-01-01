// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DeployRoute, DeployTarget, InfraComponent, Pipeline, PipelineJob, ProjectCloud, StepKind } from "../../bridge/types";
import { CloudPage } from "./CloudView";
import { cloudNotes, groupByPlace, jobColumns, related } from "./cloudModel";

const ev = (file: string) => ({ repoPath: "/r", file, line: 1, note: "" });
const job = (id: string, needs: string[], kinds: StepKind[], targets: string[] = []): PipelineJob => ({
  id, name: id, needs, only: null, environment: null, line: 1, steps: [{ kinds, label: id, line: 1, targets }],
});
const pipeline = (id: string, jobs: PipelineJob[], extra: Partial<Pipeline> = {}): Pipeline => ({
  id, name: id, system: "GitHub Actions", triggers: ["push to main"], jobs, secrets: [], evidence: ev(`${id}.yml`), related: true, ...extra,
});
const route = (extra: Partial<DeployRoute>): DeployRoute => ({
  kind: "pipeline", pipeline: "p", job: "ship", label: "wrangler deploy", triggers: [], environment: null, evidence: ev("x"), ...extra,
});
const target = (id: string, extra: Partial<DeployTarget> = {}): DeployTarget => ({
  id, name: id, kind: "hosting", provider: id, items: [], environments: [], facts: [], routes: [route({})], evidence: [], ...extra,
});
const comp = (name: string, provider: string, extra: Partial<InfraComponent> = {}): InfraComponent => ({
  id: name, name, tech: name, kind: "database", provider, zone: "cloud", declared: true, facts: [], items: [], evidence: [], ...extra,
});
const cloud = (extra: Partial<ProjectCloud>, components: InfraComponent[] = []): ProjectCloud => ({
  targets: [], pipelines: [], images: [], environments: [], truncated: false,
  inventory: { units: [], components, links: [], truncated: false }, ...extra,
});

describe("cloud and deployment", () => {
  it("places every service with the company that runs it", () => {
    const parts = [
      comp("db", "self-hosted", { evidence: [ev("docker-compose.yml")] }),
      comp("stripe", "saas"),
      comp("nightly", "self-hosted", { kind: "cron", evidence: [ev("api/wrangler.toml")] }),
      comp("bucket", "aws"),
    ];
    const of = (c: ProjectCloud) => groupByPlace(c).map((g) => [g.id, ...g.targets.map((t) => t.id), ...g.components.map((x) => x.name)]);
    const worker = target("cfworkers", { provider: "cloudflare" });
    expect(of(cloud({ targets: [worker, target("npm", { kind: "registry" })] }, parts))).toEqual([
      ["cloudflare", "cfworkers", "nightly"], ["aws", "bucket"], ["saas", "stripe"], ["local", "db"],
    ]);
    const compose = target("compose", { provider: "self-hosted", kind: "containers" });
    expect(of(cloud({ targets: [compose] }, parts.slice(0, 1)))).toEqual([["self-hosted", "compose", "db"]]);
  });

  it("puts a job after all jobs it waits for, also in a circle", () => {
    const ids = (jobs: PipelineJob[]) => jobColumns(jobs).map((c) => c.map((j) => j.id));
    expect(ids([job("live", ["test", "staging"], []), job("test", [], []), job("staging", ["test"], [])])).toEqual([["test"], ["staging"], ["live"]]);
    expect(ids([job("a", ["b"], []), job("b", ["a"], [])]).flat().sort()).toEqual(["a", "b"]);
  });

  it("notes only what the files show", () => {
    const tested = pipeline("p", [job("test", [], ["test"]), job("ship", ["test"], ["deploy"], ["cfworkers"])]);
    expect(cloudNotes(cloud({ targets: [target("cfworkers")], pipelines: [tested] }))).toEqual([]);

    const ci = pipeline("ci", [job("test", [], ["test"])]);
    const untested = pipeline("p", [job("ship", [], ["deploy"], ["cfworkers"])]);
    const manual = route({ kind: "command", pipeline: null, label: "npm run ship", environment: "production" });
    const notes = cloudNotes(cloud({ targets: [target("cfworkers", { routes: [route({}), manual] }), target("vercel", { routes: [] })], pipelines: [ci, untested] }));
    expect(notes).toHaveLength(3);
    expect(notes.join()).toMatch(/deploys to vercel.*without running tests first \(ship\)\. Another.*npm run ship \(cfworkers\)/);
    expect(cloudNotes(cloud({ pipelines: [{ ...untested, triggers: ["after ci"] }] }))).toEqual([]);
    expect(cloudNotes(cloud({ pipelines: [ci] }))[0]).toContain("publishes or deploys was recognized in the pipeline ci");
  });

  it("connects a target with the jobs that deploy it and the other way round", () => {
    const c = cloud({ targets: [target("cfworkers")], pipelines: [pipeline("p", [job("test", [], ["test"]), job("ship", [], ["deploy"], ["cfworkers"])])] });
    expect([...related(c, "cfworkers")]).toEqual(["cfworkers", "p/ship"]);
    expect([...related(c, "p/ship")]).toEqual(["p/ship", "cfworkers"]);
    expect(related(c, null).size).toBe(0);
  });

  it("says so when a project has no cloud", () => {
    expect(renderToStaticMarkup(<CloudPage cloud={cloud({})} onCopy={() => {}} />)).toContain("No cloud or deployment found");
  });
});
