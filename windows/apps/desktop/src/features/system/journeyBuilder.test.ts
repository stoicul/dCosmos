import { describe, expect, it } from "vitest";
import {
  buildRequestJourney,
  inferJourneyEntryNodes,
  pickPrimaryHandler,
} from "./journeyBuilder";

describe("journeyBuilder", () => {
  const nodes = [
    { id: "client", label: "Browser", subtitle: "web app", role: "client", zone: "local", zoneLabel: "Local / Clients" },
    { id: "edge", label: "API Worker", subtitle: "Hono", role: "service", zone: "edge", zoneLabel: "Edge" },
    { id: "err", label: "401 Error", subtitle: "reject", role: "error", zone: "edge", zoneLabel: "Edge" },
    { id: "db", label: "MAIN_DB", subtitle: "PostgreSQL", role: "database", zone: "cloud", zoneLabel: "Cloud" },
  ];
  const edges = [
    { id: "e1", from: "client", to: "edge", label: "POST /login", kind: "http" },
    { id: "e2", from: "edge", to: "err", label: "unauthorized", kind: "error" },
    { id: "e3", from: "edge", to: "db", label: "SELECT user", kind: "db" },
  ];

  it("ranks client/root entry nodes first", () => {
    const entries = inferJourneyEntryNodes(nodes, edges);
    expect(entries[0]?.id).toBe("client");
    expect(entries.some((n) => n.id === "db")).toBe(false);
  });

  it("builds a coherent downstream journey preferring non-error paths", () => {
    const journey = buildRequestJourney(nodes, edges, "client");
    expect(journey).not.toBeNull();
    expect(journey!.steps.map((s) => s.nodeId)).toEqual(["client", "edge", "db"]);
    expect(journey!.steps[1]?.viaEdgeLabel).toBe("POST /login");
    expect(journey!.steps[1]?.caption).toContain("API Worker");
    expect(journey!.steps[2]?.caption).toContain("Reads/writes data at MAIN_DB");
    expect(journey!.edgeIds.has("e1")).toBe(true);
    expect(journey!.edgeIds.has("e3")).toBe(true);
    expect(journey!.edgeIds.has("e2")).toBe(false);
  });

  it("handles cycles safely without infinite loops", () => {
    const cyclic = buildRequestJourney(
      [
        { id: "a", label: "A", subtitle: "", role: "service" },
        { id: "b", label: "B", subtitle: "", role: "service" },
      ],
      [
        { id: "ab", from: "a", to: "b" },
        { id: "ba", from: "b", to: "a" },
      ],
      "a"
    );
    expect(cyclic!.steps.map((s) => s.nodeId)).toEqual(["a", "b"]);
  });

  it("prioritizes HTTP/backend services over docs and picks HTTP handlers first", () => {
    const famNodes = [
      { id: "users", label: "Users", subtitle: "client", role: "client" },
      { id: "docs", label: "Docs & Mermaid IR", subtitle: "md", role: "docs" },
      { id: "backend", label: "backend", subtitle: "API", role: "service", repoPath: "D:/dev/familyOS/backend" },
    ];
    const famEdges = [
      { id: "e1", from: "users", to: "docs", label: "read docs" },
      { id: "e2", from: "users", to: "backend", label: "HTTP request", kind: "http" },
    ];
    const j = buildRequestJourney(famNodes, famEdges, "users");
    expect(j!.steps.map((s) => s.nodeId)).toEqual(["users", "backend"]);

    const picked = pickPrimaryHandler([
      { id: "helper", name: "formatDate", kind: "fn", summary: "helper" },
      { id: "route", name: "handleLogin", kind: "http", summary: "POST /api/login" },
    ]);
    expect(picked?.id).toBe("route");
  });

  it("exposes branchOptions and honors explicit branchChoices", () => {
    const jDefault = buildRequestJourney(nodes, edges, "client")!;
    expect(jDefault.steps[1]?.branchOptions.length).toBe(2);

    const jErr = buildRequestJourney(nodes, edges, "client", 14, { edge: "e2" })!;
    expect(jErr.steps.map((s) => s.nodeId)).toEqual(["client", "edge", "err"]);
  });
});
