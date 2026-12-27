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
  if (role === "database" || text.includes("_db") || text.includes("database") || text.includes("postgres") || text.includes("mysql") || text.includes("sqlite") || text.includes("d1") || text.includes("prisma")) {
    return "database";
  }
  if (text.includes("kv") || text.includes("redis") || text.includes("cache")) {
    return "kv";
  }
  if (text.includes("queue") || text.includes("kafka") || text.includes("pubsub") || text.includes("rabbit") || text.includes("bus")) {
    return "queue";
  }
  if (text.includes("r2") || text.includes("s3") || text.includes("bucket") || text.includes("blob") || text.includes("storage")) {
    return "storage";
  }
  if (text.includes("email") || text.includes("mail") || text.includes("smtp") || text.includes("inbox")) {
    return "mail";
  }
  if (text.includes("auth") || text.includes("login") || text.includes("oauth") || text.includes("jwt") || text.includes("iam") || text.includes("guard")) {
    return "auth";
  }
  if (text.includes("stripe") || text.includes("billing") || text.includes("pay") || text.includes("invoice")) {
    return "billing";
  }
  if (text.includes("cron") || text.includes("schedul") || text.includes("timer")) {
    return "cron";
  }
  if (text.includes("db")) {
    return "database";
  }
  if (text.includes("worker") || text.includes("cloudflare") || text.includes("edge") || text.includes("lambda")) {
    return "worker";
  }
  if (text.includes("ai") || text.includes("llm") || text.includes("agent") || text.includes("mcp") || text.includes("gemini") || text.includes("claude")) {
    return "ai";
  }
  if (text.includes("tauri") || text.includes("desktop") || text.includes("electron") || text.includes("macos") || text.includes("windows")) {
    return "desktop";
  }
  if (text.includes("ios") || text.includes("android") || text.includes("mobile")) {
    return "mobile";
  }
  if (text.includes("web") || text.includes("frontend") || text.includes("admin") || text.includes("astro") || text.includes("next") || text.includes("react") || role === "client") {
    return "web";
  }
  if (text.includes("doc") || text.includes("markdown") || text.includes("mdx") || text.includes("wiki") || role === "docs") {
    return "docs";
  }
  if (text.includes("git") || text.includes("repo")) {
    return "git";
  }
  if (text.includes("cli") || text.includes("terminal") || text.includes("shell")) {
    return "cli";
  }
  if (text.includes("api") || text.includes("http") || text.includes("fetch") || text.includes("gateway") || text.includes("backend")) {
    return "api";
  }
  if (text.includes("cloud") || text.includes("aws") || text.includes("gcp") || text.includes("azure") || role === "cloud") {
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
