import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowLeft,
  Columns2,
  Command,
  ExternalLink,
  Flame,
  FolderOpen,
  FolderTree,
  Maximize2,
  PanelLeft,
  PanelLeftOpen,
  PanelRight,
  Plus,
  Radio,
  RefreshCw,
  Settings,
  ShieldCheck,
  Workflow,
  X,
} from "lucide-react";
import { dcosmosBridge } from "./bridge/dcosmosBridge";
import type { DiagramLens } from "./bridge/types";
import { AmbientEffectOverlay } from "./components/AmbientEffectOverlay";
import { BrandLogo } from "./components/BrandLogo";
import { CiHooksModal } from "./features/automation/CiHooksModal";
import { BlueprintCanvas } from "./features/canvas/BlueprintCanvas";
import { DetachedCanvasApp } from "./features/canvas/DetachedCanvasApp";
import { DocsFlowPanel } from "./features/canvas/DocsFlowPanel";
import { DetachedDocApp } from "./features/docs-studio/DocReaderView";
import { DebugConsoleDrawer } from "./features/diagnostics/DebugConsoleDrawer";
import { DocsDoctorModal } from "./features/diagnostics/DocsDoctorModal";
import { DetachedSystemApp, SystemArchitectureView } from "./features/system/SystemArchitectureView";
import { DetachedJourneyApp } from "./features/system/DetachedJourneyApp";
import { CloudView } from "./features/cloud/CloudView";
import { DocsInspectorPane } from "./features/docs-studio/DocsInspectorPane";
import { DocumentationView } from "./features/documentation/DocumentationView";
import { LensRail } from "./features/lenses/LensRail";
import { CommandPalette } from "./features/palette/CommandPalette";
import { AddProjectModal } from "./features/projects/AddProjectModal";
import { ProjectsSidebar } from "./features/projects/ProjectsSidebar";
import { ArchitecturePushPill } from "./features/system/ArchitecturePushPill";
import { AgentRadarBar } from "./features/radar/AgentRadarBar";
import { SettingsModal } from "./features/settings/SettingsModal";
import { buildThemeCssVars, resolveEffectiveAppearance } from "./features/settings/themes";
import { isProjectPage, useAppStore } from "./stores/appStore";

/** Only the main window watches for pushes, so one push starts one update. */
function isDetachedWindow(): boolean {
  return (
    Object.keys(window).some((k) => k.startsWith("__DCOSMOS_DETACHED")) ||
    [...new URLSearchParams(window.location.search).keys()].some((k) => k.startsWith("detached"))
  );
}

