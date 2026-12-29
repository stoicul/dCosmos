import { describe, expect, it } from "vitest";
import { computeSystemSlice, inferExecutionZone, parseZoneDirectives } from "./systemTopology";

describe("systemTopology", () => {
  it("parses %% @dcosmos-zone directives accurately", () => {
    const mermaid = `
flowchart LR
  %% @dcosmos-zone id="z_edge" kind="edge" label="Cloudflare Edge"
  %% @dcosmos-zone id="z_local" kind="local" label="Local Dev Machine"
  subgraph z_edge ["Cloudflare Edge"]
    w["email-worker"]
  end
`;
    const zones = parseZoneDirectives(mermaid);
    expect(zones.get("z_edge")).toEqual({ kind: "edge", label: "Cloudflare Edge" });
    expect(zones.get("z_local")).toEqual({ kind: "local", label: "Local Dev Machine" });
  });

  it("deterministically infers cloud, edge, local, ci, and external zones", () => {
    expect(inferExecutionZone("cloudflare-email-worker", "wrangler")).toBe("edge");
    expect(inferExecutionZone("dCosmos Desktop", "tauri")).toBe("local");
    expect(inferExecutionZone("GitHub Actions", "workflow")).toBe("ci");
    expect(inferExecutionZone("Cloud IaC", "Pulumi AWS")).toBe("ci");
    expect(inferExecutionZone("Stripe Billing API", "saas")).toBe("external");
    expect(inferExecutionZone("familyOS Backend", "postgres")).toBe("cloud");
    expect(inferExecutionZone("Analytics Warehouse", "ClickHouse OLAP")).toBe("cloud");
    expect(inferExecutionZone("Domain Events", "EventBridge")).toBe("cloud");
    expect(inferExecutionZone("macOS dCosmos executable (check, sync, MCP)", "stdio")).toBe("local");
    expect(inferExecutionZone("decision-engine", "in-process")).toBe("local");
  });

  it("slices multi-hop upstream and downstream chains", () => {
    const edges = [
      { id: "e1", from: "edge_w", to: "queue" },
      { id: "e2", from: "queue", to: "api" },
      { id: "e3", from: "api", to: "db" },
      { id: "e4", from: "unrelated_a", to: "unrelated_b" },
    ];
    const oneHop = computeSystemSlice(["queue"], edges, 1);
    expect(Array.from(oneHop.nodeIds).sort()).toEqual(["api", "edge_w", "queue"]);
    expect(oneHop.nodeIds.has("db")).toBe(false);

    const full = computeSystemSlice(["queue"], edges, "full");
    expect(Array.from(full.nodeIds).sort()).toEqual(["api", "db", "edge_w", "queue"]);
    expect(full.nodeIds.has("unrelated_a")).toBe(false);
  });
});
