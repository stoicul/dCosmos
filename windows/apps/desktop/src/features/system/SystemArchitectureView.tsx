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
  DiffScope,
  ExplainMode,
  ImpactedArtifactReport,
  ImpactedJourneySummary,
  LocalAiCli,
  LogicFlowEdge,
  LogicFlowGraph,
  LogicFlowNode,
  LogicNodeRole,
  RepoChangeSummary,
  RuntimeBinding,
  ScreenMemoryNote,
  Deployment,
  SystemInventory,
  WorkingTreeImpactReport,
  WorkspaceEntry,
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
} from "./serviceIcons";
import {
  computeSystemSlice,
  inferExecutionZone,
  ZONE_STYLE,
} from "./systemTopology";
import { parseParamValue, simulateLogicTrace } from "./traceSimulator";
import {
  buildRequestJourney,
  inferJourneyEntryNodes,
  pickPrimaryHandler,
  type DeepJourneyRecord,
} from "./journeyBuilder";
import { addOutside, boundsOf, computeBestFlowLayout, fitCamera, framedFlowLayout, FLOW_CARD_H, FLOW_CARD_W } from "./flowLayout";
import { pathOfNode, placeNodes } from "./cloudPlaces";
import { layoutSystemMap } from "./systemMap";
import { createProjection, DEFAULT_ORBIT, drawSystemMap, MAX_PITCH, MIN_PITCH, type Orbit } from "./systemMapRenderer";
import { frameNodes, systemAround, type GroupMode } from "./systemScene";
import {
  bestPathFor,
  downstreamOf,
  listCodePaths,
  markHandlerChanges,
  markLogicChanges,
  markSystemChanges,
  normPath,
  type ChangeMark,
  type CodePath,
} from "./codePaths";
import { CHANGE_COLOR, DOWNSTREAM_COLOR, drawChangeBadge, drawFlowScene, type FlowCardNode, type FlowEdgeStyle, type FlowSceneState } from "./flowCanvasRenderer";
import { DataFlowView } from "./DataFlowView";
import { PathsPanel } from "./PathsPanel";
import { InfraDetails } from "./InfraDetails";
import { bindingStyle, buildInventoryTopology, missingFromDiagram } from "./infraTopology";
import { parseMermaidTopology, roleColorForNode } from "./mermaidTopology";
import { displayRoleLabel, ROLE_META, type SysEdge, type SysNode, type SysRole } from "./sysCanvasRenderer";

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

