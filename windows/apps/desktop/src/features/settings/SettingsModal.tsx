import React, { useEffect, useState } from "react";
import {
  FolderGit2,
  FolderPlus,
  Palette,
  RefreshCw,
  RotateCcw,
  Settings,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type { AmbientEffect, AppSettings, BackdropEffect } from "../../bridge/types";
import { useAppStore, type SettingsTab } from "../../stores/appStore";
import {
  ACCENT_SWATCHES,
  AMBIENT_EFFECT_MODES,
  BACKDROP_OPTIONS,
  THEME_PRESETS,
  getAmbientModeSpec,
  normalizeProjectKey,
  resolveEffectiveAppearance,
} from "./themes";

export const SettingsModal: React.FC = () => {
  const open = useAppStore((s) => s.settingsOpen);
  const settingsInitialTab = useAppStore((s) => s.settingsInitialTab);
  const settingsFocusProject = useAppStore((s) => s.settingsFocusProject);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const settings = useAppStore((s) => s.settings);
  const workspaces = useAppStore((s) => s.workspaces);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const applyAmbientMode = useAppStore((s) => s.applyAmbientMode);
  const setProjectAppearance = useAppStore((s) => s.setProjectAppearance);
  const addWorkspaceRoot = useAppStore((s) => s.addWorkspaceRoot);
  const removeWorkspaceRoot = useAppStore((s) => s.removeWorkspaceRoot);
  const rescanWorkspaces = useAppStore((s) => s.rescanWorkspaces);

  const [tab, setTab] = useState<SettingsTab>(settingsInitialTab);
  const [selectedProject, setSelectedProject] = useState<string>(
    settingsFocusProject ?? activeRepo ?? workspaces[0]?.path ?? ""
  );
  const [wsDraft, setWsDraft] = useState("");

  useEffect(() => {
    setTab(settingsInitialTab);
  }, [settingsInitialTab, open]);

  useEffect(() => {
    if (settingsFocusProject) {
      setSelectedProject(settingsFocusProject);
    } else if (!selectedProject) {
      setSelectedProject(activeRepo ?? workspaces[0]?.path ?? "");
    }
  }, [activeRepo, selectedProject, settingsFocusProject, workspaces]);

  if (!open) return null;

  const activeAmbientSpec = getAmbientModeSpec(settings.ambientEffect);
  const selectedProjectKey = selectedProject ? normalizeProjectKey(selectedProject) : "";
  const selectedProjectOverride = selectedProjectKey
    ? settings.projectAppearances?.[selectedProjectKey]
    : undefined;
  const selectedProjectResolved = selectedProject
    ? resolveEffectiveAppearance(settings, selectedProject)
    : null;

  const overrideCount = Object.keys(settings.projectAppearances ?? {}).length;

  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="modal-card modal-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="dCosmos Settings"
      >
        <div className="modal-head">
          <h3 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Settings size={15} color="var(--accent)" />
            <span>dCosmos Settings — Themes, Transparency &amp; Modes</span>
          </h3>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close settings">
            <X size={16} />
          </button>
        </div>

        <div className="settings-tabs">
          <button
            className={`settings-tab ${tab === "appearance" ? "active" : ""}`}
            onClick={() => setTab("appearance")}
          >
            <Palette size={13} /> Appearance &amp; Modes
          </button>
          <button
            className={`settings-tab ${tab === "projects" ? "active" : ""}`}
            onClick={() => setTab("projects")}
          >
            <FolderGit2 size={13} /> Project Themes ({overrideCount})
          </button>
          <button
            className={`settings-tab ${tab === "docs" ? "active" : ""}`}
            onClick={() => setTab("docs")}
          >
            <Sliders size={13} /> Docs &amp; Workspace
          </button>
        </div>

        <div className="modal-body">
          {tab === "appearance" && (
            <>
              <div className="settings-section">
                <div className="settings-section-head">
                  <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                    <Sparkles size={14} color="var(--accent)" />
                    <span className="settings-section-title">Seasonal &amp; Ambient Effects</span>
                  </div>
                  <div className="seg-row">
                    {AMBIENT_EFFECT_MODES.map((mode) => (
                      <button
                        key={mode.id}
                        className={`seg-btn ${settings.ambientEffect === mode.id ? "active" : ""}`}
                        onClick={() => void applyAmbientMode(mode.id)}
                        title={mode.description}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-row">
                  <div className="field-group">
                    <label>Active Effect</label>
                    <select
                      className="text-input"
                      value={settings.ambientEffect}
                      onChange={(e) => void applyAmbientMode(e.target.value as AmbientEffect)}
                    >
                      {AMBIENT_EFFECT_MODES.map((mode) => (
                        <option key={mode.id} value={mode.id}>
                          {mode.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {settings.ambientEffect !== "none" && (
                    <div className="field-group">
                      <label>
                        Effect Intensity:{" "}
                        <strong className="mono-xs">
                          {Math.round((settings.ambientEffectIntensity ?? 0.55) * 100)}%
                        </strong>
                      </label>
                      <input
                        type="range"
                        min={15}
                        max={100}
                        step={5}
                        value={Math.round((settings.ambientEffectIntensity ?? 0.55) * 100)}
                        onChange={(e) =>
                          void updateSettings({
                            ambientEffectIntensity: Number(e.target.value) / 100,
                          })
                        }
                      />
                    </div>
                  )}
                </div>

                <div className="muted-sm">
                  {activeAmbientSpec.description} Effects overlay cleanly on top of any color theme
                  without changing your theme, accent color, opacity, or backdrop.
                </div>
              </div>

              <div className="settings-section">
                <span className="settings-section-title">
                  Global Color Theme (Cosmos, Developer &amp; macOS Classic)
                </span>
                <div className="theme-grid">
                  {THEME_PRESETS.map((t) => (
                    <button
                      key={t.id}
                      className={`theme-chip ${settings.themeId === t.id ? "active" : ""}`}
                      onClick={() => void updateSettings({ themeId: t.id })}
                    >
                      <span
                        className="swatch"
                        style={{
                          background: `linear-gradient(135deg, ${t.swatchBg} 50%, ${t.swatchAccent} 50%)`,
                        }}
                      />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>

                <span className="settings-section-title" style={{ marginTop: 4 }}>
                  Global Accent Color
                </span>
                <div className="accent-swatch-row">
                  <button
                    className={`seg-btn ${!settings.accentColor ? "active" : ""}`}
                    onClick={() => void updateSettings({ accentColor: null })}
                  >
                    Theme Default
                  </button>
                  {ACCENT_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      className={`accent-swatch-btn ${
                        settings.accentColor?.toLowerCase() === sw.color.toLowerCase()
                          ? "selected"
                          : ""
                      }`}
                      style={{ background: sw.color }}
                      title={sw.label}
                      aria-label={sw.label}
                      onClick={() => void updateSettings({ accentColor: sw.color })}
                    />
                  ))}
                </div>
              </div>

              <div className="settings-section">
                <span className="settings-section-title">
                  Transparency &amp; Windows 11 Translucent Backdrop
                </span>

                <div className="field-row">
                  <div className="field-group">
                    <label>
                      Surface Background Opacity:{" "}
                      <strong className="mono-xs">
                        {Math.round(settings.surfaceOpacity * 100)}%
                      </strong>
                    </label>
                    <input
                      type="range"
                      min={20}
                      max={100}
                      step={1}
                      value={Math.round(settings.surfaceOpacity * 100)}
                      onChange={(e) =>
                        void updateSettings({ surfaceOpacity: Number(e.target.value) / 100 })
                      }
                    />
                  </div>

                  <div className="field-group">
                    <label>Windows 11 Glass / Blur Backdrop</label>
                    <select
                      className="text-input"
                      value={settings.backdropEffect}
                      onChange={(e) => {
                        const effect = e.target.value as BackdropEffect;
                        const patch: Partial<AppSettings> = { backdropEffect: effect };
                        if (effect !== "none" && settings.surfaceOpacity >= 0.99) {
                          patch.surfaceOpacity = 0.84;
                        }
                        void updateSettings(patch);
                      }}
                    >
                      {BACKDROP_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.translucentChrome ?? true}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      const patch: Partial<AppSettings> = { translucentChrome: checked };
                      if (checked && settings.surfaceOpacity >= 0.99) {
                        patch.surfaceOpacity = 0.84;
                      }
                      void updateSettings(patch);
                    }}
                  />
                  Also make sidebar, tab bar &amp; top toolbar translucent
                </label>

                <div className="field-group" style={{ maxWidth: 220 }}>
                  <label>Code &amp; Mermaid Font Size (px)</label>
                  <input
                    type="number"
                    min={10}
                    max={18}
                    className="text-input"
                    value={settings.monoFontSize ?? 12}
                    onChange={(e) =>
                      void updateSettings({
                        monoFontSize: Math.max(10, Math.min(18, Number(e.target.value) || 12)),
                      })
                    }
                  />
                </div>
              </div>
            </>
          )}

          {tab === "projects" && (
            <div className="settings-section">
              <div className="muted-sm">
                Customize color themes, accent colors, background opacity, and snowfall individually
                for each project (same as per-project themes in gCosmos and per-terminal themes in
                tCosmos).
              </div>

              <div className="field-group">
                <label>Select Project</label>
                <select
                  className="text-input"
                  value={selectedProject}
                  onChange={(e) => setSelectedProject(e.target.value)}
                >
                  {workspaces.map((w) => {
                    const hasCustom = Boolean(
                      settings.projectAppearances?.[normalizeProjectKey(w.path)]
                    );
                    return (
                      <option key={w.path} value={w.path}>
                        {w.name} {hasCustom ? "★ (Custom)" : ""} — {w.path}
                      </option>
                    );
                  })}
                </select>
              </div>

              {selectedProject && selectedProjectResolved ? (
                <>
                  <div
                    className="project-appearance-banner"
                    style={{ borderColor: selectedProjectResolved.accentPrimary }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                      <span
                        className="project-color-dot"
                        style={{ background: selectedProjectResolved.accentPrimary }}
                      />
                      <strong>{selectedProjectResolved.theme.label}</strong>
                      <span className="template-badge">
                        {Math.round(selectedProjectResolved.surfaceOpacity * 100)}% opacity
                      </span>
                      {selectedProjectResolved.ambientEffect === "snowfall" && (
                        <span className="template-badge">Snowfall</span>
                      )}
                    </span>
                    <button
                      className="ghost-btn"
                      onClick={() => void setProjectAppearance(selectedProject, null)}
                    >
                      <RotateCcw size={11} /> Reset Project to Global
                    </button>
                  </div>

                  <span className="settings-section-title">Project Color Theme</span>
                  <div className="theme-grid">
                    <button
                      className={`theme-chip ${
                        !selectedProjectOverride?.themeId ? "active" : ""
                      }`}
                      onClick={() =>
                        void setProjectAppearance(selectedProject, { themeId: null })
                      }
                    >
                      <span>Inherit Global</span>
                    </button>
                    {THEME_PRESETS.map((t) => (
                      <button
                        key={t.id}
                        className={`theme-chip ${
                          selectedProjectOverride?.themeId === t.id ? "active" : ""
                        }`}
                        onClick={() =>
                          void setProjectAppearance(selectedProject, { themeId: t.id })
                        }
                      >
                        <span
                          className="swatch"
                          style={{
                            background: `linear-gradient(135deg, ${t.swatchBg} 50%, ${t.swatchAccent} 50%)`,
                          }}
                        />
                        <span>{t.label}</span>
                      </button>
                    ))}
                  </div>

                  <span className="settings-section-title">Project Accent Color</span>
                  <div className="accent-swatch-row">
                    <button
                      className={`seg-btn ${
                        !selectedProjectOverride?.accentColor ? "active" : ""
                      }`}
                      onClick={() =>
                        void setProjectAppearance(selectedProject, { accentColor: null })
                      }
                    >
                      Inherit Global
                    </button>
                    {ACCENT_SWATCHES.map((sw) => (
                      <button
                        key={sw.id}
                        className={`accent-swatch-btn ${
                          selectedProjectOverride?.accentColor?.toLowerCase() ===
                          sw.color.toLowerCase()
                            ? "selected"
                            : ""
                        }`}
                        style={{ background: sw.color }}
                        title={sw.label}
                        onClick={() =>
                          void setProjectAppearance(selectedProject, { accentColor: sw.color })
                        }
                      />
                    ))}
                  </div>

                  <div className="field-row">
                    <div className="field-group">
                      <label>
                        Project Opacity:{" "}
                        <strong className="mono-xs">
                          {selectedProjectOverride?.surfaceOpacity != null
                            ? `${Math.round(selectedProjectOverride.surfaceOpacity * 100)}%`
                            : "Inherit Global"}
                        </strong>
                      </label>
                      <div className="input-with-btn">
                        <input
                          type="range"
                          min={20}
                          max={100}
                          step={1}
                          style={{ flex: 1 }}
                          value={Math.round(
                            (selectedProjectOverride?.surfaceOpacity ?? settings.surfaceOpacity) *
                              100
                          )}
                          onChange={(e) =>
                            void setProjectAppearance(selectedProject, {
                              surfaceOpacity: Number(e.target.value) / 100,
                            })
                          }
                        />
                        {selectedProjectOverride?.surfaceOpacity != null && (
                          <button
                            className="seg-btn"
                            onClick={() =>
                              void setProjectAppearance(selectedProject, { surfaceOpacity: null })
                            }
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="field-group">
                      <label>Project Ambient Mode Override</label>
                      <select
                        className="text-input"
                        value={selectedProjectOverride?.ambientEffect ?? "inherit"}
                        onChange={(e) => {
                          const v = e.target.value;
                          void setProjectAppearance(selectedProject, {
                            ambientEffect: v === "inherit" ? null : (v as AmbientEffect),
                          });
                        }}
                      >
                        <option value="inherit">Inherit Global</option>
                        {AMBIENT_EFFECT_MODES.map((mode) => (
                          <option key={mode.id} value={mode.id}>
                            {mode.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </>
              ) : (
                <div className="empty-hint">No workspace projects scanned yet.</div>
              )}
            </div>
          )}

          {tab === "docs" && (
            <>
              <div className="settings-section">
                <span className="settings-section-title">Documentation &amp; Sync</span>

                <div className="field-group">
                  <label>Anchor Metadata Storage</label>
                  <div className="seg-row">
                    <button
                      className={`seg-btn ${settings.anchorStorage === "inline" ? "active" : ""}`}
                      onClick={() => void updateSettings({ anchorStorage: "inline" })}
                    >
                      Inline (%% @dcosmos-bind)
                    </button>
                    <button
                      className={`seg-btn ${settings.anchorStorage === "sidecar" ? "active" : ""}`}
                      onClick={() => void updateSettings({ anchorStorage: "sidecar" })}
                    >
                      Sidecar (.dcosmos/anchors.json)
                    </button>
                  </div>
                </div>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.autoSyncManagedDocs}
                    onChange={(e) =>
                      void updateSettings({ autoSyncManagedDocs: e.target.checked })
                    }
                  />
                  Auto-sync managed Mermaid blocks on workspace refresh
                </label>
              </div>

              <div className="settings-section">
                <div className="settings-section-head">
                  <span className="settings-section-title">Workspace Folders</span>
                  <button className="ghost-btn" onClick={() => void rescanWorkspaces()}>
                    <RefreshCw size={12} /> Rescan All
                  </button>
                </div>

                <div className="workspace-roots-list">
                  {settings.workspaceRoots.length === 0 ? (
                    <div className="empty-hint">
                      Using default root (D:\development). Add folders below to scan more spaces.
                    </div>
                  ) : (
                    settings.workspaceRoots.map((root) => (
                      <div key={root} className="root-row">
                        <span className="root-path" title={root}>
                          {root}
                        </span>
                        <button
                          className="icon-btn"
                          title="Remove folder"
                          onClick={() => void removeWorkspaceRoot(root)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="input-with-btn">
                  <input
                    className="text-input"
                    placeholder="Add workspace folder path (e.g. D:\clients)..."
                    value={wsDraft}
                    onChange={(e) => setWsDraft(e.target.value)}
                  />
                  <button
                    className="ghost-btn"
                    onClick={() => {
                      if (!wsDraft.trim()) return;
                      void addWorkspaceRoot(wsDraft);
                      setWsDraft("");
                    }}
                  >
                    Add
                  </button>
                  <button
                    className="primary-sm"
                    onClick={async () => {
                      const chosen = await dcosmosBridge.pickFolderDialog(
                        settings.workspaceRoots[0],
                        "Select a workspace folder to scan"
                      );
                      if (chosen) {
                        void addWorkspaceRoot(chosen);
                      }
                    }}
                  >
                    <FolderPlus size={13} /> Browse...
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-head" style={{ borderBottom: "none", borderTop: "1px solid var(--border-subtle)", justifyContent: "flex-end" }}>
          <button className="primary-sm" onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
