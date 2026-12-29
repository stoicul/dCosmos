import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BookOpen,
  Box,
  Boxes,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  FolderOpen,
  GitBranch,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Route,
  Save,
  SkipBack,
  SkipForward,
  Sparkles,
  Zap,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { LoadingBar, LoaderPill, SkeletonLines } from "../../components/Preloader";
import { TechBadge, TechBadgeRow } from "../../components/TechBadge";
import { detectTechnologies, lookupBindingTech } from "../learn/techGlossary";
import type {
  ElementInternals,
  ExecutionZone,
  ExplainMode,
  ImpactedArtifactReport,
  LocalAiCli,
  LogicFlowEdge,
  LogicFlowGraph,
  LogicFlowNode,
  LogicNodeRole,
  ScreenMemoryNote,
  WorkingTreeImpactReport,
} from "../../bridge/types";
import { AmbientEffectOverlay } from "../../components/AmbientEffectOverlay";
import { BrandLogo } from "../../components/BrandLogo";
import { CanvasContextMenu, type ContextMenuItem } from "../../components/CanvasContextMenu";
import { buildThemeCssVars, resolveEffectiveAppearance, resolveTheme } from "../settings/themes";
import { DocReaderView } from "../docs-studio/DocReaderView";
import {
  getActiveWorkspaceProjects,
  resolveDocsRepoConfig,
  useAppStore,
} from "../../stores/appStore";
import {
  dampValue,
  drawArrowHead,
  drawBezierComet,
  drawBlueprintGrid,
  drawGlassCard,
  drawPillLabel,
  drawPortPin,
  hexAlpha,
  zoomCameraAtPoint,
} from "../canvas/graphGraphics";
import {
  drawServiceIcon,
  inferServiceIcon,
  parseIconDirectives,
  type ServiceIconKind,
} from "./serviceIcons";
import {
  computeSystemSlice,
  inferExecutionZone,
  normalizeZoneKind,
  parseZoneDirectives,
  ZONE_STYLE,
} from "./systemTopology";
import { parseParamValue, simulateLogicTrace } from "./traceSimulator";
import {
  buildRequestJourney,
  inferJourneyEntryNodes,
  pickPrimaryHandler,
  type DeepJourneyRecord,
} from "./journeyBuilder";

type SysRole =
  | "client"
  | "service"
  | "cli"
  | "database"
  | "queue"
  | "cloud"
  | "docs"
  | "trigger"
  | "decision"
  | "step"
  | "io"
  | "error"
  | "output";

interface SysNode {
  id: string;
  label: string;
  subtitle: string;
  layer: 0 | 1 | 2;
  role: SysRole;
  zone?: ExecutionZone;
  zoneLabel?: string;
  subgraphId?: string;
  subgraphLabel?: string;
  boundPath?: string;
  icon?: ServiceIconKind;
  color: string;
  repoPath?: string;
  scopePath?: string | null;
  filePath?: string | null;
  lineStart?: number | null;
  lineEnd?: number | null;
  codeSnippet?: string | null;
  bindings?: string[];
  drillTarget?: string | null;
  conditionExpr?: string | null;
  transformHint?: string | null;
}

interface SysEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind?: string;
}

const ROLE_META: Record<SysRole, { label: string; color: string; bg: string }> = {
  client: { label: "CLIENT", color: "#facc15", bg: "#1f1d10" },
  service: { label: "SERVICE", color: "#818cf8", bg: "#131b32" },
  cli: { label: "CLI / TOOL", color: "#22d3ee", bg: "#0d2228" },
  database: { label: "DATA", color: "#34d399", bg: "#0d241f" },
  queue: { label: "QUEUE", color: "#fb923c", bg: "#27180d" },
  cloud: { label: "CLOUD", color: "#38bdf8", bg: "#0c2033" },
  docs: { label: "DOCS", color: "#c084fc", bg: "#1e1633" },
  trigger: { label: "TRIGGER", color: "#facc15", bg: "#241f0d" },
  decision: { label: "DECISION", color: "#c084fc", bg: "#231438" },
  step: { label: "LOGIC", color: "#818cf8", bg: "#131b32" },
  io: { label: "I/O", color: "#34d399", bg: "#0d241f" },
  error: { label: "ERROR", color: "#fb7185", bg: "#2b111a" },
  output: { label: "OUTPUT", color: "#38bdf8", bg: "#0c2233" },
};

function displayRoleLabel(node: Pick<SysNode, "role" | "zone" | "icon">): string {
  if (node.role === "queue") {
    return node.zone === "local" ? "LOCAL BUS" : "QUEUE";
  }
  if (node.role === "database") {
    if (node.icon === "kv") return "CACHE";
    if (node.icon === "storage") return "STORAGE";
    return "DATA";
  }
  if (node.role === "service") {
    if (node.icon === "worker") return "COMPUTE";
    if (node.icon === "api") return "API";
    if (node.icon === "auth") return "AUTH";
    if (node.icon === "mail") return "MAIL";
    if (node.icon === "ai") return "AI";
    if (node.icon === "cron") return "CRON";
  }
  if (node.role === "cli") return "CI / IAC";
  return ROLE_META[node.role].label;
}

function splitRichLabel(raw: string): { title: string; subtitle: string | null } {
  const normalized = raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"');
  const parts = normalized
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { title: raw.trim(), subtitle: null };
  const cleanedTitle = parts[0].replace(/^[^\p{L}\p{N}_(/]+/u, "").trim() || parts[0];
  return {
    title: cleanedTitle,
    subtitle: parts.length > 1 ? parts.slice(1).join(" · ") : null,
  };
}

function roleColorForNode(role: SysRole, icon: ServiceIconKind): string {
  if (role === "client" || role === "trigger") return "#facc15";
  if (role === "queue") return "#fb923c";
  if (role === "database") {
    if (icon === "kv") return "#22d3ee";
    if (icon === "storage") return "#2dd4bf";
    return "#34d399";
  }
  if (role === "service" || role === "step") {
    if (icon === "api" || icon === "worker") return "#38bdf8";
    if (icon === "auth") return "#f472b6";
    if (icon === "ai") return "#a78bfa";
    if (icon === "mail") return "#fb923c";
    return "#818cf8";
  }
  return ROLE_META[role].color;
}

function classifyRole(label: string, shape: string): { role: SysRole; layer: 0 | 1 | 2 } {
  const low = label.toLowerCase();
  // Check hexagon queue syntax `{{...}}` BEFORE single-brace diamond `{...}`!
  if (shape.startsWith("{{") || shape === "hexagon") {
    return { role: "queue", layer: 2 };
  }
  if (shape.startsWith("{") || shape === "diamond") {
    return { role: "decision", layer: 0 };
  }
  if (
    /\b(?:users?|developers?|clients?|browsers?|portals?|frontends?|admin\s+ui|cloudfront|cdn|triggers?|incoming)\b/.test(low) ||
    /\bedge(?:\s+entry|\s+client)?\b/.test(low) ||
    shape.startsWith("([") ||
    shape === "stadium"
  ) {
    return { role: "client", layer: 0 };
  }
  if (/\b(?:errors?|reject|fail(?:ure)?|catch)\b/.test(low)) {
    return { role: "error", layer: 2 };
  }
  if (
    /\b(?:queue|queues|sqs|sns|eventbridge|event\s+bridge|kinesis|step\s+functions?|service\s+bus|kafka|rabbitmq|pubsub|pub\/sub|nats|bullmq|dlq|topic|stream|broker)\b/.test(
      low
    ) ||
    /\b(?:event|message)[\s_-]?bus\b/.test(low)
  ) {
    return { role: "queue", layer: 2 };
  }
  if (
    /\b(?:db|database|postgres(?:ql)?|rds|aurora|mysql|sqlite|redis|elasticache|memcached|mongo(?:db)?|dynamodb|cosmosdb|cosmos\s+db|clickhouse|olap|snowflake|bigquery|redshift|athena|opensearch|elasticsearch|warehouse|cache|symbol-cache|kv|d1|r2|s3|gcs|blob|bucket|storage|jsonl|log)\b/.test(
      low
    ) ||
    shape.startsWith("[(") ||
    shape === "cylinder"
  ) {
    return { role: "database", layer: 2 };
  }
  if (/\b(?:cli|executable|terminal|pulumi|terraform|cdk|github\s+actions?|ci\/cd|pipeline|codex|claude code|gemini cli|mcp)\b/.test(low)) {
    return { role: "cli", layer: 1 };
  }
  if (/\b(?:docs?|markdown|mdx|mermaid|wiki|toml|config)\b/.test(low)) {
    return { role: "docs", layer: 2 };
  }
  if (
    /\b(?:stripe|resend|sendgrid|openai|anthropic|twilio|datadog|sentry|external|saas|3rd[\s-]?party)\b/.test(low) ||
    (/\bapi\b/.test(low) && /\b(?:3rd|ext|external)\b/.test(low))
  ) {
    return { role: "cloud", layer: 2 };
  }
  return { role: "service", layer: 1 };
}

function logicRoleToSysRole(role: LogicNodeRole): SysRole {
  switch (role) {
    case "trigger":
      return "trigger";
    case "decision":
      return "decision";
    case "step":
      return "step";
    case "io":
      return "io";
    case "error":
      return "error";
    case "output":
      return "output";
  }
}

function clampLayer(layer: number): 0 | 1 | 2 {
  if (layer <= 0) return 0;
  if (layer === 1) return 1;
  return 2;
}

function mapLogicNodes(nodes: LogicFlowNode[]): SysNode[] {
  return nodes.map((n) => {
    const role = logicRoleToSysRole(n.role);
    const meta = ROLE_META[role];
    return {
      id: n.id,
      label: n.label,
      subtitle: n.detail,
      layer: clampLayer(n.layer),
      role,
      icon: inferServiceIcon(n.label, n.detail, role),
      color: meta.color,
      filePath: n.filePath,
      lineStart: n.lineStart,
      lineEnd: n.lineEnd,
      codeSnippet: n.codeSnippet,
      bindings: n.bindings,
      drillTarget: n.drillTarget,
      conditionExpr: n.conditionExpr,
      transformHint: n.transformHint,
    };
  });
}

function mapLogicEdges(edges: LogicFlowEdge[]): SysEdge[] {
  return edges.map((e) => ({
    id: e.id,
    from: e.from,
    to: e.to,
    label: e.label ?? undefined,
    kind: e.kind,
  }));
}

function edgeColorForKind(kind: string | undefined, active: boolean): string {
  if (kind === "error") return active ? "#fb7185" : "rgba(251, 113, 133, 0.52)";
  if (kind === "branch_true") return active ? "#34d399" : "rgba(52, 211, 153, 0.55)";
  if (kind === "branch_false") return active ? "#fbbf24" : "rgba(251, 191, 36, 0.5)";
  if (kind === "io") return active ? "#38bdf8" : "rgba(56, 189, 248, 0.55)";
  return active ? "#a5b4fc" : "rgba(129, 140, 248, 0.46)";
}

function drawRoleNode(
  ctx: CanvasRenderingContext2D,
  node: SysNode,
  cx: number,
  cy: number,
  w: number,
  h: number,
  scale: number,
  selected: boolean,
  activeInTrace: boolean,
  dimmed: boolean,
  hovered = false,
  pulseAmt = 0,
  isLight = false
) {
  const meta = ROLE_META[node.role];
  const stroke = activeInTrace ? "#fde047" : selected ? "#fde047" : node.color || meta.color;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const r = Math.min(h / 2, 10 * scale);
  const clampedScale = Math.min(1.4, Math.max(0.6, scale));

  const traceNodeShape = () => {
    if (node.role === "client" || node.role === "trigger" || node.role === "output") {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, h / 2);
    } else if (node.role === "decision") {
      const dx = w * 0.54;
      const dy = h * 0.62;
      ctx.beginPath();
      ctx.moveTo(cx, cy - dy);
      ctx.lineTo(cx + dx, cy);
      ctx.lineTo(cx, cy + dy);
      ctx.lineTo(cx - dx, cy);
      ctx.closePath();
    } else if (node.role === "queue" || node.role === "error") {
      const cut = Math.min(16 * scale, w * 0.16);
      ctx.beginPath();
      ctx.moveTo(x + cut, y);
      ctx.lineTo(x + w - cut, y);
      ctx.lineTo(x + w, cy);
      ctx.lineTo(x + w - cut, y + h);
      ctx.lineTo(x + cut, y + h);
      ctx.lineTo(x, cy);
      ctx.closePath();
    } else if (node.role === "docs") {
      const fold = Math.min(12 * scale, w * 0.12);
      ctx.beginPath();
      ctx.moveTo(x + 4 * scale, y);
      ctx.lineTo(x + w - fold, y);
      ctx.lineTo(x + w, y + fold);
      ctx.lineTo(x + w, y + h - 4 * scale);
      ctx.quadraticCurveTo(x + w, y + h, x + w - 4 * scale, y + h);
      ctx.lineTo(x + 4 * scale, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - 4 * scale);
      ctx.lineTo(x, y + 4 * scale);
      ctx.quadraticCurveTo(x, y, x + 4 * scale, y);
      ctx.closePath();
    } else if (node.role === "cloud") {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, h * 0.42);
    } else {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    }
  };

  ctx.save();
  if (dimmed) {
    ctx.globalAlpha = 0.24;
  }

  if (node.role === "database" || node.role === "io") {
    const cap = Math.max(4, h * 0.17);
    const traceCylinder = () => {
      ctx.beginPath();
      ctx.ellipse(cx, y + cap, w / 2, cap, 0, Math.PI, Math.PI * 2);
      ctx.lineTo(x + w, y + h - cap);
      ctx.ellipse(cx, y + h - cap, w / 2, cap, 0, 0, Math.PI);
      ctx.closePath();
    };
    drawGlassCard(ctx, {
      x,
      y,
      w,
      h,
      radius: r,
      headerHeight: 0,
      tint: stroke,
      isLight,
      selected,
      hovered,
      activePulse: activeInTrace ? 1 : pulseAmt,
      dimmed: false,
      customPath: traceCylinder,
    });
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, y + cap, w / 2, cap, 0, 0, Math.PI * 2);
    ctx.fillStyle = hexAlpha(stroke, isLight ? 0.2 : 0.26);
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = (activeInTrace || selected ? 2 : 1.4) * clampedScale;
    ctx.stroke();
    ctx.restore();
  } else {
    const useCustom = node.role !== "service" && node.role !== "step";
    if (node.role === "cloud") {
      ctx.setLineDash([5 * scale, 3 * scale]);
    }
    drawGlassCard(ctx, {
      x,
      y,
      w,
      h,
      radius: r,
      headerHeight: useCustom ? 0 : Math.max(14, 18 * scale),
      tint: stroke,
      isLight,
      selected,
      hovered,
      activePulse: activeInTrace ? 1 : pulseAmt,
      dimmed: false,
      customPath: useCustom ? traceNodeShape : undefined,
    });
    ctx.setLineDash([]);

    if (node.role === "docs") {
      const fold = Math.min(12 * scale, w * 0.12);
      ctx.beginPath();
      ctx.moveTo(x + w - fold, y);
      ctx.lineTo(x + w - fold, y + fold);
      ctx.lineTo(x + w, y + fold);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.2 * clampedScale;
      ctx.stroke();
    }
  }

  if (scale >= 0.52) {
    ctx.font = `700 ${Math.max(6.5, 7.5 * scale).toFixed(1)}px 'JetBrains Mono', monospace`;
    ctx.textAlign = node.role === "decision" ? "center" : "left";
    ctx.fillStyle = stroke;
    const baseTagX =
      node.role === "decision"
        ? cx
        : node.role === "queue" ||
          node.role === "client" ||
          node.role === "trigger" ||
          node.role === "error" ||
          node.role === "output"
        ? x + 16 * scale
        : x + 9 * scale;
    const tagY = node.role === "decision" ? cy - 11 * scale : y + 12 * scale;
    if (node.role !== "decision") {
      const iconKind = node.icon ?? inferServiceIcon(node.label, node.subtitle, node.role);
      const iconSize = Math.max(7, 9.5 * scale);
      drawServiceIcon(ctx, iconKind, baseTagX + iconSize * 0.45, tagY - 2.6 * scale, iconSize, stroke);
      ctx.fillText(meta.label, baseTagX + iconSize + 4 * scale, tagY);
    } else {
      ctx.fillText(meta.label, baseTagX, tagY);
    }

    if (node.drillTarget && node.role !== "decision") {
      ctx.textAlign = "right";
      ctx.fillStyle = "#fde047";
      ctx.fillText("↳ DRILL", x + w - 9 * scale, y + 12 * scale);
    }
  }

  ctx.textAlign = "center";
  ctx.fillStyle = isLight ? "#0f172a" : "#f8fafc";
  ctx.font = `600 ${Math.max(8, 10.5 * scale).toFixed(1)}px Inter, 'Segoe UI', sans-serif`;
  ctx.fillText(node.label.slice(0, 26), cx, cy + 3 * scale);

  if (scale >= 0.44) {
    ctx.fillStyle = isLight ? "#475569" : "#94a3b8";
    ctx.font = `${Math.max(7, 8.5 * scale).toFixed(1)}px 'JetBrains Mono', monospace`;
    ctx.fillText(node.subtitle.slice(0, 32), cx, cy + 15 * scale);
  }

  ctx.restore();
}

function parseMermaidTopology(rawMd: string): { nodes: SysNode[]; edges: SysEdge[] } {
  const cleanedMd = rawMd.replace(/[\u200B\uFEFF]/g, "");
  const start = cleanedMd.indexOf("```mermaid");
  if (start === -1) return { nodes: [], edges: [] };
  const after = cleanedMd.indexOf("\n", start);
  const end = cleanedMd.indexOf("```", after);
  if (after === -1 || end === -1) return { nodes: [], edges: [] };
  const block = cleanedMd.slice(after + 1, end);
  const iconOverrides = parseIconDirectives(block);
  const zoneOverrides = parseZoneDirectives(block);
  const bindPaths = new Map<string, string>();
  const bindRe = /%%\s*@dcosmos-bind\s+([a-zA-Z0-9_-]+)([^\n\r]*)/gi;
  let bm: RegExpExecArray | null;
  while ((bm = bindRe.exec(block)) !== null) {
    const pMatch = /path="([^"]+)"/i.exec(bm[2]);
    if (pMatch?.[1]) bindPaths.set(bm[1].trim(), pMatch[1].trim());
  }

  const nodeMap = new Map<string, SysNode>();
  const edges: SysEdge[] = [];
  let activeSubgraph: { id: string; kind: ExecutionZone; label: string } | null = null;

  const cleanShapeLabel = (s: string) =>
    s
      .replace(/^\[\(/, "")
      .replace(/\)\]$/, "")
      .replace(/^\(\[/, "")
      .replace(/\]\)$/, "")
      .replace(/^\{\{/, "")
      .replace(/\}\}$/, "")
      .replace(/^\[\[/, "")
      .replace(/\]\]$/, "")
      .replace(/^\{/, "")
      .replace(/\}$/, "")
      .replace(/^\[/, "")
      .replace(/\]$/, "")
      .replace(/^\(/, "")
      .replace(/\)$/, "")
      .replace(/^["']|["']$/g, "")
      .trim();

  const ensureNode = (rawId: string, rawLabel?: string, shape = ""): string => {
    const id = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
    if (!id) return "";
    const rich = rawLabel ? splitRichLabel(rawLabel) : null;
    if (!nodeMap.has(id)) {
      const label = rich?.title || id;
      const hintText = `${label} ${rich?.subtitle ?? ""}`;
      const { role, layer } = classifyRole(hintText, shape);
      const meta = ROLE_META[role];
      const zone = activeSubgraph?.kind ?? inferExecutionZone(label, rich?.subtitle ?? "", role);
      const zoneLabel = activeSubgraph?.label ?? ZONE_STYLE[zone].label;
      const subtitle = rich?.subtitle ?? (activeSubgraph?.label || (role === "client" ? "entry" : meta.label.toLowerCase()));
      const icon = iconOverrides.get(id) ?? inferServiceIcon(label, subtitle, role);
      nodeMap.set(id, {
        id,
        label,
        subtitle,
        layer,
        role,
        zone,
        zoneLabel,
        subgraphId: activeSubgraph?.id,
        subgraphLabel: activeSubgraph?.label,
        boundPath: bindPaths.get(id),
        icon,
        color: roleColorForNode(role, icon),
      });
    } else {
      const existing = nodeMap.get(id)!;
      if (rich?.title && existing.label === existing.id) {
        const hintText = `${rich.title} ${rich.subtitle ?? ""}`;
        const { role, layer } = classifyRole(hintText, shape);
        const icon = iconOverrides.get(id) ?? inferServiceIcon(rich.title, rich.subtitle ?? "", role);
        existing.label = rich.title;
        if (rich.subtitle) existing.subtitle = rich.subtitle;
        existing.role = role;
        existing.layer = layer;
        existing.icon = icon;
        existing.color = roleColorForNode(role, icon);
      }
      if (activeSubgraph && !existing.subgraphId) {
        existing.zone = activeSubgraph.kind;
        existing.zoneLabel = activeSubgraph.label;
        existing.subgraphId = activeSubgraph.id;
        existing.subgraphLabel = activeSubgraph.label;
      }
    }
    return id;
  };

  const SHAPE_PAT =
    "\\(\\[[^\\]]*\\]\\)|\\[\\([^\\)]*\\)\\]|\\{\\{[^\\}]*\\}\\}|\\[\\[[^\\]]*\\]\\]|\\{[^\\}]*\\}|\\[[^\\]]*\\]|\\([^\\)]*\\)";
  const edgeRe = new RegExp(
    `^([a-zA-Z0-9_-]+)(?:\\s*(${SHAPE_PAT}))?\\s*(-->|-.->|==>)(?:\\|([^|]*)\\|)?\\s*([a-zA-Z0-9_-]+)(?:\\s*(${SHAPE_PAT}))?`
  );
  const standaloneRe = new RegExp(`^([a-zA-Z0-9_-]+)\\s*(${SHAPE_PAT})$`);

  let edgeIdx = 0;
  for (const line of block.split(/\r?\n/)) {
    const trimmed = line.trim();
    const low = trimmed.toLowerCase();
    if (
      !trimmed ||
      trimmed.startsWith("%%") ||
      low.startsWith("flowchart") ||
      low.startsWith("graph ") ||
      low.startsWith("direction ") ||
      low.startsWith("classdef ") ||
      low.startsWith("class ") ||
      low.startsWith("style ") ||
      low.startsWith("linkstyle ") ||
      low.startsWith("click ")
    ) {
      continue;
    }
    if (trimmed.startsWith("subgraph ")) {
      const rest = trimmed.slice("subgraph ".length).trim();
      const sgMatch = /^([a-zA-Z0-9_-]+)(?:\s*\["?([^"\]]*)"?\])?/.exec(rest);
      if (sgMatch) {
        const sgId = sgMatch[1];
        const rawLabel = sgMatch[2]?.trim();
        const ov = zoneOverrides.get(sgId);
        const kind =
          ov?.kind ??
          normalizeZoneKind(rawLabel ?? "") ??
          normalizeZoneKind(sgId) ??
          inferExecutionZone(rawLabel ?? sgId);
        activeSubgraph = {
          id: sgId,
          kind,
          label: ov?.label ?? rawLabel ?? ZONE_STYLE[kind].label,
        };
      }
      continue;
    }
    if (trimmed === "end") {
      activeSubgraph = null;
      continue;
    }
    const edgeMatch = edgeRe.exec(trimmed);
    if (edgeMatch) {
      const [, aId, aShape = "", arrow, eLabel, bId, bShape = ""] = edgeMatch;
      const from = ensureNode(aId, aShape ? cleanShapeLabel(aShape) : undefined, aShape);
      const to = ensureNode(bId, bShape ? cleanShapeLabel(bShape) : undefined, bShape);
      if (from && to) {
        const lbl = eLabel?.trim() || undefined;
        const lowLbl = lbl?.toLowerCase() ?? "";
        const kind =
          lowLbl.includes("err") || lowLbl.includes("reject")
            ? "error"
            : lowLbl === "yes" || lowLbl === "true"
            ? "branch_true"
            : lowLbl === "no" || lowLbl === "false"
            ? "branch_false"
            : arrow === "-.->"
            ? "async"
            : "flow";
        edges.push({ id: `m_${edgeIdx++}_${from}_${to}`, from, to, label: lbl, kind });
      }
      continue;
    }
    const soloMatch = standaloneRe.exec(trimmed);
    if (soloMatch) {
      const [, nId, nShape] = soloMatch;
      ensureNode(nId, cleanShapeLabel(nShape), nShape);
    }
  }

  return { nodes: Array.from(nodeMap.values()), edges };
}

