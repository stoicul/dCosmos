import { describe, expect, it } from "vitest";
import type { InfraComponent, InfraUnit, SystemInventory } from "../../bridge/types";
import { bindingStyle, buildInventoryTopology, missingFromDiagram } from "./infraTopology";
import { classifyRole, parseMermaidTopology } from "./mermaidTopology";

const component = (over: Partial<InfraComponent>): InfraComponent => ({
  id: over.name ?? "c",
  name: "c",
  tech: "PostgreSQL",
  kind: "database",
  provider: "self-hosted",
  zone: "cloud",
  declared: true,
  facts: [],
  items: [],
  evidence: [],
  ...over,
});
const unit = (id: string, kind: InfraUnit["kind"]): InfraUnit => ({
  id,
  name: id,
  repoPath: `D:\\shop\\${id}`,
  scopePath: null,
  kind,
  runtime: "x",
  zone: "cloud",
});
const inventory: SystemInventory = {
  units: [unit("web", "web"), unit("backend", "api")],
  components: [
    component({ name: "PostgreSQL", facts: ["Version 16"], items: ["orders", "users"] }),
    component({ name: "emails", tech: "Amazon SQS", kind: "queue" }),
    component({ name: "Stripe", tech: "Stripe", kind: "payment", declared: false }),
  ],
  links: [{ id: "l", from: "backend", to: "emails", label: "publish", kind: "async" }],
  truncated: false,
};

describe("detected system", () => {
  it("gives stores, queues and external services their own look", () => {
    const { nodes, edges } = buildInventoryTopology(inventory);
    const look = Object.fromEntries(nodes.map((n) => [n.label, [n.role, n.tag, n.subtitle]]));
    expect(look.PostgreSQL).toEqual(["database", "DATABASE", "v16 · 2 tables"]);
    expect(look.emails).toEqual(["queue", "QUEUE", "Amazon SQS"]);
    expect(look.Stripe).toEqual(["cloud", "PAYMENTS", "used in code"]);
    expect(edges.map((e) => `${e.from}>${e.to}`)).toEqual(["users>web", "backend>emails"]);
  });

  it("maps wrangler bindings and leaves environment variables alone", () => {
    expect(bindingStyle("d1")?.role).toBe("database");
    expect(bindingStyle("queue")?.role).toBe("queue");
    expect(bindingStyle("env")).toBeNull();
  });

  it("lists what a written diagram leaves out", () => {
    const nodes = [
      { label: "Core DB", subtitle: "Postgres 16" },
      { label: "Job Queue", subtitle: "AWS SQS" },
    ];
    expect(missingFromDiagram(inventory, nodes).map((c) => c.name)).toEqual(["Stripe"]);
  });
});

describe("Mermaid shapes", () => {
  it("trusts the shape over words in the label", () => {
    expect(classifyRole("Client data", '[("Client data")]').role).toBe("database");
    expect(classifyRole("Orders SQS", '{"Orders SQS"}').role).toBe("queue");
    expect(classifyRole("Queue full?", '{"Queue full?"}').role).toBe("decision");
  });

  it("reads quoted labels with brackets and both label styles", () => {
    const { nodes, edges } = parseMermaidTopology(
      [
        "```mermaid",
        "flowchart LR",
        '  api["API (Nest)<br/>Node"] -->|"SQL"| db[("Orders (prod)<br/>PostgreSQL")]',
        '  api -. publish .-> q{{"Jobs<br/>AWS SQS"}}',
        "```",
      ].join("\n")
    );
    expect(nodes.map((n) => [n.label, n.role])).toEqual([
      ["API (Nest)", "service"],
      ["Orders (prod)", "database"],
      ["Jobs", "queue"],
    ]);
    expect(edges.map((e) => [e.label, e.kind])).toEqual([["SQL", "flow"], ["publish", "async"]]);
  });
});
