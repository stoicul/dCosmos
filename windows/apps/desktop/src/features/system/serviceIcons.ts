export type ServiceIconKind =
  | "mail"
  | "worker"
  | "cloud"
  | "database"
  | "kv"
  | "storage"
  | "queue"
  | "cron"
  | "auth"
  | "api"
  | "web"
  | "desktop"
  | "mobile"
  | "ai"
  | "billing"
  | "docs"
  | "git"
  | "cli"
  | "service";

const VALID_ICONS = new Set<ServiceIconKind>([
  "mail",
  "worker",
  "cloud",
  "database",
  "kv",
  "storage",
  "queue",
  "cron",
  "auth",
  "api",
  "web",
  "desktop",
  "mobile",
  "ai",
  "billing",
  "docs",
  "git",
  "cli",
  "service",
]);

/** Parses `%% @dcosmos-icon id="node_id" icon="mail"` directives from a Mermaid block. */
export function parseIconDirectives(mermaidBlock: string): Map<string, ServiceIconKind> {
  const map = new Map<string, ServiceIconKind>();
  const re = /%%\s*@dcosmos-icon\s+id="([^"]+)"\s+icon="([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(mermaidBlock)) !== null) {
    const id = m[1].trim();
    const icon = m[2].trim().toLowerCase() as ServiceIconKind;
    if (id && VALID_ICONS.has(icon)) {
      map.set(id, icon);
    }
  }
  return map;
}

/** Deterministically infers a contextual icon from label, subtitle, and role (zero AI needed). */
export function inferServiceIcon(label: string, subtitle: string, role: string): ServiceIconKind {
  const text = `${label} ${subtitle}`.toLowerCase();
  if (
    role === "queue" ||
    /(?:^|[^a-z0-9])(?:sqs|sns|eventbridge|event\s+bridge|kinesis|service\s+bus|dlq|queue|queues|kafka|pubsub|pub\/sub|rabbitmq|nats|bullmq|broker)(?:$|[^a-z0-9])/.test(text) ||
    /\b(?:event|message)[\s_-]?bus\b/.test(text)
  ) {
    return "queue";
  }
  if (/(?:^|[^a-z0-9])(?:kv|redis|elasticache|memcached|cache|symbol-cache)(?:$|[^a-z0-9])/.test(text)) {
    return "kv";
  }
  if (/(?:^|[^a-z0-9])(?:r2|s3|gcs|bucket|blob|storage)(?:$|[^a-z0-9])/.test(text)) {
    return "storage";
  }
  if (
    role === "database" ||
    /_db(?:$|[^a-z0-9])/.test(text) ||
    /(?:^|[^a-z0-9])(?:database|postgres(?:ql)?|rds|aurora|mysql|sqlite|dynamodb|cosmosdb|cosmos\s+db|clickhouse|olap|snowflake|bigquery|opensearch|warehouse|d1|prisma)(?:$|[^a-z0-9])/.test(text)
  ) {
    return "database";
  }
  if (/(?:^|[^a-z0-9])(?:email|mail|smtp|inbox|ses|resend|sendgrid)(?:$|[^a-z0-9])/.test(text)) {
    return "mail";
  }
  if (/(?:^|[^a-z0-9])(?:auth|cognito|auth0|clerk|oauth|oidc|login|jwt|iam|guard)(?:$|[^a-z0-9])/.test(text)) {
    return "auth";
  }
  if (/(?:^|[^a-z0-9])(?:stripe|billing|payment|invoice)(?:$|[^a-z0-9])/.test(text)) {
    return "billing";
  }
  if (/(?:^|[^a-z0-9])(?:cron|scheduler|scheduled|timer)(?:$|[^a-z0-9])/.test(text)) {
    return "cron";
  }
  if (/(?:^|[^a-z0-9])db(?:$|[^a-z0-9])/.test(text)) {
    return "database";
  }
  if (/\b(?:lambda|ecs|fargate|azure\s+functions?|cloud\s+run|serverless|worker|workers|cloudflare|wrangler|deno deploy)\b/.test(text)) {
    return "worker";
  }
  if (/\b(?:executable|cli|terminal|shell|stdio)\b/.test(text)) {
    return "cli";
  }
  if (/\b(?:llm|codex|gemini|claude|openai|anthropic|agent)\b/.test(text) || /\bai\b/.test(text)) {
    return "ai";
  }
  if (/\b(?:tauri|desktop|electron|macos|windows|swiftui|appkit)\b/.test(text)) {
    return "desktop";
  }
  if (/\b(?:ios|android|mobile|flutter)\b/.test(text)) {
    return "mobile";
  }
  if (/\b(?:api\s+gateway|alb|graphql|api|http|rest|fetch|gateway|backend)\b/.test(text)) {
    return "api";
  }
  if (/\b(?:web|portal|frontend|admin|cloudfront|astro|next\.?js|react|vue|svelte)\b/.test(text) || role === "client") {
    return "web";
  }
  if (/\b(?:docs?|markdown|mdx|wiki|mermaid)\b/.test(text) || role === "docs") {
    return "docs";
  }
  if (/\b(?:pulumi|terraform|cdk|github\s+actions?|ci\/cd)\b/.test(text)) {
    return "cloud";
  }
  if (/\b(?:git|worktrees?|repo(?:sitory)?)\b/.test(text)) {
    return "git";
  }
  if (/\b(?:cloud|aws|gcp|azure)\b/.test(text) || role === "cloud") {
    return "cloud";
  }
  return "service";
}

