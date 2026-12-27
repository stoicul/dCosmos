import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Code2,
  GitFork,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Route,
  Save,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type {
  DiffScope,
  ElementInternals,
  ImpactedJourneySummary,
  LogicFlowGraph,
  ModifiedLogicNodeHit,
  SavedJourneyDoc,
  WorkspaceEndpointSummary,
} from "../../bridge/types";
import { AmbientEffectOverlay } from "../../components/AmbientEffectOverlay";
import { BrandLogo } from "../../components/BrandLogo";
import { LoadingBar, SkeletonLines } from "../../components/Preloader";
import { TechBadgeRow } from "../../components/TechBadge";
import { useAppStore } from "../../stores/appStore";
import { detectTechnologies } from "../learn/techGlossary";
import { buildThemeCssVars, resolveEffectiveAppearance } from "../settings/themes";
import { inferExecutionZone, ZONE_STYLE } from "./systemTopology";
import { inferServiceIcon } from "./serviceIcons";
import { parseParamValue } from "./traceSimulator";
import { ArchitectureGraphCanvas } from "./ArchitectureGraphCanvas";
import { ROLE_META, type SysEdge, type SysNode, type SysRole } from "./sysCanvasRenderer";
import type { JourneyInputEdge, JourneyInputNode } from "./journeyBuilder";
import {
  computeJourneyFindings,
  createJourneySession,
  evaluateForkWithInputs,
  getActiveFrame,
  getActiveStep,
  getJourneyTimeline,
  getPreviewBranchHighlight,
  jumpToTimelineIndex,
  popLayerFrame,
  pushLayerFrame,
  selectBranch,
  serializeJourneyToMarkdown,
  setAutoResolveMode,
  setPreviewBranch,
  stepBackward,
  stepForward,
  type JourneyAutoResolveMode,
  type JourneyDepth,
  type JourneySession,
} from "./journeyEngine";

export interface DetachedJourneyProps {
  repoPath?: string | null;
  workspacePaths?: string[];
  entryNodeId?: string | null;
  entryHandlerId?: string | null;
  initialTab?: "impacted" | "routes" | "system" | "saved" | null;
  initialDiffScope?: DiffScope | null;
}

function triggerKindColor(kind: string): string {
  switch (kind) {
    case "http":
      return "#38bdf8";
    case "email":
      return "#f472b6";
    case "queue":
      return "#fb923c";
    case "cron":
      return "#facc15";
    case "ipc":
      return "#22d3ee";
    default:
      return "#a5b4fc";
  }
}

function internalsToGraph(
  internals: ElementInternals
): { nodes: JourneyInputNode[]; edges: JourneyInputEdge[] } {
  const z = internals.zone ?? "local";
  const zoneLabel = ZONE_STYLE[z]?.label ?? z;
  const nodes: JourneyInputNode[] = internals.nodes.map((n) => ({
    id: n.id,
    label: n.label,
    subtitle: n.detail,
    role: n.role,
    zone: z,
    zoneLabel,
    repoPath: internals.repoRoot,
    drillTarget: n.drillTarget,
  }));
  const edges: JourneyInputEdge[] = internals.edges.map((e) => ({
    id: e.id,
    from: e.from,
    to: e.to,
    label: e.label ?? undefined,
    kind: e.kind,
  }));
  return { nodes, edges };
}

function logicToGraph(
  logic: LogicFlowGraph,
  modifiedHits?: ModifiedLogicNodeHit[]
): { nodes: JourneyInputNode[]; edges: JourneyInputEdge[] } {
  const hitMap = new Map((modifiedHits ?? []).map((m) => [m.nodeId, m]));
  const nodes: JourneyInputNode[] = logic.nodes.map((n) => {
    const hit = hitMap.get(n.id);
    return {
      id: n.id,
      label: n.label,
      subtitle: n.detail,
      role: n.role,
      repoPath: logic.repoRoot,
      drillTarget: n.drillTarget,
      conditionExpr: n.conditionExpr,
      transformHint: n.transformHint,
      bindings: n.bindings,
      filePath: n.filePath,
      lineStart: n.lineStart,
      diffState: hit ? (hit.state === "added" ? "added" : "modified") : undefined,
      diffAdded: hit?.addedLines,
      diffRemoved: hit?.removedLines,
      diffPatch: hit?.patchSnippet,
      diffAttribution: hit?.attribution,
    };
  });
  const edges: JourneyInputEdge[] = logic.edges.map((e) => ({
    id: e.id,
    from: e.from,
    to: e.to,
    label: e.label ?? undefined,
    kind: e.kind,
  }));
  return { nodes, edges };
}

function buildSampleInputsFromParams(
  params: LogicFlowGraph["params"] | undefined,
  variant: "valid" | "empty"
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of params ?? []) {
    if (variant === "valid") {
      out[p.name] = parseParamValue(p.defaultSample);
    } else {
      const t = (p.typeHint || "").toLowerCase();
      if (t.includes("bool")) out[p.name] = false;
      else if (t.includes("num") || t.includes("int") || t.includes("f32") || t.includes("f64"))
        out[p.name] = 0;
      else out[p.name] = "";
    }
  }
  return out;
}

