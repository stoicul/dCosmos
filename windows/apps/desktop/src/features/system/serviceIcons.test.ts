import { describe, expect, it } from "vitest";
import { inferServiceIcon, parseIconDirectives } from "./serviceIcons";

describe("serviceIcons", () => {
  it("deterministically infers contextual service icons without AI", () => {
    expect(inferServiceIcon("cloudflare-email-worker", "service", "service")).toBe("mail");
    expect(inferServiceIcon("ALLOWLIST_KV", "wrangler.toml · kv_namespaces", "io")).toBe("kv");
    expect(inferServiceIcon("MAIL_DB", "postgres", "database")).toBe("database");
    expect(inferServiceIcon("auth-gateway", "oauth2", "service")).toBe("auth");
    expect(inferServiceIcon("dcosmos-desktop", "tauri", "service")).toBe("desktop");
    expect(inferServiceIcon("macOS dCosmos executable (check, sync, MCP)", "stdio", "cli")).toBe("cli");
    expect(inferServiceIcon("Job Queue", "AWS SQS", "queue")).toBe("queue");
    expect(inferServiceIcon("OLAP Store", "ClickHouse", "database")).toBe("database");
    expect(inferServiceIcon("Session Cache", "ElastiCache Redis", "database")).toBe("kv");
    expect(inferServiceIcon("Artifact Bucket", "AWS S3", "database")).toBe("storage");
    expect(inferServiceIcon("Core API", "Bun · AWS ECS Fargate", "service")).toBe("worker");
    expect(inferServiceIcon("Cloud IaC", "Pulumi AWS", "cli")).toBe("cloud");
    expect(inferServiceIcon("business-rules", "service", "service")).toBe("service");
  });

  it("parses %% @dcosmos-icon directives from AI-generated Mermaid blocks", () => {
    const mermaid = `
flowchart LR
  %% @dcosmos-icon id="email_worker" icon="mail"
  %% @dcosmos-icon id="mail_db" icon="database"
  %% @dcosmos-icon id="bad" icon="nonexistent"
  email_worker --> mail_db
`;
    const map = parseIconDirectives(mermaid);
    expect(map.get("email_worker")).toBe("mail");
    expect(map.get("mail_db")).toBe("database");
    expect(map.has("bad")).toBe(false);
  });
});
