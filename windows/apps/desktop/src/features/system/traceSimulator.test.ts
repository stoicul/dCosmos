import { describe, expect, it } from "vitest";
import { simulateLogicTrace } from "./traceSimulator";

const SAMPLE_NODES = [
  { id: "entry", role: "trigger", label: "Entry: email", detail: "async email(message, env)" },
  {
    id: "kv",
    role: "io",
    label: "ALLOWLIST_KV.get()",
    detail: "const allowed = await env.ALLOWLIST_KV.get(message.from)",
    transformHint: "allowed = await env.ALLOWLIST_KV.get(message.from)",
  },
  {
    id: "guard",
    role: "decision",
    label: "Missing allowed?",
    detail: "!allowed",
    conditionExpr: "!allowed",
  },
  { id: "reject", role: "error", label: "Reject: Sender not allowed", detail: "guard reject" },
  {
    id: "parse",
    role: "step",
    label: "Call parseMime()",
    detail: "const parsed = await parseMime(message.raw)",
    transformHint: "parsed = await parseMime(message.raw)",
  },
  { id: "fwd", role: "io", label: "Forward -> inbox@example.com", detail: "Email forward" },
];

const SAMPLE_EDGES = [
  { id: "e1", from: "entry", to: "kv", kind: "io" },
  { id: "e2", from: "kv", to: "guard", kind: "flow" },
  { id: "e3", from: "guard", to: "reject", label: "yes", kind: "error" },
  { id: "e4", from: "guard", to: "parse", label: "no", kind: "branch_false" },
  { id: "e5", from: "parse", to: "fwd", label: "forward", kind: "io" },
];

describe("simulateLogicTrace", () => {
  it("takes reject branch when allowed is false", () => {
    const res = simulateLogicTrace(SAMPLE_NODES, SAMPLE_EDGES, "entry", { allowed: false });
    expect(res.order).toEqual(["entry", "kv", "guard", "reject"]);
    expect(res.stepStates.guard.branchTaken).toBe("yes");
    expect(res.stepStates.reject.outputSnapshot._status).toBe("error");
  });

  it("takes happy path and tracks downstream transforms when allowed is true", () => {
    const res = simulateLogicTrace(SAMPLE_NODES, SAMPLE_EDGES, "entry", { allowed: true });
    expect(res.order).toEqual(["entry", "kv", "guard", "parse", "fwd"]);
    expect(res.stepStates.guard.branchTaken).toBe("no");
    expect(res.stepStates.parse.outputSnapshot.parsed).toBe("[computed: await parseMime(message.raw)]");
  });
});
