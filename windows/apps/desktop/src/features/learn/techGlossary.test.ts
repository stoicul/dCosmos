import { describe, expect, it } from "vitest";
import { detectTechnologies, lookupBindingTech, lookupTech } from "./techGlossary";

describe("universal techGlossary", () => {
  it("explains diff jargon like sym and ~imports", () => {
    const detected = detectTechnologies({
      label: "dcosmos-core",
      subtitle: "rust · 14 sym",
      kind: "crateOrPackage",
      paths: ["windows/crates/dcosmos-core/src/lib.rs"],
      delta: "+2 sym, ~imports",
      limit: 6,
    });
    const ids = detected.map((d) => d.id);
    expect(ids).toContain("crate");
    expect(ids).toContain("sym");
    expect(ids).toContain("imports");
    expect(ids).toContain("rust");
  });

  it("detects cloud, database, and backend technologies across arbitrary stacks", () => {
    const cf = detectTechnologies({
      label: "Email Intake Worker",
      subtitle: "Cloudflare Worker + Hono + D1 + R2",
      icon: "mail",
      bindings: ["KV: SESSIONS", "D1: MAIN_DB", "R2: ATTACHMENTS"],
      limit: 8,
    }).map((d) => d.id);
    expect(cf).toContain("email");
    expect(cf).toContain("cloudflare-workers");
    expect(cf).toContain("hono");
    expect(cf).toContain("d1");
    expect(cf).toContain("kv");
    expect(cf).toContain("r2");

    const py = detectTechnologies({
      label: "Billing API",
      subtitle: "FastAPI · PostgreSQL · Stripe · Docker",
      paths: ["services/billing/main.py", "services/billing/Dockerfile"],
      limit: 8,
    }).map((d) => d.id);
    expect(py).toContain("python");
    expect(py).toContain("fastapi");
    expect(py).toContain("postgres");
    expect(py).toContain("stripe");
    expect(py).toContain("docker");
  });

  it("maps binding kinds and direct lookups cleanly", () => {
    expect(lookupBindingTech("kv", "CACHE")?.id).toBe("kv");
    expect(lookupBindingTech("d1", "APP_DB")?.id).toBe("d1");
    expect(lookupBindingTech("queue", "JOBS")?.id).toBe("queue");
    expect(lookupTech("swift")?.label).toBe("Swift");
    expect(lookupTech("nonexistent-xyz-token")).toBeNull();
  });

  it("distinguishes local executables/event channels from cloud queues", () => {
    const macCli = detectTechnologies({
      label: "macOS dCosmos executable (check, sync, MCP)",
      subtitle: "MCP over stdio",
      icon: "cli",
      role: "cli",
      zone: "local",
      limit: 6,
    }).map((d) => d.id);
    expect(macCli).toContain("cli");
    expect(macCli).toContain("mcp");
    expect(macCli).toContain("stdio");
    expect(macCli).not.toContain("queue");
    expect(macCli).not.toContain("cloudflare-workers");

    const localBus = detectTechnologies({
      label: "Local Event Bus",
      subtitle: "in-process watcher channel",
      icon: "queue",
      zone: "local",
      limit: 5,
    }).map((d) => d.id);
    expect(localBus).toContain("local-bus");
    expect(localBus).not.toContain("queue");

    const cloudQueue = detectTechnologies({
      label: "Email Queue",
      subtitle: "Cloudflare Queue producer",
      icon: "queue",
      zone: "edge",
      limit: 5,
    }).map((d) => d.id);
    expect(cloudQueue).toContain("queue");
  });
});