function mapLogicNodes(nodes: LogicFlowNode[], bindings: RuntimeBinding[] = []): SysNode[] {
  const kinds = new Map(bindings.map((b) => [b.name, b.kind]));
  return nodes.map((n) => {
    const style = n.role === "io" ? bindingStyle(kinds.get(n.label) ?? "") : null;
    const role = style?.role ?? logicRoleToSysRole(n.role);
    return {
      id: n.id,
      label: n.label,
      subtitle: n.detail,
      layer: clampLayer(n.layer),
      role,
      tag: style?.tag,
      icon: style?.icon ?? inferServiceIcon(n.label, n.detail, role),
      color: style ? roleColorForNode(role, style.icon) : ROLE_META[role].color,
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

/** True while keys belong to a text field or a select. */
function isTyping(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (el instanceof HTMLInputElement) return el.type !== "checkbox";
  return el?.tagName === "TEXTAREA" || el?.tagName === "SELECT";
}

/** Width reserved for the step details card (matches `.logic-inspector-card`). */
const DETAILS_CARD_W = 340;
const NO_CHANGES: Map<string, ChangeMark> = new Map();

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
  const openCloud = useAppStore((s) => s.openCloud);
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

  const [renderMode, setRenderMode] = useState<"2d" | "3d">("2d");
  const [showMarkdown, setShowMarkdown] = useState(false);
  /** The whole system as a map, or as the data that moves through its code. */
  const [systemLens, setSystemLens] = useState<"map" | "flow">("map");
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
  const orbitRef = useRef<Orbit>({ ...DEFAULT_ORBIT });
  const targetOrbitRef = useRef<Orbit>({ ...DEFAULT_ORBIT });
  const camera2DRef = useRef({ x: 0, y: 0, zoom: 1 });
  const targetCamera2DRef = useRef({ x: 0, y: 0, zoom: 1 });
  const hoveredNodeIdRef = useRef<string | null>(null);
  const viewportSizeRef = useRef({ w: 800, h: 600 });
  // Settled canvas size; the flow layout picks its reading direction from it.
  const [viewport, setViewport] = useState({ w: 800, h: 600 });
  const zoomHudRef = useRef<HTMLSpanElement | null>(null);
  const scheduleDrawRef = useRef<() => void>(() => {});

  const syncOrbit = useCallback((next: Orbit, immediate = false) => {
    targetOrbitRef.current = next;
    if (immediate) orbitRef.current = { ...next };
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
  const [groupMode, setGroupMode] = useState<GroupMode>("flow");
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
  const updateArchitecture = useAppStore((s) => s.updateArchitecture);
  const architectureUpdating = useAppStore((s) => s.architectureUpdating);
  const architectureRevision = useAppStore((s) => s.architectureRevision);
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

  // Changes and code paths
  const graph = useAppStore((s) => s.graph);
  const showChanges = previewMode === "live-diff";
  const [pathsOpen, setPathsOpen] = useState<boolean>(() => window.innerWidth >= 1100);
  const [diffScope, setDiffScope] = useState<DiffScope>("wip");
  const [repoChanges, setRepoChanges] = useState<RepoChangeSummary[]>([]);
  const [impacted, setImpacted] = useState<ImpactedJourneySummary[]>([]);
  const [changesLoading, setChangesLoading] = useState<boolean>(false);
  const [changesError, setChangesError] = useState<string | null>(null);
  const changesKeyRef = useRef<string>("");
  const [onlyChanges, setOnlyChanges] = useState<boolean>(false);
  const [throughNodeId, setThroughNodeId] = useState<string | null>(null);
  const [activePathId, setActivePathId] = useState<string | null>(null);
  const [pathStepIdx, setPathStepIdx] = useState<number>(0);
  const cameraMovedRef = useRef<boolean>(false);
  const refitRef = useRef<() => void>(() => {});

  // Re-read changes when the scope, the projects or the live snapshot moves.
  useEffect(() => {
    const paths = workspacePathsKey.split("|").filter(Boolean);
    if (!showChanges || paths.length === 0) {
      changesKeyRef.current = "";
      setRepoChanges([]);
      setImpacted([]);
      setChangesLoading(false);
      setChangesError(null);
      return;
    }
    const key = `${diffScope}|${workspacePathsKey}`;
    if (changesKeyRef.current !== key) {
      setRepoChanges([]);
      setImpacted([]);
      setChangesLoading(true);
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      Promise.all([
        dcosmosBridge.listRepoChanges(paths, diffScope),
        dcosmosBridge.listImpactedJourneys(paths, diffScope),
      ])
        .then(([repos, journeys]) => {
          if (cancelled) return;
          changesKeyRef.current = key;
          setRepoChanges(repos);
          setImpacted(journeys);
          setChangesError(null);
        })
        .catch((err) => {
          if (!cancelled) setChangesError(String(err));
        })
        .finally(() => {
          if (!cancelled) setChangesLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showChanges, diffScope, workspacePathsKey, graph]);

  // Databases, queues and services read from config files and code.
  const [inventory, setInventory] = useState<SystemInventory | null>(null);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [showDetected, setShowDetected] = useState<boolean>(false);
  const inventoryKeyRef = useRef<string>("");
  useEffect(() => {
    const paths = workspacePathsKey.split("|").filter(Boolean);
    if (inventoryKeyRef.current !== workspacePathsKey) {
      setInventory(null);
      setInventoryError(null);
    }
    if (paths.length === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(
      () => {
        dcosmosBridge
          .scanSystemInventory(paths)
          .then((next) => {
            if (cancelled) return;
            inventoryKeyRef.current = workspacePathsKey;
            setInventoryError(null);
            // Keep the same object when nothing changed, so the canvas does not lay itself out again.
            setInventory((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
          })
          .catch((err) => {
            if (!cancelled) setInventoryError(String(err));
          });
      },
      inventoryKeyRef.current === workspacePathsKey ? 800 : 0
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [workspacePathsKey, graph]);

  const quickFilterRef = useRef<HTMLInputElement | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; nodeId: string | null } | null>(
    null
  );

  const currentCrumb = drillStack[drillStack.length - 1] ?? { kind: "system", label: "System" };
  const useClouds = groupMode === "clouds" && currentCrumb.kind === "system";
  const useFlow = groupMode === "flow" || currentCrumb.kind !== "system";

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
      if (selectedNodeId || activePathId) {
        e.preventDefault();
        setSelectedNodeId(null);
        setActivePathId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen, selectedNodeId, activePathId]);

  // `/` focuses the filter, `D` shows or hides changes, `P` shows or hides the paths panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.key === "/") {
        e.preventDefault();
        quickFilterRef.current?.focus();
      } else if (e.key.toLowerCase() === "d" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setPreviewMode(previewMode === "live-diff" ? "head" : "live-diff");
      } else if (e.key.toLowerCase() === "p" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setPathsOpen((v) => !v);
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

  const architecturePushKey = useAppStore((s) => s.architecturePush?.key);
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
  }, [workspacePathsKey, systemDocsRepo, archRaw, memoryNote, architecturePushKey]);

  const handleSyncImpacted = async () => {
    const paths = workspaces.map((w) => w.path);
    if (paths.length === 0 && activeRepo) paths.push(activeRepo);
    if (paths.length === 0) return;
    setSyncingDrift(true);
    try {
      const rep = await dcosmosBridge.syncImpactedArtifacts(paths, systemDocsRepo);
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
    | { mode: "pan3d"; x: number; y: number; panX: number; panY: number }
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
    setThroughNodeId(null);
    setActivePathId(null);
    setOnlyChanges(false);
    syncCamera2D({ x: 0, y: 0, zoom: 1 });
    syncOrbit({ ...DEFAULT_ORBIT });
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
  }, [systemDocsRepo, activeRepo, sysDoc, architectureRevision]);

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

  const parsedDiagram = useMemo(
    () => (archRaw ? parseMermaidTopology(archRaw) : { nodes: [], edges: [], groups: [] }),
    [archRaw]
  );
  const systemTopology = useMemo(() => {
    const parsed = parsedDiagram;
    let skippedSingleProjectDoc = false;
    if (parsed.nodes.length >= 2) {
      const matchedPaths = new Set<string>();
      // A project that a card names with `@dcosmos-bind` is not also guessed from labels.
      const isBoundTo = (ws: WorkspaceEntry, bound: string) =>
        ws.name.toLowerCase() === bound ||
        bound.startsWith(`${ws.name.toLowerCase()}/`) ||
        normPath(ws.path).endsWith(`/${bound}`);
      const boundPaths = parsed.nodes.flatMap((n) => (n.boundPath ? [normPath(n.boundPath)] : []));
      const guessable = workspaces.filter((ws) => !boundPaths.some((b) => isBoundTo(ws, b)));
      // "web" names the project in "Next.js web app", but not in "webhook delivery".
      const hasWord = (text: string, word: string) => ` ${text.replace(/[^a-z0-9]+/g, " ")} `.includes(` ${word.replace(/[^a-z0-9]+/g, " ").trim()} `);
      const linkedNodes = parsed.nodes.map((n) => {
        if (n.isGroup) return n;
        const lowLabel = n.label.toLowerCase();
        const bound = n.boundPath ? normPath(n.boundPath) : undefined;
        const match =
          (bound ? workspaces.find((ws) => isBoundTo(ws, bound)) : undefined) ??
          guessable.find(
            (ws) =>
              hasWord(lowLabel, ws.name.toLowerCase()) ||
              (lowLabel.length >= 4 && ws.name.toLowerCase().includes(lowLabel))
          );
        if (match) matchedPaths.add(match.path);
        if (!match) return n;
        const folder = n.boundPath?.replace(/\\/g, "/").split("/").slice(1).join("/");
        const inRepo = folder && bound!.startsWith(`${match.name.toLowerCase()}/`);
        return { ...n, repoPath: match.path, ...(inRepo ? { scopePath: folder } : {}) };
      });
      // In a multi-project workspace (e.g. familyOS), don't let a single subproject's
      // local docs/architecture.md hijack the full workspace System overview unless requested.
      const isWorkspaceWideMap =
        forceShowArchDoc ||
        !activeGroup ||
        workspaces.length <= 1 ||
        docsStorage.coversWorkspace ||
        matchedPaths.size >= 2;
      if (isWorkspaceWideMap && !(showDetected && inventory)) {
        return {
          nodes: linkedNodes,
          edges: parsed.edges,
          groups: parsed.groups,
          source: "architecture.md" as const,
          skippedSingleProjectDoc: false,
        };
      }
      skippedSingleProjectDoc = !isWorkspaceWideMap;
    }
    if (inventory && inventory.units.length > 0) {
      return { ...buildInventoryTopology(inventory), groups: [], source: "detected" as const, skippedSingleProjectDoc };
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
    ];
    const edges: SysEdge[] = [];
    let idx = 0;
    for (const n of nodes) {
      if (n.layer === 1) {
        edges.push({ id: `b_${idx++}`, from: "users", to: n.id });
      }
    }
    return {
      nodes,
      edges,
      groups: [],
      source: "auto-baseline" as const,
      skippedSingleProjectDoc,
    };
  }, [parsedDiagram, workspaces, activeGroup, forceShowArchDoc, showDetected, inventory]);
  const missingComponents = useMemo(
    () =>
      inventory && systemTopology.source === "architecture.md"
        ? missingFromDiagram(inventory, systemTopology.nodes)
        : [],
    [inventory, systemTopology]
  );

  // Where the projects are deployed, read once the Clouds layout is open.
  const [deployments, setDeployments] = useState<Deployment[] | null>(null);
  const [deploymentsError, setDeploymentsError] = useState<string | null>(null);
  const deployPathsKey = useMemo(
    () => [...new Set(systemTopology.nodes.flatMap((n) => pathOfNode(n) ?? []))].sort().join("|"),
    [systemTopology]
  );
  const deployKeyRef = useRef<string>("");
  useEffect(() => {
    if (!useClouds) return;
    if (deployKeyRef.current !== deployPathsKey) setDeployments(null);
    let cancelled = false;
    const timer = window.setTimeout(
      () => {
        dcosmosBridge
          .scanDeployments(deployPathsKey.split("|").filter(Boolean))
          .then((next) => {
            if (cancelled) return;
            deployKeyRef.current = deployPathsKey;
            setDeploymentsError(null);
            setDeployments((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
          })
          .catch((err) => {
            if (cancelled) return;
            setDeploymentsError(String(err));
            setDeployments([]);
          });
      },
      deployKeyRef.current === deployPathsKey ? 800 : 0
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [useClouds, deployPathsKey, graph]);

  const activeTopology = useMemo(() => {
    if (currentCrumb.kind === "system") {
      return {
        nodes: useClouds ? placeNodes(systemTopology.nodes, deployments, inventory) : systemTopology.nodes,
        edges: systemTopology.edges,
        groups: systemTopology.groups,
        layerNames: ["Edge & Clients", "Projects & Services", "Data, Docs & Cloud"] as [string, string, string],
        badge:
          useClouds && deploymentsError
            ? `Could not read deployments: ${deploymentsError}`
            : systemTopology.source === "architecture.md"
            ? "docs/architecture.md"
            : systemTopology.source === "detected"
            ? `Read from code · ${inventory?.components.length ?? 0} components${inventory?.truncated ? " (partial: large repository)" : ""}`
            : inventoryError
            ? "Could not read the system"
            : "Reading config files and code…",
      };
    }

    if (useAiFlowOverlay && aiFlowRaw) {
      const parsed = parseMermaidTopology(aiFlowRaw);
      if (parsed.nodes.length >= 2) {
        return {
          nodes: parsed.nodes,
          edges: parsed.edges,
          groups: parsed.groups,
          layerNames: ["Triggers & Decisions", "Processing & Logic", "I/O, Errors & Outcomes"] as [string, string, string],
          badge: `AI Logic · ${activeAiDocPath}`,
        };
      }
    }

    if (currentCrumb.kind === "internals" && internalsData) {
      return {
        nodes: mapLogicNodes(internalsData.nodes, internalsData.bindings),
        edges: mapLogicEdges(internalsData.edges),
        groups: [],
        layerNames: ["Triggers & Entrypoints", "Handlers & Modules", "Bindings & External I/O"] as [string, string, string],
        badge: `${internalsData.runtimeKind} · ${internalsData.handlers.length} handlers`,
      };
    }

    if (currentCrumb.kind === "logic" && logicData) {
      return {
        nodes: mapLogicNodes(logicData.nodes),
        edges: mapLogicEdges(logicData.edges),
        groups: [],
        layerNames: ["Trigger & Decisions", "Processing & Helpers", "External I/O, Errors & Outcomes"] as [string, string, string],
        badge: logicData.summary,
      };
    }

    return {
      nodes: [] as SysNode[],
      edges: [] as SysEdge[],
      groups: [],
      layerNames: ["Layer 0", "Layer 1", "Layer 2"] as [string, string, string],
      badge: "Loading…",
    };
  }, [currentCrumb, systemTopology, useClouds, deployments, deploymentsError, inventory, inventoryError, internalsData, logicData, useAiFlowOverlay, aiFlowRaw, activeAiDocPath]);

  const visibleTopology = useMemo(() => {
    if (!focusNodeId || currentCrumb.kind !== "system") return activeTopology;
    const sliced = computeSystemSlice([focusNodeId], activeTopology.edges, sliceHops);
    const nodes = activeTopology.nodes.filter((n) => sliced.nodeIds.has(n.id));
    const edges = activeTopology.edges.filter((e) => sliced.edgeIds.has(e.id));
    return { ...activeTopology, nodes, edges };
  }, [activeTopology, focusNodeId, sliceHops, currentCrumb.kind]);

  // The rest of the system, shown around an opened project.
  const outside = useMemo(
    () =>
      currentCrumb.kind === "internals" && !useAiFlowOverlay && visibleTopology.nodes.length > 0
        ? systemAround(systemTopology, {
            label: currentCrumb.elementName,
            repoPath: currentCrumb.repoPath,
            scopePath: currentCrumb.scopePath,
          })
        : null,
    [currentCrumb, useAiFlowOverlay, visibleTopology, systemTopology]
  );
  // Everything on the canvas: 3D shows the whole system around the project, 2D what it is connected to.
  const drawn = useMemo(() => {
    if (!outside) return visibleTopology;
    if (renderMode === "3d") {
      return { nodes: [...visibleTopology.nodes, ...outside.nodes], edges: [...visibleTopology.edges, ...outside.edges] };
    }
    const near = new Set([outside.frame.id, ...outside.connected.map((n) => n.id)]);
    return {
      nodes: [...visibleTopology.nodes, ...outside.connected],
      edges: [
        ...visibleTopology.edges,
        ...outside.edges.filter(
          (e) => near.has(e.from) && near.has(e.to) && (e.from === outside.frame.id || e.to === outside.frame.id)
        ),
      ],
    };
  }, [visibleTopology, outside, renderMode]);

  const filterQueryLow = quickFilter.trim().toLowerCase();
  const filterMatches = useMemo(() => {
    if (!filterQueryLow) return null;
    const set = new Set<string>();
    for (const n of drawn.nodes) {
      const hay = `${n.label} ${n.subtitle} ${n.zone ?? ""} ${n.zoneLabel ?? ""} ${(n.bindings ?? []).join(" ")}`.toLowerCase();
      if (hay.includes(filterQueryLow)) set.add(n.id);
    }
    return set;
  }, [filterQueryLow, drawn.nodes]);

  const codePaths = useMemo(
    () => listCodePaths(visibleTopology.nodes, visibleTopology.edges, { through: throughNodeId }),
    [visibleTopology, throughNodeId]
  );
  const activePath = codePaths.find((p) => p.id === activePathId) ?? null;
  const pathStep = activePath ? Math.min(pathStepIdx, activePath.nodeIds.length - 1) : 0;
  const activePathNodes = useMemo(
    () => (activePath ? new Set(activePath.nodeIds) : null),
    [activePath]
  );
  const activePathEdges = useMemo(
    () => (activePath ? new Set(activePath.edgeIds) : null),
    [activePath]
  );
  const stepNumbers = useMemo(
    () => new Map((activePath?.nodeIds ?? []).map((id, i) => [id, i + 1])),
    [activePath]
  );
  const edgeLabels = useMemo(
    () => new Map(visibleTopology.edges.flatMap((e) => (e.label ? [[e.id, e.label] as const] : []))),
    [visibleTopology]
  );

  const crumbRepo = currentCrumb.kind === "system" ? null : currentCrumb.repoPath;
  const crumbHandler = currentCrumb.kind === "logic" ? currentCrumb.handlerId : null;
  const showsAiFlow = currentCrumb.kind !== "system" && useAiFlowOverlay;
  const changeMarks = useMemo(() => {
    if (!showChanges || showsAiFlow) return NO_CHANGES;
    if (!crumbRepo) return markSystemChanges(visibleTopology.nodes, repoChanges);
    return crumbHandler
      ? markLogicChanges(impacted, crumbRepo, crumbHandler)
      : markHandlerChanges(visibleTopology.nodes, impacted, crumbRepo);
  }, [showChanges, showsAiFlow, crumbRepo, crumbHandler, visibleTopology, repoChanges, impacted]);
  const downstreamIds = useMemo(
    () => downstreamOf(changeMarks.keys(), visibleTopology.edges),
    [changeMarks, visibleTopology]
  );
  const fadeUnchanged = onlyChanges && changeMarks.size > 0;

  const flowLayout = useMemo(() => {
    if (useClouds) {
      const framed = frameNodes(visibleTopology, "clouds", visibleTopology.layerNames, "");
      const map = layoutSystemMap(
        visibleTopology.nodes.map((n) => ({ id: n.id, groupId: framed.groupOf.get(n.id) })),
        framed.groups,
        visibleTopology.edges,
        Math.max(1, (viewport.w - 80) / Math.max(80, viewport.h - 128))
      );
      return framedFlowLayout(map, visibleTopology.edges);
    }
    if (!useFlow) return null;
    const around = outside?.connected.length ? 2 * (FLOW_CARD_W + 150) : 0;
    const layout = computeBestFlowLayout(
      visibleTopology.nodes,
      visibleTopology.edges,
      Math.max(FLOW_CARD_W, viewport.w - 80 - around),
      viewport.h - 128
    );
    return outside
      ? addOutside(layout, outside.frame, outside.connected.map((n) => n.id), outside.edges)
      : layout;
  }, [useFlow, useClouds, visibleTopology, outside, viewport]);

  const flowOpen = systemLens === "flow" && currentCrumb.kind === "system" && !showMarkdown;
  const flowPaths = useMemo(() => workspacePathsKey.split("|").filter(Boolean), [workspacePathsKey]);
  const mapAccent = settings.accentColor || resolveTheme(settings.themeId).accentPrimary;
  const systemMap = useMemo(() => {
    if (renderMode !== "3d") return null;
    const framed = outside
      ? frameNodes(outside, "flow", visibleTopology.layerNames, mapAccent)
      : frameNodes(visibleTopology, currentCrumb.kind === "system" ? groupMode : "roles", visibleTopology.layerNames, mapAccent);
    const groups = [...framed.groups];
    // In a diagram without groups the opened project still gets its own frame.
    if (outside && !groups.some((g) => g.id === outside.frame.id)) {
      groups.push({ ...outside.frame, color: mapAccent });
    }
    const inner = new Set(outside ? visibleTopology.nodes.map((n) => n.id) : []);
    return layoutSystemMap(
      drawn.nodes.map((n) => ({ id: n.id, groupId: inner.has(n.id) ? outside!.frame.id : framed.groupOf.get(n.id) })),
      groups.map((g) => (g.id === outside?.frame.id ? { ...g, color: mapAccent } : g)),
      drawn.edges,
      // The map is tilted, so it can be deeper than the canvas is high.
      ((viewport.w - 64) / Math.max(80, viewport.h - 112)) * Math.sin(DEFAULT_ORBIT.pitch)
    );
  }, [renderMode, outside, visibleTopology, drawn, groupMode, currentCrumb.kind, mapAccent, viewport]);

  const selectPathStep = useCallback((path: CodePath | null, stepIdx = 0) => {
    setActivePathId(path?.id ?? null);
    setPathStepIdx(stepIdx);
    setSelectedNodeId(path ? path.nodeIds[stepIdx] : null);
    if (path) {
      setTraceSeedId(null);
      setTracePlaying(false);
      setJourneySeedId(null);
      setJourneyPlaying(false);
    }
  }, []);

  // Arrow keys walk the selected path.
  useEffect(() => {
    if (!activePath) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const next = e.key === "ArrowRight" ? pathStep + 1 : e.key === "ArrowLeft" ? pathStep - 1 : -1;
      if (next < 0 || next >= activePath.nodeIds.length) return;
      e.preventDefault();
      selectPathStep(activePath, next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activePath, pathStep, selectPathStep]);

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
    : activePathEdges;
  const canvasHighlightNodes = activeJourney
    ? activeJourney.nodeIds
    : activeTrace
    ? activeTrace.nodeSet
    : activePathNodes;
  const canvasActiveNodeId = activeJourneyStep
    ? activeJourneyStep.nodeId
    : activeTraceNodeId ?? activePath?.nodeIds[pathStep] ?? null;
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
      if (isTyping(e)) return;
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
      setThroughNodeId(null);
      setActivePathId(null);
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
      syncOrbit({ ...DEFAULT_ORBIT });
    },
    [syncCamera2D, syncOrbit]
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
        const parent = cur.find((c) => c.kind === "internals");
        const base: typeof cur =
          parent?.kind === "internals" && normPath(parent.repoPath) === normPath(repoPath)
            ? cur.filter((c) => c.kind !== "logic")
            : [
                { kind: "system", label: "System" },
                { kind: "internals", label: elementName, repoPath, elementName, scopePath: null },
              ];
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
      if (!withInputs) {
        // Without inputs there is nothing to simulate: show the real paths through this step.
        const through = nodeId ?? selectedNodeId;
        const list = listCodePaths(visibleTopology.nodes, visibleTopology.edges, { through });
        const path = list[0];
        if (!path) {
          showToast("This step is not connected to anything yet, so there is no path to trace.");
          return;
        }
        setThroughNodeId(through);
        setPathsOpen(true);
        selectPathStep(path, Math.max(0, path.nodeIds.indexOf(seed)));
        return;
      }
      setActivePathId(null);
      setJourneySeedId(null);
      setJourneyPlaying(false);
      setActiveTraceInputs(withInputs);
      setTraceSeedId(seed);
      setTraceStepIdx(0);
      setSelectedNodeId(seed);
      setTracePlaying(true);
    },
    [activeTraceInputs, selectedNodeId, selectPathStep, showToast, visibleTopology]
  );

  /** Opens a changed function and starts on the first step that changed. */
  const openImpactedPath = useCallback(
    async (imp: ImpactedJourneySummary) => {
      const res = await enterHandlerLogic(
        imp.repoPath,
        imp.elementName,
        imp.handlerId,
        imp.handlerName
      );
      if (!res) return;
      const changed = new Set(imp.modifiedNodes.map((n) => n.nodeId));
      const paths = listCodePaths(mapLogicNodes(res.nodes), mapLogicEdges(res.edges));
      const path = bestPathFor(paths, changed) ?? paths[0];
      if (path) {
        selectPathStep(path, Math.max(0, path.nodeIds.findIndex((id) => changed.has(id))));
      }
    },
    [enterHandlerLogic, selectPathStep]
  );

  // Keep an open code view in step with edits on disk.
  const crumbRef = useRef(currentCrumb);
  crumbRef.current = currentCrumb;
  const lastGraphRef = useRef(graph);
  useEffect(() => {
    if (lastGraphRef.current === graph) return;
    lastGraphRef.current = graph;
    const crumb = crumbRef.current;
    if (crumb.kind === "system") return;
    let cancelled = false;
    const reload =
      crumb.kind === "logic"
        ? dcosmosBridge
            .inspectElementLogic(crumb.repoPath, crumb.elementName, crumb.handlerId)
            .then((res) => {
              if (!cancelled && crumbRef.current === crumb) setLogicData(res);
            })
        : dcosmosBridge
            .inspectElementInternals(crumb.repoPath, crumb.elementName, crumb.scopePath)
            .then((res) => {
              if (!cancelled && crumbRef.current === crumb) setInternalsData(res);
            });
    // The function may have just been renamed or deleted; keep showing the last good view.
    reload.catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [graph]);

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
      // The inputs are the function's parameters, so the run starts at its entry.
      const start =
        seedOverride ??
        visibleTopology.nodes.find((n) => n.role === "trigger" || n.role === "client")?.id ??
        selectedNodeId ??
        visibleTopology.nodes[0]?.id;
      setTraceInputsOpen(false);
      startTraceFrom(start, parsed);
    },
    [paramDrafts, selectedNodeId, startTraceFrom, visibleTopology.nodes]
  );

  // Only guess the open project when the map links no card to a repository at all.
  // Otherwise an unlinked card would open some other card's code.
  const mapHasLinks = systemTopology.nodes.some((n) => n.repoPath);
  const repoOfNode = (n: SysNode): string | null =>
    n.repoPath ?? (!mapHasLinks && n.layer === 1 && !n.isGroup ? activeRepo : null);
  const canOpenNode = (n: SysNode): boolean =>
    n.outsideId
      ? Boolean(n.repoPath)
      : currentCrumb.kind === "system"
      ? Boolean(repoOfNode(n))
      : Boolean(n.drillTarget && activeDrillRepo);

  // 2D & 3D canvas render loop (paused automatically when hidden or in MD view).
  useEffect(() => {
    if (showMarkdown || flowOpen) return;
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
        o3.panX = dampValue(o3.panX, to3.panX, 14, dt);
        o3.panY = dampValue(o3.panY, to3.panY, 14, dt);
        moving =
          Math.abs(tc2.x - c2.x) > 0.2 ||
          Math.abs(tc2.y - c2.y) > 0.2 ||
          Math.abs(tc2.zoom - c2.zoom) > 0.002 ||
          Math.abs(to3.yaw - o3.yaw) > 0.002 ||
          Math.abs(to3.pitch - o3.pitch) > 0.002 ||
          Math.abs(to3.zoom - o3.zoom) > 0.002 ||
          Math.abs(to3.panX - o3.panX) > 0.2 ||
          Math.abs(to3.panY - o3.panY) > 0.2;
        if (!moving) {
          c2.x = tc2.x; c2.y = tc2.y; c2.zoom = tc2.zoom;
          Object.assign(o3, to3);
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
      // The hovered card can belong to the screen that was open a moment ago.
      const curHovered = drawn.nodes.some((n) => n.id === hoveredNodeIdRef.current)
        ? hoveredNodeIdRef.current
        : null;
      const hoverAnchor = !activeTrace ? curHovered ?? selectedNodeId : null;
      const hoverNeighbors = new Set<string>();
      const hoverEdgeIds = new Set<string>();
      if (hoverAnchor) {
        hoverNeighbors.add(hoverAnchor);
        for (const e of drawn.edges) {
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

      const animating = !reducedMotion && (moving || isAnimatingFlow || liveFlow);
      const sceneState: FlowSceneState = {
        isLight,
        selectedId: selectedNodeId,
        hoveredId: curHovered,
        nearEdges: hoverEdgeIds,
        nearNodes: hoverNeighbors,
        pathNodes: canvasHighlightNodes,
        pathEdges: canvasHighlightEdges,
        stepNumbers,
        currentStepId: canvasActiveNodeId,
        changes: changeMarks,
        downstream: downstreamIds,
        onlyChanges: fadeUnchanged,
        filterMatches,
        animateAt: animating && (isAnimatingFlow || liveFlow) ? t : null,
        animateAll: liveFlow && !canvasHighlightEdges,
      };
      const sceneNodes = (): FlowCardNode[] =>
        drawn.nodes.map((n) => ({
          id: n.id,
          label: n.label,
          subtitle: n.subtitle,
          role: n.role,
          tag: currentCrumb.kind === "system" || n.outsideId ? displayRoleLabel(n) : n.tag,
          color: n.color,
          icon: n.icon ?? inferServiceIcon(n.label, n.subtitle, n.role),
          canOpen: canOpenNode(n),
        }));
      const placeIds = new Map(useClouds ? drawn.nodes.map((n) => [n.id, n.place?.id] as const) : []);
      const sceneEdges = (): FlowEdgeStyle[] =>
        drawn.edges.map((e) => ({
          id: e.id,
          from: e.from,
          to: e.to,
          label: e.label,
          color: edgeColorForKind(e.kind, true),
          dashed: e.kind === "async",
          quiet: useClouds && placeIds.get(e.from) === placeIds.get(e.to),
        }));

      if (renderMode === "2d") {
        drawBlueprintGrid(ctx, cssW, cssH, camera2DRef.current, isLight, accent);

        const pos = new Map<string, { x: number; y: number }>();
        const rects: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];

        ctx.save();
        ctx.translate(camera2DRef.current.x, camera2DRef.current.y);
        ctx.scale(camera2DRef.current.zoom, camera2DRef.current.zoom);

        if (flowLayout) {
          nodeRects2DRef.current = drawFlowScene(ctx, {
            ...sceneState,
            nodes: sceneNodes(),
            edges: sceneEdges(),
            layout: flowLayout,
            offsets: nodeOffsets,
          });
          ctx.restore();
          rafId = moving || isAnimatingFlow || liveFlow ? window.requestAnimationFrame(draw) : 0;
          return;
        }

        if (useProjectFrames) {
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
            const span = cssW - 240;
            group.forEach((n, idx) => {
              const baseX = count === 1 ? cssW / 2 : 120 + (span * idx) / (count - 1);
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
            Boolean(canvasHighlightEdges && !isTraced) ||
            Boolean(curHovered && !canvasHighlightEdges && !isHoverEdge);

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
          } else if (!edgeFocused && visibleTopology.edges.length > 8) {
            // Calm edges at rest with progressive disclosure on hover/selection/trace
            ctx.globalAlpha = 0.42;
          }

          let p0: { x: number; y: number };
          let p1: { x: number; y: number };
          let p2: { x: number; y: number };
          let p3: { x: number; y: number };
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          if (Math.abs(dx) >= Math.abs(dy) * 1.15) {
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
          if (edgeFocused || visibleTopology.edges.length <= 10) {
            const endAngle = Math.atan2(p3.y - p2.y, p3.x - p2.x);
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
            Boolean(fadeUnchanged && !changeMarks.has(n.id) && !downstreamIds.has(n.id)) ||
            Boolean(curHovered && !canvasHighlightEdges && !hoverNeighbors.has(n.id));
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
          const mark = changeMarks.get(n.id);
          if (mark) drawChangeBadge(ctx, mark, p.x + w / 2, p.y - h / 2);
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

      drawBlueprintGrid(ctx, cssW, cssH, { x: cssW * 0.5, y: cssH * 0.5, zoom: 0.75 }, isLight, accent);
      if (systemMap) {
        nodeRects3DRef.current = drawSystemMap(
          ctx,
          { ...sceneState, map: systemMap, nodes: sceneNodes(), edges: sceneEdges(), openFrameId: outside?.frame.id ?? null },
          createProjection(systemMap, orbitRef.current, cssW, cssH)
        );
      }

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
    let settleTimer = 0;
    const settleViewport = () => {
      const { w, h } = viewportSizeRef.current;
      setViewport((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    settleViewport();
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (cr) {
        viewportSizeRef.current = { w: Math.max(1, cr.width), h: Math.max(1, cr.height) };
        if (!cameraMovedRef.current) refitRef.current();
        window.clearTimeout(settleTimer);
        settleTimer = window.setTimeout(settleViewport, 120);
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
      window.clearTimeout(settleTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      scheduleDrawRef.current = () => {};
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    renderMode,
    showMarkdown,
    flowOpen,
    visibleTopology,
    drawn,
    outside,
    systemMap,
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
    flowLayout,
    stepNumbers,
    changeMarks,
    downstreamIds,
    fadeUnchanged,
    activeRepo,
    settings.themeId,
    settings.accentColor,
  ]);

  // Frame the whole flow, or the selected path, until the user moves the camera.
  const fitFlow = useCallback(
    (immediate = false) => {
      if (!flowLayout) {
        syncCamera2D({ x: 0, y: 0, zoom: 1 }, immediate);
        return;
      }
      const { w, h } = viewportSizeRef.current;
      const cardSpace = activePath && w > 900 ? DETAILS_CARD_W + 36 : 40;
      syncCamera2D(
        fitCamera(
          activePath ? boundsOf(flowLayout.pos, activePath.nodeIds) : flowLayout.bounds,
          w,
          h,
          { left: 40, right: cardSpace, top: 64, bottom: 64 },
          activePath ? 0.75 : flowLayout.frame || flowLayout.frames ? 0.42 : 0.6
        ),
        immediate
      );
    },
    [flowLayout, activePath, syncCamera2D]
  );

  const screenKey = drillStack.map((c) => c.label).join("›");
  const fitKeyRef = useRef<{ screen: string; frame: string }>({ screen: "", frame: "" });
  useEffect(() => {
    if (renderMode !== "2d" || visibleTopology.nodes.length === 0) return;
    const frame = `${activePathId ?? ""}|${focusNodeId ?? ""}|${groupMode}|${useAiFlowOverlay}`;
    const last = fitKeyRef.current;
    const sameScreen = last.screen === screenKey;
    if (sameScreen && last.frame === frame && cameraMovedRef.current) return;
    fitKeyRef.current = { screen: screenKey, frame };
    cameraMovedRef.current = false;
    fitFlow(!sameScreen);
  }, [fitFlow, renderMode, visibleTopology, screenKey, activePathId, focusNodeId, groupMode, useAiFlowOverlay]);

  // Bring the current step into view when it is outside the frame.
  const showCurrentStep = useCallback((immediate = false) => {
    const p = canvasActiveNodeId ? flowLayout?.pos.get(canvasActiveNodeId) : null;
    if (!p || renderMode !== "2d") return;
    const cam = targetCamera2DRef.current;
    const { w, h } = viewportSizeRef.current;
    // The details card covers the right side, or the lower half of a narrow pane.
    const wide = w > 900;
    const right = wide ? w - DETAILS_CARD_W - 24 : w - 8;
    const bottom = wide ? h - 48 : h * 0.42;
    const halfW = (FLOW_CARD_W / 2) * cam.zoom;
    const halfH = (FLOW_CARD_H / 2) * cam.zoom;
    const sx = p.x * cam.zoom + cam.x;
    const sy = p.y * cam.zoom + cam.y;
    const inside = sx - halfW > 8 && sx + halfW < right && sy - halfH > 8 && sy + halfH < bottom;
    if (!inside) syncCamera2D({ ...cam, x: cam.x + right / 2 - sx, y: cam.y + bottom / 2 - sy }, immediate);
  }, [canvasActiveNodeId, flowLayout, renderMode, syncCamera2D]);
  useEffect(() => showCurrentStep(), [showCurrentStep]);
  refitRef.current = () => {
    fitFlow(true);
    showCurrentStep(true);
  };

  const resetView = () => {
    if (renderMode === "3d") {
      syncOrbit({ ...DEFAULT_ORBIT });
      return;
    }
    cameraMovedRef.current = false;
    setNodeOffsets({});
    fitFlow();
  };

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
    // A card around the opened project: open that one instead, or show it in the whole system.
    if (node.outsideId) {
      if (node.repoPath) {
        void enterElementInternals(node.repoPath, node.label, node.scopePath ?? null);
      } else {
        void jumpToCrumb(0);
        setSelectedNodeId(node.outsideId);
      }
      return;
    }
    if (currentCrumb.kind === "system") {
      const targetRepo = repoOfNode(node);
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

  const selectNode = (id: string) => {
    const onPath = activePath?.nodeIds.indexOf(id) ?? -1;
    if (onPath >= 0) setPathStepIdx(onPath);
    setSelectedNodeId(id);
  };

  const selectedSysNode =
    drawn.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const focusedSysNode =
    focusNodeId ? visibleTopology.nodes.find((n) => n.id === focusNodeId) ?? null : null;

  const availableClis = clis.filter((c) => c.available);
  const legendRoles: SysRole[] =
    currentCrumb.kind === "system"
      ? (["client", "service", "cli", "database", "queue", "cloud", "docs"] as SysRole[]).filter(
          (r) => visibleTopology.nodes.some((n) => n.role === r)
        )
      : (["trigger", "decision", "step", "database", "queue", "cloud", "io", "error", "output"] as SysRole[]).filter(
          (r) => !["database", "queue", "cloud"].includes(r) || visibleTopology.nodes.some((n) => n.role === r)
        );

  const ctxNode = ctxMenu?.nodeId
    ? drawn.nodes.find((n) => n.id === ctxMenu.nodeId) ?? null
    : null;

  const ctxItems: ContextMenuItem[] = useMemo(() => {
    if (!ctxMenu) return [];
    const copyText = (text: string, what: string) => {
      void navigator.clipboard?.writeText(text);
      showToast(`Copied ${what}`);
    };

    if (ctxNode?.outsideId) {
      return [
        {
          id: "open-outside",
          label: ctxNode.repoPath ? "Inspect Internals" : "Show in System",
          hint: "2×Click",
          icon: <GitBranch size={13} />,
          onSelect: () => drillIntoNode(ctxNode),
        },
      ];
    }

    if (ctxNode) {
      const items: ContextMenuItem[] = [];
      if (currentCrumb.kind === "system") {
        const targetRepo = repoOfNode(ctxNode);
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
        label: "Show Paths Through Here",
        icon: <GitBranch size={13} />,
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
        label: activeTrace ? "Stop Trace" : "Show First Path",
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
        onSelect: resetView,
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
          {currentCrumb.kind === "system" && (
            <div className="orbit-switcher">
              <button
                className={`orbit-btn ${flowOpen || showMarkdown ? "" : "active"}`}
                title="Projects, services and how they are connected"
                onClick={() => {
                  setShowMarkdown(false);
                  setSystemLens("map");
                }}
              >
                Map
              </button>
              <button
                className={`orbit-btn ${flowOpen ? "active" : ""}`}
                title="Which screen calls which endpoint, where the data goes and what a change affects"
                onClick={() => {
                  setShowMarkdown(false);
                  setSystemLens("flow");
                }}
              >
                Data flow
              </button>
            </div>
          )}

          {!flowOpen && (
            <input
              ref={quickFilterRef}
              className="sys-quick-filter"
              value={quickFilter}
              onChange={(e) => setQuickFilter(e.target.value)}
              placeholder="/ Filter…"
              aria-label="Filter system nodes"
            />
          )}

          {currentCrumb.kind === "system" &&
            !flowOpen &&
            inventory &&
            (systemTopology.source === "architecture.md" || showDetected) && (
              <div className="orbit-switcher">
                <button
                  className={`orbit-btn ${systemTopology.source === "architecture.md" ? "active" : ""}`}
                  title="The system as written in docs/architecture.md"
                  onClick={() => setShowDetected(false)}
                >
                  Diagram
                </button>
                <button
                  className={`orbit-btn ${systemTopology.source === "detected" ? "active" : ""}`}
                  title={
                    missingComponents.length > 0
                      ? `Not in the diagram: ${missingComponents.map((c) => c.name).join(", ")}`
                      : "The system as read from config files and code"
                  }
                  onClick={() => setShowDetected(true)}
                >
                  Detected{missingComponents.length > 0 ? ` (${missingComponents.length} not in diagram)` : ""}
                </button>
              </div>
            )}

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

          <div style={{ position: "relative" }} hidden={flowOpen}>
            <button
              className={`ghost-btn${viewMenuOpen ? " active" : ""}`}
              title="Layout, badges, changes and docs source"
              onClick={() => setViewMenuOpen((v) => !v)}
            >
              <span>View ▾</span>
            </button>
            {viewMenuOpen && (
              <div className="sys-view-popover" onMouseLeave={() => setViewMenuOpen(false)}>
                {currentCrumb.kind === "system" && (
                  <div className="sys-popover-row">
                    <span>Layout</span>
                    <div className="orbit-switcher">
                      <button
                        className={`orbit-btn ${groupMode === "flow" ? "active" : ""}`}
                        onClick={() => setGroupMode("flow")}
                      >
                        Flow
                      </button>
                      <button
                        className={`orbit-btn ${groupMode === "projects" ? "active" : ""}`}
                        onClick={() => setGroupMode("projects")}
                      >
                        Projects
                      </button>
                      <button
                        className={`orbit-btn ${groupMode === "clouds" ? "active" : ""}`}
                        title="Group cards by the cloud, company or device they run on"
                        onClick={() => setGroupMode("clouds")}
                      >
                        Clouds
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
                <div className="sys-popover-row">
                  <span>Changes (D)</span>
                  <div className="orbit-switcher">
                    <button
                      className={`orbit-btn ${previewMode === "live-diff" ? "active" : ""}`}
                      onClick={() => setPreviewMode("live-diff")}
                    >
                      Show
                    </button>
                    <button
                      className={`orbit-btn ${previewMode === "head" ? "active" : ""}`}
                      onClick={() => setPreviewMode("head")}
                    >
                      Hide
                    </button>
                  </div>
                </div>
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

          {!flowOpen && (
            <button
              className={`ghost-btn${pathsOpen ? " active" : ""}`}
              title="Show or hide changes and code paths (P)"
              aria-pressed={pathsOpen}
              onClick={() => setPathsOpen((v) => !v)}
            >
              <GitBranch size={11} />
              <span>Paths{impacted.length > 0 ? ` (${impacted.length} changed)` : ""}</span>
            </button>
          )}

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

          {(currentCrumb.kind === "logic" || activeTrace) && (
            <button
              className={`ghost-btn ${activeTrace ? "active" : ""}`}
              title="Fill in input values and watch which branches run"
              onClick={() => (activeTrace ? setTracePlaying((v) => !v) : openInputsForTrace())}
            >
              {tracePlaying ? <Pause size={11} /> : <Play size={11} />}
              <span>{activeTrace ? (tracePlaying ? "Pause" : "Play") : "Try inputs"}</span>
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
            (systemTopology.source !== "architecture.md" && !showDetected) || forceShowArchDoc;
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
                      {inventoryError
                        ? `Could not read the system: ${inventoryError}`
                        : "This view is read from your config files and code. Generate a diagram with AI to add names and grouping, saved as "}
                      {!inventoryError && <code>docs/architecture.md</code>}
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
                    onClick={() => void handleSyncImpacted()}
                  >
                    <RefreshCw size={11} className={syncingDrift ? "spin" : ""} /> Sync Anchors
                  </button>
                )}
                {availableClis.length > 0 && (
                  <button
                    className="primary-sm"
                    disabled={syncingDrift || generating || architectureUpdating}
                    onClick={() =>
                      hasDrift && archRaw
                        ? void updateArchitecture({ includeLocal: true })
                        : void handleGenerate("logic-flow")
                    }
                  >
                    <Sparkles size={11} />
                    {syncingDrift || generating || architectureUpdating
                      ? "Updating…"
                      : hasDrift
                      ? `Update Docs with AI (${selectedCli})`
                      : `Generate Diagram with AI (${selectedCli})`}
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
      ) : flowOpen ? (
        <div className={`sys-body${isFullscreen ? " is-fullscreen" : ""}`}>
          <DataFlowView
            repoPaths={flowPaths}
            revision={graph}
            inventory={inventory}
            mode={renderMode}
            isLight={Boolean(resolveTheme(settings.themeId).isLight)}
          />
        </div>
      ) : (
        <div className={`sys-body${isFullscreen ? " is-fullscreen" : ""}`}>
          {pathsOpen && (
            <PathsPanel
              title={currentCrumb.kind === "system" ? "the system" : currentCrumb.label}
              nodes={visibleTopology.nodes}
              edgeLabels={edgeLabels}
              paths={codePaths}
              activePath={activePath}
              stepIdx={pathStep}
              throughLabel={
                throughNodeId
                  ? visibleTopology.nodes.find((n) => n.id === throughNodeId)?.label ?? null
                  : null
              }
              changes={changeMarks}
              showChanges={showChanges}
              scope={diffScope}
              changesLoading={changesLoading}
              changesError={changesError}
              repoChanges={repoChanges}
              impacted={impacted}
              activeHandlerId={crumbHandler}
              onlyChanges={onlyChanges}
              onOnlyChanges={setOnlyChanges}
              onScope={setDiffScope}
              onOpenImpact={(i) => void openImpactedPath(i)}
              onSelectPath={(p) => selectPathStep(p)}
              onStep={(idx) => selectPathStep(activePath, idx)}
              onClearThrough={() => {
                setThroughNodeId(null);
                selectPathStep(null);
              }}
              onClose={() => setPathsOpen(false)}
            />
          )}
        <div
          ref={containerRef}
          className={`canvas-wrapper${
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
              if (e.button !== 0 && !(e.button === 1 && renderMode === "3d")) return;
              setCtxMenu(null);
              if (renderMode === "3d") {
                if (e.button === 1 || e.shiftKey) {
                  e.preventDefault();
                  const { panX, panY } = targetOrbitRef.current;
                  dragRef.current = { mode: "pan3d", x: e.clientX, y: e.clientY, panX, panY };
                  return;
                }
                const hitId = hitTest3D(e.clientX, e.clientY);
                if (hitId) selectNode(hitId);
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
                selectNode(hitId);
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
                  pitch: Math.max(MIN_PITCH, Math.min(MAX_PITCH, d.pitch + (e.clientY - d.y) * 0.006)),
                });
              } else if (d.mode === "pan3d") {
                syncOrbit(
                  { ...targetOrbitRef.current, panX: d.panX + e.clientX - d.x, panY: d.panY + e.clientY - d.y },
                  true
                );
              } else if (d.mode === "pan2d") {
                cameraMovedRef.current = true;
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
              const node = drawn.nodes.find((n) => n.id === hitId);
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
                const o = targetOrbitRef.current;
                const zoom = Math.max(0.4, Math.min(6, o.zoom * factor));
                const rect = e.currentTarget.getBoundingClientRect();
                // Keep the point under the cursor in place.
                const px = e.clientX - rect.left - rect.width / 2;
                const py = e.clientY - rect.top - rect.height / 2 + 16;
                syncOrbit({
                  ...o,
                  zoom,
                  panX: px - ((px - o.panX) * zoom) / o.zoom,
                  panY: py - ((py - o.panY) * zoom) / o.zoom,
                });
              } else {
                const rect = e.currentTarget.getBoundingClientRect();
                const sx = e.clientX - rect.left;
                const sy = e.clientY - rect.top;
                cameraMovedRef.current = true;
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

              {currentCrumb.kind === "system" && (
                <InfraDetails
                  node={selectedSysNode}
                  nodes={visibleTopology.nodes}
                  edges={visibleTopology.edges}
                  onSelect={selectNode}
                  onOpenCloud={(repoPath) => void openRepo(repoPath, undefined, undefined, { preserveSurface: true }).then(openCloud)}
                  onCopy={(text) => {
                    void navigator.clipboard?.writeText(text);
                    showToast("Copied path");
                  }}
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

              {changeMarks.has(selectedSysNode.id) && (
                <div className={`node-change state-${changeMarks.get(selectedSysNode.id)!.state}`}>
                  {changeMarks.get(selectedSysNode.id)!.detail}
                </div>
              )}
              {changeMarks.get(selectedSysNode.id)?.patch && (
                <pre className="logic-code-peek node-patch">
                  {changeMarks
                    .get(selectedSysNode.id)!
                    .patch!.split("\n")
                    .map((line, i) => (
                      <span
                        key={i}
                        className={
                          line.startsWith("+") ? "is-add" : line.startsWith("-") ? "is-del" : line.startsWith("@@") ? "is-hunk" : ""
                        }
                      >
                        {line}
                      </span>
                    ))}
                </pre>
              )}
              {selectedSysNode.codeSnippet && !changeMarks.get(selectedSysNode.id)?.patch && (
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
                {selectedSysNode.outsideId ? (
                  <button className="primary-sm" onClick={() => drillIntoNode(selectedSysNode)}>
                    {selectedSysNode.repoPath ? "Inspect Internals →" : "Show in System →"}
                  </button>
                ) : currentCrumb.kind === "system" ? (
                  <>
                    <button className="ghost-btn" onClick={() => startTraceFrom(selectedSysNode.id, null)}>
                      <GitBranch size={11} /> Paths through here
                    </button>
                    <button
                      className="primary-sm"
                      onClick={() => drillIntoNode(selectedSysNode)}
                    >
                      {repoOfNode(selectedSysNode) ? "Inspect Internals →" : "Focus Connections →"}
                    </button>
                    <button
                      className="ghost-btn"
                      onClick={() => launchJourneyStudio(selectedSysNode.id)}
                    >
                      <Route size={11} /> Journey from here
                    </button>
                    {repoOfNode(selectedSysNode) && (
                      <button
                        className="ghost-btn"
                        onClick={() =>
                          void openRepo(repoOfNode(selectedSysNode)!, "c4Context")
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
                      onClick={() => startTraceFrom(selectedSysNode.id, null)}
                    >
                      <GitBranch size={11} /> Paths through here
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
            {(["modified", "added"] as const)
              .filter((state) => Array.from(changeMarks.values()).some((m) => m.state === state))
              .map((state) => (
                <span key={state} className="sys-legend-item">
                  <span className="sys-legend-dot" style={{ background: CHANGE_COLOR[state] }} />
                  <span>{state === "added" ? "NEW CODE" : "CHANGED"}</span>
                </span>
              ))}
            {downstreamIds.size > 0 && useFlow && renderMode === "2d" && (
              <span className="sys-legend-item">
                <span className="sys-legend-dot is-ring" style={{ borderColor: DOWNSTREAM_COLOR }} />
                <span>RUNS AFTER A CHANGE</span>
              </span>
            )}
          </div>

          <div className="canvas-hud">
            <span ref={zoomHudRef}>
              {Math.round((renderMode === "3d" ? orbitRef.current.zoom : camera2DRef.current.zoom) * 100)}%
            </span>
            <span>
              {renderMode === "3d"
                ? "Drag to turn · Shift-drag to move · Double-click a card to open it"
                : currentCrumb.kind === "system"
                ? "Click a card for its paths · Double-click to open it"
                : currentCrumb.kind === "internals"
                ? "Double-click a handler to see its code path"
                : activeTrace
                ? `Tracing step ${traceStepIdx + 1}/${activeTrace.order.length}`
                : "Click a step to see its code · ← → walk the selected path"}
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
              onClick={resetView}
            >
              {renderMode === "3d" ? "Reset 3D" : "Fit"}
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