export const DetachedJourneyApp: React.FC<DetachedJourneyProps> = ({
  repoPath,
  workspacePaths,
  entryNodeId,
  entryHandlerId,
  initialTab,
  initialDiffScope,
}) => {
  const settings = useAppStore((s) => s.settings);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const workspaces = useAppStore((s) => s.workspaces);
  const showTechBadges = settings.showTechBadges ?? true;

  const [leftTab, setLeftTab] = useState<"impacted" | "system" | "routes" | "saved">(
    initialTab ?? "routes"
  );
  const [diffScope, setDiffScope] = useState<DiffScope>(initialDiffScope ?? "wip");
  const [impactedJourneys, setImpactedJourneys] = useState<ImpactedJourneySummary[]>([]);
  const [impactedLoading, setImpactedLoading] = useState(false);
  const [activeImpactedId, setActiveImpactedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [endpoints, setEndpoints] = useState<WorkspaceEndpointSummary[]>([]);
  const [endpointsLoading, setEndpointsLoading] = useState(false);
  const [savedJourneys, setSavedJourneys] = useState<SavedJourneyDoc[]>([]);
  const [activeSavedNotes, setActiveSavedNotes] = useState<Record<string, string>>({});
  const [session, setSession] = useState<JourneySession | null>(null);
  const [loadingLayer, setLoadingLayer] = useState<string | null>(null);
  const [internalsCache, setInternalsCache] = useState<Record<string, ElementInternals>>({});
  const [logicCache, setLogicCache] = useState<Record<string, LogicFlowGraph>>({});
  const [speedMs, setSpeedMs] = useState<number>(1500);
  const [toast, setToast] = useState<string | null>(null);
  const [paramDrafts, setParamDrafts] = useState<Record<string, string>>({});
  const [inputsOpen, setInputsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const activeStepRef = useRef<HTMLButtonElement | null>(null);
  const [autoFrameTick, setAutoFrameTick] = useState(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  useEffect(() => {
    void bootstrap().then(() => {
      if (repoPath) {
        void useAppStore.getState().openRepo(repoPath, undefined, undefined, {
          preserveSurface: true,
        });
      }
    });
  }, [bootstrap, repoPath]);

  const effectiveRoots = useMemo(() => {
    if (workspacePaths && workspacePaths.length > 0) return workspacePaths;
    if (workspaces.length > 0) return workspaces.map((w) => w.path);
    return repoPath ? [repoPath] : [];
  }, [workspacePaths, workspaces, repoPath]);

  const effectiveRootsKey = useMemo(
    () => effectiveRoots.slice().sort().join("|"),
    [effectiveRoots]
  );

  // Build an L0 workspace topology inside the studio so users can start top-down cross-service journeys.
  const systemGraph = useMemo(() => {
    const nodes: JourneyInputNode[] = [
      {
        id: "users",
        label: "Users / Clients",
        subtitle: "client entry",
        role: "client",
        zone: "local",
        zoneLabel: ZONE_STYLE.local.label,
      },
      ...effectiveRoots.slice(0, 12).map((p) => {
        const name = p.split(/[\\/]/).filter(Boolean).pop() || p;
        const z = inferExecutionZone(name, "service", "service");
        return {
          id: `ws_${name.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
          label: name,
          subtitle: p,
          role: "service",
          zone: z,
          zoneLabel: ZONE_STYLE[z].label,
          repoPath: p,
        };
      }),
      {
        id: "docs_store",
        label: "Docs & Mermaid IR",
        subtitle: "markdown / mdx",
        role: "docs",
        zone: "local",
        zoneLabel: ZONE_STYLE.local.label,
      },
      {
        id: "git_mcp",
        label: "Git & MCP Contracts",
        subtitle: "local files & stdio",
        role: "cli",
        zone: "local",
        zoneLabel: ZONE_STYLE.local.label,
      },
    ];
    const edges: JourneyInputEdge[] = [];
    let i = 0;
    for (const n of nodes) {
      if (n.role === "service") {
        edges.push({ id: `sy_${i++}`, from: "users", to: n.id, label: "request" });
        edges.push({ id: `sy_${i++}`, from: n.id, to: "docs_store", label: "sync docs" });
        edges.push({ id: `sy_${i++}`, from: n.id, to: "git_mcp", label: "local contracts" });
      }
    }
    return { nodes, edges };
  }, [effectiveRoots]);

  const launchSystemNode = useCallback(
    (startNodeId: string) => {
      setActiveSavedNotes({});
      const next = createJourneySession(systemGraph.nodes, systemGraph.edges, startNodeId, {
        id: `system-${startNodeId}`,
        title: `System › ${systemGraph.nodes.find((n) => n.id === startNodeId)?.label ?? startNodeId}`,
        depth: "L0",
        scopeLabel: "System",
        autoPlay: false,
      });
      if (next) setSession(next);
    },
    [systemGraph]
  );

  const launchSavedJourney = useCallback(
    (sj: SavedJourneyDoc) => {
      const notesMap: Record<string, string> = {};
      for (const st of sj.steps) {
        if (st.note) notesMap[st.node] = st.note;
      }
      setActiveSavedNotes(notesMap);

      const matched = sj.entryHandler
        ? endpoints.find((e) => e.handlerId === sj.entryHandler)
        : null;
      if (matched) {
        void launchEndpoint(matched);
        return;
      }
      if (sj.steps.length === 0) {
        showToast(`Saved journey "${sj.title}" has no steps.`);
        return;
      }
      const nodes: JourneyInputNode[] = sj.steps.map((st, idx) => ({
        id: st.node || `step_${idx}`,
        label: st.node || `Step ${idx + 1}`,
        subtitle: st.depth,
        role: st.depth === "L0" ? "service" : st.depth === "L1" ? "trigger" : "step",
        drillTarget: st.handler ?? undefined,
      }));
      const edges: JourneyInputEdge[] = sj.steps.slice(0, -1).map((st, idx) => ({
        id: `sj_${idx}`,
        from: nodes[idx].id,
        to: nodes[idx + 1].id,
        label: st.via ?? undefined,
      }));
      const next = createJourneySession(nodes, edges, nodes[0].id, {
        id: sj.id,
        title: sj.title,
        depth: (sj.steps[0]?.depth as JourneyDepth) || "L0",
        scopeLabel: sj.entryRepo ?? "Saved Tour",
        repoPath: sj.repoPath,
        autoPlay: false,
      });
      if (next) setSession(next);
    },
    [endpoints, showToast]
  );

  // Load workspace-wide endpoints (Routes & Entrypoints) + saved journeys
  useEffect(() => {
    if (effectiveRoots.length === 0) return;
    let cancelled = false;
    setEndpointsLoading(true);
    void dcosmosBridge
      .listWorkspaceEndpoints(effectiveRoots)
      .then((list) => {
        if (!cancelled) setEndpoints(list);
      })
      .catch((err) => {
        if (!cancelled) showToast(String(err));
      })
      .finally(() => {
        if (!cancelled) setEndpointsLoading(false);
      });

    const saveRoot = repoPath ?? effectiveRoots[0];
    if (saveRoot) {
      void dcosmosBridge
        .listSavedJourneys(saveRoot)
        .then((docs) => {
          if (!cancelled) setSavedJourneys(docs);
        })
        .catch(() => {
          if (!cancelled) setSavedJourneys([]);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [effectiveRootsKey, repoPath, showToast]);

  // Load Modification-Driven ("Impacted") Journeys for the active diff scope.
  useEffect(() => {
    if (effectiveRoots.length === 0) return;
    let cancelled = false;
    setImpactedLoading(true);
    void dcosmosBridge
      .listImpactedJourneys(effectiveRoots, diffScope)
      .then((list) => {
        if (cancelled) return;
        setImpactedJourneys(list);
        if (list.length > 0 && !initialTab && !entryHandlerId && !entryNodeId) {
          setLeftTab("impacted");
        }
      })
      .catch(() => {
        if (!cancelled) setImpactedJourneys([]);
      })
      .finally(() => {
        if (!cancelled) setImpactedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveRootsKey, diffScope, initialTab, entryHandlerId, entryNodeId]);

  const launchEndpoint = useCallback(
    async (
      ep: WorkspaceEndpointSummary,
      opts?: {
        title?: string;
        modifiedNodes?: ModifiedLogicNodeHit[];
        precomputedBranchChoices?: Record<string, string>;
        autoResolveMode?: JourneyAutoResolveMode;
        impactedId?: string | null;
      }
    ) => {
      setActiveImpactedId(opts?.impactedId ?? null);
      setLoadingLayer(`Opening ${ep.elementName} › ${ep.name}…`);
      try {
        const internals =
          internalsCache[ep.repoPath] ??
          (await dcosmosBridge.inspectElementInternals(ep.repoPath, ep.elementName, null));
        setInternalsCache((prev) => ({ ...prev, [ep.repoPath]: internals }));

        const l1Graph = internalsToGraph(internals);
        const l1Node =
          l1Graph.nodes.find((n) => n.drillTarget === ep.handlerId) ??
          l1Graph.nodes.find((n) => n.role === "trigger") ??
          l1Graph.nodes[0];
        if (!l1Node) {
          showToast(`No graph nodes found for ${ep.name}`);
          return;
        }

        const logicKey = `${ep.repoPath}::${ep.handlerId}`;
        const logic =
          logicCache[logicKey] ??
          (await dcosmosBridge.inspectElementLogic(ep.repoPath, ep.elementName, ep.handlerId));
        setLogicCache((prev) => ({ ...prev, [logicKey]: logic }));

        // Auto-seed sample inputs from handler params so input-driven branching works immediately.
        const seededInputs = buildSampleInputsFromParams(logic.params, "valid");
        const draft: Record<string, string> = {};
        for (const p of logic.params ?? []) {
          draft[p.name] = p.defaultSample;
        }
        setParamDrafts(draft);

        // Always anchor the journey at the highest-level L0 System entry (Users / Clients -> service).
        const normPath = (p: string) => p.replace(/\\/g, "/").toLowerCase().replace(/\/+$/, "");
        const sysServiceNode =
          systemGraph.nodes.find(
            (n) => n.role === "service" && n.repoPath && normPath(n.repoPath) === normPath(ep.repoPath)
          ) ??
          systemGraph.nodes.find(
            (n) => n.role === "service" && n.label.toLowerCase() === ep.elementName.toLowerCase()
          );
        const sysEntryEdge = sysServiceNode
          ? systemGraph.edges.find((e) => e.from === "users" && e.to === sysServiceNode.id)
          : undefined;
        const l0BranchChoices: Record<string, string> = {
          ...(opts?.precomputedBranchChoices ?? {}),
          ...(sysEntryEdge ? { users: sysEntryEdge.id } : {}),
        };

        let next: JourneySession | null = null;
        if (sysServiceNode) {
          next = createJourneySession(systemGraph.nodes, systemGraph.edges, "users", {
            id: `${ep.elementName}-${ep.name}`,
            title: opts?.title ?? `${ep.elementName} › ${ep.name}`,
            depth: "L0",
            scopeLabel: "System",
            branchChoices: l0BranchChoices,
            sampleInputs: Object.keys(seededInputs).length > 0 ? seededInputs : null,
            autoResolveMode: opts?.autoResolveMode ?? "inputs-happy",
            autoPlay: false,
          });
          if (next) {
            // Advance L0's caller marker onto the target service node so `stepForward` plays
            // Users -> <service> (L0) -> L1 handler -> L2 modified code in exact top-down order.
            const svcStepIdx = next.frames[0].steps.findIndex((s) => s.nodeId === sysServiceNode.id);
            if (svcStepIdx >= 0) {
              next = {
                ...next,
                frames: next.frames.map((f, i) => (i === 0 ? { ...f, stepIndex: svcStepIdx } : f)),
              };
            }
            next = pushLayerFrame(next, {
              depth: "L1",
              scopeLabel: ep.elementName,
              nodes: l1Graph.nodes,
              edges: l1Graph.edges,
              startNodeId: l1Node.id,
              repoPath: ep.repoPath,
              elementName: ep.elementName,
              handlerId: ep.handlerId,
              status: "paused",
            });
          }
        } else {
          next = createJourneySession(l1Graph.nodes, l1Graph.edges, l1Node.id, {
            id: `${ep.elementName}-${ep.name}`,
            title: opts?.title ?? `${ep.elementName} › ${ep.name}`,
            depth: "L1",
            scopeLabel: ep.elementName,
            repoPath: ep.repoPath,
            elementName: ep.elementName,
            handlerId: ep.handlerId,
            branchChoices: l0BranchChoices,
            sampleInputs: Object.keys(seededInputs).length > 0 ? seededInputs : null,
            autoResolveMode: opts?.autoResolveMode ?? "inputs-happy",
            autoPlay: false,
          });
        }
        if (!next) return;

        // Immediately push L2 Logic Flow so the user sees the full L0 -> L1 -> L2 story at once!
        const l2Graph = logicToGraph(logic, opts?.modifiedNodes);
        const startId =
          l2Graph.nodes.find((n) => n.role === "trigger")?.id ?? l2Graph.nodes[0]?.id;
        if (startId) {
          next = pushLayerFrame(next, {
            depth: "L2",
            scopeLabel: ep.name,
            nodes: l2Graph.nodes,
            edges: l2Graph.edges,
            startNodeId: startId,
            repoPath: ep.repoPath,
            elementName: ep.elementName,
            handlerId: ep.handlerId,
            status: "paused",
          });
        }
        // Start playback at step 0 (highest-level L0 Users / Clients) so the full impact path plays top-down.
        next = jumpToTimelineIndex(next, 0);
        setSession(next);
      } catch (err) {
        showToast(String(err));
      } finally {
        setLoadingLayer(null);
      }
    },
    [internalsCache, logicCache, systemGraph, showToast]
  );

  const launchImpactedJourney = useCallback(
    (imp: ImpactedJourneySummary) => {
      const ep: WorkspaceEndpointSummary = {
        id: imp.id,
        repoPath: imp.repoPath,
        elementName: imp.elementName,
        handlerId: imp.handlerId,
        name: imp.handlerName,
        triggerKind: imp.triggerKind,
        filePath: imp.filePath,
        lineStart: 1,
        lineEnd: 1,
        summary: `${imp.changedFiles.length} modified file(s)`,
        bindings: imp.downstreamBindingsAfterEdit,
        zone: imp.zone,
      };
      void launchEndpoint(ep, {
        title: imp.title,
        modifiedNodes: imp.modifiedNodes,
        precomputedBranchChoices: imp.precomputedBranchChoices,
        autoResolveMode: "target-modified",
        impactedId: imp.id,
      });
    },
    [launchEndpoint]
  );

  // Auto-open the requested entryNodeId (L0), entryHandlerId (L2), matching repo endpoint, or first endpoint.
  const autoLaunchedRef = useRef(false);
  useEffect(() => {
    if (autoLaunchedRef.current || session) return;

    // 1. Explicit L2 handler requested
    if (entryHandlerId) {
      if (endpoints.length === 0) return;
      const match = endpoints.find((e) => e.handlerId === entryHandlerId);
      if (match) {
        autoLaunchedRef.current = true;
        void launchEndpoint(match);
        return;
      }
    }

    // 2. Explicit L0 system node selected (e.g. "users", "user", or a service node)
    if (entryNodeId && !initialTab) {
      const low = entryNodeId.toLowerCase();
      const matchedSys =
        systemGraph.nodes.find((n) => n.id.toLowerCase() === low) ??
        (low.includes("user") || low.includes("client") || low.includes("browser") || low.includes("edge")
          ? systemGraph.nodes.find((n) => n.id === "users")
          : systemGraph.nodes.find(
              (n) =>
                n.role === "service" &&
                (low.includes(n.label.toLowerCase()) || n.label.toLowerCase().includes(low))
            ));
      if (matchedSys) {
        autoLaunchedRef.current = true;
        setLeftTab("system");
        launchSystemNode(matchedSys.id);
        return;
      }
    }

    // 3. Fallback: prefer an endpoint inside the requested repoPath before endpoints[0]
    if (endpoints.length === 0) return;
    autoLaunchedRef.current = true;
    const normRepo = (p: string) => p.replace(/\\/g, "/").toLowerCase().replace(/\/+$/, "");
    const repoMatch = repoPath
      ? endpoints.find((e) => normRepo(e.repoPath) === normRepo(repoPath))
      : null;
    const match = repoMatch ?? endpoints[0];
    if (match) {
      void launchEndpoint(match);
    }
  }, [
    endpoints,
    entryNodeId,
    entryHandlerId,
    initialTab,
    repoPath,
    systemGraph,
    launchEndpoint,
    launchSystemNode,
    session,
  ]);

  const activeFrame = session ? getActiveFrame(session) : null;
  const activeStep = session ? getActiveStep(session) : null;
  const timeline = useMemo(
    () => (session ? getJourneyTimeline(session) : { items: [], currentIndex: 0, total: 0 }),
    [session]
  );
  const previewHighlight = useMemo(
    () => (session ? getPreviewBranchHighlight(session) : null),
    [session]
  );
  const findings = useMemo(
    () => (session ? computeJourneyFindings(session) : null),
    [session]
  );

  // Smooth auto-play timer (stops cleanly on fork or completion)
  useEffect(() => {
    if (!session || session.status !== "playing" || speedMs <= 0) return;
    const t = window.setTimeout(() => {
      setSession((cur) => (cur && cur.status === "playing" ? stepForward(cur) : cur));
    }, speedMs);
    return () => window.clearTimeout(t);
  }, [session, speedMs]);

  // Keep active timeline chip scrolled into view
  useEffect(() => {
    activeStepRef.current?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [timeline.currentIndex]);

  const drillCurrentStep = useCallback(async () => {
    if (!session || !activeFrame || !activeStep) return;
    if (activeFrame.depth === "L0" && activeStep.repoPath) {
      setLoadingLayer(`Inspecting ${activeStep.label}…`);
      try {
        const res =
          internalsCache[activeStep.repoPath] ??
          (await dcosmosBridge.inspectElementInternals(
            activeStep.repoPath,
            activeStep.label,
            activeStep.scopePath ?? null
          ));
        setInternalsCache((prev) => ({ ...prev, [activeStep.repoPath!]: res }));
        const g = internalsToGraph(res);
        const startId = g.nodes.find((n) => n.role === "trigger")?.id ?? g.nodes[0]?.id;
        if (startId) {
          setSession((cur) =>
            cur
              ? pushLayerFrame(cur, {
                  depth: "L1",
                  scopeLabel: activeStep.label,
                  nodes: g.nodes,
                  edges: g.edges,
                  startNodeId: startId,
                  repoPath: res.repoRoot,
                  elementName: res.elementName,
                  status: "paused",
                })
              : cur
          );
        }
      } catch (err) {
        showToast(String(err));
      } finally {
        setLoadingLayer(null);
      }
      return;
    }

    if (activeStep.drillTarget && activeFrame.repoPath && activeFrame.elementName) {
      setLoadingLayer(`Loading ${activeStep.label} logic…`);
      try {
        const key = `${activeFrame.repoPath}::${activeStep.drillTarget}`;
        const logic =
          logicCache[key] ??
          (await dcosmosBridge.inspectElementLogic(
            activeFrame.repoPath,
            activeFrame.elementName,
            activeStep.drillTarget
          ));
        setLogicCache((prev) => ({ ...prev, [key]: logic }));
        const g = logicToGraph(logic);
        const startId = g.nodes.find((n) => n.role === "trigger")?.id ?? g.nodes[0]?.id;
        if (startId) {
          setSession((cur) =>
            cur
              ? pushLayerFrame(cur, {
                  depth: "L2",
                  scopeLabel: activeStep.label,
                  nodes: g.nodes,
                  edges: g.edges,
                  startNodeId: startId,
                  repoPath: logic.repoRoot,
                  elementName: logic.elementName,
                  handlerId: logic.handlerId,
                  status: "paused",
                })
              : cur
          );
        }
      } catch (err) {
        showToast(String(err));
      } finally {
        setLoadingLayer(null);
      }
    }
  }, [session, activeFrame, activeStep, internalsCache, logicCache, showToast]);

  const handleSaveCurrentJourney = useCallback(async () => {
    if (!session) return;
    const targetRepo = repoPath ?? effectiveRoots[0];
    if (!targetRepo) {
      showToast("No repository available to save this journey.");
      return;
    }
    const md = serializeJourneyToMarkdown(session);
    try {
      const rel = await dcosmosBridge.saveJourneyDoc(targetRepo, session.id, md);
      showToast(`Saved journey to ${rel}`);
      const refreshed = await dcosmosBridge.listSavedJourneys(targetRepo);
      setSavedJourneys(refreshed);
    } catch (err) {
      showToast(String(err));
    }
  }, [session, repoPath, effectiveRoots, showToast]);

  const applySampleInputs = useCallback(() => {
    const parsed: Record<string, unknown> = {};
    for (const [k, raw] of Object.entries(paramDrafts)) {
      if (!k.trim()) continue;
      parsed[k.trim()] = parseParamValue(raw);
    }
    setSession((cur) => (cur ? { ...cur, sampleInputs: parsed } : cur));
    setInputsOpen(false);
    showToast("Applied sample inputs to decision branches.");
  }, [paramDrafts, showToast]);

  // Trigger smooth auto-frame inside the shared ArchitectureGraphCanvas (respects user pan cooldown).
  const centerActiveNode = useCallback(() => {
    setAutoFrameTick((t) => t + 1);
  }, []);

  // Keyboard-first navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        if (e.key === "Escape") (e.target as HTMLElement).blur();
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (!session) return;
      if (e.key === " ") {
        e.preventDefault();
        setSession((cur) => {
          if (!cur) return cur;
          if (cur.status === "playing") return { ...cur, status: "paused" };
          if (cur.status === "completed") {
            return jumpToTimelineIndex({ ...cur, status: "playing" }, 0);
          }
          return { ...cur, status: "playing" };
        });
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        setSession((cur) => (cur ? stepForward(cur, { allowForkAutoAdvance: false }) : cur));
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "h") {
        e.preventDefault();
        setSession((cur) => (cur ? stepBackward(cur) : cur));
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        centerActiveNode();
      } else if (e.key === "Enter") {
        e.preventDefault();
        void drillCurrentStep();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setSession((cur) => (cur ? popLayerFrame(cur) : cur));
      } else if (e.key === "Escape") {
        setSession((cur) => (cur ? setPreviewBranch(cur, null) : cur));
      } else if (/^[1-9]$/.test(e.key) && activeStep) {
        const opt = activeStep.branchOptions[Number(e.key) - 1];
        if (opt) {
          e.preventDefault();
          setSession((cur) => (cur ? selectBranch(cur, activeStep.nodeId, opt.edgeId) : cur));
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session, activeStep, drillCurrentStep, centerActiveNode]);

  const filteredEndpoints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return endpoints;
    return endpoints.filter((e) =>
      `${e.elementName} ${e.name} ${e.triggerKind} ${e.filePath} ${e.bindings.join(" ")}`
        .toLowerCase()
        .includes(q)
    );
  }, [endpoints, searchQuery]);

  const groupedEndpoints = useMemo(() => {
    const map = new Map<string, WorkspaceEndpointSummary[]>();
    for (const ep of filteredEndpoints) {
      const k = ep.triggerKind.toUpperCase();
      const list = map.get(k) ?? [];
      list.push(ep);
      map.set(k, list);
    }
    return Array.from(map.entries());
  }, [filteredEndpoints]);

  const activeNodeObj =
    activeFrame && activeStep
      ? activeFrame.nodes.find((n) => n.id === activeStep.nodeId) ?? null
      : null;

  const activeLogicData =
    activeFrame?.depth === "L2" && activeFrame.repoPath && activeFrame.handlerId
      ? logicCache[`${activeFrame.repoPath}::${activeFrame.handlerId}`] ?? null
      : null;
  const activeLogicNode =
    activeLogicData && activeStep
      ? activeLogicData.nodes.find((n) => n.id === activeStep.nodeId) ?? null
      : null;

  const detectedTech = useMemo(() => {
    if (!activeStep || !showTechBadges) return [];
    const zone = activeStep.zone ?? inferExecutionZone(activeStep.label, activeStep.subtitle, activeStep.role);
    return detectTechnologies({
      label: activeStep.label,
      subtitle: activeStep.subtitle,
      role: activeStep.role,
      zone,
      icon: inferServiceIcon(activeStep.label, activeStep.subtitle, activeStep.role),
      paths: activeLogicNode?.filePath ? [activeLogicNode.filePath] : [],
      bindings: activeLogicNode?.bindings ?? [],
      limit: 6,
    });
  }, [activeStep, activeLogicNode, showTechBadges]);

  const canvasNodes: SysNode[] = useMemo(() => {
    if (!activeFrame) return [];
    const validRoles = new Set<string>(Object.keys(ROLE_META));
    return activeFrame.nodes.map((n) => {
      const role = (validRoles.has(n.role) ? n.role : "service") as SysRole;
      const layer: 0 | 1 | 2 =
        role === "client" || role === "trigger"
          ? 0
          : role === "database" || role === "io" || role === "docs" || role === "error" || role === "output"
          ? 2
          : 1;
      return {
        id: n.id,
        label: n.label,
        subtitle: n.subtitle,
        layer,
        role,
        zone: (n.zone as SysNode["zone"]) ?? undefined,
        zoneLabel: n.zoneLabel,
        icon: inferServiceIcon(n.label, n.subtitle, role),
        color: ROLE_META[role].color,
        repoPath: n.repoPath,
        scopePath: n.scopePath,
        drillTarget: n.drillTarget,
        conditionExpr: n.conditionExpr,
        transformHint: n.transformHint,
        bindings: n.bindings,
        filePath: n.filePath,
        lineStart: n.lineStart,
        diffState: n.diffState,
        diffBadge:
          n.diffState && ((n.diffAdded ?? 0) > 0 || (n.diffRemoved ?? 0) > 0)
            ? `+${n.diffAdded ?? 0}/-${n.diffRemoved ?? 0}`
            : undefined,
      };
    });
  }, [activeFrame]);

  const canvasEdges: SysEdge[] = useMemo(() => {
    if (!activeFrame) return [];
    return activeFrame.edges.map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      label: e.label,
      kind: e.kind,
    }));
  }, [activeFrame]);

  const appearance = resolveEffectiveAppearance(settings, repoPath ?? null);
  const cssVars = buildThemeCssVars(
    appearance,
    settings.translucentChrome ?? true,
    settings.monoFontSize ?? 12
  );

  const depthBadge = (d: JourneyDepth) => (
    <span className={`sys-journey-depth depth-${d}`}>{d}</span>
  );

  return (
    <div
      className={`app-shell detached-shell journey-studio-shell${
        appearance.isWinter ? " theme-winter" : ""
      }${appearance.theme.isLight ? " theme-light" : ""}`}
      style={cssVars}
    >
      <AmbientEffectOverlay
        mode={appearance.ambientEffect}
        intensity={appearance.ambientEffectIntensity}
      />

      <header className="topbar detached-topbar">
        <div className="brand-group">
          <BrandLogo size={22} withCard />
          <span className="repo-name">Request Journey Studio</span>
          {activeFrame && (
            <span className="template-badge">
              {activeFrame.depth} · {activeFrame.scopeLabel}
            </span>
          )}
        </div>
        <div className="topbar-actions">
          {session && (
            <>
              <select
                className="canvas-pane-select"
                value={session.autoResolveMode}
                onChange={(e) => {
                  const mode = e.target.value as JourneyAutoResolveMode;
                  setSession((cur) => (cur ? setAutoResolveMode(cur, mode) : cur));
                }}
                aria-label="Branch resolution mode"
                title="How forks resolve during playback"
              >
                <option value="inputs-happy">Auto: Inputs &amp; Happy</option>
                <option value="target-modified">Auto: To Modified</option>
                <option value="error-paths">Auto: Failure Audit</option>
                <option value="manual-forks">Ask at Forks</option>
              </select>
              <select
                className="canvas-pane-select"
                value={String(speedMs)}
                onChange={(e) => setSpeedMs(Number(e.target.value))}
                aria-label="Playback speed"
              >
                <option value="1800">Speed: 1x</option>
                <option value="1050">Speed: 1.5x</option>
                <option value="0">Manual</option>
              </select>
              <button
                className="ghost-btn"
                title="Save this journey to .dcosmos/journeys/"
                onClick={() => void handleSaveCurrentJourney()}
              >
                <Save size={12} /> Save Journey
              </button>
            </>
          )}
        </div>
      </header>

      <div className="journey-studio-grid">
        {/* LEFT PANE: Searchable Routes & Saved Journeys */}
        <aside className="journey-studio-left">
          <div className="journey-studio-tabs">
            <button
              className={`orbit-btn ${leftTab === "impacted" ? "active" : ""}`}
              onClick={() => setLeftTab("impacted")}
            >
              Impacted ({impactedJourneys.length})
            </button>
            <button
              className={`orbit-btn ${leftTab === "routes" ? "active" : ""}`}
              onClick={() => setLeftTab("routes")}
            >
              Routes ({endpoints.length})
            </button>
            <button
              className={`orbit-btn ${leftTab === "system" ? "active" : ""}`}
              onClick={() => setLeftTab("system")}
            >
              System
            </button>
            <button
              className={`orbit-btn ${leftTab === "saved" ? "active" : ""}`}
              onClick={() => setLeftTab("saved")}
            >
              Saved ({savedJourneys.length})
            </button>
          </div>

          {leftTab === "impacted" && (
            <>
              <div className="journey-scope-row">
                {(
                  [
                    { id: "wip", label: "WIP" },
                    { id: "head", label: "Last Commit" },
                    { id: "branch", label: "Branch" },
                  ] as const
                ).map((sc) => (
                  <button
                    key={sc.id}
                    className={`orbit-btn ${diffScope === sc.id ? "active" : ""}`}
                    onClick={() => setDiffScope(sc.id)}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
              <div className="journey-endpoint-list">
                {impactedLoading ? (
                  <div style={{ padding: 10 }}>
                    <SkeletonLines rows={3} card />
                    <div style={{ height: 8 }} />
                    <SkeletonLines rows={3} card />
                  </div>
                ) : impactedJourneys.length === 0 ? (
                  <div className="empty-hint">
                    No impacted journeys found for <strong>{diffScope.toUpperCase()}</strong>. Try{" "}
                    <strong>Last Commit</strong> or switch to <strong>Routes</strong> to explore any
                    endpoint.
                  </div>
                ) : (
                  impactedJourneys.map((imp) => (
                    <button
                      key={imp.id}
                      className={`journey-ep-item journey-impacted-card${
                        activeImpactedId === imp.id ? " active" : ""
                      }`}
                      onClick={() => launchImpactedJourney(imp)}
                    >
                      <div className="journey-ep-row">
                        <span
                          className="journey-ep-kind"
                          style={{ color: triggerKindColor(imp.triggerKind) }}
                        >
                          {imp.triggerKind.toUpperCase()}
                        </span>
                        <span className="journey-ep-name">{imp.handlerName}</span>
                        <span className="journey-diff-pill">
                          <span className="add">+{imp.totalAdded}</span>
                          <span className="del">-{imp.totalRemoved}</span>
                        </span>
                      </div>
                      <div className="journey-ep-meta">
                        <span>{imp.elementName}</span>
                        {imp.scenarioVariant && <span>· {imp.scenarioVariant}</span>}
                        {imp.downstreamBindingsAfterEdit.length > 0 && (
                          <span>→ {imp.downstreamBindingsAfterEdit.slice(0, 2).join(", ")}</span>
                        )}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </>
          )}

          {leftTab === "system" && (
            <div className="journey-endpoint-list">
              <div className="journey-ep-group">
                <div className="journey-ep-group-title">Start From System Node (L0)</div>
                {systemGraph.nodes
                  .filter((n) => n.role === "client" || n.role === "service")
                  .map((n) => (
                    <button
                      key={n.id}
                      className={`journey-ep-item${
                        activeFrame?.depth === "L0" && activeFrame.startNodeId === n.id
                          ? " active"
                          : ""
                      }`}
                      onClick={() => launchSystemNode(n.id)}
                    >
                      <div className="journey-ep-row">
                        <span className={`sys-journey-depth depth-L0`}>L0</span>
                        <span className="journey-ep-name">{n.label}</span>
                      </div>
                      <div className="journey-ep-meta">
                        <span>{n.zoneLabel ?? n.role}</span>
                      </div>
                    </button>
                  ))}
              </div>
            </div>
          )}

          {leftTab === "routes" && (
            <>
              <div className="journey-search-wrap">
                <Search size={12} className="journey-search-ico" />
                <input
                  ref={searchRef}
                  className="journey-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="/ Filter routes, IPC, queues…"
                />
              </div>
              <div className="journey-endpoint-list">
                {endpointsLoading ? (
                  <div style={{ padding: 10 }}>
                    <SkeletonLines rows={4} card />
                    <div style={{ height: 8 }} />
                    <SkeletonLines rows={3} card />
                  </div>
                ) : groupedEndpoints.length === 0 ? (
                  <div className="empty-hint">No entrypoints matched.</div>
                ) : (
                  groupedEndpoints.map(([kind, list]) => (
                    <div key={kind} className="journey-ep-group">
                      <div className="journey-ep-group-title">
                        {kind} ({list.length})
                      </div>
                      {list.map((ep) => {
                        const isSelected = session?.frames.some(
                          (f) => f.handlerId === ep.handlerId
                        );
                        return (
                          <button
                            key={ep.id}
                            className={`journey-ep-item${isSelected ? " active" : ""}`}
                            onClick={() => void launchEndpoint(ep)}
                          >
                            <div className="journey-ep-row">
                              <span
                                className="journey-ep-kind"
                                style={{ color: triggerKindColor(ep.triggerKind) }}
                              >
                                {ep.triggerKind.toUpperCase()}
                              </span>
                              <span className="journey-ep-name">{ep.name}</span>
                            </div>
                            <div className="journey-ep-meta">
                              <span>{ep.elementName}</span>
                              {ep.bindings.length > 0 && (
                                <span>· {ep.bindings.length} bindings</span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {leftTab === "saved" && (
            <div className="journey-endpoint-list">
              {savedJourneys.length === 0 ? (
                <div className="empty-hint">
                  No saved journeys yet. Click <strong>Save Journey</strong> in the top bar to save
                  a reusable flow to <code>.dcosmos/journeys/</code>.
                </div>
              ) : (
                savedJourneys.map((sj) => (
                  <button
                    key={sj.relPath}
                    className="journey-ep-item"
                    onClick={() => launchSavedJourney(sj)}
                  >
                    <div className="journey-ep-name">{sj.title}</div>
                    <div className="journey-ep-meta">
                      <span>{sj.steps.length} steps</span>
                      <span>· {sj.relPath}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </aside>

        {/* CENTER PANE: Spacious Flow Canvas */}
        <main className="journey-studio-center">
          {(loadingLayer || endpointsLoading) && <LoadingBar label={loadingLayer ?? "Loading"} />}

          {session && activeFrame && session.activeFrameIndex > 0 && (
            <button
              className="journey-parent-pill"
              onClick={() => setSession((cur) => (cur ? popLayerFrame(cur) : cur))}
            >
              <ArrowLeft size={12} />
              <span>
                Back to {session.frames[session.activeFrameIndex - 1].depth} ·{" "}
                {session.frames[session.activeFrameIndex - 1].scopeLabel}
              </span>
            </button>
          )}

          {!activeFrame ? (
            <div className="welcome-empty">
              <Route size={38} color="var(--accent)" />
              <h2>Select a Route or Entrypoint</h2>
              <p className="muted-sm">
                Pick any HTTP route, IPC command, queue consumer, cron job, or email handler on the
                left to step through its full cross-layer execution flow.
              </p>
            </div>
          ) : (
            <ArchitectureGraphCanvas
              nodes={canvasNodes}
              edges={canvasEdges}
              themeId={settings.themeId}
              accentColor={settings.accentColor}
              highlightNodeIds={activeFrame.nodeIds}
              highlightEdgeIds={activeFrame.edgeIds}
              activeNodeId={activeStep?.nodeId ?? null}
              selectedNodeId={activeStep?.nodeId ?? null}
              previewBranchEdgeId={previewHighlight?.edgeId ?? null}
              previewTargetNodeId={previewHighlight?.targetId ?? null}
              initialMode={activeFrame.depth === "L0" ? "3d" : "2d"}
              autoFrameTrigger={autoFrameTick}
              onSelectNode={(nodeId) => {
                if (!nodeId || !session) return;
                const stepIdx = activeFrame.steps.findIndex((s) => s.nodeId === nodeId);
                if (stepIdx >= 0) {
                  setSession((cur) => {
                    if (!cur) return cur;
                    const nextFrames = cur.frames.map((f, i) =>
                      i === cur.activeFrameIndex ? { ...f, stepIndex: stepIdx } : f
                    );
                    return { ...cur, frames: nextFrames, status: "paused" };
                  });
                }
              }}
              onDrillNode={(node) => {
                if (node.drillTarget || node.repoPath) {
                  void drillCurrentStep();
                }
              }}
            />
          )}
        </main>

        {/* RIGHT PANE: Structured Hop Inspector & Fork Picker */}
        <aside className="journey-studio-right">
          {!activeStep || !activeFrame ? (
            <div className="empty-hint" style={{ padding: 14 }}>
              Hop details, forks, code peek, and technology cards appear here when a journey is
              active.
            </div>
          ) : (
            <div className="journey-inspector-scroll">
              <div className="journey-insp-head">
                {depthBadge(activeFrame.depth)}
                <span className="journey-insp-scope">{activeFrame.scopeLabel}</span>
                {activeStep.zoneLabel && (
                  <span className="sys-binding-chip">{activeStep.zoneLabel}</span>
                )}
              </div>

              <h3 className="journey-insp-title">{activeStep.label}</h3>
              <p className="journey-insp-caption">
                {activeSavedNotes[activeStep.nodeId] ?? activeStep.caption}
              </p>

              {findings && (
                <div className="journey-findings-card">
                  <div className="wip-section-title">Journey Findings &amp; Data Flow</div>
                  <div
                    className={`journey-delta-box${
                      activeNodeObj?.diffState ? " is-modified" : ""
                    }`}
                  >
                    {findings.stepFindings[activeStep.nodeId]?.deltaSummary ?? activeStep.caption}
                  </div>
                  <div className="journey-findings-grid">
                    <div className="journey-finding-stat">
                      <span>Zones Crossed</span>
                      <strong>
                        {findings.zonesCrossed.length > 0
                          ? findings.zonesCrossed.join(" → ")
                          : "Local"}
                      </strong>
                    </div>
                    <div className="journey-finding-stat">
                      <span>Guards / Branches</span>
                      <strong>
                        {findings.guardsEvaluated} guard · {findings.untestedBranchCount} alt
                      </strong>
                    </div>
                    <div className="journey-finding-stat">
                      <span>Bindings Touched</span>
                      <strong>
                        {findings.bindingsTouched.length > 0
                          ? findings.bindingsTouched.join(", ")
                          : "None"}
                      </strong>
                    </div>
                    <div className="journey-finding-stat">
                      <span>Modified Hops</span>
                      <strong>
                        {findings.modifiedStepCount > 0
                          ? `${findings.modifiedStepCount} (+${findings.totalAddedLines}/-${findings.totalRemovedLines})`
                          : "0 in path"}
                      </strong>
                    </div>
                  </div>
                  {findings.firstModifiedTimelineIndex !== null && (
                    <button
                      className="ghost-btn"
                      onClick={() =>
                        setSession((cur) =>
                          cur
                            ? jumpToTimelineIndex(cur, findings.firstModifiedTimelineIndex!)
                            : cur
                        )
                      }
                    >
                      Jump to Modified Step ⤵
                    </button>
                  )}
                </div>
              )}

              {activeLogicNode?.filePath && (
                <div className="journey-insp-loc">
                  <Code2 size={11} />
                  <span>
                    {activeLogicNode.filePath}
                    {activeLogicNode.lineStart ? `:${activeLogicNode.lineStart}` : ""}
                  </span>
                </div>
              )}

              {showTechBadges && detectedTech.length > 0 && (
                <div className="journey-insp-section">
                  <div className="wip-section-title">Technologies &amp; Concepts</div>
                  <TechBadgeRow entries={detectedTech} compact />
                </div>
              )}

              {activeStep.branchOptions.length > 1 && (
                <div className="journey-insp-section">
                  <div className="wip-section-title">
                    <GitFork size={11} /> Choose Next Path ({activeStep.branchOptions.length})
                  </div>
                  <div className="journey-fork-list">
                    {activeStep.branchOptions.map((opt, idx) => {
                      const inputMatchedEdge =
                        activeNodeObj && activeFrame.depth === "L2" && session?.sampleInputs
                          ? evaluateForkWithInputs(
                              activeNodeObj,
                              activeFrame.edges.filter((e) => e.from === activeStep.nodeId),
                              session.sampleInputs
                            )
                          : null;
                      const isInputMatch = inputMatchedEdge === opt.edgeId;
                      return (
                        <button
                          key={opt.edgeId}
                          className={`journey-fork-card${
                            session?.branchChoices[activeStep.nodeId] === opt.edgeId ||
                            isInputMatch
                              ? " is-selected"
                              : ""
                          }`}
                          onMouseEnter={() =>
                            setSession((cur) => (cur ? setPreviewBranch(cur, opt.edgeId) : cur))
                          }
                          onMouseLeave={() =>
                            setSession((cur) => (cur ? setPreviewBranch(cur, null) : cur))
                          }
                          onClick={() =>
                            setSession((cur) =>
                              cur ? selectBranch(cur, activeStep.nodeId, opt.edgeId) : cur
                            )
                          }
                        >
                          <span className="journey-kbd">{idx + 1}</span>
                          <span className="journey-fork-main">
                            <strong>
                              {opt.targetLabel}
                              {isInputMatch && (
                                <span className="journey-fork-match">inputs</span>
                              )}
                            </strong>
                            {opt.edgeLabel && <small>{opt.edgeLabel}</small>}
                          </span>
                          <ArrowRight size={12} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="journey-insp-actions">
                {(activeStep.drillTarget || (activeFrame.depth === "L0" && activeNodeObj?.repoPath)) && (
                  <button
                    className="primary-sm"
                    onClick={() => void drillCurrentStep()}
                  >
                    <Layers size={12} />
                    {activeFrame.depth === "L0" ? "Trace Inside Service" : "Step Logic Flow"}
                  </button>
                )}
                {activeFrame.depth === "L2" && (
                  <button
                    className="ghost-btn"
                    onClick={() => setInputsOpen((v) => !v)}
                  >
                    <Sparkles size={12} /> Sample Inputs
                  </button>
                )}
              </div>

              {inputsOpen && activeFrame.depth === "L2" && (
                <div className="journey-inputs-box">
                  {activeLogicData?.params && activeLogicData.params.length > 0 && (
                    <div className="journey-preset-row">
                      <button
                        className="ghost-btn"
                        onClick={() => {
                          const nextInputs = buildSampleInputsFromParams(
                            activeLogicData.params,
                            "valid"
                          );
                          const draft: Record<string, string> = {};
                          for (const p of activeLogicData.params) draft[p.name] = p.defaultSample;
                          setParamDrafts(draft);
                          setSession((cur) =>
                            cur
                              ? {
                                  ...cur,
                                  sampleInputs: nextInputs,
                                  autoResolveMode: "inputs-happy",
                                }
                              : cur
                          );
                          showToast("Applied Valid Sample preset.");
                        }}
                      >
                        Valid Sample
                      </button>
                      <button
                        className="ghost-btn"
                        onClick={() => {
                          const nextInputs = buildSampleInputsFromParams(
                            activeLogicData.params,
                            "empty"
                          );
                          const draft: Record<string, string> = {};
                          for (const p of activeLogicData.params) {
                            draft[p.name] = String(nextInputs[p.name] ?? "");
                          }
                          setParamDrafts(draft);
                          setSession((cur) =>
                            cur
                              ? {
                                  ...cur,
                                  sampleInputs: nextInputs,
                                  autoResolveMode: "inputs-happy",
                                }
                              : cur
                          );
                          showToast("Applied Empty / Invalid preset.");
                        }}
                      >
                        Empty / Invalid
                      </button>
                    </div>
                  )}
                  {Object.keys(paramDrafts).length === 0 ? (
                    <div className="muted-sm">No typed parameters detected on this handler.</div>
                  ) : (
                    Object.entries(paramDrafts).map(([k, v]) => (
                      <label key={k} className="trace-param-row">
                        <span className="trace-param-label">{k}</span>
                        <input
                          className="trace-param-input"
                          value={v}
                          onChange={(e) =>
                            setParamDrafts((prev) => ({ ...prev, [k]: e.target.value }))
                          }
                        />
                      </label>
                    ))
                  )}
                  <button className="primary-sm" onClick={applySampleInputs}>
                    Apply Inputs
                  </button>
                </div>
              )}

              {activeNodeObj?.diffPatch && (
                <div className="journey-insp-section">
                  <div className="wip-section-title">
                    Git Diff Hunk ({activeNodeObj.diffAttribution ?? "direct"})
                  </div>
                  <pre className="logic-diff-peek">
                    {activeNodeObj.diffPatch.split("\n").map((line, i) => {
                      const cls = line.startsWith("+")
                        ? "add"
                        : line.startsWith("-")
                        ? "del"
                        : line.startsWith("@@")
                        ? "hdr"
                        : "";
                      return (
                        <div key={i} className={`logic-diff-line ${cls}`}>
                          {line}
                        </div>
                      );
                    })}
                  </pre>
                </div>
              )}

              {activeLogicNode?.codeSnippet && (
                <div className="journey-insp-section">
                  <div className="wip-section-title">Source Peek</div>
                  <pre className="logic-code-peek">{activeLogicNode.codeSnippet}</pre>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* BOTTOM FULL-WIDTH STEPPER RAIL */}
      <footer className="journey-studio-footer">
        <div className="journey-transport">
          <button
            className="ghost-btn"
            disabled={!session}
            title="Previous hop (←)"
            onClick={() => setSession((cur) => (cur ? stepBackward(cur) : cur))}
          >
            <SkipBack size={12} />
          </button>
          <button
            className="primary-sm"
            disabled={!session}
            title="Play / Pause / Replay (Space)"
            onClick={() =>
              setSession((cur) => {
                if (!cur) return cur;
                if (cur.status === "playing") return { ...cur, status: "paused" };
                if (cur.status === "completed") {
                  return jumpToTimelineIndex({ ...cur, status: "playing" }, 0);
                }
                return { ...cur, status: "playing" };
              })
            }
          >
            {session?.status === "playing" ? (
              <Pause size={12} />
            ) : session?.status === "completed" ? (
              <RotateCcw size={12} />
            ) : (
              <Play size={12} />
            )}
            <span>
              {session?.status === "playing"
                ? "Pause"
                : session?.status === "completed"
                ? "Replay"
                : "Play"}
            </span>
          </button>
          <button
            className="ghost-btn"
            disabled={!session}
            title="Next hop (→)"
            onClick={() =>
              setSession((cur) => (cur ? stepForward(cur, { allowForkAutoAdvance: false }) : cur))
            }
          >
            <SkipForward size={12} />
          </button>
          <span className="hud-meta">
            {timeline.total > 0 ? `${timeline.currentIndex + 1} / ${timeline.total}` : "0 / 0"}
          </span>
        </div>

        <div className="journey-stepper-rail">
          {timeline.items.map((item, idx) => (
            <React.Fragment key={`${item.frameIndex}-${item.nodeId}-${idx}`}>
              {idx > 0 && <ChevronRight size={11} className="sys-crumb-sep" />}
              <button
                ref={item.isCurrent ? activeStepRef : undefined}
                className={`sys-journey-chip${
                  item.isCurrent ? " is-active" : item.isVisited ? " is-done" : ""
                }`}
                onClick={() => setSession((cur) => (cur ? jumpToTimelineIndex(cur, idx) : cur))}
              >
                {depthBadge(item.depth)}
                {item.isModified && <span className="journey-mod-dot" title="Modified code" />}
                <span>{item.label}</span>
                {item.hasFork && <GitFork size={9} />}
              </button>
            </React.Fragment>
          ))}
        </div>

        <span className="journey-kbd-hint hud-meta">
          Space Play · ←→ Step · 1–9 Fork · F Center · Enter Drill · Backspace Up
        </span>
      </footer>

      {toast && <div className="toast-banner">{toast}</div>}
    </div>
  );
};
