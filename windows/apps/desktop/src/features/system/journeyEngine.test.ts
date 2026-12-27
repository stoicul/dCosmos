import { describe, expect, it } from "vitest";
import {
  computeJourneyFindings,
  createJourneySession,
  getActiveFrame,
  getActiveStep,
  getJourneyTimeline,
  getPreviewBranchHighlight,
  jumpToTimelineIndex,
  pushLayerFrame,
  selectBranch,
  serializeJourneyToMarkdown,
  setPreviewBranch,
  stepBackward,
  stepForward,
} from "./journeyEngine";
import { solveBranchesToTargets } from "./journeyBuilder";

describe("journeyEngine (call-stack L0 <-> L1 <-> L2)", () => {
  const l0Nodes = [
    { id: "users", label: "Users", subtitle: "web", role: "client", zoneLabel: "Local" },
    { id: "backend", label: "backend", subtitle: "NestJS API", role: "service", zoneLabel: "Cloud", repoPath: "D:/dev/backend" },
    { id: "db", label: "Postgres", subtitle: "DB", role: "database", zoneLabel: "Cloud" },
  ];
  const l0Edges = [
    { id: "e_ub", from: "users", to: "backend", label: "POST /login", kind: "http" },
    { id: "e_bd", from: "backend", to: "db", label: "SQL", kind: "db" },
  ];

  const l2Nodes = [
    { id: "trig", label: "Entry", subtitle: "POST /login", role: "trigger" },
    { id: "chk", label: "Check Token", subtitle: "allowed === true", role: "decision" },
    { id: "ok", label: "Return 200", subtitle: "ok", role: "output" },
    { id: "err", label: "Return 401", subtitle: "unauth", role: "error" },
  ];
  const l2Edges = [
    { id: "l2_1", from: "trig", to: "chk" },
    { id: "l2_yes", from: "chk", to: "ok", label: "yes", kind: "branch_true" },
    { id: "l2_no", from: "chk", to: "err", label: "no", kind: "branch_false" },
  ];

  it("pushes L2 frame inside backend, pops back to L0, and continues to Postgres", () => {
    let s = createJourneySession(l0Nodes, l0Edges, "users", {
      title: "Login Flow",
      autoResolveMode: "manual-forks",
    })!;
    s = stepForward(s); // users -> backend
    expect(getActiveStep(s)?.nodeId).toBe("backend");

    s = pushLayerFrame(s, {
      depth: "L2",
      scopeLabel: "POST /login",
      nodes: l2Nodes,
      edges: l2Edges,
      startNodeId: "trig",
      handlerId: "auth::login",
    });
    expect(getActiveFrame(s)?.depth).toBe("L2");
    expect(getJourneyTimeline(s).total).toBe(6); // 3 L0 + 3 L2

    s = stepForward(s); // trig -> chk
    expect(getActiveStep(s)?.nodeId).toBe("chk");

    // Unchosen fork at chk pauses cleanly
    s = stepForward(s);
    expect(s.status).toBe("at_fork");
    expect(getActiveStep(s)?.nodeId).toBe("chk");

    // Choosing `yes` advances to Return 200
    s = selectBranch(s, "chk", "l2_yes");
    expect(getActiveStep(s)?.nodeId).toBe("ok");

    // Stepping past Return 200 pops cleanly back to L0 and continues into Postgres!
    s = stepForward(s);
    expect(getActiveFrame(s)?.depth).toBe("L0");
    expect(getActiveStep(s)?.nodeId).toBe("db");

    // Final step marks completed cleanly (no loop)
    s = stepForward(s);
    expect(s.status).toBe("completed");
  });

  it("rewinds smoothly across layer boundaries and jumps via timeline index", () => {
    let s = createJourneySession(l0Nodes, l0Edges, "users")!;
    s = stepForward(s); // backend
    s = pushLayerFrame(s, {
      depth: "L2",
      scopeLabel: "POST /login",
      nodes: l2Nodes,
      edges: l2Edges,
      startNodeId: "trig",
    });
    expect(getActiveFrame(s)?.depth).toBe("L2");

    // Backward from first L2 node pops cleanly back to L0
    s = stepBackward(s);
    expect(getActiveFrame(s)?.depth).toBe("L0");
    expect(getActiveStep(s)?.nodeId).toBe("backend");

    // Jump straight back to L2 node
    s = jumpToTimelineIndex(s, 0);
    expect(getActiveStep(s)?.nodeId).toBe("users");
  });

  it("auto-selects L2 decision branches when sampleInputs are provided", () => {
    let s = createJourneySession(l0Nodes, l0Edges, "users", {
      sampleInputs: { allowed: false },
    })!;
    s = pushLayerFrame(s, {
      depth: "L2",
      scopeLabel: "POST /login",
      nodes: l2Nodes,
      edges: l2Edges,
      startNodeId: "trig",
    });
    s = stepForward(s); // trig -> chk
    s = stepForward(s); // evaluates allowed === true -> false -> picks l2_no!
    expect(getActiveStep(s)?.nodeId).toBe("err");
  });

  it("resolves hover ghost branch previews and serializes valid markdown", () => {
    let s = createJourneySession(l2Nodes, l2Edges, "trig", {
      id: "login-flow",
      title: "Login Flow",
      depth: "L2",
      scopeLabel: "POST /login",
    })!;
    s = setPreviewBranch(s, "l2_no");
    expect(getPreviewBranchHighlight(s)).toEqual({
      edgeId: "l2_no",
      sourceId: "chk",
      targetId: "err",
      targetLabel: "Return 401",
    });

    const md = serializeJourneyToMarkdown(s, "Checks auth token before returning.");
    expect(md).toContain("id: login-flow");
    expect(md).toContain('title: "Login Flow"');
    expect(md).toContain("Checks auth token before returning.");
  });

  it("auto-resolves end-to-end without at_fork stalls in inputs-happy and error-paths modes", () => {
    const nodes = [
      { id: "trig", label: "POST /login", subtitle: "entry", role: "trigger", zoneLabel: "Cloud" },
      { id: "chk_email", label: "Missing email?", subtitle: "!dto.email", conditionExpr: "!dto.email", role: "decision" },
      { id: "err_400", label: "Throw 400", subtitle: "bad", role: "error" },
      { id: "db_op", label: "Query Users", subtitle: "DB", role: "io", bindings: ["USERS_DB"], diffState: "modified" as const, diffAdded: 4, diffRemoved: 1 },
      { id: "ok", label: "Return 200", subtitle: "ok", role: "output" },
    ];
    const edges = [
      { id: "e1", from: "trig", to: "chk_email" },
      { id: "e_yes", from: "chk_email", to: "err_400", label: "yes", kind: "error" },
      { id: "e_no", from: "chk_email", to: "db_op", label: "no", kind: "branch_false" },
      { id: "e_done", from: "db_op", to: "ok" },
    ];

    // Fuzzy suffix matching: `{ email: "a@b.com" }` matches `!dto.email` -> false -> happy path!
    let happy = createJourneySession(nodes, edges, "trig", {
      depth: "L2",
      sampleInputs: { email: "a@b.com" },
      autoResolveMode: "inputs-happy",
    })!;
    for (let i = 0; i < 6 && happy.status !== "completed"; i++) {
      happy = stepForward(happy);
      expect(happy.status).not.toBe("at_fork");
    }
    expect(happy.status).toBe("completed");
    expect(getActiveStep(happy)?.nodeId).toBe("ok");

    const findings = computeJourneyFindings(happy);
    expect(findings.modifiedStepCount).toBe(1);
    expect(findings.totalAddedLines).toBe(4);
    expect(findings.bindingsTouched).toContain("USERS_DB");
    expect(findings.downstreamBindingsAfterEdit).toContain("USERS_DB");

    // Error-paths mode automatically routes into Throw 400 without pausing!
    let errAudit = createJourneySession(nodes, edges, "trig", {
      depth: "L2",
      autoResolveMode: "error-paths",
    })!;
    for (let i = 0; i < 4 && errAudit.status !== "completed"; i++) {
      errAudit = stepForward(errAudit);
      expect(errAudit.status).not.toBe("at_fork");
    }
    expect(getActiveStep(errAudit)?.nodeId).toBe("err_400");

    // Target-seeking solver routes directly to `err_400` when that node is modified
    const solved = solveBranchesToTargets(nodes, edges, "trig", ["err_400"]);
    expect(solved["chk_email"]).toBe("e_yes");
  });

  it("plays strictly top-down L0 -> L1 -> L2 when frames are pre-stacked from L0", () => {
    let s = createJourneySession(l0Nodes, l0Edges, "users", {
      depth: "L0",
      scopeLabel: "System",
      autoResolveMode: "target-modified",
    })!;
    s = pushLayerFrame(s, {
      depth: "L2",
      scopeLabel: "POST /login",
      nodes: l2Nodes,
      edges: l2Edges,
      startNodeId: "trig",
    });
    // Jump back to L0 Users / Clients and play forward top-down
    s = jumpToTimelineIndex(s, 0);
    expect(getActiveFrame(s)?.depth).toBe("L0");
    expect(getActiveStep(s)?.nodeId).toBe("users");

    s = stepForward(s); // users -> descends into pre-loaded L2 trigger!
    expect(getActiveFrame(s)?.depth).toBe("L2");
    expect(getActiveStep(s)?.nodeId).toBe("trig");
  });
});