function project3D(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  zoom: number,
  cx: number,
  cy: number
): { sx: number; sy: number; depth: number; scale: number } {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const rx = x * cosY - z * sinY;
  const rz = x * sinY + z * cosY;
  const ry = y * cosP - rz * sinP;
  const rz2 = y * sinP + rz * cosP;

  const fov = 760;
  const dist = fov + rz2 + 420;
  const scale = (fov / Math.max(120, dist)) * zoom;
  return {
    sx: cx + rx * scale,
    sy: cy + ry * scale,
    depth: rz2,
    scale,
  };
}

/** Computes a clean left-to-right topological DAG layout for 2D Logic Flow views. */
function computeLogicFlowLayout2D(
  nodes: SysNode[],
  edges: SysEdge[],
  cssW: number,
  cssH: number
): Map<string, { x: number; y: number }> {
  const pos = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return pos;

  const outgoing = new Map<string, SysEdge[]>();
  const inDegree = new Map<string, number>();
  for (const n of nodes) {
    outgoing.set(n.id, []);
    inDegree.set(n.id, 0);
  }
  for (const e of edges) {
    outgoing.get(e.from)?.push(e);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const colOf = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0 || n.role === "trigger") {
      if (!colOf.has(n.id)) {
        colOf.set(n.id, 0);
        queue.push(n.id);
      }
    }
  }
  if (queue.length === 0) {
    colOf.set(nodes[0].id, 0);
    queue.push(nodes[0].id);
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const c = colOf.get(cur) ?? 0;
    for (const e of outgoing.get(cur) ?? []) {
      const nextCol = c + 1;
      if (!colOf.has(e.to) || (colOf.get(e.to) ?? 0) < nextCol) {
        if (nextCol <= nodes.length) {
          colOf.set(e.to, nextCol);
          queue.push(e.to);
        }
      }
    }
  }

  // Group into columns; put error branches lower in their column so happy path stays horizontal
  const cols = new Map<number, SysNode[]>();
  for (const n of nodes) {
    const c = colOf.get(n.id) ?? 0;
    const list = cols.get(c) ?? [];
    list.push(n);
    cols.set(c, list);
  }

  const colKeys = Array.from(cols.keys()).sort((a, b) => a - b);
  const colSpacing = Math.max(215, Math.min(270, (cssW - 140) / Math.max(1, colKeys.length - 1 || 1)));
  const startX = colKeys.length <= 3 ? Math.max(130, (cssW - (colKeys.length - 1) * colSpacing) / 2) : 130;

  colKeys.forEach((ck, ci) => {
    const group = (cols.get(ck) ?? []).sort((a, b) => {
      const score = (r: SysRole) => (r === "error" ? 2 : r === "output" ? 1 : 0);
      return score(a.role) - score(b.role);
    });
    const x = startX + ci * colSpacing;
    const rowSpacing = 112;
    const totalH = (group.length - 1) * rowSpacing;
    const baseY = cssH * 0.48 - totalH / 2;
    group.forEach((n, ri) => {
      const errShift = group.length === 1 && n.role === "error" ? 95 : 0;
      pos.set(n.id, { x, y: baseY + ri * rowSpacing + errShift });
    });
  });

  return pos;
}

