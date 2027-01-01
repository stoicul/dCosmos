import { describe, expect, it } from "vitest";
import type { DeployTarget, Deployment, InfraComponent, SystemInventory } from "../../bridge/types";
import { hostsByPath, placeNodes } from "./cloudPlaces";
import { FLOW_CARD_H, FLOW_CARD_W, framedFlowLayout } from "./flowLayout";
import { layoutSystemMap } from "./systemMap";
import { frameNodes } from "./systemScene";
import type { SysNode } from "./sysCanvasRenderer";

const ev = (repoPath: string, file: string) => ({ repoPath, file, line: 1, note: "" });
const target = (id: string, provider: string, configuredIn: string | null, pipeline: string | null, extra: Partial<DeployTarget> = {}): DeployTarget => ({
  id, name: id, kind: "hosting", provider, environments: [], facts: [], evidence: [],
  items: configuredIn ? [{ name: "x", evidence: ev(configuredIn, "docker-compose.prod.yml") }] : [],
  routes: pipeline
    ? [{ kind: "pipeline", pipeline, job: null, label: "", triggers: [], environment: null, evidence: ev("D:\\shop", "ci.yml") }]
    : [],
  ...extra,
});
const comp = (name: string, provider: string, kind: string, repo = "", file = "x.tf"): InfraComponent => ({
  id: name, name, tech: name, kind, provider, zone: "cloud", declared: true, facts: [], items: [], evidence: [ev(repo, file)],
});
const node = (id: string, extra: Partial<SysNode> = {}): SysNode => ({ id, label: id, subtitle: "", layer: 1, role: "service", color: "#fff", ...extra });
const inventory = (units: Array<[string, string]>, components: InfraComponent[] = []): SystemInventory => ({
  units: units.map(([repoPath, kind]) => ({ id: repoPath, name: repoPath, repoPath, scopePath: null, kind: kind as never, runtime: "", zone: "cloud" })),
  components, links: [], truncated: false,
});
const places = (nodes: SysNode[]) => Object.fromEntries(nodes.map((n) => [n.id, n.place!.id]));

describe("system grouped by cloud", () => {
  // One workflow deploys both parts of a repository, so both mention both targets.
  const deployments: Deployment[] = [
    { path: "D:\\shop\\intake", targets: [target("cfworkers", "cloudflare", "D:\\shop\\intake", "p"), target("ecs", "aws", null, "p")] },
    { path: "D:\\shop\\api", targets: [target("cfworkers", "cloudflare", null, "p"), target("ecs", "aws", null, "p"), target("ecr", "aws", null, "p", { kind: "registry" })] },
    { path: "D:\\ledger", targets: [target("compose", "self-hosted", "D:\\ledger", null, { kind: "containers" })] },
    { path: "D:\\tools", targets: [target("compose", "self-hosted", "D:\\tools", null, { kind: "containers", environments: ["development"] })] },
  ];

  it("gives every part of a shared pipeline its own target", () => {
    expect([...hostsByPath(deployments)].map(([p, t]) => [p, ...t.map((x) => x.id)])).toEqual([
      ["d:/shop/intake", "cfworkers"], ["d:/shop/api", "ecs"], ["d:/ledger", "compose"], ["d:/tools"],
    ]);
  });

  it("places projects by deployment, services by provider and the rest by what is known", () => {
    const db = comp("ledgerdb", "self-hosted", "database", "D:\\ledger", "docker-compose.prod.yml");
    const dev = comp("devdb", "self-hosted", "database", "D:\\shop", "docker-compose.yml");
    const nodes = [
      node("api", { repoPath: "D:/shop", scopePath: "api" }),
      node("phone", { repoPath: "D:\\ledger" }),
      node("lib", { repoPath: "D:\\lib" }),
      node("tools", { repoPath: "D:\\tools" }),
      ...[db, dev, comp("ci", "saas", "ci"), comp("jobs", "aws", "queue")].map((c) => node(c.id, { infra: c })),
      node("Users", { role: "client" }),
    ];
    const inv = inventory([["D:\\ledger", "mobile"], ["D:\\lib", "library"]], [db, dev]);
    const placed = placeNodes(nodes, deployments, inv);
    expect(places(placed)).toEqual({
      api: "aws", phone: "devices", lib: "shared", tools: "unknown", ledgerdb: "self-hosted", devdb: "local", ci: "github", jobs: "aws", Users: "devices",
    });
    expect(placed[0].subtitle).toMatch(/^ecs/);
    expect(placed[1].deployments).toEqual([]);
    expect(places(placeNodes(nodes.slice(0, 1), null, inv))).toEqual({ api: "looking" });
  });

  it("reads the place of a written diagram's card from its words, its frame or the detected system", () => {
    const nodes = [node("Edge", { subtitle: "Cloudflare Worker" }), node("Backend", { subgraphLabel: "VPS" }), node("Billing ledger"), node("Mystery")];
    const inv = inventory([], [comp("ledger", "aws", "database")]);
    expect(places(placeNodes(nodes, [], inv))).toEqual({ Edge: "cloudflare", Backend: "self-hosted", "Billing ledger": "aws", Mystery: "unknown" });
  });

  it("draws one frame for each place and an arrow for each connection", () => {
    const placed = placeNodes([node("a", { subtitle: "aws" }), node("b", { subtitle: "aws" }), node("c", { subtitle: "vercel" })], [], null);
    const edges = [{ id: "ab", from: "a", to: "b" }, { id: "ca", from: "c", to: "a", label: "HTTP" }];
    const framed = frameNodes({ nodes: placed, edges, groups: [] }, "clouds", ["", "", ""], "");
    const flow = framedFlowLayout(layoutSystemMap(placed.map((n) => ({ id: n.id, groupId: framed.groupOf.get(n.id) })), framed.groups, edges), edges);
    expect(flow.frames!.map((f) => f.label).sort()).toEqual(["AWS", "Vercel"]);
    expect([...flow.routes.keys()]).toEqual(["ab", "ca"]);
    for (const p of flow.pos.values()) expect(flow.frames!.some((f) => p.x > f.minX && p.x < f.maxX && p.y > f.minY && p.y < f.maxY)).toBe(true);
  });

  it("leads an arrow around the cards between its ends", () => {
    const map = { pos: new Map([["a", { x: 130, y: 114 }], ["b", { x: 130, y: 230 }], ["c", { x: 130, y: 346 }]]), frames: [], w: 300, h: 400 };
    const flow = framedFlowLayout(map, [{ id: "ac", from: "a", to: "c", label: "SQL" }, { id: "ab", from: "a", to: "b" }]);
    expect(flow.routes.get("ab")).toHaveLength(2);
    const lane = flow.routes.get("ac")!.slice(1, -1);
    expect(lane).toHaveLength(2);
    for (const p of lane) expect(Math.abs(p.x - 130)).toBeGreaterThan(FLOW_CARD_W / 2);
    expect(Math.abs(flow.labels.get("ac")!.y - 230) > FLOW_CARD_H / 2 || Math.abs(flow.labels.get("ac")!.x - 130) > FLOW_CARD_W / 2).toBe(true);
  });
});