/** Draws a crisp vector service icon centered at (cx, cy) inside a Canvas2D context. */
export function drawServiceIcon(
  ctx: CanvasRenderingContext2D,
  icon: ServiceIconKind,
  cx: number,
  cy: number,
  size: number,
  color: string
) {
  const r = size * 0.5;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, size * 0.13);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  switch (icon) {
    case "mail": {
      // Envelope
      ctx.strokeRect(cx - r, cy - r * 0.7, size, size * 0.7);
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r * 0.7);
      ctx.lineTo(cx, cy + r * 0.08);
      ctx.lineTo(cx + r, cy - r * 0.7);
      ctx.stroke();
      break;
    }
    case "worker":
    case "kv": {
      // Lightning bolt
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.15, cy - r);
      ctx.lineTo(cx - r * 0.55, cy + r * 0.1);
      ctx.lineTo(cx + r * 0.05, cy + r * 0.1);
      ctx.lineTo(cx - r * 0.15, cy + r);
      ctx.lineTo(cx + r * 0.55, cy - r * 0.1);
      ctx.lineTo(cx - r * 0.05, cy - r * 0.1);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case "database": {
      // Mini cylinder
      ctx.beginPath();
      ctx.ellipse(cx, cy - r * 0.55, r * 0.8, r * 0.3, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.8, cy - r * 0.55);
      ctx.lineTo(cx - r * 0.8, cy + r * 0.55);
      ctx.ellipse(cx, cy + r * 0.55, r * 0.8, r * 0.3, 0, Math.PI, 0, true);
      ctx.lineTo(cx + r * 0.8, cy - r * 0.55);
      ctx.stroke();
      break;
    }
    case "auth": {
      // Shield
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.95);
      ctx.lineTo(cx + r * 0.8, cy - r * 0.55);
      ctx.lineTo(cx + r * 0.7, cy + r * 0.25);
      ctx.lineTo(cx, cy + r * 0.95);
      ctx.lineTo(cx - r * 0.7, cy + r * 0.25);
      ctx.lineTo(cx - r * 0.8, cy - r * 0.55);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case "queue": {
      // Stacked arrows / lanes
      for (const dy of [-r * 0.5, 0, r * 0.5]) {
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.8, cy + dy);
        ctx.lineTo(cx + r * 0.75, cy + dy);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.4, cy - r * 0.3);
      ctx.lineTo(cx + r * 0.8, cy);
      ctx.lineTo(cx + r * 0.4, cy + r * 0.3);
      ctx.stroke();
      break;
    }
    case "cron": {
      // Clock
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.45);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + r * 0.4, cy + r * 0.2);
      ctx.stroke();
      break;
    }
    case "web": {
      // Globe
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 0.4, r * 0.85, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.85, cy);
      ctx.lineTo(cx + r * 0.85, cy);
      ctx.stroke();
      break;
    }
    case "ai": {
      // 4-point sparkle
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.quadraticCurveTo(cx, cy, cx + r, cy);
      ctx.quadraticCurveTo(cx, cy, cx, cy + r);
      ctx.quadraticCurveTo(cx, cy, cx - r, cy);
      ctx.quadraticCurveTo(cx, cy, cx, cy - r);
      ctx.stroke();
      break;
    }
    case "docs": {
      // Page
      ctx.strokeRect(cx - r * 0.7, cy - r * 0.9, size * 0.7, size * 0.9);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.35, cy - r * 0.25);
      ctx.lineTo(cx + r * 0.35, cy - r * 0.25);
      ctx.moveTo(cx - r * 0.35, cy + r * 0.2);
      ctx.lineTo(cx + r * 0.35, cy + r * 0.2);
      ctx.stroke();
      break;
    }
    case "desktop": {
      // Monitor
      ctx.strokeRect(cx - r * 0.85, cy - r * 0.75, size * 0.85, size * 0.58);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.35, cy + r * 0.75);
      ctx.lineTo(cx + r * 0.35, cy + r * 0.75);
      ctx.moveTo(cx, cy + r * 0.4);
      ctx.lineTo(cx, cy + r * 0.75);
      ctx.stroke();
      break;
    }
    case "cloud": {
      // Cloud arc
      ctx.beginPath();
      ctx.arc(cx - r * 0.3, cy + r * 0.1, r * 0.45, Math.PI * 0.5, Math.PI * 1.5);
      ctx.arc(cx + r * 0.05, cy - r * 0.25, r * 0.5, Math.PI, Math.PI * 2);
      ctx.arc(cx + r * 0.45, cy + r * 0.15, r * 0.38, Math.PI * 1.5, Math.PI * 0.5);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case "storage": {
      // Bucket
      ctx.beginPath();
      ctx.ellipse(cx, cy - r * 0.6, r * 0.85, r * 0.28, 0, 0, Math.PI * 2);
      ctx.moveTo(cx - r * 0.85, cy - r * 0.6);
      ctx.lineTo(cx - r * 0.55, cy + r * 0.85);
      ctx.lineTo(cx + r * 0.55, cy + r * 0.85);
      ctx.lineTo(cx + r * 0.85, cy - r * 0.6);
      ctx.stroke();
      break;
    }
    case "mobile": {
      // Phone
      ctx.strokeRect(cx - r * 0.5, cy - r * 0.9, r, r * 1.8);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.12, cy + r * 0.6);
      ctx.lineTo(cx + r * 0.12, cy + r * 0.6);
      ctx.stroke();
      break;
    }
    case "api": {
      // { }
      ctx.beginPath();
      for (const side of [-1, 1]) {
        ctx.moveTo(cx + side * r * 0.35, cy - r * 0.8);
        ctx.quadraticCurveTo(cx + side * r * 0.65, cy - r * 0.8, cx + side * r * 0.6, cy - r * 0.3);
        ctx.lineTo(cx + side * r * 0.9, cy);
        ctx.lineTo(cx + side * r * 0.6, cy + r * 0.3);
        ctx.quadraticCurveTo(cx + side * r * 0.65, cy + r * 0.8, cx + side * r * 0.35, cy + r * 0.8);
      }
      ctx.stroke();
      break;
    }
    case "billing": {
      // Card
      ctx.strokeRect(cx - r * 0.9, cy - r * 0.6, r * 1.8, r * 1.2);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.9, cy - r * 0.15);
      ctx.lineTo(cx + r * 0.9, cy - r * 0.15);
      ctx.stroke();
      break;
    }
    case "git": {
      // Branch
      ctx.beginPath();
      ctx.arc(cx - r * 0.45, cy - r * 0.65, r * 0.22, 0, Math.PI * 2);
      ctx.moveTo(cx - r * 0.23, cy + r * 0.65);
      ctx.arc(cx - r * 0.45, cy + r * 0.65, r * 0.22, 0, Math.PI * 2);
      ctx.moveTo(cx + r * 0.77, cy - r * 0.35);
      ctx.arc(cx + r * 0.55, cy - r * 0.35, r * 0.22, 0, Math.PI * 2);
      ctx.moveTo(cx - r * 0.45, cy - r * 0.43);
      ctx.lineTo(cx - r * 0.45, cy + r * 0.43);
      ctx.moveTo(cx + r * 0.55, cy - r * 0.13);
      ctx.quadraticCurveTo(cx + r * 0.5, cy + r * 0.2, cx - r * 0.45, cy + r * 0.25);
      ctx.stroke();
      break;
    }
    case "cli": {
      // >_
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.75, cy - r * 0.45);
      ctx.lineTo(cx - r * 0.15, cy);
      ctx.lineTo(cx - r * 0.75, cy + r * 0.45);
      ctx.moveTo(cx + r * 0.05, cy + r * 0.45);
      ctx.lineTo(cx + r * 0.75, cy + r * 0.45);
      ctx.stroke();
      break;
    }
    default: {
      // Cube / service node
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.85);
      ctx.lineTo(cx + r * 0.8, cy - r * 0.4);
      ctx.lineTo(cx + r * 0.8, cy + r * 0.45);
      ctx.lineTo(cx, cy + r * 0.85);
      ctx.lineTo(cx - r * 0.8, cy + r * 0.45);
      ctx.lineTo(cx - r * 0.8, cy - r * 0.4);
      ctx.closePath();
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}
