import React, { useEffect } from "react";
import {
  Command,
  Maximize2,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Settings,
  ShieldCheck,
  Workflow,
  X,
} from "lucide-react";
import { dcosmosBridge } from "./bridge/dcosmosBridge";
import { AmbientEffectOverlay } from "./components/AmbientEffectOverlay";
import { BrandLogo } from "./components/BrandLogo";
import { CiHooksModal } from "./features/automation/CiHooksModal";
import { BlueprintCanvas } from "./features/canvas/BlueprintCanvas";
import { DocsDoctorModal } from "./features/diagnostics/DocsDoctorModal";
import { DocsInspectorPane } from "./features/docs-studio/DocsInspectorPane";
import { LensRail } from "./features/lenses/LensRail";
import { CommandPalette } from "./features/palette/CommandPalette";
import { ProjectsSidebar } from "./features/projects/ProjectsSidebar";
import { AgentRadarBar } from "./features/radar/AgentRadarBar";
import { SettingsModal } from "./features/settings/SettingsModal";
import { resolveTheme, themeToCssVars } from "./features/settings/themes";
import { useAppStore } from "./stores/appStore";

export const App: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const openTabs = useAppStore((s) => s.openTabs);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const lens = useAppStore((s) => s.lens);
  const doctor = useAppStore((s) => s.doctor);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const zenZoom = useAppStore((s) => s.zenZoom);
  const toast = useAppStore((s) => s.toast);
  const loading = useAppStore((s) => s.loading);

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
  const refreshActiveRepo = useAppStore((s) => s.refreshActiveRepo);

  useEffect(() => {
    void bootstrap();
    let unlisten: (() => void) | undefined;
    void dcosmosBridge.onWorkspaceDelta(() => {
      void useAppStore.getState().refreshActiveRepo();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [bootstrap]);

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
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setCommandPaletteOpen, toggleSidebar, setSettingsOpen, toggleZenZoom]);

  const theme = resolveTheme(settings.themeId);
  const cssVars = themeToCssVars(theme, settings.surfaceOpacity, settings.accentColor);

  return (
    <div className="app-shell" style={cssVars}>
      <AmbientEffectOverlay mode={settings.ambientEffect} />

      <header className="topbar">
        <div className="brand-group">
          <BrandLogo size={26} withCard />
          <span className="brand-title">dCosmos</span>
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

        <div className="orbit-switcher">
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

        <div className="topbar-actions">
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
          <button className="icon-btn" title="Toggle Sidebar (Ctrl+B)" onClick={toggleSidebar}>
            <PanelLeft size={14} />
          </button>
          <button className="icon-btn" title="Toggle Docs Inspector" onClick={toggleInspector}>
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
        <LensRail />
        {!zenZoom && sidebarOpen && <ProjectsSidebar />}
        <section className="canvas-section">
          <BlueprintCanvas />
        </section>
        {!zenZoom && inspectorOpen && <DocsInspectorPane />}
      </main>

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
        <span className="status-right">MCP ready (`dcosmos-cli mcp`)</span>
      </footer>

      {toast && <div className="toast-banner">{toast}</div>}

      <CommandPalette />
      <SettingsModal />
      <DocsDoctorModal />
      <CiHooksModal />
    </div>
  );
};