export const App: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const openTabs = useAppStore((s) => s.openTabs);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const workspaceSurface = useAppStore((s) => s.workspaceSurface);
  const navHistory = useAppStore((s) => s.navHistory);
  const goBack = useAppStore((s) => s.goBack);
  const lens = useAppStore((s) => s.lens);
  const doctor = useAppStore((s) => s.doctor);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const zenZoom = useAppStore((s) => s.zenZoom);
  const fullscreenPaneId = useAppStore((s) => s.fullscreenPaneId);
  const setFullscreenPaneId = useAppStore((s) => s.setFullscreenPaneId);
  const viewMode = useAppStore((s) => s.viewMode);
  const setViewMode = useAppStore((s) => s.setViewMode);
  const showPorts = useAppStore((s) => s.showPorts);
  const toggleShowPorts = useAppStore((s) => s.toggleShowPorts);
  const blastMode = useAppStore((s) => s.blastMode);
  const toggleBlastMode = useAppStore((s) => s.toggleBlastMode);
  const extraPanes = useAppStore((s) => s.extraPanes);
  const splitRatio = useAppStore((s) => s.splitRatio);
  const setSplitRatio = useAppStore((s) => s.setSplitRatio);
  const addSplitPane = useAppStore((s) => s.addSplitPane);
  const closeSplitPane = useAppStore((s) => s.closeSplitPane);
  const setSplitPaneLens = useAppStore((s) => s.setSplitPaneLens);
  const selectSplitPaneNode = useAppStore((s) => s.selectSplitPaneNode);
  const pinSplitPaneNode = useAppStore((s) => s.pinSplitPaneNode);
  const popOutCanvas = useAppStore((s) => s.popOutCanvas);
  const graph = useAppStore((s) => s.graph);
  const selectedNodeId = useAppStore((s) => s.selectedNodeId);
  const selectNode = useAppStore((s) => s.selectNode);
  const pinNodePosition = useAppStore((s) => s.pinNodePosition);
  const splitGridRef = useRef<HTMLDivElement | null>(null);

  const startSplitDrag = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => {
      const el = splitGridRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      setSplitRatio((ev.clientX - rect.left) / rect.width);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };
  const toast = useAppStore((s) => s.toast);
  const activeAiTask = useAppStore((s) => s.activeAiTask);
  const dismissAiTask = useAppStore((s) => s.dismissAiTask);
  const loading = useAppStore((s) => s.loading);
  const [aiTick, setAiTick] = useState(0);

  useEffect(() => {
    if (activeAiTask?.status !== "running") return;
    const id = window.setInterval(() => setAiTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [activeAiTask?.status, activeAiTask?.id]);
  const activityPulse = useAppStore((s) => s.activityPulse);
  const debugConsoleOpen = useAppStore((s) => s.debugConsoleOpen);
  const debugLogs = useAppStore((s) => s.debugLogs);
  const toggleDebugConsole = useAppStore((s) => s.toggleDebugConsole);

  const bootstrap = useAppStore((s) => s.bootstrap);
  const openRepo = useAppStore((s) => s.openRepo);
  const closeTab = useAppStore((s) => s.closeTab);
  const setLens = useAppStore((s) => s.setLens);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const toggleInspector = useAppStore((s) => s.toggleInspector);
  const toggleZenZoom = useAppStore((s) => s.toggleZenZoom);
  const setCommandPaletteOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setDoctorOpen = useAppStore((s) => s.setDoctorOpen);
  const setCiHooksOpen = useAppStore((s) => s.setCiHooksOpen);
  const openAddProjectModal = useAppStore((s) => s.openAddProjectModal);
  const refreshActiveRepo = useAppStore((s) => s.refreshActiveRepo);
  const updateStatus = useAppStore((s) => s.updateStatus);
  const setUpdateStatus = useAppStore((s) => s.setUpdateStatus);
  const hydrateAppVersion = useAppStore((s) => s.hydrateAppVersion);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const installAvailableUpdate = useAppStore((s) => s.installAvailableUpdate);

  useEffect(() => {
    void hydrateAppVersion();
    void bootstrap();
    let unlistenDelta: (() => void) | undefined;
    let unlistenLog: (() => void) | undefined;
    let unlistenUpdater: (() => void) | undefined;

    const initialUpdateTimer = window.setTimeout(() => {
      void checkForUpdates(false);
    }, 2000);
    const intervalUpdateTimer = window.setInterval(() => {
      void checkForUpdates(false);
    }, 600_000);

    void dcosmosBridge
      .onUpdaterProgress((payload) => {
        const cur = useAppStore.getState().updateStatus;
        const rel =
          cur.state === "available" ||
          cur.state === "downloading" ||
          cur.state === "installing" ||
          cur.state === "failed"
            ? cur.release
            : null;
        if (!rel) return;
        if (payload.stage === "installing") {
          setUpdateStatus({ state: "installing", release: rel });
        } else if (payload.stage === "downloading") {
          setUpdateStatus({ state: "downloading", release: rel });
        }
      })
      .then((fn) => {
        unlistenUpdater = fn;
      });

    void dcosmosBridge
      .onWorkspaceDelta((payload) => {
        const st = useAppStore.getState();
        st.appendDebugLog(
          "watcher",
          "info",
          `Changed ${payload.changedPaths.length} file(s): ${payload.changedPaths.slice(0, 4).join(", ")}`,
          payload.timestampMs
        );
        if (!st.activeRepo || st.loading) return;
        const norm = (p: string) => p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
        if (norm(payload.repoRoot) !== norm(st.activeRepo)) return;
        void st.refreshActiveRepo().then(() => {
          const after = useAppStore.getState();
          if (!after.followLiveChanges || !after.graph) return;
          const firstChanged = payload.changedPaths[0]?.replace(/\\/g, "/");
          if (!firstChanged) return;
          const matchedNode = after.graph.nodes.find((n) =>
            n.boundPaths.some(
              (bp) =>
                firstChanged.includes(bp.replace(/\\/g, "/")) ||
                bp.replace(/\\/g, "/").includes(firstChanged)
            )
          );
          if (matchedNode) {
            after.selectNode(matchedNode.id);
          }
        });
      })
      .then((fn) => {
        unlistenDelta = fn;
      });
    void dcosmosBridge
      .onDebugLog((entry) => {
        useAppStore
          .getState()
          .appendDebugLog(entry.source, entry.level, entry.message, entry.timestampMs);
      })
      .then((fn) => {
        unlistenLog = fn;
      });
    return () => {
      window.clearTimeout(initialUpdateTimer);
      window.clearInterval(intervalUpdateTimer);
      unlistenUpdater?.();
      unlistenDelta?.();
      unlistenLog?.();
    };
  }, [bootstrap, checkForUpdates, hydrateAppVersion, setUpdateStatus]);

  // Look for new pushes while the app is open, and once when it opens. Reads local Git files only.
  const hasProjects = useAppStore((s) => s.workspaces.length > 0);
  const checkArchitecturePush = useAppStore((s) => s.checkArchitecturePush);
  useEffect(() => {
    if (!hasProjects || isDetachedWindow()) return;
    const first = window.setTimeout(() => void checkArchitecturePush(), 1500);
    const timer = window.setInterval(() => void checkArchitecturePush(), 20_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [
    hasProjects,
    checkArchitecturePush,
    activeRepo,
    settings.activeWorkspaceId,
    settings.autoUpdateArchitecture,
  ]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      } else if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setSettingsOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        toggleZenZoom();
      } else if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        void useAppStore.getState().goBack();
      } else if (e.key === "Escape") {
        const st = useAppStore.getState();
        if (st.fullscreenPaneId) {
          e.preventDefault();
          st.setFullscreenPaneId(null);
        } else if (st.zenZoom) {
          e.preventDefault();
          st.toggleZenZoom();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        openAddProjectModal("open");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        openAddProjectModal("create");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setCommandPaletteOpen, toggleSidebar, setSettingsOpen, toggleZenZoom, openAddProjectModal]);

  if (typeof window !== "undefined") {
    const injected = (
      window as unknown as {
        __DCOSMOS_DETACHED__?: {
          detached?: boolean;
          repo?: string;
          lens?: string;
          scope?: string | null;
        };
      }
    ).__DCOSMOS_DETACHED__;
    if (injected?.detached && injected.repo) {
      return (
        <DetachedCanvasApp
          repoPath={injected.repo}
          initialLens={(injected.lens as DiagramLens) || "c4Container"}
          scope={injected.scope ?? null}
        />
      );
    }
    const injectedDoc = (
      window as unknown as {
        __DCOSMOS_DETACHED_DOC__?: {
          detachedDoc?: boolean;
          repo?: string;
          docRelPath?: string;
        };
      }
    ).__DCOSMOS_DETACHED_DOC__;
    if (injectedDoc?.detachedDoc && injectedDoc.repo && injectedDoc.docRelPath) {
      return <DetachedDocApp repoPath={injectedDoc.repo} docRelPath={injectedDoc.docRelPath} />;
    }
    const injectedSystem = (
      window as unknown as {
        __DCOSMOS_DETACHED_SYSTEM__?: {
          detachedSystem?: boolean;
          repo?: string | null;
        };
      }
    ).__DCOSMOS_DETACHED_SYSTEM__;
    if (injectedSystem?.detachedSystem) {
      return <DetachedSystemApp repoPath={injectedSystem.repo} />;
    }
    const injectedJourney = (
      window as unknown as {
        __DCOSMOS_DETACHED_JOURNEY__?: {
          detachedJourney?: boolean;
          repo?: string | null;
          workspacePaths?: string[];
          entryNodeId?: string | null;
          entryHandlerId?: string | null;
          initialTab?: "impacted" | "routes" | "system" | "saved" | null;
          diffScope?: "wip" | "head" | "branch" | null;
        };
      }
    ).__DCOSMOS_DETACHED_JOURNEY__;
    if (injectedJourney?.detachedJourney) {
      return (
        <DetachedJourneyApp
          repoPath={injectedJourney.repo}
          workspacePaths={injectedJourney.workspacePaths}
          entryNodeId={injectedJourney.entryNodeId}
          entryHandlerId={injectedJourney.entryHandlerId}
          initialTab={injectedJourney.initialTab}
          initialDiffScope={injectedJourney.diffScope}
        />
      );
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get("detachedJourney") === "1") {
      return (
        <DetachedJourneyApp
          repoPath={params.get("repo")}
          entryNodeId={params.get("entryNode")}
          entryHandlerId={params.get("entryHandler")}
          initialTab={(params.get("tab") as "impacted" | "routes" | "system" | "saved" | null) ?? null}
          initialDiffScope={(params.get("scope") as "wip" | "head" | "branch" | null) ?? null}
        />
      );
    }
    if (params.get("detachedSystem") === "1") {
      return <DetachedSystemApp repoPath={params.get("repo")} />;
    }
    if (params.get("detachedDoc") === "1" && params.get("repo") && params.get("doc")) {
      return <DetachedDocApp repoPath={params.get("repo")!} docRelPath={params.get("doc")!} />;
    }
    if (params.get("detached") === "1" && params.get("repo")) {
      return (
        <DetachedCanvasApp
          repoPath={params.get("repo")!}
          initialLens={(params.get("lens") as DiagramLens) || "c4Container"}
          scope={params.get("scope")}
        />
      );
    }
  }

  const appearance = resolveEffectiveAppearance(settings, activeRepo);
  const cssVars = buildThemeCssVars(
    appearance,
    settings.translucentChrome ?? true,
    settings.monoFontSize ?? 12
  );

  return (
    <div
      className={`app-shell${appearance.isWinter ? " theme-winter" : ""}${
        appearance.theme.isLight ? " theme-light" : ""
      }`}
      style={cssVars}
    >
      <AmbientEffectOverlay
        mode={appearance.ambientEffect}
        intensity={appearance.ambientEffectIntensity}
        isBusy={loading}
        activityPulse={activityPulse}
      />

      <header className="topbar">
        <div className="brand-group" title="Systems Cosmos">
          <BrandLogo size={26} withCard />
          <button
            className="icon-btn"
            disabled={navHistory.length === 0}
            title="Go Back (Alt+Left)"
            aria-label="Go Back"
            onClick={() => void goBack()}
            style={{ opacity: navHistory.length === 0 ? 0.35 : 1 }}
          >
            <ArrowLeft size={14} />
          </button>
        </div>

        <div className="tab-strip">
          {openTabs.map((tab) => {
            const name = tab.split(/[\\/]/).pop() || tab;
            return (
              <div
                key={tab}
                className={`tab-pill ${tab === activeRepo ? "active" : ""}`}
                onClick={() => void openRepo(tab)}
              >
                <span>{name}</span>
                <button
                  className="tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab);
                  }}
                >
                  <X size={11} />
                </button>
              </div>
            );
          })}
        </div>

        <div className="topbar-actions">
          <ArchitecturePushPill />
          {updateStatus.state === "available" && (
            <button
              className="update-pill available"
              onClick={() => void installAvailableUpdate()}
              title={`Click to auto-update to sCosmos v${updateStatus.release.version} and restart\n${updateStatus.release.releaseNotes || ""}`}
            >
              <ArrowDownCircle size={13} />
              <span>Update v{updateStatus.release.version}</span>
            </button>
          )}
          {updateStatus.state === "downloading" && (
            <div
              className="update-pill busy"
              title={`Downloading sCosmos v${updateStatus.release.version}...`}
            >
              <RefreshCw size={12} className="spin" />
              <span>Updating v{updateStatus.release.version}...</span>
            </div>
          )}
          {updateStatus.state === "installing" && (
            <div
              className="update-pill installing"
              title={`Restarting into sCosmos v${updateStatus.release.version}...`}
            >
              <RefreshCw size={12} className="spin" />
              <span>Restarting v{updateStatus.release.version}...</span>
            </div>
          )}
          {updateStatus.state === "failed" && updateStatus.release && (
            <button
              className="update-pill failed"
              onClick={() => void installAvailableUpdate()}
              title={`Auto-update failed: ${updateStatus.message}\nClick to retry v${updateStatus.release.version}`}
            >
              <AlertTriangle size={12} />
              <span>Retry v{updateStatus.release.version}</span>
            </button>
          )}
          <button
            className="primary-sm"
            title="Add or Create Project (Ctrl+N)"
            onClick={() => openAddProjectModal("open")}
          >
            <Plus size={13} /> Project
          </button>
          <button className="icon-btn" title="Refresh" onClick={() => void refreshActiveRepo()}>
            <RefreshCw size={14} className={loading ? "spin" : ""} />
          </button>
          <button className="icon-btn" title="Git Hooks & CI" onClick={() => setCiHooksOpen(true)}>
            <Workflow size={14} />
          </button>
          <button className="icon-btn" title="Docs Doctor" onClick={() => setDoctorOpen(true)}>
            <ShieldCheck size={14} />
          </button>
          <button className="icon-btn" title="Zen Zoom (Ctrl+Shift+Z)" onClick={toggleZenZoom}>
            <Maximize2 size={14} />
          </button>
          <button
            className={`icon-btn ${sidebarOpen ? "active" : ""}`}
            title={sidebarOpen ? "Hide Workspaces (Ctrl+B)" : "Show Workspaces (Ctrl+B)"}
            onClick={toggleSidebar}
          >
            <PanelLeft size={14} />
          </button>
          <button
            className={`icon-btn ${inspectorOpen ? "active" : ""}`}
            title={inspectorOpen ? "Hide Docs Inspector" : "Show Docs Inspector"}
            onClick={toggleInspector}
            disabled={isProjectPage(workspaceSurface)}
          >
            <PanelRight size={14} />
          </button>
          <button
            className="icon-btn"
            title="Command Palette (Ctrl+K)"
            onClick={() => setCommandPaletteOpen(true)}
          >
            <Command size={14} />
          </button>
          <button className="icon-btn" title="Settings (Ctrl+,)" onClick={() => setSettingsOpen(true)}>
            <Settings size={14} />
          </button>
        </div>
      </header>

      <AgentRadarBar />

      <main className="workspace-grid">
        {!zenZoom && sidebarOpen && <ProjectsSidebar />}
        {!zenZoom && !sidebarOpen && (
          <button
            className="sidebar-expand-rail"
            title="Expand Workspaces (Ctrl+B)"
            aria-label="Expand Workspaces"
            onClick={toggleSidebar}
          >
            <PanelLeftOpen size={14} />
          </button>
        )}
        {!zenZoom && (workspaceSurface === "system" || activeRepo) && <LensRail />}
        <section className="canvas-section">
          {workspaceSurface === "system" ? (
            <SystemArchitectureView />
          ) : workspaceSurface === "docs" && activeRepo ? (
            <DocumentationView key={activeRepo} repoPath={activeRepo} />
          ) : workspaceSurface === "cloud" && activeRepo ? (
            <CloudView key={activeRepo} repoPath={activeRepo} />
          ) : activeRepo ? (
            <div className="canvas-stack">
              <div className="view-mode-bar">
                <span className="view-mode-label">View</span>
                <div className="orbit-switcher">
                  {(
                    [
                      ["code", "Code Flow"],
                      ["split", "Parallel (Code + Docs)"],
                      ["docs", "Docs Map"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      className={`orbit-btn ${viewMode === id ? "active" : ""}`}
                      onClick={() => setViewMode(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {lens.startsWith("c4") && viewMode !== "docs" && (
                  <div className="orbit-switcher" aria-label="C4 Scope">
                    {(["c4Context", "c4Container", "c4Component", "c4Code"] as const).map((o, i) => (
                      <button
                        key={o}
                        className={`orbit-btn ${lens === o ? "active" : ""}`}
                        onClick={() => void setLens(o)}
                      >
                        {["Context", "Container", "Component", "Code"][i]}
                      </button>
                    ))}
                  </div>
                )}
                <div className="view-mode-actions">
                  <button
                    className={`ghost-btn ${blastMode ? "active" : ""}`}
                    title="Highlight upstream and downstream blast radius for selected or modified nodes"
                    onClick={toggleBlastMode}
                  >
                    <Flame size={12} /> Blast
                  </button>
                  <button
                    className={`ghost-btn ${showPorts ? "active" : ""}`}
                    title="Overlay live listening TCP port badges on the canvas"
                    onClick={() => void toggleShowPorts()}
                  >
                    <Radio size={12} /> Ports
                  </button>
                  <button
                    className="ghost-btn"
                    title="Open another independent canvas pane side-by-side"
                    onClick={() => void addSplitPane()}
                  >
                    <Columns2 size={12} /> Split Canvas
                  </button>
                  <button
                    className="ghost-btn"
                    title="Pop out current canvas into a detached native window"
                    onClick={() => void popOutCanvas(lens)}
                  >
                    <ExternalLink size={12} /> Pop Out
                  </button>
                </div>
              </div>
              <div className={`parallel-workspace mode-${zenZoom ? "code" : viewMode}`}>
                {(viewMode !== "docs" || zenZoom || fullscreenPaneId) && (
                  <div className="parallel-pane">
                    <div
                      ref={splitGridRef}
                      className={`canvas-grid panes-${Math.min(4, 1 + extraPanes.length)}`}
                      style={
                        extraPanes.length === 1
                          ? {
                              gridTemplateColumns: `${(splitRatio * 100).toFixed(2)}% 8px minmax(0, 1fr)`,
                            }
                          : undefined
                      }
                    >
                      <BlueprintCanvas
                        pane={
                          extraPanes.length > 0
                            ? {
                                id: "primary",
                                lens,
                                scope: null,
                                graph,
                                selectedNodeId,
                                loading,
                                isFullscreen: zenZoom,
                                onToggleFullscreen: toggleZenZoom,
                                onSelectNode: selectNode,
                                onPinNode: pinNodePosition,
                                onChangeLens: setLens,
                                onPopOut: () => void popOutCanvas(lens),
                                showHeader: true,
                              }
                            : undefined
                        }
                      />
                      {extraPanes.length === 1 && (
                        <div
                          className="canvas-splitter"
                          role="separator"
                          aria-orientation="vertical"
                          title="Drag to resize canvases (double-click to reset 50/50)"
                          onMouseDown={startSplitDrag}
                          onDoubleClick={() => setSplitRatio(0.5)}
                        />
                      )}
                      {extraPanes.map((p) => (
                        <BlueprintCanvas
                          key={p.id}
                          pane={{
                            id: p.id,
                            lens: p.lens,
                            scope: p.scope,
                            graph: p.graph,
                            selectedNodeId: p.selectedNodeId,
                            loading: p.loading,
                            isFullscreen: fullscreenPaneId === p.id,
                            onToggleFullscreen: () =>
                              setFullscreenPaneId(fullscreenPaneId === p.id ? null : p.id),
                            onSelectNode: (nodeId) => selectSplitPaneNode(p.id, nodeId),
                            onPinNode: (nodeId, x, y) => pinSplitPaneNode(p.id, nodeId, x, y),
                            onChangeLens: (nextLens) => setSplitPaneLens(p.id, nextLens),
                            onClose: () => closeSplitPane(p.id),
                            onPopOut: () => void popOutCanvas(p.lens, p.scope),
                            showHeader: true,
                          }}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {viewMode !== "code" && !zenZoom && !fullscreenPaneId && (
                  <div className="parallel-pane parallel-docs-pane">
                    <DocsFlowPanel />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="welcome-empty">
              <BrandLogo size={54} withCard />
              <h2>Open or Create an sCosmos Project</h2>
              <p className="muted-sm">
                Track live code &amp; agent changes visually, detect doc drift, and keep Markdown or
                Astro Starlight diagrams synchronized.
              </p>
              <div className="btn-row" style={{ justifyContent: "center" }}>
                <button className="primary-sm" onClick={() => openAddProjectModal("open")}>
                  <FolderOpen size={13} /> Open Project Folder
                </button>
                <button className="ghost-btn" onClick={() => openAddProjectModal("create")}>
                  <Plus size={13} /> Create Docs Project
                </button>
                <button className="ghost-btn" onClick={() => openAddProjectModal("workspace")}>
                  <FolderTree size={13} /> Add Workspace Folder
                </button>
              </div>
            </div>
          )}
        </section>
        {!zenZoom && inspectorOpen && !isProjectPage(workspaceSurface) && <DocsInspectorPane />}
      </main>

      <DebugConsoleDrawer />

      {activeAiTask && (() => {
        void aiTick;
        const endMs = activeAiTask.finishedAtMs ?? Date.now();
        const elapsedSec = Math.max(0, Math.floor((endMs - activeAiTask.startedAtMs) / 1000));
        const modelLabel = activeAiTask.model ? ` (${activeAiTask.model})` : "";
        const tint =
          activeAiTask.status === "succeeded"
            ? "#34D399"
            : activeAiTask.status === "failed"
              ? "#FB7185"
              : "#38BDF8";
        return (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              height: 28,
              padding: "0 12px",
              fontSize: 11,
              background: `${tint}1c`,
              borderTop: `1px solid ${tint}55`,
            }}
          >
            <strong style={{ color: activeAiTask.status === "failed" ? "#FB7185" : undefined }}>
              {activeAiTask.provider}
              {modelLabel}{" "}
              {activeAiTask.status === "running"
                ? `· ${activeAiTask.action}… (${elapsedSec}s)`
                : activeAiTask.status === "succeeded"
                  ? `finished in ${elapsedSec}s`
                  : `failed after ${elapsedSec}s`}
            </strong>
            <span
              className="mono-xs muted-sm"
              style={{
                flex: 1,
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {activeAiTask.status === "running"
                ? activeAiTask.lastLine ?? ""
                : activeAiTask.status === "succeeded"
                  ? activeAiTask.outputPath
                    ? `saved ${activeAiTask.outputPath}`
                    : ""
                  : activeAiTask.error ?? ""}
            </span>
            {activeAiTask.status === "succeeded" && activeAiTask.folderPath && (
              <button
                className="ghost-btn"
                style={{ padding: "2px 7px", fontSize: 10.5 }}
                onClick={() => void dcosmosBridge.openDocsFolder(activeAiTask.folderPath!)}
              >
                Open Folder
              </button>
            )}
            <button
              className="ghost-btn"
              style={{ padding: "2px 7px", fontSize: 10.5 }}
              onClick={() => useAppStore.getState().setDebugConsoleOpen(true)}
            >
              Console
            </button>
            {activeAiTask.status !== "running" && (
              <button
                className="ghost-btn"
                style={{ padding: "2px 6px", fontSize: 10.5 }}
                onClick={dismissAiTask}
                title="Dismiss"
              >
                ×
              </button>
            )}
          </div>
        );
      })()}

      <footer className="statusbar">
        <span>
          <span className="status-dot ok" /> Idle 0.0% CPU · Event-Driven Kernel Watcher
        </span>
        {doctor && (
          <span>
            Cache: {doctor.totalFilesIndexed} files ({doctor.cacheHitCount} hits ·{" "}
            {doctor.indexDurationMs.toFixed(1)} ms) · Health {doctor.healthScore}%
          </span>
        )}
        <button
          className={`status-console-btn status-right${debugConsoleOpen ? " active" : ""}${
            debugLogs.some((l) => l.level === "error" || l.level === "stderr") ? " has-error" : ""
          }`}
          onClick={toggleDebugConsole}
          title="Toggle Debug & Agent Console"
        >
          <span>Console ({debugLogs.length})</span>
        </button>
        <span style={{ marginLeft: 8 }}>MCP ready (`dcosmos-cli mcp`)</span>
      </footer>

      {toast &&
        (updateStatus.state === "available" && toast.startsWith("Update v") ? (
          <button
            type="button"
            className="toast-banner toast-action-update"
            onClick={() => void installAvailableUpdate()}
            title="Click to download, install, and restart sCosmos"
          >
            <ArrowDownCircle size={14} />
            <span>{toast}</span>
          </button>
        ) : (
          <div className="toast-banner">{toast}</div>
        ))}

      <AddProjectModal />
      <CommandPalette />
      <SettingsModal />
      <DocsDoctorModal />
      <CiHooksModal />
    </div>
  );
};