export const SystemArchitectureView: React.FC = () => {
  const allWorkspaces = useAppStore((s) => s.workspaces);
  const settings = useAppStore((s) => s.settings);
  const activeGroup = (settings.workspaceGroups ?? []).find(
    (g) => g.id === settings.activeWorkspaceId
  );
  const workspaces = useMemo(
    () => getActiveWorkspaceProjects(allWorkspaces, settings),
    [allWorkspaces, settings]
  );
  const activeRepo = useAppStore((s) => s.activeRepo);
  const docs = useAppStore((s) => s.docs);
  const openRepo = useAppStore((s) => s.openRepo);
  const refreshActiveRepo = useAppStore((s) => s.refreshActiveRepo);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const showToast = useAppStore((s) => s.showToast);
  const drillStack = useAppStore((s) => s.systemDrillStack);
  const setDrillStack = useAppStore((s) => s.setSystemDrillStack);

  const dcosmosDocsRoot = useAppStore((s) => s.dcosmosDocsRoot);
  const docsStorage = useMemo(
    () => resolveDocsRepoConfig(settings, workspaces, activeRepo, dcosmosDocsRoot),
    [settings, workspaces, activeRepo, dcosmosDocsRoot]
  );
  const systemDocsRepo = docsStorage.docsRepoPath;
  const pinnedElementDocsRepo = docsStorage.isPinned ? docsStorage.docsRepoPath : null;

  const [renderMode, setRenderMode] = useState<"2d" | "3d">("3d");
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clis, setClis] = useState<LocalAiCli[]>([]);
  const [selectedCli, setSelectedCli] = useState<string>("");
  const [explainMode, setExplainMode] = useState<ExplainMode>("summary");
  const [generating, setGenerating] = useState(false);
  const [archRaw, setArchRaw] = useState<string>("");

  // Screen Memory Notes (.dcosmos/notes/<slug>.md with blake3 staleness detection)
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryNote, setMemoryNote] = useState<ScreenMemoryNote | null>(null);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState("");
  const [memoryEditing, setMemoryEditing] = useState(false);
  const [memorySaving, setMemorySaving] = useState(false);

  // Multi-depth drill-down data (stack lives in appStore so view switches preserve context)
  const [internalsData, setInternalsData] = useState<ElementInternals | null>(null);
  const [logicData, setLogicData] = useState<LogicFlowGraph | null>(null);
  const [loadingDrill, setLoadingDrill] = useState(false);
  const [showDrillLoader, setShowDrillLoader] = useState(false);
  const [loadingDrillLabel, setLoadingDrillLabel] = useState("Inspecting…");
  const rehydratedKeyRef = useRef<string>("");

  // Only show the drill-down preloader when inspection genuinely takes > 140ms
  // so instant / cached transitions never flash an unnecessary loader.
  useEffect(() => {
    if (!loadingDrill) {
      setShowDrillLoader(false);
      return;
    }
    const t = window.setTimeout(() => setShowDrillLoader(true), 140);
    return () => window.clearTimeout(t);
  }, [loadingDrill]);
  const [aiFlowRaw, setAiFlowRaw] = useState<string>("");
  const [useAiFlowOverlay, setUseAiFlowOverlay] = useState(false);

  // Interactive path tracing & step-through state
  const [traceSeedId, setTraceSeedId] = useState<string | null>(null);
  const [traceStepIdx, setTraceStepIdx] = useState<number>(0);
  const [tracePlaying, setTracePlaying] = useState<boolean>(false);
  const [traceInputsOpen, setTraceInputsOpen] = useState<boolean>(false);
  const [paramDrafts, setParamDrafts] = useState<Record<string, string>>({});
  const [activeTraceInputs, setActiveTraceInputs] = useState<Record<string, unknown> | null>(null);
  const [journeySeedId, setJourneySeedId] = useState<string | null>(null);
  const [journeyStepIdx, setJourneyStepIdx] = useState<number>(0);
  const [journeyPlaying, setJourneyPlaying] = useState<boolean>(false);
  const [journeyAutoDrill, setJourneyAutoDrill] = useState<boolean>(true);
  const [journeyTrail, setJourneyTrail] = useState<DeepJourneyRecord[]>([]);
  const [journeyBranchChoices, setJourneyBranchChoices] = useState<Record<string, string>>({});
  const [journeyAutoDrilling, setJourneyAutoDrilling] = useState<boolean>(false);
  const journeyDrilledRef = useRef<Set<string>>(new Set());
  const journeyAutoDrillingRef = useRef<boolean>(false);

  // Camera, orbit & interactive hover/flow state (ref-driven so pan/orbit triggers zero React re-renders!)
  const [liveFlow, setLiveFlow] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const orbitRef = useRef({ yaw: -0.45, pitch: 0.48, zoom: 1 });
  const targetOrbitRef = useRef({ yaw: -0.45, pitch: 0.48, zoom: 1 });
  const camera2DRef = useRef({ x: 0, y: 0, zoom: 1 });
  const targetCamera2DRef = useRef({ x: 0, y: 0, zoom: 1 });
  const hoveredNodeIdRef = useRef<string | null>(null);
  const viewportSizeRef = useRef({ w: 800, h: 600 });
  const zoomHudRef = useRef<HTMLSpanElement | null>(null);
  const scheduleDrawRef = useRef<() => void>(() => {});

  const syncOrbit = useCallback((next: { yaw: number; pitch: number; zoom: number }, immediate = false) => {
    targetOrbitRef.current = next;
    if (immediate) orbitRef.current = next;
    scheduleDrawRef.current();
  }, []);

  const syncCamera2D = useCallback((next: { x: number; y: number; zoom: number }, immediate = false) => {
    targetCamera2DRef.current = next;
    if (immediate) camera2DRef.current = next;
    scheduleDrawRef.current();
  }, []);

  const [nodeOffsets, setNodeOffsets] = useState<Record<string, { x: number; y: number }>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);
  const [sliceHops, setSliceHops] = useState<1 | 2 | "full">(2);
  const [groupMode, setGroupMode] = useState<"projects" | "zones" | "roles">("projects");
  const [quickFilter, setQuickFilter] = useState<string>("");
  const [commitDrift, setCommitDrift] = useState<ImpactedArtifactReport | null>(null);
  const [wipReport, setWipReport] = useState<WorkingTreeImpactReport | null>(null);
  const wipReportKeyRef = useRef<string>("");
  const [wipLoading, setWipLoading] = useState<boolean>(false);
  const [wipError, setWipError] = useState<string | null>(null);
  const [wipReloadToken, setWipReloadToken] = useState<number>(0);
  const [wipDrawerOpen, setWipDrawerOpen] = useState<boolean>(false);
  const [viewMenuOpen, setViewMenuOpen] = useState<boolean>(false);
  const [explainingWip, setExplainingWip] = useState<boolean>(false);
  const [syncingDrift, setSyncingDrift] = useState<boolean>(false);
  const [driftBannerDismissed, setDriftBannerDismissed] = useState<boolean>(false);
  const [forceShowArchDoc, setForceShowArchDoc] = useState<boolean>(false);
  const previewMode = useAppStore((s) => s.previewMode);
  const setPreviewMode = useAppStore((s) => s.setPreviewMode);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const showTechBadges = settings.showTechBadges ?? true;
  const activityPulse = useAppStore((s) => s.activityPulse);
  const loadLocalAiClisOnce = useAppStore((s) => s.loadLocalAiClisOnce);
  const totalWorkspaceDirty = useMemo(
    () => workspaces.reduce((sum, w) => sum + (w.dirtyCount || 0), 0),
    [workspaces]
  );
  const workspacePathsKey = useMemo(
    () => (workspaces.length > 0 ? workspaces.map((w) => w.path).sort().join("|") : activeRepo ?? ""),
    [workspaces, activeRepo]
  );
  const quickFilterRef = useRef<HTMLInputElement | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; nodeId: string | null } | null>(
    null
  );

  const currentCrumb = drillStack[drillStack.length - 1] ?? { kind: "system", label: "System" };

  // Rehydrate internals/logic data if the component remounted after switching to C4/Sequence/etc.
  // Uses normalized Windows path comparison + a per-crumb ref guard so it never loops infinitely.
  useEffect(() => {
    const norm = (p: string) => p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
    let cancelled = false;
    if (currentCrumb.kind === "system") {
      rehydratedKeyRef.current = "";
      return;
    }
    if (currentCrumb.kind === "internals") {
      const crumbKey = `internals::${norm(currentCrumb.repoPath)}::${currentCrumb.elementName.toLowerCase()}::${currentCrumb.scopePath ?? ""}`;
      const alreadyLoaded =
        internalsData &&
        internalsData.elementName.toLowerCase() === currentCrumb.elementName.toLowerCase() &&
        norm(internalsData.repoRoot) === norm(currentCrumb.repoPath);
      if (alreadyLoaded) {
        rehydratedKeyRef.current = crumbKey;
        return;
      }
      if (rehydratedKeyRef.current === crumbKey) return;
      rehydratedKeyRef.current = crumbKey;
      setLoadingDrillLabel(`Inspecting ${currentCrumb.elementName}…`);
      setLoadingDrill(true);
      void dcosmosBridge
        .inspectElementInternals(
          currentCrumb.repoPath,
          currentCrumb.elementName,
          currentCrumb.scopePath
        )
        .then((res) => {
          if (!cancelled) setInternalsData(res);
        })
        .catch((err) => {
          if (!cancelled) showToast(String(err));
        })
        .finally(() => {
          if (!cancelled) setLoadingDrill(false);
        });
    } else if (currentCrumb.kind === "logic") {
      const crumbKey = `logic::${norm(currentCrumb.repoPath)}::${currentCrumb.elementName.toLowerCase()}::${currentCrumb.handlerId}`;
      const alreadyLoaded =
        logicData &&
        logicData.handlerId === currentCrumb.handlerId &&
        norm(logicData.repoRoot) === norm(currentCrumb.repoPath);
      if (alreadyLoaded) {
        rehydratedKeyRef.current = crumbKey;
        return;
      }
      if (rehydratedKeyRef.current === crumbKey) return;
      rehydratedKeyRef.current = crumbKey;
      setRenderMode("2d");
      setLoadingDrillLabel(`Loading ${currentCrumb.label} logic…`);
      setLoadingDrill(true);
      void dcosmosBridge
        .inspectElementLogic(
          currentCrumb.repoPath,
          currentCrumb.elementName,
          currentCrumb.handlerId
        )
        .then((res) => {
          if (!cancelled) setLogicData(res);
        })
        .catch((err) => {
          if (!cancelled) showToast(String(err));
        })
        .finally(() => {
          if (!cancelled) setLoadingDrill(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [currentCrumb, internalsData, logicData, showToast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (isFullscreen) {
        e.preventDefault();
        setIsFullscreen(false);
        return;
      }
      if (document.querySelector(".modal-backdrop")) return;
      const st = useAppStore.getState();
      if (st.fullscreenPaneId || st.zenZoom) return;
      if (selectedNodeId) {
        e.preventDefault();
        setSelectedNodeId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen, selectedNodeId]);

  // Press `/` for Quick Filter and `D` to flip Live+Diff ↔ Committed (HEAD) preview.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "/") {
        e.preventDefault();
        quickFilterRef.current?.focus();
      } else if (e.key.toLowerCase() === "d" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setPreviewMode(previewMode === "live-diff" ? "head" : "live-diff");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewMode, setPreviewMode]);

  // Lazy read-only Working-Tree Impact Preview: only runs heavy diffing when the WIP drawer is actually open!
  useEffect(() => {
    if (!wipDrawerOpen) return;
    const paths = workspaces.map((w) => w.path);
    if (paths.length === 0 && activeRepo) paths.push(activeRepo);
    if (paths.length === 0) return;
    let cancelled = false;
    setWipLoading(true);
    setWipError(null);
    if (wipReportKeyRef.current && wipReportKeyRef.current !== workspacePathsKey) {
      setWipReport(null);
    }
    void dcosmosBridge
      .previewWorkingTreeImpact(paths)
      .then((rep) => {
        if (!cancelled) {
          wipReportKeyRef.current = workspacePathsKey;
          setWipReport(rep);
        }
      })
      .catch((err) => {
        if (!cancelled) setWipError(String(err));
      })
      .finally(() => {
        if (!cancelled) setWipLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [wipDrawerOpen, workspacePathsKey, activeRepo, activityPulse, wipReloadToken]);

  // Debounced zero-spawn commit drift check across active workspace projects (prevents mount + rescan double-fire).
  useEffect(() => {
    const paths = workspaces.map((w) => w.path);
    if (paths.length === 0 && activeRepo) paths.push(activeRepo);
    if (paths.length === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void dcosmosBridge
        .getWorkspaceCommitDrift(paths, systemDocsRepo)
        .then((rep) => {
          if (!cancelled) setCommitDrift(rep);
        })
        .catch(() => {
          // non-blocking
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [workspacePathsKey, systemDocsRepo, archRaw, memoryNote]);

  const handleSyncImpacted = async (withAi = false) => {
    const paths = workspaces.map((w) => w.path);
    if (paths.length === 0 && activeRepo) paths.push(activeRepo);
    if (paths.length === 0) return;
    if (withAi) {
      useAppStore.getState().setDebugConsoleOpen(true);
    }
    setSyncingDrift(true);
    try {
      const cliToUse = withAi ? selectedCli || null : null;
      if (withAi && cliToUse) {
        showToast(`Updating impacted docs via ${cliToUse} delta prompt…`);
      }
      const rep = await dcosmosBridge.syncImpactedArtifacts(paths, systemDocsRepo, cliToUse);
      setCommitDrift(rep);
      setDriftBannerDismissed(false);
      showToast(rep.message);
      await refreshActiveRepo();
    } catch (err) {
      showToast(String(err));
    } finally {
      setSyncingDrift(false);
    }
  };

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<
    | { mode: "orbit"; x: number; y: number; yaw: number; pitch: number }
    | { mode: "pan2d"; x: number; y: number; cx: number; cy: number }
    | { mode: "node2d"; nodeId: string; x: number; y: number; ox: number; oy: number }
    | null
  >(null);
  const nodeRects2DRef = useRef<Array<{ id: string; x: number; y: number; w: number; h: number }>>([]);
  const nodeRects3DRef = useRef<Array<{ id: string; x: number; y: number; w: number; h: number }>>([]);

  const sysDoc = useMemo(
    () =>
      docs.find((d) => {
        const p = d.relPath.toLowerCase();
        return (
          p === "docs/architecture.md" ||
          p === "docs/system-map.md" ||
          p.endsWith("/architecture.md") ||
          p.endsWith("/system-map.md")
        );
      }) ?? null,
    [docs]
  );

  useEffect(() => {
    void loadLocalAiClisOnce().then((list) => {
      setClis(list);
      const preferred = settings.aiProvider;
      const matchPreferred = preferred
        ? list.find((c) => c.id === preferred && c.available)
        : undefined;
      const firstAvail = matchPreferred ?? list.find((c) => c.available);
      if (firstAvail) setSelectedCli(firstAvail.id);
    });
  }, [loadLocalAiClisOnce, settings.aiProvider]);

  // Reset transient System Architecture state whenever the user switches workspaces.
  const prevWorkspaceIdRef = useRef<string | null | undefined>(settings.activeWorkspaceId);
  useEffect(() => {
    if (prevWorkspaceIdRef.current === settings.activeWorkspaceId) return;
    prevWorkspaceIdRef.current = settings.activeWorkspaceId;
    setDrillStack([{ kind: "system", label: "System" }]);
    setInternalsData(null);
    setLogicData(null);
    setArchRaw("");
    setAiFlowRaw("");
    setUseAiFlowOverlay(false);
    setForceShowArchDoc(false);
    setDriftBannerDismissed(false);
    setSelectedNodeId(null);
    setFocusNodeId(null);
    setNodeOffsets({});
    setQuickFilter("");
    setTraceSeedId(null);
    setTraceStepIdx(0);
    setTracePlaying(false);
    setTraceInputsOpen(false);
    setActiveTraceInputs(null);
    setJourneySeedId(null);
    setJourneyStepIdx(0);
    setJourneyPlaying(false);
    setShowMarkdown(false);
    setWipReport(null);
    wipReportKeyRef.current = "";
    syncCamera2D({ x: 0, y: 0, zoom: 1 });
    syncOrbit({ yaw: -0.45, pitch: 0.48, zoom: 1 });
  }, [settings.activeWorkspaceId, setDrillStack, syncCamera2D, syncOrbit]);

  useEffect(() => {
    const archTargetRepo = systemDocsRepo ?? activeRepo;
    if (!archTargetRepo) {
      setArchRaw("");
      return;
    }
    const relPath =
      archTargetRepo === activeRepo && sysDoc ? sysDoc.relPath : "docs/architecture.md";
    let cancelled = false;
    setArchRaw("");
    void dcosmosBridge
      .readDocFile(archTargetRepo, relPath)
      .then((raw) => {
        if (!cancelled) setArchRaw(raw);
      })
      .catch(() => {
        if (!cancelled) setArchRaw("");
      });
    return () => {
      cancelled = true;
    };
  }, [systemDocsRepo, activeRepo, sysDoc]);

  // Load AI flow markdown when available at deeper levels
  const activeAiDocPath =
    currentCrumb.kind === "logic"
      ? logicData?.aiFlowDocPath ?? null
      : currentCrumb.kind === "internals"
      ? internalsData?.aiFlowDocPath ?? null
      : archRaw
      ? sysDoc?.relPath ?? "docs/architecture.md"
      : sysDoc?.relPath ?? null;

  const activeDrillRepo =
    currentCrumb.kind === "system" ? activeRepo : currentCrumb.repoPath;
  const effectiveDocsRepo =
    currentCrumb.kind === "system"
      ? systemDocsRepo ?? activeRepo
      : pinnedElementDocsRepo ?? activeDrillRepo;

  const currentScreenKey = useMemo(() => {
    if (currentCrumb.kind === "system") {
      return activeGroup ? `system:${activeGroup.name}` : "system:workspace";
    }
    if (currentCrumb.kind === "internals") {
      return `internals:${currentCrumb.elementName}`;
    }
    return `logic:${currentCrumb.elementName}::${currentCrumb.handlerId}`;
  }, [currentCrumb, activeGroup]);

  const currentSourceFiles = useMemo(() => {
    const files = new Set<string>();
    if (currentCrumb.kind === "logic" && logicData?.filePath) {
      files.add(logicData.filePath);
    } else if (currentCrumb.kind === "internals" && internalsData) {
      for (const h of internalsData.handlers.slice(0, 8)) files.add(h.filePath);
      for (const b of internalsData.bindings.slice(0, 6)) {
        if (b.sourcePath) files.add(b.sourcePath);
      }
    } else if (sysDoc) {
      files.add(sysDoc.relPath);
    }
    return Array.from(files);
  }, [currentCrumb.kind, logicData, internalsData, sysDoc]);

  useEffect(() => {
    const repo = activeDrillRepo ?? activeRepo;
    if (!repo) {
      setMemoryNote(null);
      setMemoryLoading(false);
      setMemoryDraft("");
      setMemoryEditing(false);
      return;
    }
    let cancelled = false;
    setMemoryLoading(true);
    void dcosmosBridge
      .loadScreenMemory(repo, currentScreenKey, currentSourceFiles, effectiveDocsRepo)
      .then((note) => {
        if (cancelled) return;
        setMemoryNote(note);
        setMemoryDraft(note?.body ?? "");
        setMemoryEditing(false);
      })
      .catch(() => {
        if (!cancelled) {
          setMemoryNote(null);
          setMemoryDraft("");
        }
      })
      .finally(() => {
        if (!cancelled) setMemoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeDrillRepo, activeRepo, effectiveDocsRepo, currentScreenKey, currentSourceFiles]);

  useEffect(() => {
    if (currentCrumb.kind === "system" || !effectiveDocsRepo || !activeAiDocPath) {
      setAiFlowRaw("");
      setUseAiFlowOverlay(false);
      return;
    }
    void dcosmosBridge
      .readDocFile(effectiveDocsRepo, activeAiDocPath)
      .then(setAiFlowRaw)
      .catch(() => setAiFlowRaw(""));
  }, [currentCrumb.kind, effectiveDocsRepo, activeAiDocPath]);

  const systemTopology = useMemo(() => {
    const parsed = archRaw ? parseMermaidTopology(archRaw) : { nodes: [], edges: [] };
    let skippedSingleProjectDoc = false;
    if (parsed.nodes.length >= 2) {
      const matchedPaths = new Set<string>();
      const linkedNodes = parsed.nodes.map((n) => {
        const lowLabel = n.label.toLowerCase();
        const bound = n.boundPath?.toLowerCase();
        const match =
          (bound
            ? workspaces.find(
                (ws) =>
                  ws.name.toLowerCase() === bound ||
                  ws.path.replace(/\\/g, "/").toLowerCase().endsWith(`/${bound}`)
              )
            : undefined) ??
          workspaces.find(
            (ws) =>
              lowLabel.includes(ws.name.toLowerCase()) ||
              (lowLabel.length >= 4 && ws.name.toLowerCase().includes(lowLabel))
          );
        if (match) matchedPaths.add(match.path);
        return match ? { ...n, repoPath: match.path } : n;
      });
      // In a multi-project workspace (e.g. familyOS), don't let a single subproject's
      // local docs/architecture.md hijack the full workspace System overview unless requested.
      const isWorkspaceWideMap =
        forceShowArchDoc || !activeGroup || workspaces.length <= 1 || matchedPaths.size >= 2;
      if (isWorkspaceWideMap) {
        return {
          nodes: linkedNodes,
          edges: parsed.edges,
          source: "architecture.md" as const,
          skippedSingleProjectDoc: false,
        };
      }
      skippedSingleProjectDoc = true;
    }
    const nodes: SysNode[] = [
      { id: "users", label: "Users / Developers", subtitle: "client entry", layer: 0, role: "client", zone: "local", zoneLabel: ZONE_STYLE.local.label, color: ROLE_META.client.color },
      ...workspaces.slice(0, 12).map((ws) => {
        const sub = ws.branch ? `${ws.branch} · ${ws.docFramework ?? "repo"}` : ws.docFramework ?? "repo";
        const z = inferExecutionZone(ws.name, sub, "service");
        return {
          id: `ws_${ws.name.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
          label: ws.name,
          subtitle: sub,
          layer: 1 as const,
          role: "service" as const,
          zone: z,
          zoneLabel: ZONE_STYLE[z].label,
          icon: inferServiceIcon(ws.name, sub, "service"),
          color: ws.activeAgentCount > 0 ? "#fb923c" : ROLE_META.service.color,
          repoPath: ws.path,
        };
      }),
      { id: "docs_store", label: "Docs & Mermaid IR", subtitle: "markdown / mdx", layer: 2, role: "docs", zone: "local", zoneLabel: ZONE_STYLE.local.label, icon: "docs", color: ROLE_META.docs.color },
      { id: "git_mcp", label: "Git & MCP Contracts", subtitle: "local files & stdio", layer: 2, role: "cli", zone: "local", zoneLabel: ZONE_STYLE.local.label, icon: "git", color: ROLE_META.cli.color },
    ];
    const edges: SysEdge[] = [];
    let idx = 0;
    for (const n of nodes) {
      if (n.layer === 1) {
        edges.push({ id: `b_${idx++}`, from: "users", to: n.id });
        edges.push({ id: `b_${idx++}`, from: n.id, to: "docs_store" });
        edges.push({ id: `b_${idx++}`, from: n.id, to: "git_mcp" });
      }
    }
    return {
      nodes,
      edges,
      source: "auto-baseline" as const,
      skippedSingleProjectDoc,
    };
  }, [archRaw, workspaces, activeGroup, forceShowArchDoc]);

  const activeTopology = useMemo(() => {
    if (currentCrumb.kind === "system") {
      return {
        nodes: systemTopology.nodes,
        edges: systemTopology.edges,
        layerNames: ["Edge & Clients", "Projects & Services", "Data, Docs & Cloud"] as [string, string, string],
        badge: systemTopology.source === "architecture.md" ? "AI / docs/architecture.md" : "Auto baseline",
        isFlowchart2D: false,
      };
    }

    if (useAiFlowOverlay && aiFlowRaw) {
      const parsed = parseMermaidTopology(aiFlowRaw);
      if (parsed.nodes.length >= 2) {
        return {
          nodes: parsed.nodes,
          edges: parsed.edges,
          layerNames: ["Triggers & Decisions", "Processing & Logic", "I/O, Errors & Outcomes"] as [string, string, string],
          badge: `AI Logic · ${activeAiDocPath}`,
          isFlowchart2D: true,
        };
      }
    }

    if (currentCrumb.kind === "internals" && internalsData) {
      return {
        nodes: mapLogicNodes(internalsData.nodes),
        edges: mapLogicEdges(internalsData.edges),
        layerNames: ["Triggers & Entrypoints", "Handlers & Modules", "Bindings & External I/O"] as [string, string, string],
        badge: `${internalsData.runtimeKind} · ${internalsData.handlers.length} handlers`,
        isFlowchart2D: false,
      };
    }

    if (currentCrumb.kind === "logic" && logicData) {
      return {
        nodes: mapLogicNodes(logicData.nodes),
        edges: mapLogicEdges(logicData.edges),
        layerNames: ["Trigger & Decisions", "Processing & Helpers", "External I/O, Errors & Outcomes"] as [string, string, string],
        badge: logicData.summary,
        isFlowchart2D: true,
      };
    }

    return {
      nodes: [] as SysNode[],
      edges: [] as SysEdge[],
      layerNames: ["Layer 0", "Layer 1", "Layer 2"] as [string, string, string],
      badge: "Loading…",
      isFlowchart2D: false,
    };
  }, [currentCrumb, systemTopology, internalsData, logicData, useAiFlowOverlay, aiFlowRaw, activeAiDocPath]);

  const visibleTopology = useMemo(() => {
    if (!focusNodeId || currentCrumb.kind !== "system") return activeTopology;
    const sliced = computeSystemSlice([focusNodeId], activeTopology.edges, sliceHops);
    const nodes = activeTopology.nodes.filter((n) => sliced.nodeIds.has(n.id));
    const edges = activeTopology.edges.filter((e) => sliced.edgeIds.has(e.id));
    return { ...activeTopology, nodes, edges };
  }, [activeTopology, focusNodeId, sliceHops, currentCrumb.kind]);

  const filterQueryLow = quickFilter.trim().toLowerCase();
  const filterMatches = useMemo(() => {
    if (!filterQueryLow) return null;
    const set = new Set<string>();
    for (const n of visibleTopology.nodes) {
      const hay = `${n.label} ${n.subtitle} ${n.zone ?? ""} ${n.zoneLabel ?? ""} ${(n.bindings ?? []).join(" ")}`.toLowerCase();
      if (hay.includes(filterQueryLow)) set.add(n.id);
    }
    return set;
  }, [filterQueryLow, visibleTopology.nodes]);

  const sliceSummary = useMemo(() => {
    if (!focusNodeId || currentCrumb.kind !== "system") return null;
    const zones = Array.from(
      new Set(visibleTopology.nodes.map((n) => n.zoneLabel ?? ZONE_STYLE[n.zone ?? "cloud"].label))
    );
    const crossZoneEdges = visibleTopology.edges.filter((e) => {
      const a = visibleTopology.nodes.find((n) => n.id === e.from);
      const b = visibleTopology.nodes.find((n) => n.id === e.to);
      return a && b && a.zone && b.zone && a.zone !== b.zone;
    }).length;
    return { zones, crossZoneEdges, nodes: visibleTopology.nodes.length, edges: visibleTopology.edges.length };
  }, [focusNodeId, currentCrumb.kind, visibleTopology]);

  // Execution path trace derived from traceSeedId + optional populated inputs
  const activeTrace = useMemo(() => {
    if (!traceSeedId) return null;
    if (!visibleTopology.nodes.some((n) => n.id === traceSeedId)) return null;
    return simulateLogicTrace(
      visibleTopology.nodes,
      visibleTopology.edges,
      traceSeedId,
      activeTraceInputs
    );
  }, [traceSeedId, visibleTopology, activeTraceInputs]);

  // Pre-populate parameter drafts whenever logicData changes
  useEffect(() => {
    if (!logicData) return;
    const next: Record<string, string> = {};
    for (const p of logicData.params ?? []) {
      next[p.name] = p.defaultSample;
    }
    setParamDrafts(next);
  }, [logicData]);

  const activeTraceNodeId =
    activeTrace && activeTrace.order.length > 0
      ? activeTrace.order[Math.min(traceStepIdx, activeTrace.order.length - 1)]
      : null;

  const journeyEntryNodes = useMemo(
    () => inferJourneyEntryNodes(visibleTopology.nodes, visibleTopology.edges),
    [visibleTopology.nodes, visibleTopology.edges]
  );

  const activeJourney = useMemo(() => {
    if (!journeySeedId) return null;
    if (!visibleTopology.nodes.some((n) => n.id === journeySeedId)) return null;
    return buildRequestJourney(
      visibleTopology.nodes,
      visibleTopology.edges,
      journeySeedId,
      14,
      journeyBranchChoices
    );
  }, [journeySeedId, visibleTopology.nodes, visibleTopology.edges, journeyBranchChoices]);

  const activeJourneyStep =
    activeJourney && activeJourney.steps.length > 0
      ? activeJourney.steps[Math.min(journeyStepIdx, activeJourney.steps.length - 1)]
      : null;

  const canvasHighlightEdges = activeJourney
    ? activeJourney.edgeIds
    : activeTrace
    ? activeTrace.edgeIds
    : null;
  const canvasHighlightNodes = activeJourney
    ? activeJourney.nodeIds
    : activeTrace
    ? activeTrace.nodeSet
    : null;
  const canvasActiveNodeId = activeJourneyStep ? activeJourneyStep.nodeId : activeTraceNodeId;
  const isAnimatingFlow = tracePlaying || journeyPlaying;

  // Auto-step timer when tracePlaying is enabled
  useEffect(() => {
    if (!tracePlaying || !activeTrace || activeTrace.order.length <= 1) return;
    const timer = window.setInterval(() => {
      setTraceStepIdx((prev) => {
        const next = (prev + 1) % activeTrace.order.length;
        setSelectedNodeId(activeTrace.order[next]);
        return next;
      });
    }, 1150);
    return () => window.clearInterval(timer);
  }, [tracePlaying, activeTrace]);

  // Auto-step timer when journeyPlaying is enabled:
  // - Stops cleanly at the final step (no disorienting infinite loop back to Entry!).
  // - Pauses at ambiguous multi-branch forks until the user chooses a path (or clicks Play/Next manually).
  useEffect(() => {
    if (!journeyPlaying || !activeJourney || activeJourney.steps.length <= 1) return;
    const curStep = activeJourney.steps[Math.min(journeyStepIdx, activeJourney.steps.length - 1)];
    if (!curStep) return;

    // Stop cleanly at the end of the journey.
    if (journeyStepIdx >= activeJourney.steps.length - 1) {
      setJourneyPlaying(false);
      return;
    }

    // Pause cleanly at multi-branch forks where the user hasn't picked a path yet.
    if (
      curStep.branchOptions.length > 1 &&
      !journeyBranchChoices[curStep.nodeId] &&
      journeyStepIdx > 0
    ) {
      setJourneyPlaying(false);
      return;
    }

    const timer = window.setTimeout(() => {
      const next = journeyStepIdx + 1;
      if (next >= activeJourney.steps.length) {
        setJourneyPlaying(false);
        return;
      }
      setJourneyStepIdx(next);
      setSelectedNodeId(activeJourney.steps[next].nodeId);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [journeyPlaying, activeJourney, journeyStepIdx, journeyBranchChoices]);

  const launchJourneyStudio = useCallback(
    (nodeId?: string) => {
      const targetNode = nodeId
        ? visibleTopology.nodes.find((n) => n.id === nodeId)
        : selectedNodeId
        ? visibleTopology.nodes.find((n) => n.id === selectedNodeId)
        : null;
      const targetRepo = targetNode?.repoPath ?? activeDrillRepo ?? activeRepo;
      const targetPaths =
        workspaces.length > 0 ? workspaces.map((w) => w.path) : targetRepo ? [targetRepo] : [];
      const handlerId =
        currentCrumb.kind === "logic"
          ? currentCrumb.handlerId
          : targetNode?.drillTarget ?? null;
      void dcosmosBridge
        .openJourneyWindow({
          repoPath: targetRepo,
          workspacePaths: targetPaths,
          entryNodeId: targetNode?.id ?? nodeId ?? selectedNodeId ?? null,
          entryHandlerId: handlerId,
        })
        .catch((err) => showToast(String(err)));
    },
    [
      activeDrillRepo,
      activeRepo,
      currentCrumb,
      selectedNodeId,
      showToast,
      visibleTopology.nodes,
      workspaces,
    ]
  );

  // Press `J` to open the dedicated Request Journey Studio window from anywhere in System Architecture.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key.toLowerCase() === "j" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        launchJourneyStudio();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [launchJourneyStudio]);

  const startJourneyFrom = useCallback(
    (nodeId?: string, opts?: { keepTrail?: boolean }) => {
      const seed =
        nodeId ??
        selectedNodeId ??
        journeyEntryNodes[0]?.id ??
        visibleTopology.nodes[0]?.id ??
        null;
      if (!seed) return;
      if (!opts?.keepTrail) {
        setJourneyTrail([]);
        setJourneyBranchChoices({});
        journeyDrilledRef.current.clear();
      }
      journeyAutoDrillingRef.current = false;
      setTraceSeedId(null);
      setTracePlaying(false);
      setTraceInputsOpen(false);
      setJourneySeedId(seed);
      setJourneyStepIdx(0);
      setSelectedNodeId(seed);
      setJourneyPlaying(true);
    },
    [journeyEntryNodes, selectedNodeId, visibleTopology.nodes]
  );

  const resetViewForDrill = useCallback(
    (opts?: { preserveJourney?: boolean }) => {
      syncCamera2D({ x: 0, y: 0, zoom: 1 });
      setNodeOffsets({});
      setSelectedNodeId(null);
      setFocusNodeId(null);
      setTraceSeedId(null);
      setTraceStepIdx(0);
      setTracePlaying(false);
      setTraceInputsOpen(false);
      setActiveTraceInputs(null);
      if (!opts?.preserveJourney) {
        setJourneySeedId(null);
        setJourneyStepIdx(0);
        setJourneyPlaying(false);
        setJourneyTrail([]);
        setJourneyBranchChoices({});
        journeyDrilledRef.current.clear();
      }
      setShowMarkdown(false);
      setUseAiFlowOverlay(false);
    },
    [syncCamera2D]
  );

  const enterElementInternals = useCallback(
    async (
      repoPath: string,
      elementName: string,
      scopePath: string | null = null,
      opts?: { preserveJourney?: boolean }
    ) => {
      setLoadingDrillLabel(`Inspecting ${elementName}…`);
      setLoadingDrill(true);
      const norm = (p: string) => p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
      rehydratedKeyRef.current = `internals::${norm(repoPath)}::${elementName.toLowerCase()}::${scopePath ?? ""}`;
      try {
        const res = await dcosmosBridge.inspectElementInternals(repoPath, elementName, scopePath);
        setInternalsData(res);
        setLogicData(null);
        setDrillStack([
          { kind: "system", label: "System" },
          { kind: "internals", label: elementName, repoPath, elementName, scopePath },
        ]);
        resetViewForDrill({ preserveJourney: opts?.preserveJourney });
        if (!activeRepo || activeRepo.toLowerCase() !== repoPath.toLowerCase()) {
          void openRepo(repoPath, undefined, undefined, { preserveSurface: true });
        }
        return res;
      } catch (err) {
        showToast(String(err));
        return null;
      } finally {
        setLoadingDrill(false);
      }
    },
    [activeRepo, openRepo, resetViewForDrill, setDrillStack, showToast]
  );

  const enterHandlerLogic = useCallback(
    async (
      repoPath: string,
      elementName: string,
      handlerId: string,
      handlerLabel: string,
      opts?: { preserveJourney?: boolean }
    ) => {
      setLoadingDrillLabel(`Loading ${handlerLabel}() logic…`);
      setLoadingDrill(true);
      const norm = (p: string) => p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
      rehydratedKeyRef.current = `logic::${norm(repoPath)}::${elementName.toLowerCase()}::${handlerId}`;
      try {
        const res = await dcosmosBridge.inspectElementLogic(repoPath, elementName, handlerId);
        setLogicData(res);
        const cur = useAppStore.getState().systemDrillStack;
        const base = cur.filter((c) => c.kind !== "logic");
        setDrillStack([
          ...base,
          { kind: "logic", label: `${handlerLabel}()`, repoPath, elementName, handlerId },
        ]);
        resetViewForDrill({ preserveJourney: opts?.preserveJourney });
        setRenderMode("2d");
        return res;
      } catch (err) {
        showToast(String(err));
        return null;
      } finally {
        setLoadingDrill(false);
      }
    },
    [resetViewForDrill, setDrillStack, showToast]
  );

  const drillIntoJourneyStep = useCallback(
    async (stepNode: SysNode, preserveTrail = true) => {
      const depthTag: "L0" | "L1" | "L2" =
        currentCrumb.kind === "system" ? "L0" : currentCrumb.kind === "internals" ? "L1" : "L2";
      const trailEntry: DeepJourneyRecord = {
        key: `${depthTag}:${stepNode.id}`,
        depth: depthTag,
        label: stepNode.label,
        nodeId: stepNode.id,
        caption: activeJourneyStep?.caption ?? stepNode.subtitle,
        repoPath:
          stepNode.repoPath ?? (currentCrumb.kind !== "system" ? currentCrumb.repoPath : undefined),
        elementName: currentCrumb.kind === "system" ? stepNode.label : currentCrumb.elementName,
        scopePath:
          stepNode.scopePath ?? (currentCrumb.kind === "internals" ? currentCrumb.scopePath : null),
        handlerId: stepNode.drillTarget ?? undefined,
      };
      if (preserveTrail) {
        setJourneyTrail((prev) =>
          prev.some((p) => p.key === trailEntry.key) ? prev : [...prev, trailEntry]
        );
      }

      if (currentCrumb.kind === "system" && stepNode.repoPath) {
        journeyDrilledRef.current.add(`L0:${stepNode.id}`);
        const res = await enterElementInternals(
          stepNode.repoPath,
          stepNode.label,
          stepNode.scopePath ?? null,
          { preserveJourney: true }
        );
        if (res && res.handlers.length > 0) {
          const primary = pickPrimaryHandler(res.handlers);
          if (primary) {
            // IMPORTANT: journeySeedId must be the actual L1 *node* ID (not primary.id, which is a handler ID)!
            const handlerNode =
              res.nodes.find((n) => n.drillTarget === primary.id) ??
              res.nodes.find((n) => n.role === "trigger") ??
              res.nodes[0];
            if (handlerNode) {
              const l1Entry: DeepJourneyRecord = {
                key: `L1:${handlerNode.id}`,
                depth: "L1",
                label: res.handlers.length > 1 ? `${stepNode.label} (${res.handlers.length} routes)` : primary.name,
                nodeId: handlerNode.id,
                caption:
                  res.handlers.length > 1
                    ? `Found ${res.handlers.length} routes/handlers inside ${stepNode.label}. Choose one below to trace its logic flow.`
                    : `Selected entrypoint ${primary.name} (${primary.filePath}:${primary.lineStart}).`,
                repoPath: res.repoRoot,
                elementName: res.elementName,
                handlerId: primary.id,
                handlerLabel: primary.name,
              };
              setJourneyTrail((prev) =>
                prev.some((p) => p.key === l1Entry.key) ? prev : [...prev, l1Entry]
              );
              setJourneySeedId(handlerNode.id);
              setJourneyStepIdx(0);
              setSelectedNodeId(handlerNode.id);
              // Pause cleanly when multiple routes/handlers exist so the user picks which route to trace!
              setJourneyPlaying(res.handlers.length === 1);
              return;
            }
          }
        }
        showToast(`No HTTP/entrypoint handlers detected inside ${stepNode.label} yet.`);
        setJourneyPlaying(false);
        return;
      }

      if (
        currentCrumb.kind === "internals" &&
        (stepNode.drillTarget || (internalsData?.handlers.length ?? 0) > 0)
      ) {
        const handlerId =
          stepNode.drillTarget ?? pickPrimaryHandler(internalsData?.handlers ?? [])?.id ?? null;
        const handlerName =
          internalsData?.handlers.find((h) => h.id === handlerId)?.name ?? stepNode.label;
        if (handlerId) {
          journeyDrilledRef.current.add(`L1:${stepNode.id}`);
          const l2 = await enterHandlerLogic(
            currentCrumb.repoPath,
            currentCrumb.elementName,
            handlerId,
            handlerName,
            { preserveJourney: true }
          );
          if (l2 && l2.nodes.length > 0) {
            const startId = l2.nodes.find((n) => n.role === "trigger")?.id ?? l2.nodes[0].id;
            setJourneySeedId(startId);
            setJourneyStepIdx(0);
            setSelectedNodeId(startId);
            setJourneyPlaying(true);
            return;
          }
        }
      }

      if (currentCrumb.kind === "logic" && stepNode.drillTarget && activeDrillRepo) {
        journeyDrilledRef.current.add(`L2:${stepNode.id}`);
        const l2 = await enterHandlerLogic(
          activeDrillRepo,
          currentCrumb.elementName,
          stepNode.drillTarget,
          stepNode.label,
          { preserveJourney: true }
        );
        if (l2 && l2.nodes.length > 0) {
          const startId = l2.nodes.find((n) => n.role === "trigger")?.id ?? l2.nodes[0].id;
          setJourneySeedId(startId);
          setJourneyStepIdx(0);
          setSelectedNodeId(startId);
          setJourneyPlaying(true);
        }
      }
    },
    [
      activeDrillRepo,
      activeJourneyStep,
      currentCrumb,
      enterElementInternals,
      enterHandlerLogic,
      internalsData,
    ]
  );

  // Automatic cross-layer deep dive (L0 → L1 Internals → L2 Logic Flow) while Journey is playing.
  // Pauses auto-drill when the current node has multiple ambiguous branches so the user can choose which path to follow!
  useEffect(() => {
    if (
      !journeyPlaying ||
      !journeyAutoDrill ||
      !activeJourney ||
      !activeJourneyStep ||
      loadingDrill ||
      journeyAutoDrillingRef.current
    ) {
      return;
    }

    const stepNode = visibleTopology.nodes.find((n) => n.id === activeJourneyStep.nodeId);
    if (!stepNode) return;

    const isAtL0Service =
      currentCrumb.kind === "system" &&
      Boolean(stepNode.repoPath) &&
      !journeyDrilledRef.current.has(`L0:${stepNode.id}`);
    const isAtL1Handler =
      currentCrumb.kind === "internals" &&
      Boolean(stepNode.drillTarget) &&
      !journeyDrilledRef.current.has(`L1:${stepNode.id}`);

    if (!isAtL0Service && !isAtL1Handler) return;

    const delay = activeJourneyStep.index === 0 ? 1500 : 1200;
    const timer = window.setTimeout(() => {
      if (journeyAutoDrillingRef.current) return;
      journeyAutoDrillingRef.current = true;
      setJourneyAutoDrilling(true);
      const depthTag: "L0" | "L1" = currentCrumb.kind === "system" ? "L0" : "L1";
      const priorRecords: DeepJourneyRecord[] = activeJourney.steps
        .slice(0, activeJourneyStep.index)
        .map((s) => ({
          key: `${depthTag}:${s.nodeId}`,
          depth: depthTag,
          label: s.label,
          nodeId: s.nodeId,
          caption: s.caption,
          repoPath: s.repoPath,
          scopePath: s.scopePath,
        }));
      if (priorRecords.length > 0) {
        setJourneyTrail((prev) => {
          const seen = new Set(prev.map((p) => p.key));
          const added = priorRecords.filter((r) => !seen.has(r.key));
          return added.length > 0 ? [...prev, ...added] : prev;
        });
      }
      void drillIntoJourneyStep(stepNode, true).finally(() => {
        journeyAutoDrillingRef.current = false;
        setJourneyAutoDrilling(false);
      });
    }, delay);

    return () => window.clearTimeout(timer);
  }, [
    activeJourney,
    activeJourneyStep,
    currentCrumb.kind,
    drillIntoJourneyStep,
    journeyAutoDrill,
    journeyPlaying,
    loadingDrill,
    visibleTopology.nodes,
  ]);

  useEffect(() => {
    if (!activeJourney || !activeJourneyStep || currentCrumb.kind !== "logic") return;
    const rec: DeepJourneyRecord = {
      key: `L2:${activeJourneyStep.nodeId}`,
      depth: "L2",
      label: activeJourneyStep.label,
      nodeId: activeJourneyStep.nodeId,
      caption: activeJourneyStep.caption,
      repoPath: currentCrumb.repoPath,
      elementName: currentCrumb.elementName,
      handlerId: currentCrumb.handlerId,
    };
    setJourneyTrail((prev) => (prev.some((p) => p.key === rec.key) ? prev : [...prev, rec]));
  }, [activeJourney, activeJourneyStep, currentCrumb]);

  const jumpToCrumb = useCallback(
    async (idx: number) => {
      const target = drillStack[idx];
      if (!target || idx === drillStack.length - 1) return;
      const nextStack = drillStack.slice(0, idx + 1);
      setDrillStack(nextStack);
      resetViewForDrill();
      if (target.kind === "system") {
        setInternalsData(null);
        setLogicData(null);
      } else if (target.kind === "internals") {
        setLogicData(null);
        setLoadingDrillLabel(`Inspecting ${target.elementName}…`);
        setLoadingDrill(true);
        try {
          const res = await dcosmosBridge.inspectElementInternals(
            target.repoPath,
            target.elementName,
            target.scopePath
          );
          setInternalsData(res);
        } catch (err) {
          showToast(String(err));
        } finally {
          setLoadingDrill(false);
        }
      } else if (target.kind === "logic") {
        setLoadingDrillLabel(`Loading ${target.label} logic…`);
        setLoadingDrill(true);
        try {
          const res = await dcosmosBridge.inspectElementLogic(
            target.repoPath,
            target.elementName,
            target.handlerId
          );
          setLogicData(res);
        } catch (err) {
          showToast(String(err));
        } finally {
          setLoadingDrill(false);
        }
      }
    },
    [drillStack, resetViewForDrill, setDrillStack, showToast]
  );

  const startTraceFrom = useCallback(
    (nodeId?: string, withInputs: Record<string, unknown> | null = activeTraceInputs) => {
      const seed =
        nodeId ??
        selectedNodeId ??
        visibleTopology.nodes.find((n) => n.role === "trigger" || n.role === "client")?.id ??
        visibleTopology.nodes[0]?.id ??
        null;
      if (!seed) return;
      setJourneySeedId(null);
      setJourneyPlaying(false);
      setActiveTraceInputs(withInputs);
      setTraceSeedId(seed);
      setTraceStepIdx(0);
      setSelectedNodeId(seed);
      setTracePlaying(true);
    },
    [activeTraceInputs, selectedNodeId, visibleTopology.nodes]
  );

  const openInputsForTrace = useCallback(
    (nodeId?: string) => {
      if (nodeId) setSelectedNodeId(nodeId);
      if (Object.keys(paramDrafts).length === 0 && logicData?.params) {
        const next: Record<string, string> = {};
        for (const p of logicData.params) {
          next[p.name] = p.defaultSample;
        }
        setParamDrafts(next);
      }
      setTraceInputsOpen(true);
    },
    [logicData, paramDrafts]
  );

  const runTraceWithDraftInputs = useCallback(
    (seedOverride?: string) => {
      const parsed: Record<string, unknown> = {};
      for (const [k, raw] of Object.entries(paramDrafts)) {
        if (!k.trim()) continue;
        parsed[k.trim()] = parseParamValue(raw);
      }
      const triggerOrSelected =
        seedOverride ??
        selectedNodeId ??
        visibleTopology.nodes.find((n) => n.role === "trigger" || n.role === "client")?.id ??
        visibleTopology.nodes[0]?.id;
      startTraceFrom(triggerOrSelected, parsed);
    },
    [paramDrafts, selectedNodeId, startTraceFrom, visibleTopology.nodes]
  );

  // 2D & 3D Unreal-grade canvas render loop (paused automatically when hidden or in MD view).
  useEffect(() => {
    if (showMarkdown) return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const theme = resolveTheme(settings.themeId);
    const isLight = Boolean(theme.isLight);
    const accent = settings.accentColor || theme.accentPrimary;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let lastMs = 0;
    const startMs = performance.now();

    const draw = (nowMs: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const dt = lastMs > 0 ? Math.min(0.05, (nowMs - lastMs) / 1000) : 0.016;
      lastMs = nowMs;

      // Spring-damp 2D camera & 3D orbit smoothly; stop rAF automatically when settled (0.0% idle CPU!).
      const c2 = camera2DRef.current;
      const tc2 = targetCamera2DRef.current;
      const o3 = orbitRef.current;
      const to3 = targetOrbitRef.current;
      let moving = false;
      if (!reducedMotion) {
        c2.x = dampValue(c2.x, tc2.x, 15, dt);
        c2.y = dampValue(c2.y, tc2.y, 15, dt);
        c2.zoom = dampValue(c2.zoom, tc2.zoom, 15, dt);
        o3.yaw = dampValue(o3.yaw, to3.yaw, 14, dt);
        o3.pitch = dampValue(o3.pitch, to3.pitch, 14, dt);
        o3.zoom = dampValue(o3.zoom, to3.zoom, 14, dt);
        moving =
          Math.abs(tc2.x - c2.x) > 0.2 ||
          Math.abs(tc2.y - c2.y) > 0.2 ||
          Math.abs(tc2.zoom - c2.zoom) > 0.002 ||
          Math.abs(to3.yaw - o3.yaw) > 0.002 ||
          Math.abs(to3.pitch - o3.pitch) > 0.002 ||
          Math.abs(to3.zoom - o3.zoom) > 0.002;
        if (!moving) {
          c2.x = tc2.x; c2.y = tc2.y; c2.zoom = tc2.zoom;
          o3.yaw = to3.yaw; o3.pitch = to3.pitch; o3.zoom = to3.zoom;
        }
      } else {
        camera2DRef.current = { ...tc2 };
        orbitRef.current = { ...to3 };
      }

      if (zoomHudRef.current) {
        const pct = `${Math.round((renderMode === "3d" ? orbitRef.current.zoom : camera2DRef.current.zoom) * 100)}%`;
        if (zoomHudRef.current.textContent !== pct) {
          zoomHudRef.current.textContent = pct;
        }
      }

      const cssW = Math.max(1, viewportSizeRef.current.w);
      const cssH = Math.max(1, viewportSizeRef.current.h);
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.max(1, Math.round(cssW * dpr));
      const targetH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.setTransform(targetW / cssW, 0, 0, targetH / cssH, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const t = (nowMs - startMs) / 1000;
      const curHovered = hoveredNodeIdRef.current;
      const hoverAnchor = !activeTrace ? curHovered ?? selectedNodeId : null;
      const hoverNeighbors = new Set<string>();
      const hoverEdgeIds = new Set<string>();
      if (hoverAnchor) {
        hoverNeighbors.add(hoverAnchor);
        for (const e of visibleTopology.edges) {
          if (e.from === hoverAnchor || e.to === hoverAnchor) {
            hoverEdgeIds.add(e.id);
            hoverNeighbors.add(e.from);
            hoverNeighbors.add(e.to);
          }
        }
      }

      const useProjectFrames = groupMode === "projects" && currentCrumb.kind === "system";
      const useZonePlanes = groupMode === "zones" && currentCrumb.kind === "system";
      const projectFrameKey = (n: SysNode): { key: string; title: string; isProject: boolean } => {
        if (n.repoPath && n.repoPath.trim()) {
          const base = n.repoPath.replace(/\\/g, "/").split("/").filter(Boolean).pop() || n.repoPath;
          return { key: `proj:${n.repoPath.replace(/\\/g, "/").toLowerCase()}`, title: base, isProject: true };
        }
        const z = n.zone ?? inferExecutionZone(n.label, n.subtitle, n.role);
        return {
          key: `zone:${n.subgraphId ?? z}`,
          title: n.subgraphLabel ?? n.zoneLabel ?? ZONE_STYLE[z].label,
          isProject: false,
        };
      };
      const planeBucket = (n: SysNode): 0 | 1 | 2 => {
        if (!useZonePlanes) return n.layer;
        const z = n.zone ?? inferExecutionZone(n.label, n.subtitle, n.role);
        return ZONE_STYLE[z].plane;
      };
      const layers: SysNode[][] = [
        visibleTopology.nodes.filter((n) => planeBucket(n) === 0),
        visibleTopology.nodes.filter((n) => planeBucket(n) === 1),
        visibleTopology.nodes.filter((n) => planeBucket(n) === 2),
      ];
      const layerNames: [string, string, string] = useZonePlanes
        ? ["Local Clients & Dev", "Edge, Cloud & CI Services", "Data Stores & External SaaS"]
        : visibleTopology.layerNames;

      if (renderMode === "2d") {
        drawBlueprintGrid(ctx, cssW, cssH, camera2DRef.current, isLight, accent);

        const pos = new Map<string, { x: number; y: number }>();
        const rects: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];

        ctx.save();
        ctx.translate(camera2DRef.current.x, camera2DRef.current.y);
        ctx.scale(camera2DRef.current.zoom, camera2DRef.current.zoom);

        if (visibleTopology.isFlowchart2D) {
          const dagPos = computeLogicFlowLayout2D(
            visibleTopology.nodes,
            visibleTopology.edges,
            cssW,
            cssH
          );
          for (const n of visibleTopology.nodes) {
            const base = dagPos.get(n.id) ?? { x: cssW / 2, y: cssH / 2 };
            const off = nodeOffsets[n.id];
            pos.set(n.id, { x: base.x + (off?.x ?? 0), y: base.y + (off?.y ?? 0) });
          }
        } else if (useProjectFrames) {
          // Project-framed spacious grid with generous alleys for cross-project edges
          const groups = new Map<
            string,
            { title: string; isProject: boolean; nodes: SysNode[]; zone: ExecutionZone }
          >();
          for (const n of visibleTopology.nodes) {
            const info = projectFrameKey(n);
            const z = n.zone ?? inferExecutionZone(n.label, n.subtitle, n.role);
            const g = groups.get(info.key) ?? {
              title: info.title,
              isProject: info.isProject,
              nodes: [],
              zone: z,
            };
            g.nodes.push(n);
            groups.set(info.key, g);
          }

          const rankGroup = (g: { title: string; isProject: boolean; zone: ExecutionZone }) => {
            const low = g.title.toLowerCase();
            if (low.includes("admin") || low.includes("ops") || g.zone === "local") return 0;
            if (low.includes("portal") || low.includes("client") || low.includes("edge") || g.zone === "edge") return 1;
            if (g.isProject && (low.includes("core") || low.includes("api") || low.includes("backend"))) return 2;
            if (g.isProject) return 3;
            if (g.zone === "cloud") return 4;
            if (g.zone === "external") return 5;
            return 6;
          };

          const ordered = Array.from(groups.values()).sort(
            (a, b) => rankGroup(a) - rankGroup(b) || a.title.localeCompare(b.title)
          );
          const colCount = Math.max(1, Math.min(3, ordered.length <= 2 ? ordered.length : Math.ceil(Math.sqrt(ordered.length))));
          const gapX = 56;
          const gapY = 52;
          const innerPadX = 22;
          const innerPadTop = 34;
          const innerPadBottom = 20;
          const cardW = 168;
          const cardH = 54;
          const cardGapX = 24;
          const cardGapY = 20;

          const sized = ordered.map((g) => {
            const innerCols = g.nodes.length <= 2 ? g.nodes.length : Math.min(2, Math.ceil(Math.sqrt(g.nodes.length)));
            const innerRows = Math.max(1, Math.ceil(g.nodes.length / Math.max(1, innerCols)));
            const fw = innerPadX * 2 + innerCols * cardW + Math.max(0, innerCols - 1) * cardGapX;
            const fh = innerPadTop + innerPadBottom + innerRows * cardH + Math.max(0, innerRows - 1) * cardGapY;
            return { ...g, innerCols: Math.max(1, innerCols), innerRows, fw, fh };
          });

          const rowWidths: number[] = [];
          const rowHeights: number[] = [];
          sized.forEach((g, idx) => {
            const r = Math.floor(idx / colCount);
            rowWidths[r] = (rowWidths[r] ?? 0) + g.fw + (idx % colCount > 0 ? gapX : 0);
            rowHeights[r] = Math.max(rowHeights[r] ?? 0, g.fh);
          });
          const totalH = rowHeights.reduce((acc, h, i) => acc + h + (i > 0 ? gapY : 0), 0);
          let curY = Math.max(46, (cssH - totalH) * 0.5);

          for (let r = 0; r < rowHeights.length; r++) {
            const rowItems = sized.slice(r * colCount, (r + 1) * colCount);
            let curX = Math.max(36, (cssW - (rowWidths[r] ?? 0)) * 0.5);
            for (const g of rowItems) {
              const tint = g.isProject ? accent : ZONE_STYLE[g.zone].color;
              ctx.save();
              ctx.fillStyle = hexAlpha(tint, isLight ? 0.05 : 0.065);
              ctx.strokeStyle = hexAlpha(tint, isLight ? 0.28 : 0.28);
              ctx.lineWidth = 1.2;
              if (!g.isProject) ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.roundRect(curX, curY, g.fw, g.fh, 12);
              ctx.fill();
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.fillStyle = isLight ? "#334155" : hexAlpha(tint, 0.92);
              ctx.font = "700 9.5px 'JetBrains Mono', Inter, sans-serif";
              ctx.textAlign = "left";
              ctx.fillText(
                `${g.isProject ? "REPO · " : ""}${g.title.toUpperCase()}`,
                curX + 14,
                curY + 20
              );
              ctx.restore();

              g.nodes.forEach((n, ni) => {
                const ic = ni % g.innerCols;
                const ir = Math.floor(ni / g.innerCols);
                const nx = curX + innerPadX + ic * (cardW + cardGapX) + cardW * 0.5;
                const ny = curY + innerPadTop + ir * (cardH + cardGapY) + cardH * 0.5;
                const off = nodeOffsets[n.id];
                pos.set(n.id, { x: nx + (off?.x ?? 0), y: ny + (off?.y ?? 0) });
              });

              curX += g.fw + gapX;
            }
            curY += rowHeights[r] + gapY;
          }
        } else {
          const yBands = [cssH * 0.18, cssH * 0.5, cssH * 0.82];
          const bandColors = ["#facc15", accent, "#34d399"];
          layers.forEach((group, li) => {
            const y = yBands[li];
            const bandTint = bandColors[li];
            ctx.save();
            const bandGrad = ctx.createLinearGradient(24, y - 50, cssW - 24, y + 50);
            bandGrad.addColorStop(0, hexAlpha(bandTint, isLight ? 0.06 : 0.075));
            bandGrad.addColorStop(1, hexAlpha(bandTint, isLight ? 0.02 : 0.02));
            ctx.fillStyle = bandGrad;
            ctx.beginPath();
            ctx.roundRect(24, y - 50, cssW - 48, 100, 12);
            ctx.fill();
            ctx.strokeStyle = hexAlpha(bandTint, isLight ? 0.22 : 0.22);
            ctx.lineWidth = 1;
            ctx.stroke();

            // Swimlane header tab
            ctx.fillStyle = isLight ? "#475569" : hexAlpha(bandTint, 0.9);
            ctx.font = "700 9.5px 'JetBrains Mono', Inter, sans-serif";
            ctx.textAlign = "left";
            ctx.fillText(layerNames[li].toUpperCase(), 38, y - 33);
            ctx.restore();

            const count = Math.max(1, group.length);
            const span = cssW - 140;
            group.forEach((n, idx) => {
              const baseX = count === 1 ? cssW / 2 : 70 + (span * idx) / (count - 1);
              const off = nodeOffsets[n.id];
              pos.set(n.id, { x: baseX + (off?.x ?? 0), y: y + (off?.y ?? 0) });
            });
          });
        }

        visibleTopology.edges.forEach((e, idx) => {
          const a = pos.get(e.from);
          const b = pos.get(e.to);
          if (!a || !b) return;
          const isTraced = canvasHighlightEdges ? canvasHighlightEdges.has(e.id) : false;
          const isHoverEdge = hoverEdgeIds.has(e.id);
          const isDimmed =
            Boolean(activeTrace && !isTraced) ||
            Boolean(curHovered && !activeTrace && !isHoverEdge);

          const isAsync =
            e.kind === "async" ||
            visibleTopology.nodes.find((n) => n.id === e.from)?.role === "queue" ||
            visibleTopology.nodes.find((n) => n.id === e.to)?.role === "queue";
          const baseColor = edgeColorForKind(isAsync ? "async" : e.kind, isTraced || isHoverEdge);
          const isSelectedEdge = Boolean(
            selectedNodeId && (e.from === selectedNodeId || e.to === selectedNodeId)
          );
          const edgeFocused = isTraced || isHoverEdge || isSelectedEdge;
          ctx.save();
          if (isDimmed) {
            ctx.globalAlpha = 0.14;
          } else if (!edgeFocused && visibleTopology.edges.length > 8 && !visibleTopology.isFlowchart2D) {
            // Calm edges at rest with progressive disclosure on hover/selection/trace
            ctx.globalAlpha = 0.42;
          }

          let p0: { x: number; y: number };
          let p1: { x: number; y: number };
          let p2: { x: number; y: number };
          let p3: { x: number; y: number };
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          if (visibleTopology.isFlowchart2D || Math.abs(dx) >= Math.abs(dy) * 1.15) {
            const goingRight = dx >= 0;
            p0 = { x: a.x + (goingRight ? 82 : -82), y: a.y };
            p3 = { x: b.x + (goingRight ? -82 : 82), y: b.y };
            const spanX = Math.max(48, Math.abs(p3.x - p0.x) * 0.45);
            p1 = { x: p0.x + (goingRight ? spanX : -spanX), y: p0.y };
            p2 = { x: p3.x + (goingRight ? -spanX : spanX), y: p3.y };
          } else {
            const goingDown = dy >= 0;
            p0 = { x: a.x, y: a.y + (goingDown ? 26 : -26) };
            p3 = { x: b.x, y: b.y + (goingDown ? -26 : 26) };
            const midY = (p0.y + p3.y) * 0.5;
            p1 = { x: p0.x, y: midY };
            p2 = { x: p3.x, y: midY };
          }

          // Outer conduit bloom pass
          if (isTraced || isHoverEdge) {
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
            ctx.strokeStyle = hexAlpha(baseColor, isTraced ? 0.32 : 0.25);
            ctx.lineWidth = isTraced ? 7 : 5.5;
            ctx.stroke();
          }

          // Core spline filament (dashed for async/queue edges)
          ctx.beginPath();
          if (isAsync) ctx.setLineDash([6, 4]);
          ctx.moveTo(p0.x, p0.y);
          ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
          ctx.strokeStyle = baseColor;
          ctx.lineWidth = isTraced ? 2.6 : isHoverEdge ? 2.2 : 1.45;
          ctx.stroke();
          ctx.setLineDash([]);

          // Docked port sockets & arrowhead (arrowheads emphasize focused/traced edges on dense maps)
          drawPortPin(ctx, p0.x, p0.y, 3.1, baseColor, true, isTraced || isHoverEdge, isLight);
          drawPortPin(ctx, p3.x, p3.y, 3.1, baseColor, true, isTraced || isHoverEdge, isLight);
          if (edgeFocused || visibleTopology.edges.length <= 10 || visibleTopology.isFlowchart2D) {
            const endAngle = visibleTopology.isFlowchart2D
              ? Math.atan2(p3.y - p2.y, Math.max(8, p3.x - p2.x))
              : Math.atan2(p3.y - p2.y, p3.x - p2.x);
            drawArrowHead(ctx, p3.x, p3.y, endAngle, baseColor, isTraced ? 8.5 : 7);
          }

          // Curve-locked comet pulse evaluated along the true cubic Bezier B(t)!
          if (!reducedMotion && (isTraced || liveFlow || isHoverEdge)) {
            const speed = isTraced ? 0.85 : isHoverEdge ? 0.65 : 0.34;
            const phase = (t * speed + idx * 0.13) % 1;
            drawBezierComet(
              ctx,
              p0,
              p1,
              p2,
              p3,
              phase,
              isTraced ? "#fde047" : isHoverEdge ? "#fef08a" : "#facc15",
              isTraced ? 3.5 : isHoverEdge ? 3.0 : 2.3
            );
          }

          // Show protocol/zone edge labels only when highlighted (prevents clutter on large maps)
          const showLabel =
            edgeFocused || visibleTopology.edges.length <= 6;
          if (showLabel) {
            const mx = (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8;
            const my = (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8;
            if (e.label) {
              drawPillLabel(ctx, e.label, mx, my, baseColor, isLight, "600 9px 'JetBrains Mono', monospace");
            } else if (useZonePlanes) {
              const na = visibleTopology.nodes.find((n) => n.id === e.from);
              const nb = visibleTopology.nodes.find((n) => n.id === e.to);
              if (na?.zone && nb?.zone && na.zone !== nb.zone) {
                drawPillLabel(
                  ctx,
                  `${na.zone.toUpperCase()} → ${nb.zone.toUpperCase()}`,
                  mx,
                  my,
                  "#38bdf8",
                  isLight,
                  "600 8px 'JetBrains Mono', monospace"
                );
              }
            }
          }
          ctx.restore();
        });

        for (const n of visibleTopology.nodes) {
          const p = pos.get(n.id);
          if (!p) continue;
          const w = n.role === "decision" ? 158 : 168;
          const h = n.role === "decision" ? 64 : 54;
          const isSelected = n.id === selectedNodeId;
          const isHovered = n.id === curHovered;
          const isCurrentTrace = n.id === canvasActiveNodeId;
          const isDimmed =
            Boolean(canvasHighlightNodes && !canvasHighlightNodes.has(n.id)) ||
            Boolean(filterMatches && !filterMatches.has(n.id)) ||
            Boolean(curHovered && !activeTrace && !hoverNeighbors.has(n.id));
          rects.push({ id: n.id, x: p.x - w / 2, y: p.y - h / 2, w, h });
          drawRoleNode(
            ctx,
            n,
            p.x,
            p.y,
            w,
            h,
            1,
            isSelected,
            isCurrentTrace,
            isDimmed,
            isHovered,
            isCurrentTrace ? 0.6 + 0.4 * Math.sin(t * 4) : 0,
            isLight
          );
        }

        ctx.restore();
        nodeRects2DRef.current = rects;
        if (moving || isAnimatingFlow || liveFlow) {
          rafId = window.requestAnimationFrame(draw);
        } else {
          rafId = 0;
        }
        return;
      }

      // 3D Observatory Hologram Table (works at System, Internals, AND Logic Flow depths!)
      drawBlueprintGrid(ctx, cssW, cssH, { x: cssW * 0.5, y: cssH * 0.5, zoom: 0.75 }, isLight, accent);

      const curOrbit = orbitRef.current;
      const cx = cssW / 2;
      const cy = cssH / 2 + 10;
      const layerY = [-145, 0, 145];
      const planeW = 315;
      const planeD = 190;
      const planeColors = ["#facc15", accent, "#34d399"];

      [2, 1, 0].forEach((li) => {
        const y = layerY[li];
        const pColor = planeColors[li];
        const corners = [
          project3D(-planeW, y, -planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy),
          project3D(planeW, y, -planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy),
          project3D(planeW, y, planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy),
          project3D(-planeW, y, planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy),
        ];

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(corners[0].sx, corners[0].sy);
        for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].sx, corners[i].sy);
        ctx.closePath();

        const planeGrad = ctx.createLinearGradient(corners[0].sx, corners[0].sy, corners[2].sx, corners[2].sy);
        planeGrad.addColorStop(0, hexAlpha(pColor, isLight ? 0.08 : 0.095));
        planeGrad.addColorStop(1, hexAlpha(pColor, isLight ? 0.02 : 0.025));
        ctx.fillStyle = planeGrad;
        ctx.fill();

        // Perspective grid subdivisions across the 3D hologram plane
        ctx.strokeStyle = hexAlpha(pColor, isLight ? 0.14 : 0.14);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let gx = -2; gx <= 2; gx++) {
          const xVal = (gx / 3) * planeW;
          const a = project3D(xVal, y, -planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
          const b = project3D(xVal, y, planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
        }
        for (let gz = -1; gz <= 1; gz++) {
          const zVal = (gz / 2) * planeD;
          const a = project3D(-planeW, y, zVal, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
          const b = project3D(planeW, y, zVal, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
        }
        ctx.stroke();

        // Luminous plane border
        ctx.beginPath();
        ctx.moveTo(corners[0].sx, corners[0].sy);
        for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].sx, corners[i].sy);
        ctx.closePath();
        ctx.strokeStyle = hexAlpha(pColor, isLight ? 0.42 : 0.36);
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.fillStyle = isLight ? "#334155" : "rgba(226, 232, 240, 0.82)";
        ctx.font = "700 10px 'JetBrains Mono', Inter, 'Segoe UI', sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(layerNames[li].toUpperCase(), corners[0].sx + 10, corners[0].sy + 15);
        ctx.restore();
      });

      const nodePos3D = new Map<
        string,
        { x3: number; y3: number; z3: number; sx: number; sy: number; depth: number; scale: number; node: SysNode }
      >();
      layers.forEach((group, li) => {
        const y = layerY[li];
        const cols = Math.max(1, Math.min(4, group.length));
        const rows = Math.max(1, Math.ceil(group.length / cols));
        group.forEach((node, idx) => {
          const c = idx % cols;
          const r = Math.floor(idx / cols);
          const x = cols === 1 ? 0 : -225 + (450 * c) / (cols - 1);
          const z = rows === 1 ? 0 : -110 + (220 * r) / (rows - 1);
          const p = project3D(x, y, z, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
          nodePos3D.set(node.id, { x3: x, y3: y, z3: z, ...p, node });
        });
      });

      // 3D Arcing Bezier Conduits with curve-locked comets
      visibleTopology.edges.forEach((e, idx) => {
        const a = nodePos3D.get(e.from);
        const b = nodePos3D.get(e.to);
        if (!a || !b) return;
        const isTraced = canvasHighlightEdges ? canvasHighlightEdges.has(e.id) : false;
        const isHoverEdge = hoverEdgeIds.has(e.id);
        const isDimmed =
          Boolean(activeTrace && !isTraced) ||
          Boolean(curHovered && !activeTrace && !isHoverEdge);
        const baseColor = edgeColorForKind(e.kind, isTraced || isHoverEdge);

        // Build smooth 3D quadratic arc between (a.x3, a.y3, a.z3) and (b.x3, b.y3, b.z3)
        const sameLayer = Math.abs(a.y3 - b.y3) < 1;
        const midX = (a.x3 + b.x3) * 0.5;
        const midY = (a.y3 + b.y3) * 0.5 - (sameLayer ? 48 : 26);
        const midZ = (a.z3 + b.z3) * 0.5 + (sameLayer ? 18 : 0);

        const evalArc = (u: number) => {
          const inv = 1 - u;
          const wx = inv * inv * a.x3 + 2 * inv * u * midX + u * u * b.x3;
          const wy = inv * inv * a.y3 + 2 * inv * u * midY + u * u * b.y3;
          const wz = inv * inv * a.z3 + 2 * inv * u * midZ + u * u * b.z3;
          return project3D(wx, wy, wz, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
        };

        const steps = 14;
        const arcPts: Array<{ sx: number; sy: number; scale: number }> = [];
        for (let s = 0; s <= steps; s++) {
          arcPts.push(evalArc(s / steps));
        }

        ctx.save();
        if (isDimmed) ctx.globalAlpha = 0.16;

        if (isTraced || isHoverEdge) {
          ctx.beginPath();
          ctx.moveTo(arcPts[0].sx, arcPts[0].sy);
          for (let s = 1; s < arcPts.length; s++) ctx.lineTo(arcPts[s].sx, arcPts[s].sy);
          ctx.strokeStyle = hexAlpha(baseColor, isTraced ? 0.34 : 0.26);
          ctx.lineWidth = isTraced ? 6 : 4.5;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.moveTo(arcPts[0].sx, arcPts[0].sy);
        for (let s = 1; s < arcPts.length; s++) ctx.lineTo(arcPts[s].sx, arcPts[s].sy);
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = isTraced ? 2.4 : isHoverEdge ? 2.0 : 1.4;
        ctx.stroke();

        // Curve-locked 3D comet trail
        if (!reducedMotion && (isTraced || liveFlow || isHoverEdge)) {
          const speed = isTraced ? 0.85 : isHoverEdge ? 0.65 : 0.34;
          const phase = (t * speed + idx * 0.13) % 1;
          const cometColor = isTraced ? "#fde047" : isHoverEdge ? "#fef08a" : "#facc15";
          for (let seg = 5; seg >= 1; seg--) {
            const u = Math.max(0, phase - seg * 0.025);
            const pt = evalArc(u);
            ctx.beginPath();
            ctx.arc(pt.sx, pt.sy, Math.max(1.2, (isTraced ? 3.2 : 2.3) * pt.scale * (1 - seg * 0.13)), 0, Math.PI * 2);
            ctx.fillStyle = hexAlpha(cometColor, 0.45 * (1 - seg / 6));
            ctx.fill();
          }
          const head = evalArc(phase);
          const hr = Math.max(1.8, (isTraced ? 3.6 : 2.7) * head.scale);
          ctx.beginPath();
          ctx.arc(head.sx, head.sy, hr * 2.1, 0, Math.PI * 2);
          ctx.fillStyle = hexAlpha(cometColor, 0.26);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(head.sx, head.sy, hr, 0, Math.PI * 2);
          ctx.fillStyle = "#fef9c3";
          ctx.fill();
        }
        ctx.restore();
      });

      const sorted = Array.from(nodePos3D.values()).sort((a, b) => b.depth - a.depth);
      const rects3D: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];
      for (const item of sorted) {
        const w = (item.node.role === "decision" ? 138 : 146) * item.scale;
        const h = (item.node.role === "decision" ? 54 : 48) * item.scale;
        const isCurrentTrace = item.node.id === canvasActiveNodeId;
        const isHovered = item.node.id === curHovered;
        const isDimmed =
          Boolean(canvasHighlightNodes && !canvasHighlightNodes.has(item.node.id)) ||
          Boolean(filterMatches && !filterMatches.has(item.node.id)) ||
          Boolean(curHovered && !activeTrace && !hoverNeighbors.has(item.node.id));
        rects3D.push({ id: item.node.id, x: item.sx - w / 2, y: item.sy - h / 2, w, h });
        drawRoleNode(
          ctx,
          item.node,
          item.sx,
          item.sy,
          w,
          h,
          item.scale,
          item.node.id === selectedNodeId,
          isCurrentTrace,
          isDimmed,
          isHovered,
          isCurrentTrace ? 0.6 + 0.4 * Math.sin(t * 4) : 0,
          isLight
        );
      }
      nodeRects3DRef.current = rects3D;

      if (moving || isAnimatingFlow || liveFlow) {
        rafId = window.requestAnimationFrame(draw);
      } else {
        rafId = 0;
      }
    };

    const scheduleDraw = () => {
      if (!rafId && !document.hidden) {
        lastMs = 0;
        rafId = window.requestAnimationFrame(draw);
      }
    };
    scheduleDrawRef.current = scheduleDraw;

    // Track container size with ResizeObserver so draw() never triggers forced layout reflows.
    const initRect = container.getBoundingClientRect();
    viewportSizeRef.current = { w: Math.max(1, initRect.width), h: Math.max(1, initRect.height) };
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (cr) {
        viewportSizeRef.current = { w: Math.max(1, cr.width), h: Math.max(1, cr.height) };
        scheduleDraw();
      }
    });
    ro.observe(container);

    scheduleDraw();
    const onVisibility = () => {
      if (!document.hidden) scheduleDraw();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      scheduleDrawRef.current = () => {};
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    renderMode,
    showMarkdown,
    visibleTopology,
    nodeOffsets,
    selectedNodeId,
    activeTrace,
    canvasHighlightEdges,
    canvasHighlightNodes,
    canvasActiveNodeId,
    isAnimatingFlow,
    groupMode,
    currentCrumb.kind,
    filterMatches,
    liveFlow,
    settings.themeId,
    settings.accentColor,
  ]);

  const handleSaveMemory = async () => {
    const targetRepo = activeDrillRepo ?? activeRepo;
    if (!targetRepo) return;
    setMemorySaving(true);
    try {
      const saved = await dcosmosBridge.saveScreenMemory(
        targetRepo,
        currentScreenKey,
        currentCrumb.label,
        memoryNote?.mode ?? "manual",
        currentSourceFiles,
        memoryDraft,
        effectiveDocsRepo
      );
      setMemoryNote(saved);
      setMemoryEditing(false);
      showToast(`Saved memory note to ${saved.relPath}`);
    } catch (err) {
      showToast(String(err));
    } finally {
      setMemorySaving(false);
    }
  };

  const handleGenerate = async (modeOverride?: ExplainMode) => {
    const { setDebugConsoleOpen, appendDebugLog } = useAppStore.getState();
    setDebugConsoleOpen(true);
    const codeTargetRepo = activeDrillRepo ?? activeRepo;
    const docsTargetRepo = effectiveDocsRepo ?? codeTargetRepo;
    if (!docsTargetRepo) {
      const msg = "Select a project or configure a Docs Repository in Settings first";
      appendDebugLog("agent", "warn", msg);
      showToast(msg);
      return;
    }
    if (!selectedCli) {
      const msg = "No supported AI CLI (codex, claude, gemini, agy) found in PATH";
      appendDebugLog("agent", "error", msg);
      showToast(msg);
      return;
    }
    const useMode = modeOverride ?? explainMode;
    const actionLabel =
      currentCrumb.kind === "system" && !modeOverride && (useMode === "logic-flow" || (useMode === "summary" && !archRaw))
        ? "Generating System Architecture"
        : currentCrumb.kind !== "system" && useMode === "logic-flow"
          ? `Generating logic flow for ${currentCrumb.elementName}`
          : `Explaining ${currentCrumb.kind === "system" ? currentCrumb.label : currentCrumb.elementName}`;
    useAppStore.getState().beginAiTask({
      action: actionLabel,
      provider: selectedCli,
      model: settings.aiModel,
      folderPath: docsTargetRepo,
    });
    setGenerating(true);
    try {
      if (currentCrumb.kind === "system" && !modeOverride && useMode === "logic-flow") {
        showToast(`Running ${selectedCli} — see Debug Console for live output`);
        await dcosmosBridge.generateSystemMapWithCli(
          docsTargetRepo,
          selectedCli,
          workspaces.map((w) => w.path),
          settings.aiModel
        );
        const raw = await dcosmosBridge
          .readDocFile(docsTargetRepo, "docs/architecture.md")
          .catch(() => "");
        if (raw) setArchRaw(raw);
        await refreshActiveRepo();
        useAppStore.getState().finishAiTask("docs/architecture.md", docsTargetRepo);
        showToast("Updated docs/architecture.md via " + selectedCli);
      } else if (currentCrumb.kind === "system" && !modeOverride && useMode === "summary" && !archRaw) {
        showToast(`Running ${selectedCli} — generating system map & icons…`);
        await dcosmosBridge.generateSystemMapWithCli(
          docsTargetRepo,
          selectedCli,
          workspaces.map((w) => w.path),
          settings.aiModel
        );
        const raw = await dcosmosBridge
          .readDocFile(docsTargetRepo, "docs/architecture.md")
          .catch(() => "");
        if (raw) setArchRaw(raw);
        await refreshActiveRepo();
        useAppStore.getState().finishAiTask("docs/architecture.md", docsTargetRepo);
        showToast("Updated docs/architecture.md via " + selectedCli);
      } else if (currentCrumb.kind !== "system" && useMode === "logic-flow") {
        const elName = currentCrumb.elementName;
        const scope = currentCrumb.kind === "internals" ? currentCrumb.scopePath : null;
        showToast(`Generating visual logic flow for ${elName} via ${selectedCli}…`);
        const relDoc = await dcosmosBridge.generateElementLogicWithCli(
          codeTargetRepo ?? docsTargetRepo,
          elName,
          scope,
          selectedCli,
          pinnedElementDocsRepo,
          settings.aiModel
        );
        const raw = await dcosmosBridge.readDocFile(pinnedElementDocsRepo ?? codeTargetRepo ?? docsTargetRepo, relDoc);
        setAiFlowRaw(raw);
        setUseAiFlowOverlay(true);
        useAppStore.getState().finishAiTask(relDoc, pinnedElementDocsRepo ?? codeTargetRepo ?? docsTargetRepo);
        showToast(`Generated ${relDoc} via ${selectedCli}`);
      } else {
        const elName =
          currentCrumb.kind === "system" ? currentCrumb.label : currentCrumb.elementName;
        const scope = currentCrumb.kind === "internals" ? currentCrumb.scopePath : null;
        showToast(`Explaining ${elName} (${useMode}) via ${selectedCli}…`);
        const note = await dcosmosBridge.explainScreenWithCli(
          codeTargetRepo ?? docsTargetRepo,
          currentScreenKey,
          elName,
          scope,
          useMode,
          currentSourceFiles,
          selectedCli,
          effectiveDocsRepo,
          settings.aiModel
        );
        setMemoryNote(note);
        setMemoryDraft(note.body);
        setMemoryEditing(false);
        setMemoryOpen(true);
        useAppStore.getState().finishAiTask(note.relPath, effectiveDocsRepo ?? codeTargetRepo ?? docsTargetRepo);
        showToast(`Saved ${useMode} memory to ${note.relPath}`);
      }
    } catch (err) {
      useAppStore.getState().failAiTask(String(err));
      appendDebugLog("agent", "error", String(err));
      showToast(String(err));
    } finally {
      setGenerating(false);
    }
  };

  const hitTest2D = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cam = camera2DRef.current;
    const wx = (clientX - rect.left - cam.x) / cam.zoom;
    const wy = (clientY - rect.top - cam.y) / cam.zoom;
    const list = nodeRects2DRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h) {
        return r.id;
      }
    }
    return null;
  };

  const hitTest3D = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const list = nodeRects3DRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) {
        return r.id;
      }
    }
    return null;
  };

  const drillIntoNode = (node: SysNode) => {
    if (currentCrumb.kind === "system") {
      const targetRepo = node.repoPath ?? (node.layer === 1 ? activeRepo : null);
      if (targetRepo) {
        void enterElementInternals(targetRepo, node.label, node.scopePath ?? null);
        return;
      }
      setFocusNodeId(node.id);
      setSelectedNodeId(node.id);
      syncCamera2D({ x: 0, y: 0, zoom: 1 });
      return;
    }

    if (node.drillTarget && activeDrillRepo) {
      const elName = currentCrumb.elementName;
      void enterHandlerLogic(activeDrillRepo, elName, node.drillTarget, node.label);
      return;
    }

    // Otherwise start tracing execution from this node!
    startTraceFrom(node.id);
  };

  const selectedSysNode =
    visibleTopology.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const focusedSysNode =
    focusNodeId ? visibleTopology.nodes.find((n) => n.id === focusNodeId) ?? null : null;

  const availableClis = clis.filter((c) => c.available);
  const legendRoles: SysRole[] =
    currentCrumb.kind === "system"
      ? (["client", "service", "cli", "database", "queue", "cloud", "docs"] as SysRole[]).filter(
          (r) => visibleTopology.nodes.some((n) => n.role === r)
        )
      : ["trigger", "decision", "step", "io", "error", "output"];

  const ctxNode = ctxMenu?.nodeId
    ? visibleTopology.nodes.find((n) => n.id === ctxMenu.nodeId) ?? null
    : null;

  const ctxItems: ContextMenuItem[] = useMemo(() => {
    if (!ctxMenu) return [];
    const copyText = (text: string, what: string) => {
      void navigator.clipboard?.writeText(text);
      showToast(`Copied ${what}`);
    };

    if (ctxNode) {
      const items: ContextMenuItem[] = [];
      if (currentCrumb.kind === "system") {
        const targetRepo = ctxNode.repoPath ?? (ctxNode.layer === 1 ? activeRepo : null);
        if (targetRepo) {
          items.push({
            id: "inspect-internals",
            label: "Inspect Internals",
            hint: "2×Click",
            icon: <GitBranch size={13} />,
            onSelect: () => void enterElementInternals(targetRepo, ctxNode.label, ctxNode.scopePath ?? null),
          });
          items.push({
            id: "open-c4",
            label: "Open in C4 Context",
            icon: <Boxes size={13} />,
            onSelect: () => void openRepo(targetRepo, "c4Context"),
          });
        }
        items.push({
          id: "focus-layer",
          label: focusNodeId === ctxNode.id ? "Show All Nodes" : "Focus Connections",
          icon: <Layers size={13} />,
          onSelect: () => {
            setFocusNodeId(focusNodeId === ctxNode.id ? null : ctxNode.id);
            syncCamera2D({ x: 0, y: 0, zoom: 1 });
          },
        });
      } else if (ctxNode.drillTarget && activeDrillRepo) {
        items.push({
          id: "drill-logic",
          label: currentCrumb.kind === "internals" ? "Inspect Logic Flow" : "Drill into Helper",
          hint: "2×Click",
          icon: <GitBranch size={13} />,
          onSelect: () =>
            void enterHandlerLogic(activeDrillRepo, currentCrumb.elementName, ctxNode.drillTarget!, ctxNode.label),
        });
      }

      items.push({
        id: "trace-here",
        label: "Trace Execution from Here",
        icon: <Play size={13} />,
        onSelect: () => startTraceFrom(ctxNode.id, null),
      });
      items.push({
        id: "trace-with-inputs",
        label: "Trace Execution with Inputs...",
        icon: <Code2 size={13} />,
        onSelect: () => openInputsForTrace(ctxNode.id),
      });

      if (activeDrillRepo && currentCrumb.kind !== "system") {
        items.push({
          id: "open-c4-subject",
          label: "Open Subject in C4",
          icon: <Boxes size={13} />,
          onSelect: () => void openRepo(activeDrillRepo, "c4Context"),
        });
      }

      if (memoryNote) {
        items.push({
          id: "view-memory",
          label: `View Explanation (${memoryNote.mode})`,
          hint: memoryNote.isStale ? "Stale" : "Fresh",
          icon: <BookOpen size={13} />,
          dividerBefore: true,
          onSelect: () => setMemoryOpen(true),
        });
      }

      if (availableClis.length > 0 && (activeDrillRepo ?? activeRepo)) {
        const aiModes: Array<{ mode: ExplainMode; label: string }> = [
          { mode: "summary", label: "AI: Executive Summary" },
          { mode: "logic-flow", label: "AI: Visual Logic Flow" },
          { mode: "audit", label: "AI: Failure & Edge-Case Audit" },
          { mode: "contracts", label: "AI: Data & Contracts Map" },
          { mode: "walkthrough", label: "AI: Onboarding Walkthrough" },
        ];
        aiModes.forEach((m, idx) => {
          items.push({
            id: `ai-explain-${m.mode}`,
            label: m.label,
            icon: <Sparkles size={13} />,
            dividerBefore: idx === 0 && !memoryNote,
            onSelect: () => {
              setExplainMode(m.mode);
              void handleGenerate(m.mode);
            },
          });
        });
      }

      const openTarget =
        ctxNode.repoPath ??
        (ctxNode.filePath && activeDrillRepo
          ? `${activeDrillRepo.replace(/[\\/]+$/, "")}\\${ctxNode.filePath.replace(/\//g, "\\")}`
          : null);
      if (openTarget) {
        items.push({
          id: "open-folder",
          label: ctxNode.filePath ? "Reveal File in Explorer" : "Open Folder in Explorer",
          icon: <FolderOpen size={13} />,
          onSelect: () => void dcosmosBridge.openExternalApp(openTarget, "explorer"),
        });
      }

      const loc = ctxNode.filePath
        ? `${ctxNode.filePath}${ctxNode.lineStart ? `:${ctxNode.lineStart}` : ""}`
        : ctxNode.repoPath ?? ctxNode.label;
      items.push({
        id: "copy-ref",
        label: ctxNode.filePath ? "Copy File Location" : "Copy Name / Path",
        icon: <Copy size={13} />,
        dividerBefore: !openTarget && availableClis.length === 0,
        onSelect: () => copyText(loc, ctxNode.filePath ? "file location" : "name"),
      });

      return items;
    }

    // Empty canvas context menu
    const bgItems: ContextMenuItem[] = [
      ...(selectedNodeId
        ? [
            {
              id: "clear-sel",
              label: "Clear Selection (Esc)",
              icon: <RotateCcw size={13} />,
              onSelect: () => setSelectedNodeId(null),
            },
          ]
        : []),
      {
        id: "trace-entry",
        label: activeTrace ? "Stop Trace" : "Trace from Entry",
        icon: activeTrace ? <Pause size={13} /> : <Play size={13} />,
        onSelect: () => {
          if (activeTrace) {
            setTraceSeedId(null);
            setTracePlaying(false);
            setTraceStepIdx(0);
            setActiveTraceInputs(null);
          } else {
            startTraceFrom(undefined, null);
          }
        },
      },
      {
        id: "trace-entry-inputs",
        label: "Trace Execution with Inputs...",
        icon: <Code2 size={13} />,
        onSelect: () => openInputsForTrace(),
      },
      {
        id: "toggle-mode",
        label: renderMode === "3d" ? "Switch to 2D View" : "Switch to 3D View",
        icon: renderMode === "3d" ? <Layers size={13} /> : <Box size={13} />,
        onSelect: () => {
          setShowMarkdown(false);
          setRenderMode(renderMode === "3d" ? "2d" : "3d");
        },
      },
      {
        id: "reset-view",
        label: "Reset Camera & Layout",
        icon: <RotateCcw size={13} />,
        onSelect: () => {
          if (renderMode === "3d") {
            syncOrbit({ yaw: -0.45, pitch: 0.48, zoom: 1 });
          } else {
            syncCamera2D({ x: 0, y: 0, zoom: 1 });
            setNodeOffsets({});
          }
        },
      },
    ];
    if (memoryNote) {
      bgItems.push({
        id: "bg-view-memory",
        label: `View Explanation (${memoryNote.mode})`,
        hint: memoryNote.isStale ? "Stale" : "Fresh",
        icon: <BookOpen size={13} />,
        dividerBefore: true,
        onSelect: () => setMemoryOpen(true),
      });
    }
    if (availableClis.length > 0 && (activeDrillRepo ?? activeRepo)) {
      const aiModes: Array<{ mode: ExplainMode; label: string }> = [
        { mode: "summary", label: "AI: Executive Summary" },
        { mode: "logic-flow", label: "AI: Visual Logic Flow" },
        { mode: "audit", label: "AI: Failure & Edge-Case Audit" },
        { mode: "contracts", label: "AI: Data & Contracts Map" },
        { mode: "walkthrough", label: "AI: Onboarding Walkthrough" },
      ];
      aiModes.forEach((m, idx) => {
        bgItems.push({
          id: `bg-ai-${m.mode}`,
          label: m.label,
          icon: <Sparkles size={13} />,
          dividerBefore: idx === 0 && !memoryNote,
          onSelect: () => {
            setExplainMode(m.mode);
            void handleGenerate(m.mode);
          },
        });
      });
    }
    if (drillStack.length > 1) {
      bgItems.push({
        id: "up-level",
        label: `Up to ${drillStack[drillStack.length - 2].label}`,
        dividerBefore: true,
        icon: <ChevronRight size={13} style={{ transform: "rotate(180deg)" }} />,
        onSelect: () => void jumpToCrumb(drillStack.length - 2),
      });
    }
    bgItems.push({
      id: "fullscreen",
      label: isFullscreen ? "Exit Full Screen" : "Full Screen",
      dividerBefore: drillStack.length <= 1,
      icon: isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />,
      onSelect: () => setIsFullscreen((v) => !v),
    });
    return bgItems;
  }, [
    ctxMenu,
    ctxNode,
    currentCrumb,
    activeRepo,
    activeDrillRepo,
    focusNodeId,
    availableClis.length,
    memoryNote,
    activeTrace,
    renderMode,
    drillStack,
    isFullscreen,
    enterElementInternals,
    enterHandlerLogic,
    openRepo,
    startTraceFrom,
    openInputsForTrace,
    jumpToCrumb,
    showToast,
  ]);

  return (
    <div className="canvas-stack">
      <div className="system-projects-strip">
        <div className="sys-breadcrumbs" aria-label="System depth navigation">
          {drillStack.map((crumb, idx) => {
            const isLast = idx === drillStack.length - 1;
            return (
              <React.Fragment key={`${crumb.kind}_${idx}_${crumb.label}`}>
                {idx > 0 && <ChevronRight size={12} className="sys-crumb-sep" />}
                <button
                  className={`sys-crumb-btn${isLast ? " active" : ""}`}
                  onClick={() => void jumpToCrumb(idx)}
                  disabled={isLast}
                >
                  {idx === 0 && activeGroup ? `System · ${activeGroup.name}` : crumb.label}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        <span className="template-badge">
          {showDrillLoader ? "Inspecting…" : activeTopology.badge}
        </span>

        <div className="view-mode-actions">
          <input
            ref={quickFilterRef}
            className="sys-quick-filter"
            value={quickFilter}
            onChange={(e) => setQuickFilter(e.target.value)}
            placeholder="/ Filter…"
            aria-label="Filter system nodes"
          />

          <div className="orbit-switcher">
            <button
              className={`orbit-btn ${renderMode === "2d" && !showMarkdown ? "active" : ""}`}
              onClick={() => {
                setShowMarkdown(false);
                setRenderMode("2d");
              }}
            >
              <Layers size={10} /> 2D
            </button>
            <button
              className={`orbit-btn ${renderMode === "3d" && !showMarkdown ? "active" : ""}`}
              onClick={() => {
                setShowMarkdown(false);
                setRenderMode("3d");
              }}
            >
              <Box size={10} /> 3D
            </button>
          </div>

          <div style={{ position: "relative" }}>
            <button
              className={`ghost-btn${viewMenuOpen ? " active" : ""}`}
              title="View options (Zones/Roles, Diff Mode, Docs Root)"
              onClick={() => setViewMenuOpen((v) => !v)}
            >
              <span>View ▾</span>
            </button>
            {viewMenuOpen && (
              <div className="sys-view-popover" onMouseLeave={() => setViewMenuOpen(false)}>
                {currentCrumb.kind === "system" && (
                  <div className="sys-popover-row">
                    <span>Group By</span>
                    <div className="orbit-switcher">
                      <button
                        className={`orbit-btn ${groupMode === "projects" ? "active" : ""}`}
                        onClick={() => setGroupMode("projects")}
                      >
                        Projects
                      </button>
                      <button
                        className={`orbit-btn ${groupMode === "zones" ? "active" : ""}`}
                        onClick={() => setGroupMode("zones")}
                      >
                        Zones
                      </button>
                      <button
                        className={`orbit-btn ${groupMode === "roles" ? "active" : ""}`}
                        onClick={() => setGroupMode("roles")}
                      >
                        Roles
                      </button>
                    </div>
                  </div>
                )}
                <div className="sys-popover-row">
                  <span>Tech Badges</span>
                  <div className="orbit-switcher">
                    <button
                      className={`orbit-btn ${showTechBadges ? "active" : ""}`}
                      onClick={() => void updateSettings({ showTechBadges: true })}
                    >
                      On
                    </button>
                    <button
                      className={`orbit-btn ${!showTechBadges ? "active" : ""}`}
                      onClick={() => void updateSettings({ showTechBadges: false })}
                    >
                      Off
                    </button>
                  </div>
                </div>
                {totalWorkspaceDirty > 0 && (
                  <div className="sys-popover-row">
                    <span>Diff (D)</span>
                    <div className="orbit-switcher">
                      <button
                        className={`orbit-btn ${previewMode === "live-diff" ? "active" : ""}`}
                        onClick={() => setPreviewMode("live-diff")}
                      >
                        Live+Diff
                      </button>
                      <button
                        className={`orbit-btn ${previewMode === "head" ? "active" : ""}`}
                        onClick={() => setPreviewMode("head")}
                      >
                        HEAD
                      </button>
                    </div>
                  </div>
                )}
                {currentCrumb.kind !== "system" && aiFlowRaw && (
                  <div className="sys-popover-row">
                    <span>Source</span>
                    <div className="orbit-switcher">
                      <button
                        className={`orbit-btn ${!useAiFlowOverlay ? "active" : ""}`}
                        onClick={() => setUseAiFlowOverlay(false)}
                      >
                        Live Code
                      </button>
                      <button
                        className={`orbit-btn ${useAiFlowOverlay ? "active" : ""}`}
                        onClick={() => setUseAiFlowOverlay(true)}
                      >
                        AI Flow
                      </button>
                    </div>
                  </div>
                )}
                {activeAiDocPath && (
                  <button
                    className="ghost-btn"
                    style={{ width: "100%", justifyContent: "flex-start" }}
                    onClick={() => {
                      setShowMarkdown((v) => !v);
                      setViewMenuOpen(false);
                    }}
                  >
                    <FileText size={11} /> {showMarkdown ? "Back to Diagram" : "View Markdown Source"}
                  </button>
                )}
                {systemDocsRepo && (
                  <button
                    className="ghost-btn"
                    style={{ width: "100%", justifyContent: "flex-start" }}
                    onClick={() => {
                      setViewMenuOpen(false);
                      setSettingsOpen(true, "docs");
                    }}
                  >
                    <BookOpen size={11} /> Docs: {systemDocsRepo.split(/[\\/]/).filter(Boolean).pop() ?? systemDocsRepo}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Single contextual status pill (silent when clean!) */}
          {commitDrift && (commitDrift.totalImpactedArtifacts > 0 || commitDrift.totalCommitsAhead > 0) ? (
            <button
              className={`ghost-btn commit-drift-pill ${
                commitDrift.totalImpactedArtifacts > 0 ? "is-stale" : "is-ahead"
              }`}
              disabled={syncingDrift}
              title={commitDrift.message}
              onClick={() => void handleSyncImpacted()}
            >
              <RefreshCw size={11} className={syncingDrift ? "spin" : ""} />
              <span>
                {syncingDrift
                  ? "Syncing…"
                  : commitDrift.totalImpactedArtifacts > 0
                  ? `Sync (${commitDrift.totalImpactedArtifacts})`
                  : `+${commitDrift.totalCommitsAhead} · Sync`}
              </span>
            </button>
          ) : totalWorkspaceDirty > 0 ? (
            <button
              className={`ghost-btn wip-preview-pill${wipDrawerOpen ? " active" : ""}`}
              title="Preview uncommitted working-tree impact (read-only; docs sync on commit)"
              onClick={() => {
                setMemoryOpen(false);
                setWipDrawerOpen((v) => !v);
              }}
            >
              <Activity size={11} />
              <span>WIP ({totalWorkspaceDirty})</span>
              {wipLoading && <RefreshCw size={10} className="spin" />}
            </button>
          ) : null}

          {visibleTopology.nodes.length >= 2 && (
            <button
              className="ghost-btn"
              title="Open Request Journey Studio in a dedicated window"
              onClick={() => launchJourneyStudio()}
            >
              <Route size={11} />
              <span>Journey</span>
            </button>
          )}

          {(currentCrumb.kind !== "system" || Boolean(selectedNodeId) || Boolean(activeTrace)) && (
            <button
              className={`ghost-btn ${activeTrace ? "active" : ""}`}
              title="Trace execution path from trigger or selected node"
              onClick={() => {
                if (activeTrace) {
                  setTracePlaying((p) => !p);
                } else {
                  startTraceFrom(undefined, activeTraceInputs);
                }
              }}
            >
              {tracePlaying ? <Pause size={11} /> : <Play size={11} />}
              <span>{activeTrace ? (tracePlaying ? "Pause" : "Play") : "Trace"}</span>
            </button>
          )}

          <button
            className={`ghost-btn ${memoryOpen ? "active" : ""}${memoryNote ? " has-memory" : ""}`}
            title="Open Memory & AI Explanation Drawer (.dcosmos/notes/)"
            onClick={() => {
              setWipDrawerOpen(false);
              setMemoryOpen((v) => !v);
            }}
          >
            <BookOpen size={12} />
            <span>Memory &amp; AI</span>
            {memoryNote && (
              <span
                className={`memory-status-dot ${memoryNote.isStale ? "stale" : "fresh"}`}
              />
            )}
          </button>

          <button
            className="icon-btn"
            title="Pop out System Architecture into a detached window"
            onClick={() => void dcosmosBridge.openSystemWindow(activeDrillRepo ?? activeRepo)}
          >
            <ExternalLink size={13} />
          </button>
          <button
            className="icon-btn"
            title={isFullscreen ? "Exit Full Screen (Esc)" : "Full Screen System Architecture"}
            onClick={() => setIsFullscreen((v) => !v)}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>

      {/* Contextual commit-drift / schema status banner with 1-click AI doc update */}
      {!driftBannerDismissed &&
        currentCrumb.kind === "system" &&
        (() => {
          // Only ask to update canonical docs when Git HEAD has actually moved ahead (commitsAhead > 0).
          // Uncommitted working-tree edits are shown via the read-only WIP Preview pill & drawer instead.
          const movedProjects = (commitDrift?.projects ?? []).filter(
            (p) => p.commitsAhead > 0 || p.staleNotes.length > 0 || p.topologyImpacted
          );
          const hasDrift =
            Boolean(commitDrift) &&
            (commitDrift!.totalCommitsAhead > 0 || commitDrift!.totalImpactedArtifacts > 0);
          const showSchemaNotice =
            systemTopology.source === "auto-baseline" || forceShowArchDoc;
          if (!hasDrift && !showSchemaNotice) return null;

          return (
            <div className={`sys-drift-banner${hasDrift ? " has-drift" : ""}`}>
              <div className="sys-drift-banner-text">
                {hasDrift ? (
                  <>
                    <Sparkles size={13} className="sys-drift-icon" />
                    <span>
                      <strong>New commits since last anchored doc:</strong>{" "}
                      {movedProjects
                        .slice(0, 3)
                        .map((p) => `${p.name} (+${p.commitsAhead} commit${p.commitsAhead === 1 ? "" : "s"})`)
                        .join(", ")}
                      {movedProjects.length > 3 ? ` +${movedProjects.length - 3} more` : ""}
                      {commitDrift && commitDrift.totalImpactedArtifacts > 0
                        ? ` · ${commitDrift.totalImpactedArtifacts} doc(s) impacted`
                        : ""}
                    </span>
                  </>
                ) : systemTopology.skippedSingleProjectDoc ? (
                  <>
                    <FileText size={13} className="sys-drift-icon" />
                    <span>
                      Loaded <code>docs/architecture.md</code> only covers one subproject, so showing
                      the full workspace overview. Generate a unified workspace schema or preview
                      the existing file.
                    </span>
                  </>
                ) : forceShowArchDoc ? (
                  <>
                    <FileText size={13} className="sys-drift-icon" />
                    <span>
                      Viewing single-project <code>docs/architecture.md</code> inside{" "}
                      <strong>{activeGroup?.name ?? "workspace"}</strong>.
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles size={13} className="sys-drift-icon" />
                    <span>
                      Showing auto-generated baseline (no saved <code>docs/architecture.md</code>{" "}
                      schema yet). Generate a zone-aware schema with AI to anchor commits and track
                      drift.
                    </span>
                  </>
                )}
              </div>
              <div className="sys-drift-banner-actions">
                {systemTopology.skippedSingleProjectDoc && (
                  <button className="ghost-btn" onClick={() => setForceShowArchDoc(true)}>
                    View Existing Schema
                  </button>
                )}
                {forceShowArchDoc && (
                  <button className="ghost-btn" onClick={() => setForceShowArchDoc(false)}>
                    Back to Full Workspace
                  </button>
                )}
                {hasDrift && (
                  <button
                    className="ghost-btn"
                    disabled={syncingDrift}
                    onClick={() => void handleSyncImpacted(false)}
                  >
                    <RefreshCw size={11} className={syncingDrift ? "spin" : ""} /> Sync Anchors
                  </button>
                )}
                {availableClis.length > 0 && (
                  <button
                    className="primary-sm"
                    disabled={syncingDrift || generating}
                    onClick={() =>
                      hasDrift ? void handleSyncImpacted(true) : void handleGenerate("logic-flow")
                    }
                  >
                    <Sparkles size={11} />
                    {syncingDrift || generating
                      ? "Updating…"
                      : hasDrift
                      ? `Update Docs with AI (${selectedCli})`
                      : `Generate Schema with AI (${selectedCli})`}
                  </button>
                )}
                <button
                  className="icon-btn"
                  title="Dismiss"
                  onClick={() => setDriftBannerDismissed(true)}
                >
                  ×
                </button>
              </div>
            </div>
          );
        })()}

      {/* Quick handler & bindings bar at Element Internals depth */}
      {currentCrumb.kind === "internals" && internalsData && (
        <div className="sys-internals-bar">
          <span className="sys-bar-label">
            <Zap size={11} /> Handlers:
          </span>
          {internalsData.handlers.length === 0 ? (
            <span className="muted-sm">No entrypoints detected yet — try Explain Logic</span>
          ) : (
            internalsData.handlers.slice(0, 8).map((h) => (
              <button
                key={h.id}
                className="sys-pill-btn"
                title={`${h.filePath}:${h.lineStart} — ${h.summary}`}
                onClick={() =>
                  void enterHandlerLogic(
                    internalsData.repoRoot,
                    internalsData.elementName,
                    h.id,
                    h.name
                  )
                }
              >
                <GitBranch size={10} /> {h.name}()
              </button>
            ))
          )}
          {internalsData.bindings.length > 0 && (
            <>
              <span className="sys-bar-sep">|</span>
              <span className="sys-bar-label">Bindings:</span>
              {internalsData.bindings.slice(0, 6).map((b) => {
                const tech = showTechBadges ? lookupBindingTech(b.kind, b.name) : null;
                const chipLabel = `${b.kind.toUpperCase()}: ${b.name}`;
                return tech ? (
                  <TechBadge
                    key={b.name}
                    entry={tech}
                    displayLabel={chipLabel}
                    compact
                    className="sys-binding-chip"
                  />
                ) : (
                  <span key={b.name} className="sys-binding-chip" title={b.detail}>
                    {chipLabel}
                  </span>
                );
              })}
            </>
          )}
        </div>
      )}

      {showMarkdown && effectiveDocsRepo && activeAiDocPath ? (
        <div className="parallel-pane">
          <DocReaderView
            repoPath={effectiveDocsRepo}
            docRelPath={activeAiDocPath}
            onBack={() => setShowMarkdown(false)}
            onPopOut={() => void dcosmosBridge.openDocWindow(effectiveDocsRepo, activeAiDocPath)}
          />
        </div>
      ) : (
        <div
          ref={containerRef}
          className={`canvas-wrapper${isFullscreen ? " is-fullscreen" : ""}${
            activeJourney && activeJourneyStep ? " has-journey" : ""
          }`}
        >
          {showDrillLoader && (
            <>
              <LoadingBar label={loadingDrillLabel} />
              <LoaderPill message={loadingDrillLabel} />
            </>
          )}
          <canvas
            ref={canvasRef}
            className={`blueprint-canvas${hoveredNodeId ? " is-hovering-node" : ""}`}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              setCtxMenu(null);
              if (renderMode === "3d") {
                const hitId = hitTest3D(e.clientX, e.clientY);
                if (hitId) setSelectedNodeId(hitId);
                dragRef.current = {
                  mode: "orbit",
                  x: e.clientX,
                  y: e.clientY,
                  yaw: targetOrbitRef.current.yaw,
                  pitch: targetOrbitRef.current.pitch,
                };
                return;
              }
              const hitId = hitTest2D(e.clientX, e.clientY);
              if (hitId) {
                setSelectedNodeId(hitId);
                const cur = nodeOffsets[hitId] ?? { x: 0, y: 0 };
                dragRef.current = {
                  mode: "node2d",
                  nodeId: hitId,
                  x: e.clientX,
                  y: e.clientY,
                  ox: cur.x,
                  oy: cur.y,
                };
              } else {
                dragRef.current = {
                  mode: "pan2d",
                  x: e.clientX,
                  y: e.clientY,
                  cx: targetCamera2DRef.current.x,
                  cy: targetCamera2DRef.current.y,
                };
              }
            }}
            onMouseMove={(e) => {
              const d = dragRef.current;
              if (!d) {
                const hitId =
                  renderMode === "3d"
                    ? hitTest3D(e.clientX, e.clientY)
                    : hitTest2D(e.clientX, e.clientY);
                if (hoveredNodeIdRef.current !== hitId) {
                  hoveredNodeIdRef.current = hitId;
                  setHoveredNodeId(hitId);
                  scheduleDrawRef.current();
                }
                return;
              }
              if (d.mode === "orbit") {
                syncOrbit({
                  ...targetOrbitRef.current,
                  yaw: d.yaw + (e.clientX - d.x) * 0.008,
                  pitch: Math.max(-1.3, Math.min(1.3, d.pitch + (e.clientY - d.y) * 0.006)),
                });
              } else if (d.mode === "pan2d") {
                syncCamera2D(
                  {
                    ...targetCamera2DRef.current,
                    x: d.cx + (e.clientX - d.x),
                    y: d.cy + (e.clientY - d.y),
                  },
                  true
                );
              } else if (d.mode === "node2d") {
                const zoom = Math.max(0.1, camera2DRef.current.zoom);
                const dx = (e.clientX - d.x) / zoom;
                const dy = (e.clientY - d.y) / zoom;
                setNodeOffsets((prev) => ({
                  ...prev,
                  [d.nodeId]: { x: d.ox + dx, y: d.oy + dy },
                }));
              }
            }}
            onMouseUp={() => {
              dragRef.current = null;
            }}
            onMouseLeave={() => {
              dragRef.current = null;
              if (hoveredNodeIdRef.current !== null) {
                hoveredNodeIdRef.current = null;
                setHoveredNodeId(null);
              }
            }}
            onDoubleClick={(e) => {
              const hitId =
                renderMode === "3d"
                  ? hitTest3D(e.clientX, e.clientY)
                  : hitTest2D(e.clientX, e.clientY);
              if (!hitId) {
                if (selectedNodeId) setSelectedNodeId(null);
                return;
              }
              const node = visibleTopology.nodes.find((n) => n.id === hitId);
              if (node) drillIntoNode(node);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              const container = containerRef.current;
              if (!container) return;
              const rect = container.getBoundingClientRect();
              const hitId =
                renderMode === "3d"
                  ? hitTest3D(e.clientX, e.clientY)
                  : hitTest2D(e.clientX, e.clientY);
              if (hitId) {
                setSelectedNodeId(hitId);
              }
              setCtxMenu({
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
                nodeId: hitId,
              });
            }}
            onWheel={(e) => {
              e.preventDefault();
              const factor = e.deltaY < 0 ? 1.12 : 0.89;
              if (renderMode === "3d") {
                syncOrbit({
                  ...targetOrbitRef.current,
                  zoom: Math.max(0.25, Math.min(4.5, targetOrbitRef.current.zoom * factor)),
                });
              } else {
                const rect = e.currentTarget.getBoundingClientRect();
                const sx = e.clientX - rect.left;
                const sy = e.clientY - rect.top;
                syncCamera2D(
                  zoomCameraAtPoint(
                    targetCamera2DRef.current,
                    targetCamera2DRef.current.zoom * factor,
                    sx,
                    sy,
                    0.2,
                    4.5
                  )
                );
              }
            }}
          />

          {traceInputsOpen && (
            <div className="trace-inputs-panel">
              <div className="trace-inputs-header">
                <span className="trace-inputs-title">
                  <Code2 size={12} /> Trace Inputs
                  {logicData ? ` · ${logicData.handlerName}()` : ""}
                </span>
                <button
                  className="icon-btn"
                  onClick={() => setTraceInputsOpen(false)}
                  title="Close Inputs Panel"
                >
                  ×
                </button>
              </div>
              <div className="trace-inputs-body">
                {Object.keys(paramDrafts).length === 0 ? (
                  <div className="muted-sm">
                    No typed parameters detected; add custom input keys below to test branches.
                  </div>
                ) : (
                  Object.entries(paramDrafts).map(([name, val]) => {
                    const spec = logicData?.params?.find((p) => p.name === name);
                    return (
                      <label key={name} className="trace-param-row">
                        <span className="trace-param-label">
                          <span>{name}</span>
                          {spec?.typeHint && (
                            <span className="trace-param-type">{spec.typeHint}</span>
                          )}
                        </span>
                        <input
                          className="trace-param-input"
                          value={val}
                          onChange={(e) =>
                            setParamDrafts((prev) => ({ ...prev, [name]: e.target.value }))
                          }
                          placeholder="JSON, boolean, number, or string"
                        />
                      </label>
                    );
                  })
                )}
              </div>
              <div className="trace-inputs-actions">
                <button
                  className="ghost-btn"
                  onClick={() => {
                    const key = window.prompt("Parameter or variable name (e.g. allowed, score):");
                    if (key?.trim()) {
                      setParamDrafts((prev) => ({ ...prev, [key.trim()]: "true" }));
                    }
                  }}
                >
                  + Param
                </button>
                <button
                  className="primary-sm"
                  onClick={() => runTraceWithDraftInputs()}
                >
                  <Play size={11} /> Run Trace with Inputs
                </button>
              </div>
            </div>
          )}

          {!traceInputsOpen && (memoryNote || aiFlowRaw) && (
            <button
              className={`canvas-explanation-pill${memoryOpen ? " active" : ""}${
                memoryNote?.isStale ? " is-stale" : ""
              }`}
              title={
                memoryNote
                  ? `Open ${memoryNote.mode} explanation (${memoryNote.relPath})`
                  : `Open AI Logic doc (${activeAiDocPath})`
              }
              onClick={() => {
                if (memoryNote) {
                  setMemoryOpen((v) => !v);
                } else if (activeAiDocPath) {
                  setShowMarkdown(true);
                }
              }}
            >
              <span className="canvas-exp-icon">
                <BookOpen size={14} />
              </span>
              <span className="canvas-exp-text">
                <strong>{memoryOpen ? "Hide Explanation" : "View Explanation"}</strong>
                <small>
                  {memoryNote
                    ? `${memoryNote.mode.toUpperCase()} · ${memoryNote.isStale ? "Stale" : "Fresh"}`
                    : "AI LOGIC FLOW"}
                </small>
              </span>
            </button>
          )}

          {wipDrawerOpen && (
            <aside className="screen-memory-drawer wip-impact-drawer" aria-label="Working-Tree Impact Preview">
              {wipLoading && <LoadingBar label="Analyzing working-tree changes" />}
              <div className="memory-drawer-header">
                <div style={{ minWidth: 0 }}>
                  <div className="memory-drawer-title">
                    <Activity size={13} /> WIP Impact Preview
                    <span className="wip-readonly-badge">Read-Only</span>
                  </div>
                  <div className="muted-sm">
                    {wipLoading && !wipReport
                      ? "Scanning uncommitted changes…"
                      : wipLoading && wipReport
                      ? `Refreshing ${wipReport.totalDirtyFiles} uncommitted file(s)…`
                      : wipReport
                      ? `${wipReport.totalDirtyFiles} uncommitted file(s) · Docs sync only on commit`
                      : `${totalWorkspaceDirty} uncommitted file(s) · Docs sync only on commit`}
                  </div>
                </div>
                <div className="wip-drawer-header-actions">
                  <button
                    className="ghost-btn"
                    title="Trace Impacted Journeys for modified code"
                    onClick={() =>
                      void dcosmosBridge.openJourneyWindow({
                        repoPath: activeDrillRepo ?? activeRepo,
                        workspacePaths: workspaces.map((w) => w.path),
                        initialTab: "impacted",
                        diffScope: "wip",
                      })
                    }
                  >
                    <Route size={11} /> Impacted Journeys
                  </button>
                  <button
                    className="icon-btn"
                    title="Refresh WIP Preview"
                    disabled={wipLoading}
                    onClick={() => setWipReloadToken((n) => n + 1)}
                  >
                    <RefreshCw size={12} className={wipLoading ? "spin" : ""} />
                  </button>
                  <button
                    className="icon-btn"
                    title="Close WIP Preview"
                    onClick={() => setWipDrawerOpen(false)}
                  >
                    ×
                  </button>
                </div>
              </div>

              <div className="wip-drawer-body">
                {wipError && (
                  <div className="inline-error">
                    <div>Failed to analyze working-tree changes: {wipError}</div>
                    <button
                      className="ghost-btn wip-retry-btn"
                      disabled={wipLoading}
                      onClick={() => setWipReloadToken((n) => n + 1)}
                    >
                      <RefreshCw size={11} className={wipLoading ? "spin" : ""} /> Retry
                    </button>
                  </div>
                )}

                {!wipReport ? (
                  wipLoading ? (
                    <div className="wip-loading-state" role="status" aria-live="polite">
                      <div className="wip-loading-banner">
                        <RefreshCw size={13} className="spin preloader-spinner" />
                        <div>
                          <strong>Computing impact preview…</strong>
                          <small>
                            Diffing {totalWorkspaceDirty} modified file(s), contracts &amp; logic flows
                          </small>
                        </div>
                      </div>
                      <div className="wip-section">
                        <div className="wip-section-title">1. Architecture &amp; Contract Deltas</div>
                        <SkeletonLines rows={2} card />
                        <SkeletonLines rows={2} card />
                      </div>
                      <div className="wip-section">
                        <div className="wip-section-title">2. Logic Flow Deltas (L2)</div>
                        <SkeletonLines rows={2} card />
                      </div>
                      <div className="wip-section">
                        <div className="wip-section-title">3. Boundary &amp; Blast Check</div>
                        <SkeletonLines rows={1} />
                      </div>
                      <div className="wip-section">
                        <div className="wip-section-title">4. Draft Doc Preview (Not Written)</div>
                        <SkeletonLines rows={2} card />
                      </div>
                    </div>
                  ) : !wipError ? (
                    <div className="muted-sm">No working-tree report available.</div>
                  ) : null
                ) : (
                  <>
                    <div className="wip-section">
                      <div className="wip-section-title">1. Architecture &amp; Contract Deltas</div>
                      {wipReport.nodeDeltas.length === 0 ? (
                        <div className="muted-sm">No structural symbol, binding, or route shifts yet.</div>
                      ) : (
                        wipReport.nodeDeltas.slice(0, 14).map((d) => (
                          <button
                            key={d.id}
                            className="wip-delta-row"
                            onClick={() => {
                              if (d.handlerId) {
                                void enterHandlerLogic(d.repoPath, d.elementName, d.handlerId, d.label);
                              } else {
                                void enterElementInternals(d.repoPath, d.elementName);
                              }
                            }}
                          >
                            <span className={`wip-state-tag state-${d.state}`}>
                              {d.state === "added" ? "+ NEW" : d.state === "removed" ? "- DEL" : "~ WIP"}
                            </span>
                            <span className="wip-delta-main">
                              <strong>{d.label}</strong>
                              <small>{d.detail}</small>
                            </span>
                          </button>
                        ))
                      )}
                    </div>

                    <div className="wip-section">
                      <div className="wip-section-title">2. Logic Flow Deltas (L2)</div>
                      {wipReport.logicDeltas.length === 0 ? (
                        <div className="muted-sm">No control-flow branch or error-path deltas detected.</div>
                      ) : (
                        wipReport.logicDeltas.slice(0, 10).map((d) => (
                          <button
                            key={d.id}
                            className="wip-delta-row"
                            onClick={() => {
                              if (d.handlerId) {
                                void enterHandlerLogic(d.repoPath, d.elementName, d.handlerId, d.label);
                              }
                            }}
                          >
                            <span className="wip-state-tag state-modified">FLOW</span>
                            <span className="wip-delta-main">
                              <strong>{d.label}</strong>
                              <small>{d.detail}</small>
                            </span>
                          </button>
                        ))
                      )}
                    </div>

                    <div className="wip-section">
                      <div className="wip-section-title">3. Boundary &amp; Blast Check</div>
                      <div className="muted-sm">
                        {wipReport.ruleViolationCount > 0
                          ? `${wipReport.ruleViolationCount} boundary rule violation(s) in .dcosmos/rules.toml`
                          : "0 boundary rule violations against .dcosmos/rules.toml"}
                      </div>
                    </div>

                    <div className="wip-section">
                      <div className="wip-section-title">4. Draft Doc Preview (Not Written)</div>
                      {wipReport.draftDocPreviews.length === 0 && wipReport.staleNotesIfCommitted.length === 0 ? (
                        <div className="muted-sm">No managed Mermaid blocks or Screen Memories affected yet.</div>
                      ) : (
                        <>
                          {wipReport.draftDocPreviews.map((p) => (
                            <div key={`${p.repoPath}:${p.relPath}:${p.blockId}`} className="wip-preview-item">
                              <strong>{p.relPath}</strong>
                              <small>{p.summary}</small>
                            </div>
                          ))}
                          {wipReport.staleNotesIfCommitted.map((n) => (
                            <div key={n} className="wip-preview-item">
                              <strong>{n}</strong>
                              <small>Memory will mark stale after commit</small>
                            </div>
                          ))}
                        </>
                      )}
                    </div>

                    <div className="wip-section">
                      <div className="wip-section-title">5. Ephemeral AI Summary (.git/dcosmos/)</div>
                      {wipReport.aiWipSummary && (
                        <pre className="logic-code-peek" style={{ maxHeight: 180 }}>
                          {wipReport.aiWipSummary}
                        </pre>
                      )}
                      {availableClis.length > 0 && (activeDrillRepo ?? activeRepo) && (
                        <button
                          className="ghost-btn"
                          disabled={explainingWip}
                          onClick={() => {
                            const rp = activeDrillRepo ?? activeRepo!;
                            setExplainingWip(true);
                            void dcosmosBridge
                              .explainWipWithCli(rp, selectedCli, settings.aiModel)
                              .then((text) => {
                                setWipReport((prev) =>
                                  prev ? { ...prev, aiWipSummary: text } : prev
                                );
                                showToast("Saved ephemeral WIP summary to .git/dcosmos/wip-preview.md");
                              })
                              .catch((err) => showToast(String(err)))
                              .finally(() => setExplainingWip(false));
                          }}
                        >
                          {explainingWip ? (
                            <RefreshCw size={11} className="spin" />
                          ) : (
                            <Sparkles size={11} />
                          )}{" "}
                          {explainingWip ? "Analyzing diff…" : `Explain WIP Changes (${selectedCli})`}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </aside>
          )}

          {memoryOpen && (
            <aside className="screen-memory-drawer" aria-label="Screen Memory Notes">
              {memoryLoading && <LoadingBar label="Loading screen memory" />}
              <div className="memory-drawer-header">
                <div className="memory-drawer-title">
                  <BookOpen size={13} />
                  <span>Memory · {currentCrumb.label}</span>
                </div>
                <button
                  className="icon-btn"
                  onClick={() => setMemoryOpen(false)}
                  title="Close Memory Drawer"
                >
                  ×
                </button>
              </div>
              <div className="memory-drawer-meta">
                {memoryLoading ? (
                  <span className="muted-sm">Loading memory note…</span>
                ) : memoryNote ? (
                  <>
                    <span className={`memory-badge ${memoryNote.isStale ? "stale" : "fresh"}`}>
                      {memoryNote.isStale ? "Stale (code changed)" : "Fresh"}
                    </span>
                    <span className="memory-mode-pill">{memoryNote.mode}</span>
                    <span className="memory-path" title={memoryNote.relPath}>
                      {memoryNote.relPath}
                    </span>
                  </>
                ) : (
                  <span className="muted-sm">
                    No memory saved for this screen yet (.dcosmos/notes/)
                  </span>
                )}
              </div>
              {availableClis.length > 0 && (
                <div className="memory-ai-bar">
                  <select
                    className="canvas-pane-select"
                    value={explainMode}
                    onChange={(e) => setExplainMode(e.target.value as ExplainMode)}
                    aria-label="AI Explanation Mode"
                  >
                    <option value="summary">Summary</option>
                    <option value="logic-flow">Logic Flow</option>
                    <option value="audit">Failure Audit</option>
                    <option value="contracts">Data &amp; Contracts</option>
                    <option value="walkthrough">Walkthrough</option>
                  </select>
                  <select
                    className="canvas-pane-select"
                    value={selectedCli}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSelectedCli(next);
                      void useAppStore.getState().updateSettings({ aiProvider: next || null });
                    }}
                    aria-label="Subscription AI CLI"
                  >
                    {availableClis.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <button
                    className="primary-sm"
                    disabled={generating || !(activeDrillRepo ?? activeRepo)}
                    onClick={() => void handleGenerate()}
                  >
                    {generating ? <RefreshCw size={11} className="spin" /> : <Sparkles size={11} />}
                    {generating ? "…" : "Explain"}
                  </button>
                </div>
              )}
              <div className="memory-drawer-body">
                {memoryLoading ? (
                  <div className="wip-loading-state" role="status" aria-live="polite">
                    <SkeletonLines rows={4} />
                    <SkeletonLines rows={3} />
                  </div>
                ) : memoryEditing || !memoryNote ? (
                  <textarea
                    className="memory-textarea"
                    value={memoryDraft}
                    onChange={(e) => setMemoryDraft(e.target.value)}
                    placeholder="Write notes for this screen, or click Explain with AI to generate a Summary, Audit, Contract Map, or Walkthrough..."
                  />
                ) : (
                  <div className="memory-rendered">
                    {memoryNote.body.split(/\r?\n/).map((line, i) => {
                      const t = line.trim();
                      if (!t) return <div key={i} className="memory-md-spacer" />;
                      if (t.startsWith("### ")) {
                        return (
                          <h4 key={i} className="memory-md-h4">
                            {t.slice(4)}
                          </h4>
                        );
                      }
                      if (t.startsWith("## ")) {
                        return (
                          <h3 key={i} className="memory-md-h3">
                            {t.slice(3)}
                          </h3>
                        );
                      }
                      if (t.startsWith("# ")) {
                        return (
                          <h2 key={i} className="memory-md-h2">
                            {t.slice(2)}
                          </h2>
                        );
                      }
                      if (t.startsWith("- ") || t.startsWith("* ")) {
                        return (
                          <div key={i} className="memory-md-li">
                            • {t.slice(2).replace(/\*\*/g, "")}
                          </div>
                        );
                      }
                      return (
                        <p key={i} className="memory-md-p">
                          {t.replace(/\*\*/g, "")}
                        </p>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="memory-drawer-actions">
                {memoryEditing || !memoryNote ? (
                  <button
                    className="primary-sm"
                    disabled={memorySaving || !memoryDraft.trim()}
                    onClick={() => void handleSaveMemory()}
                  >
                    <Save size={11} /> {memorySaving ? "Saving…" : "Save Note"}
                  </button>
                ) : (
                  <button className="ghost-btn" onClick={() => setMemoryEditing(true)}>
                    Edit Note
                  </button>
                )}
                {availableClis.length > 0 && (
                  <button
                    className="ghost-btn"
                    disabled={generating}
                    onClick={() => void handleGenerate(explainMode)}
                  >
                    {generating ? <RefreshCw size={11} className="spin" /> : <Sparkles size={11} />}{" "}
                    {generating
                      ? "Generating…"
                      : memoryNote
                      ? "Refresh with AI"
                      : "Generate with AI"}
                  </button>
                )}
              </div>
            </aside>
          )}

          {sliceSummary && focusedSysNode && (
            <div className="slice-brief-card">
              <div className="slice-brief-header">
                <strong>Slice: {focusedSysNode.label}</strong>
                <button
                  className="icon-btn"
                  onClick={() => {
                    setFocusNodeId(null);
                    syncCamera2D({ x: 0, y: 0, zoom: 1 });
                  }}
                  title="Exit System Slice"
                >
                  ×
                </button>
              </div>
              <div className="slice-brief-meta">
                {sliceSummary.nodes} nodes · {sliceSummary.edges} edges · {sliceSummary.crossZoneEdges} cross-zone
              </div>
              <div className="slice-zones-row">
                {sliceSummary.zones.map((z) => (
                  <span key={z} className="sys-binding-chip">
                    {z}
                  </span>
                ))}
              </div>
              <div className="orbit-switcher" style={{ marginTop: 6 }}>
                {([1, 2, "full"] as const).map((h) => (
                  <button
                    key={String(h)}
                    className={`orbit-btn ${sliceHops === h ? "active" : ""}`}
                    onClick={() => setSliceHops(h)}
                  >
                    {h === "full" ? "Full Chain" : `${h} hop${h === 1 ? "" : "s"}`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedSysNode && (
            <div className="node-floating-card logic-inspector-card">
              <div className="logic-card-header">
                <span
                  className="logic-role-pill"
                  style={{
                    color: ROLE_META[selectedSysNode.role].color,
                    borderColor: `${ROLE_META[selectedSysNode.role].color}66`,
                  }}
                >
                  {displayRoleLabel(selectedSysNode)}
                </span>
                {selectedSysNode.filePath && (
                  <span className="logic-file-loc">
                    {selectedSysNode.filePath}
                    {selectedSysNode.lineStart ? `:${selectedSysNode.lineStart}` : ""}
                  </span>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 20, height: 20, marginLeft: "auto", flexShrink: 0 }}
                  title="Clear selection (Esc)"
                  aria-label="Clear selection"
                  onClick={() => setSelectedNodeId(null)}
                >
                  ×
                </button>
              </div>
              <div className="node-card-title">{selectedSysNode.label}</div>
              <div className="node-card-sub">{selectedSysNode.subtitle}</div>
              {showTechBadges && (
                <TechBadgeRow
                  entries={detectTechnologies({
                    label: selectedSysNode.label,
                    subtitle: selectedSysNode.subtitle,
                    icon: selectedSysNode.icon,
                    role: selectedSysNode.role,
                    zone: selectedSysNode.zone,
                    paths: selectedSysNode.filePath ? [selectedSysNode.filePath] : [],
                    bindings: selectedSysNode.bindings,
                    limit: 5,
                  })}
                  compact
                />
              )}

              {selectedSysNode.bindings && selectedSysNode.bindings.length > 0 && (
                <div className="logic-bindings-row">
                  {selectedSysNode.bindings.map((b) => {
                    const kind = b.split(/[:\s]/)[0] ?? b;
                    const tech = showTechBadges ? lookupBindingTech(kind, b) : null;
                    return tech ? (
                      <TechBadge
                        key={b}
                        entry={tech}
                        displayLabel={b}
                        compact
                        className="sys-binding-chip"
                      />
                    ) : (
                      <span key={b} className="sys-binding-chip">
                        {b}
                      </span>
                    );
                  })}
                </div>
              )}

              {selectedSysNode.codeSnippet && (
                <pre className="logic-code-peek">{selectedSysNode.codeSnippet}</pre>
              )}

              {activeTrace?.stepStates?.[selectedSysNode.id] && (
                <div className="trace-state-box">
                  <div className="trace-state-delta">
                    {activeTrace.stepStates[selectedSysNode.id].deltaSummary}
                  </div>
                  <pre className="trace-state-json">
                    {JSON.stringify(
                      activeTrace.stepStates[selectedSysNode.id].outputSnapshot,
                      null,
                      2
                    )}
                  </pre>
                </div>
              )}

              <div className="btn-row" style={{ marginTop: 8, flexWrap: "wrap" }}>
                {currentCrumb.kind === "system" ? (
                  <>
                    <button
                      className="primary-sm"
                      onClick={() => drillIntoNode(selectedSysNode)}
                    >
                      {selectedSysNode.repoPath || (selectedSysNode.layer === 1 && activeRepo)
                        ? "Inspect Internals →"
                        : "Focus Layer →"}
                    </button>
                    <button
                      className="ghost-btn"
                      onClick={() => launchJourneyStudio(selectedSysNode.id)}
                    >
                      <Route size={11} /> Journey from here
                    </button>
                    {(selectedSysNode.repoPath || activeRepo) && (
                      <button
                        className="ghost-btn"
                        onClick={() =>
                          void openRepo(selectedSysNode.repoPath ?? activeRepo!, "c4Context")
                        }
                      >
                        Open in C4 →
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {selectedSysNode.drillTarget && (
                      <button
                        className="primary-sm"
                        onClick={() => drillIntoNode(selectedSysNode)}
                      >
                        {currentCrumb.kind === "internals" ? "Logic Flow →" : "Drill Helper →"}
                      </button>
                    )}
                    <button
                      className="ghost-btn"
                      onClick={() => startTraceFrom(selectedSysNode.id)}
                    >
                      <Play size={11} /> Trace from here
                    </button>
                    {activeDrillRepo && (
                      <button
                        className="ghost-btn"
                        onClick={() => void openRepo(activeDrillRepo, "c4Context")}
                      >
                        C4 →
                      </button>
                    )}
                  </>
                )}
                {focusedSysNode && currentCrumb.kind === "system" && (
                  <button
                    className="ghost-btn"
                    onClick={() => {
                      setFocusNodeId(null);
                      syncCamera2D({ x: 0, y: 0, zoom: 1 });
                    }}
                  >
                    ↑ Back to All
                  </button>
                )}
              </div>
            </div>
          )}

          {ctxMenu && (
            <CanvasContextMenu
              x={ctxMenu.x}
              y={ctxMenu.y}
              header={ctxNode ? ctxNode.label : currentCrumb.label}
              subHeader={ctxNode ? displayRoleLabel(ctxNode) : `${visibleTopology.nodes.length} nodes`}
              items={ctxItems}
              onClose={() => setCtxMenu(null)}
            />
          )}

          {activeJourney && activeJourneyStep && (
            <div className="sys-journey-bar" role="region" aria-label="End-to-End Request Journey">
              <div className="sys-journey-head">
                <div className="sys-journey-title">
                  <Route size={12} />
                  <span>Journey</span>
                  <select
                    className="canvas-pane-select"
                    value={journeySeedId ?? ""}
                    onChange={(e) => startJourneyFrom(e.target.value)}
                    aria-label="Journey starting point"
                  >
                    {journeyEntryNodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        From: {n.label}
                      </option>
                    ))}
                  </select>
                  {internalsData && internalsData.handlers.length > 0 && currentCrumb.kind !== "system" && (
                    <select
                      className="canvas-pane-select"
                      value={currentCrumb.kind === "logic" ? currentCrumb.handlerId : ""}
                      onChange={(e) => {
                        const h = internalsData.handlers.find((item) => item.id === e.target.value);
                        if (h) {
                          void enterHandlerLogic(
                            internalsData.repoRoot,
                            internalsData.elementName,
                            h.id,
                            h.name,
                            { preserveJourney: true }
                          ).then((l2) => {
                            if (l2 && l2.nodes.length > 0) {
                              const startId =
                                l2.nodes.find((n) => n.role === "trigger")?.id ?? l2.nodes[0].id;
                              setJourneySeedId(startId);
                              setJourneyStepIdx(0);
                              setSelectedNodeId(startId);
                              setJourneyPlaying(true);
                            }
                          });
                        }
                      }}
                      aria-label="Endpoint handler"
                    >
                      <option value="">Endpoint / Handler…</option>
                      {internalsData.handlers.slice(0, 20).map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}()
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="sys-journey-controls">
                  <button
                    className={`ghost-btn${journeyAutoDrill ? " active" : ""}`}
                    title="Automatically drill from System (L0) into Service Internals (L1) and Handler Logic Flow (L2)"
                    onClick={() => setJourneyAutoDrill((v) => !v)}
                  >
                    <span>L0→L2 Auto</span>
                  </button>
                  <button
                    className="ghost-btn"
                    title="Previous hop"
                    onClick={() => {
                      setJourneyPlaying(false);
                      const prev =
                        (journeyStepIdx - 1 + activeJourney.steps.length) %
                        activeJourney.steps.length;
                      setJourneyStepIdx(prev);
                      setSelectedNodeId(activeJourney.steps[prev].nodeId);
                    }}
                  >
                    <SkipBack size={11} />
                  </button>
                  <button
                    className="primary-sm"
                    onClick={() => {
                      if (
                        !journeyPlaying &&
                        journeyStepIdx >= activeJourney.steps.length - 1
                      ) {
                        setJourneyStepIdx(0);
                        setSelectedNodeId(activeJourney.steps[0].nodeId);
                        setJourneyPlaying(true);
                      } else {
                        setJourneyPlaying((p) => !p);
                      }
                    }}
                  >
                    {journeyPlaying ? (
                      <Pause size={11} />
                    ) : journeyStepIdx >= activeJourney.steps.length - 1 ? (
                      <RotateCcw size={11} />
                    ) : (
                      <Play size={11} />
                    )}
                    <span>
                      {journeyPlaying
                        ? "Pause"
                        : journeyStepIdx >= activeJourney.steps.length - 1
                        ? "Replay"
                        : "Play"}
                    </span>
                  </button>
                  <button
                    className="ghost-btn"
                    title="Next hop"
                    onClick={() => {
                      setJourneyPlaying(false);
                      const next = (journeyStepIdx + 1) % activeJourney.steps.length;
                      setJourneyStepIdx(next);
                      setSelectedNodeId(activeJourney.steps[next].nodeId);
                    }}
                  >
                    <SkipForward size={11} />
                  </button>
                  <span className="hud-meta">
                    {Math.min(journeyStepIdx + 1, activeJourney.steps.length)}/
                    {activeJourney.steps.length}
                  </span>
                  <button
                    className="ghost-btn"
                    title="Open Request Journey Studio in a dedicated window"
                    onClick={() =>
                      void dcosmosBridge.openJourneyWindow({
                        repoPath: activeDrillRepo ?? activeRepo,
                        workspacePaths: workspaces.map((w) => w.path),
                        entryNodeId: journeySeedId,
                        entryHandlerId:
                          currentCrumb.kind === "logic" ? currentCrumb.handlerId : null,
                      })
                    }
                  >
                    <ExternalLink size={11} />
                    <span>New Window</span>
                  </button>
                  <button
                    className="icon-btn"
                    title="Close Journey"
                    onClick={() => {
                      setJourneySeedId(null);
                      setJourneyPlaying(false);
                      setJourneyStepIdx(0);
                      setJourneyTrail([]);
                      setJourneyBranchChoices({});
                      journeyDrilledRef.current.clear();
                    }}
                  >
                    ×
                  </button>
                </div>
              </div>

              <div className="sys-journey-strip">
                {journeyTrail.slice(-6).map((tr) => (
                  <React.Fragment key={tr.key}>
                    <button
                      className="sys-journey-chip is-done"
                      title={tr.caption}
                      onClick={() => {
                        setJourneyPlaying(false);
                        if (tr.depth === "L0") {
                          setDrillStack([{ kind: "system", label: "System" }]);
                          setInternalsData(null);
                          setLogicData(null);
                          setJourneySeedId(tr.nodeId);
                          setJourneyStepIdx(0);
                          setSelectedNodeId(tr.nodeId);
                        } else if (tr.depth === "L1" && tr.repoPath && tr.elementName) {
                          void enterElementInternals(
                            tr.repoPath,
                            tr.elementName,
                            tr.scopePath ?? null,
                            { preserveJourney: true }
                          );
                        }
                      }}
                    >
                      <span className={`sys-journey-depth depth-${tr.depth}`}>{tr.depth}</span>
                      <span>{tr.label}</span>
                    </button>
                    <ChevronRight size={11} className="sys-crumb-sep" />
                  </React.Fragment>
                ))}
                {activeJourney.steps.map((st, idx) => {
                  const depthLabel =
                    currentCrumb.kind === "system"
                      ? "L0"
                      : currentCrumb.kind === "internals"
                      ? "L1"
                      : "L2";
                  return (
                    <React.Fragment key={`${st.nodeId}-${idx}`}>
                      {idx > 0 && <ChevronRight size={11} className="sys-crumb-sep" />}
                      <button
                        className={`sys-journey-chip${
                          idx === journeyStepIdx ? " is-active" : idx < journeyStepIdx ? " is-done" : ""
                        }`}
                        onClick={() => {
                          setJourneyPlaying(false);
                          setJourneyStepIdx(idx);
                          setSelectedNodeId(st.nodeId);
                        }}
                      >
                        <span className={`sys-journey-depth depth-${depthLabel}`}>
                          {depthLabel}
                        </span>
                        <span>{st.label}</span>
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>

              {currentCrumb.kind === "internals" &&
                internalsData &&
                internalsData.handlers.length > 1 && (
                  <div className="sys-journey-branches" aria-label="Choose route or handler">
                    <span className="sys-journey-branch-label">
                      Choose route ({internalsData.handlers.length}):
                    </span>
                    {internalsData.handlers.slice(0, 8).map((h) => (
                      <button
                        key={h.id}
                        className="sys-journey-branch-btn"
                        onClick={() => {
                          void enterHandlerLogic(
                            internalsData.repoRoot,
                            internalsData.elementName,
                            h.id,
                            h.name,
                            { preserveJourney: true }
                          ).then((l2) => {
                            if (l2 && l2.nodes.length > 0) {
                              const startId =
                                l2.nodes.find((n) => n.role === "trigger")?.id ?? l2.nodes[0].id;
                              setJourneySeedId(startId);
                              setJourneyStepIdx(0);
                              setSelectedNodeId(startId);
                              setJourneyPlaying(true);
                            }
                          });
                        }}
                      >
                        → {h.name}
                      </button>
                    ))}
                  </div>
                )}

              {activeJourneyStep.branchOptions.length > 1 && (
                <div className="sys-journey-branches" aria-label="Choose downstream path">
                  <span className="sys-journey-branch-label">Choose path:</span>
                  {activeJourneyStep.branchOptions.map((opt) => {
                    const isPicked =
                      journeyBranchChoices[activeJourneyStep.nodeId] === opt.edgeId ||
                      (!journeyBranchChoices[activeJourneyStep.nodeId] &&
                        activeJourney.steps[journeyStepIdx + 1]?.nodeId === opt.targetId);
                    return (
                      <button
                        key={opt.edgeId}
                        className={`sys-journey-branch-btn${isPicked ? " is-active" : ""}`}
                        onClick={() => {
                          setJourneyBranchChoices((prev) => ({
                            ...prev,
                            [activeJourneyStep.nodeId]: opt.edgeId,
                          }));
                          setJourneyStepIdx(Math.min(journeyStepIdx + 1, activeJourney.steps.length));
                          setSelectedNodeId(opt.targetId);
                          setJourneyPlaying(false);
                        }}
                      >
                        → {opt.targetLabel}
                        {opt.edgeLabel ? <small> ({opt.edgeLabel})</small> : null}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="sys-journey-caption">
                <span>
                  {journeyAutoDrilling
                    ? `Drilling downstream into ${activeJourneyStep.label}…`
                    : activeJourneyStep.caption}
                </span>
                {activeJourneyStep.repoPath || activeJourneyStep.drillTarget ? (
                  <button
                    className="ghost-btn"
                    onClick={() => {
                      const targetNode = visibleTopology.nodes.find(
                        (n) => n.id === activeJourneyStep.nodeId
                      );
                      if (targetNode) void drillIntoJourneyStep(targetNode, true);
                    }}
                  >
                    {currentCrumb.kind === "system" ? "Trace Inside Service →" : "Step Logic Flow →"}
                  </button>
                ) : null}
              </div>
            </div>
          )}

          {activeTrace && (
            <div className="sys-trace-bar" role="region" aria-label="Execution trace controls">
              <button
                className="ghost-btn"
                title="Previous step"
                onClick={() => {
                  setTracePlaying(false);
                  const prev = (traceStepIdx - 1 + activeTrace.order.length) % activeTrace.order.length;
                  setTraceStepIdx(prev);
                  setSelectedNodeId(activeTrace.order[prev]);
                }}
              >
                <SkipBack size={12} />
              </button>
              <button
                className="primary-sm"
                onClick={() => setTracePlaying((p) => !p)}
              >
                {tracePlaying ? <Pause size={11} /> : <Play size={11} />}
                <span>{tracePlaying ? "Pause" : "Play"}</span>
              </button>
              <button
                className="ghost-btn"
                title="Next step"
                onClick={() => {
                  setTracePlaying(false);
                  const next = (traceStepIdx + 1) % activeTrace.order.length;
                  setTraceStepIdx(next);
                  setSelectedNodeId(activeTrace.order[next]);
                }}
              >
                <SkipForward size={12} />
              </button>
              <span className="hud-meta">
                {Math.min(traceStepIdx + 1, activeTrace.order.length)}/{activeTrace.order.length}
              </span>
              <button
                className="ghost-btn"
                onClick={() => setTraceInputsOpen((v) => !v)}
              >
                <Code2 size={11} /> Inputs
              </button>
              <button
                className="icon-btn"
                title="Clear trace highlight"
                onClick={() => {
                  setTraceSeedId(null);
                  setTracePlaying(false);
                  setTraceStepIdx(0);
                  setActiveTraceInputs(null);
                }}
              >
                ×
              </button>
            </div>
          )}

          <div className="sys-legend" aria-label="Architecture node legend">
            {legendRoles.map((role) => (
              <span key={role} className="sys-legend-item">
                <span
                  className="sys-legend-dot"
                  style={{ background: ROLE_META[role].color }}
                />
                <span>{ROLE_META[role].label}</span>
              </span>
            ))}
          </div>

          <div className="canvas-hud">
            <span ref={zoomHudRef}>
              {Math.round((renderMode === "3d" ? orbitRef.current.zoom : camera2DRef.current.zoom) * 100)}%
            </span>
            <span>
              {currentCrumb.kind === "system"
                ? renderMode === "3d"
                  ? "Drag to orbit · Double-click element to inspect internals"
                  : "Drag nodes or canvas · Double-click element to inspect internals"
                : currentCrumb.kind === "internals"
                ? "Double-click handler for Logic Flow · Click Trace to animate"
                : activeTrace
                ? `Tracing step ${traceStepIdx + 1}/${activeTrace.order.length}`
                : "Click any step to peek code · Double-click ↳ DRILL helpers"}
            </span>
            {drillStack.length > 1 && (
              <button
                className="hud-btn"
                onClick={() => void jumpToCrumb(drillStack.length - 2)}
              >
                ↑ Up ({drillStack[drillStack.length - 2].label})
              </button>
            )}
            <button
              className="hud-btn"
              onClick={() => {
                if (renderMode === "3d") {
                  syncOrbit({ yaw: -0.45, pitch: 0.48, zoom: 1 });
                } else {
                  syncCamera2D({ x: 0, y: 0, zoom: 1 });
                  setNodeOffsets({});
                }
              }}
            >
              {renderMode === "3d" ? "Reset 3D" : "Reset 2D"}
            </button>
            <button
              className={`hud-btn hud-btn-icon${liveFlow ? " is-active" : ""}`}
              onClick={() => setLiveFlow((v) => !v)}
              title="Toggle continuous dataflow signal pulses"
            >
              <Activity size={12} />
              <span>Flow</span>
            </button>
            <button
              className="hud-btn hud-btn-icon"
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? "Exit Full Screen (Esc)" : "Full Screen"}
            >
              {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              <span>{isFullscreen ? "Exit" : "Full Screen"}</span>
            </button>
            <span className="hud-meta">
              {visibleTopology.nodes.length} nodes · {visibleTopology.edges.length} flows
            </span>
            {currentCrumb.kind === "system" &&
              workspaces.slice(0, 3).map((ws) => (
                <button
                  key={ws.path}
                  className="hud-btn"
                  title={`Inspect ${ws.name} internals`}
                  onClick={() => void enterElementInternals(ws.path, ws.name)}
                >
                  {ws.name}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const DetachedSystemApp: React.FC<{ repoPath?: string | null }> = ({ repoPath }) => {
  const settings = useAppStore((s) => s.settings);
  const bootstrap = useAppStore((s) => s.bootstrap);

  useEffect(() => {
    void bootstrap().then(() => {
      if (repoPath) {
        void useAppStore.getState().openRepo(repoPath);
      }
    });
  }, [bootstrap, repoPath]);

  const appearance = resolveEffectiveAppearance(settings, repoPath ?? null);
  const cssVars = buildThemeCssVars(
    appearance,
    settings.translucentChrome ?? true,
    settings.monoFontSize ?? 12
  );

  return (
    <div
      className={`app-shell detached-shell${appearance.isWinter ? " theme-winter" : ""}${
        appearance.theme.isLight ? " theme-light" : ""
      }`}
      style={cssVars}
    >
      <AmbientEffectOverlay
        mode={appearance.ambientEffect}
        intensity={appearance.ambientEffectIntensity}
      />
      <header className="topbar detached-topbar">
        <div className="brand-group">
          <BrandLogo size={22} withCard />
          <span className="repo-name">System Architecture</span>
        </div>
      </header>
      <main className="detached-body">
        <SystemArchitectureView />
      </main>
    </div>
  );
};
