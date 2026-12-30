import React, { useEffect, useState } from "react";
import {
  ArrowDownCircle,
  BookOpen,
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
import type { AmbientEffect, AppSettings, BackdropEffect, DocsStorageMode } from "../../bridge/types";
import {
  getActiveWorkspaceProjects,
  resolveDocsRepoConfig,
  useAppStore,
  type SettingsTab,
} from "../../stores/appStore";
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
  const appVersion = useAppStore((s) => s.appVersion);
  const updateStatus = useAppStore((s) => s.updateStatus);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const installAvailableUpdate = useAppStore((s) => s.installAvailableUpdate);
  const dcosmosDocsRoot = useAppStore((s) => s.dcosmosDocsRoot);
  const setDocsStorageConfig = useAppStore((s) => s.setDocsStorageConfig);
  const setProjectDocsStorage = useAppStore((s) => s.setProjectDocsStorage);
  const createSeparateDocsRepo = useAppStore((s) => s.createSeparateDocsRepo);

  const [tab, setTab] = useState<SettingsTab>(settingsInitialTab);
  const [selectedProject, setSelectedProject] = useState<string>(
    settingsFocusProject ?? activeRepo ?? workspaces[0]?.path ?? ""
  );
  const [wsDraft, setWsDraft] = useState("");
  const [creatingDocsRepo, setCreatingDocsRepo] = useState(false);
  const [newDocsName, setNewDocsName] = useState("");
  const [newDocsParent, setNewDocsParent] = useState(
    settings.workspaceRoots[0] ?? "D:\\development"
  );
  const [newDocsTemplate, setNewDocsTemplate] = useState<"markdown-docs" | "astro-starlight">(
    "markdown-docs"
  );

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

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.showTechBadges ?? true}
                    onChange={(e) =>
                      void updateSettings({ showTechBadges: e.target.checked })
                    }
                  />
                  Show educational tech badges &amp; tooltips on nodes and bindings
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

              <div className="settings-section">
                <span className="settings-section-title">Software Updates</span>
                <div className="update-settings-row">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                      dCosmos v{appVersion}
                    </div>
                    <div className="muted-sm">
                      {updateStatus.state === "idle" && "Checks GitHub Releases automatically for new builds."}
                      {updateStatus.state === "checking" && "Checking GitHub Releases..."}
                      {updateStatus.state === "upToDate" && "You are running the latest release."}
                      {updateStatus.state === "available" &&
                        `New version v${updateStatus.release.version} is ready (${updateStatus.release.assetName}).`}
                      {updateStatus.state === "downloading" &&
                        `Downloading v${updateStatus.release.version}...`}
                      {updateStatus.state === "installing" &&
                        `Applying v${updateStatus.release.version} and restarting...`}
                      {updateStatus.state === "failed" &&
                        `Update error: ${updateStatus.message}`}
                    </div>
                  </div>
                  <div className="btn-row">
                    {(updateStatus.state === "available" ||
                      (updateStatus.state === "failed" && updateStatus.release)) && (
                      <button
                        type="button"
                        className="primary-sm"
                        onClick={() => void installAvailableUpdate()}
                      >
                        <ArrowDownCircle size={13} /> Install &amp; Restart
                      </button>
                    )}
                    <button
                      type="button"
                      className="ghost-btn"
                      disabled={
                        updateStatus.state === "checking" ||
                        updateStatus.state === "downloading" ||
                        updateStatus.state === "installing"
                      }
                      onClick={() => void checkForUpdates(true)}
                    >
                      <RefreshCw
                        size={12}
                        className={updateStatus.state === "checking" ? "spin" : ""}
                      />{" "}
                      {updateStatus.state === "checking" ? "Checking..." : "Check for Updates"}
                    </button>
                  </div>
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

          {tab === "docs" && (() => {
            const activeWorkspaceProjects = getActiveWorkspaceProjects(workspaces, settings);
            const docsProjects =
              activeWorkspaceProjects.length > 0 ? activeWorkspaceProjects : workspaces;
            const resolvedDocs = resolveDocsRepoConfig(
              settings,
              workspaces,
              activeRepo,
              dcosmosDocsRoot
            );
            const activeGroup = (settings.workspaceGroups ?? []).find(
              (g) => g.id === settings.activeWorkspaceId
            );
            const currentMode: DocsStorageMode = resolvedDocs.mode;
            const pinnedPath =
              activeGroup?.docsRepoPath ??
              (activeGroup ? null : settings.docsRepoPath) ??
              "";

            return (
            <>
              <div className="settings-section">
                <span className="settings-section-title">
                  Where to Keep Docs, Architecture Maps &amp; Notes
                  {resolvedDocs.workspaceName
                    ? ` (Workspace: ${resolvedDocs.workspaceName})`
                    : " (Global Default)"}
                </span>
                <div className="muted-sm">
                  By default dCosmos stores generated architecture maps,{" "}
                  <code>.dcosmos/system-digest.md</code>, <code>.dcosmos/notes/</code>, and saved
                  journeys inside dCosmos&apos;s own app storage so your project repositories stay
                  clean. You can change this globally, per workspace, or per repository below.
                </div>

                <div className="seg-row">
                  <button
                    className={`seg-btn ${currentMode === "dcosmos" ? "active" : ""}`}
                    onClick={() => void setDocsStorageConfig({ docsStorageMode: "dcosmos" })}
                  >
                    <BookOpen size={12} /> dCosmos Storage (Default)
                  </button>
                  <button
                    className={`seg-btn ${currentMode === "existingRepo" ? "active" : ""}`}
                    onClick={() => void setDocsStorageConfig({ docsStorageMode: "existingRepo" })}
                  >
                    <FolderGit2 size={12} /> Existing Project Repository
                  </button>
                  <button
                    className={`seg-btn ${currentMode === "separateRepo" ? "active" : ""}`}
                    onClick={() => void setDocsStorageConfig({ docsStorageMode: "separateRepo" })}
                  >
                    <FolderPlus size={12} /> Separate Docs Project
                  </button>
                </div>

                {currentMode === "dcosmos" ? (
                  <div className="muted-sm">
                    Stored inside dCosmos app data so your code repositories are not modified.
                  </div>
                ) : currentMode === "existingRepo" ? (
                  <div className="field-group">
                    <label>
                      {docsProjects.length > 1
                        ? "Host Repository in Multi-Project Workspace"
                        : "Target Project Repository"}
                    </label>
                    <select
                      className="text-input"
                      value={pinnedPath}
                      onChange={(e) =>
                        void setDocsStorageConfig({
                          docsStorageMode: "existingRepo",
                          docsRepoPath: e.target.value || null,
                        })
                      }
                    >
                      <option value="">
                        Follow active project (per-project default)
                      </option>
                      {docsProjects.map((w) => (
                        <option key={w.path} value={w.path}>
                          {w.name} — {w.path}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="field-group" style={{ gap: 8 }}>
                    <label>Dedicated Docs Repository Folder</label>
                    <div className="input-with-btn">
                      <input
                        className="text-input"
                        placeholder="Select or create a dedicated docs project folder..."
                        value={pinnedPath}
                        onChange={(e) =>
                          void setDocsStorageConfig({
                            docsStorageMode: "separateRepo",
                            docsRepoPath: e.target.value || null,
                          })
                        }
                      />
                      <button
                        className="ghost-btn"
                        onClick={async () => {
                          const chosen = await dcosmosBridge.pickFolderDialog(
                            pinnedPath || settings.workspaceRoots[0],
                            "Select dedicated docs repository"
                          );
                          if (chosen) {
                            await setDocsStorageConfig({
                              docsStorageMode: "separateRepo",
                              docsRepoPath: chosen,
                            });
                          }
                        }}
                      >
                        Browse...
                      </button>
                      <button
                        className="primary-sm"
                        onClick={() => {
                          if (!newDocsName) {
                            const base = (resolvedDocs.workspaceName ?? "workspace")
                              .toLowerCase()
                              .replace(/[^a-z0-9-]+/g, "-");
                            setNewDocsName(`${base}-docs`);
                          }
                          setCreatingDocsRepo((v) => !v);
                        }}
                      >
                        <FolderPlus size={12} /> Create Docs Repo...
                      </button>
                    </div>

                    {creatingDocsRepo && (
                      <div className="update-settings-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
                        <div className="field-row">
                          <div className="field-group">
                            <label>Docs Repo Name</label>
                            <input
                              className="text-input"
                              value={newDocsName}
                              onChange={(e) => setNewDocsName(e.target.value)}
                              placeholder="e.g. familyos-docs"
                            />
                          </div>
                          <div className="field-group">
                            <label>Template</label>
                            <select
                              className="text-input"
                              value={newDocsTemplate}
                              onChange={(e) =>
                                setNewDocsTemplate(
                                  e.target.value as "markdown-docs" | "astro-starlight"
                                )
                              }
                            >
                              <option value="markdown-docs">Markdown + System Map</option>
                              <option value="astro-starlight">Astro Starlight Docs Site</option>
                            </select>
                          </div>
                        </div>
                        <div className="field-group">
                          <label>Parent Folder</label>
                          <div className="input-with-btn">
                            <input
                              className="text-input"
                              value={newDocsParent}
                              onChange={(e) => setNewDocsParent(e.target.value)}
                            />
                            <button
                              className="ghost-btn"
                              onClick={async () => {
                                const dir = await dcosmosBridge.pickFolderDialog(
                                  newDocsParent,
                                  "Select parent folder for new docs project"
                                );
                                if (dir) setNewDocsParent(dir);
                              }}
                            >
                              Browse...
                            </button>
                            <button
                              className="primary-sm"
                              disabled={!newDocsName.trim() || !newDocsParent.trim()}
                              onClick={async () => {
                                const created = await createSeparateDocsRepo(
                                  newDocsParent,
                                  newDocsName,
                                  newDocsTemplate
                                );
                                if (created) setCreatingDocsRepo(false);
                              }}
                            >
                              Create &amp; Link
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="update-settings-row" style={{ gap: 8 }}>
                  <span className="muted-sm" style={{ flex: 1 }}>
                    Active docs root:{" "}
                    <strong className="mono-xs">
                      {resolvedDocs.docsRepoPath ?? "None selected"}
                    </strong>{" "}
                    {resolvedDocs.mode === "dcosmos"
                      ? "(dCosmos app storage)"
                      : resolvedDocs.isPinned
                        ? currentMode === "separateRepo"
                          ? "(dedicated separate docs project)"
                          : "(pinned workspace host repository)"
                        : "(follows active project)"}
                  </span>
                  {resolvedDocs.docsRepoPath && (
                    <button
                      className="ghost-btn"
                      onClick={() => void dcosmosBridge.openDocsFolder(resolvedDocs.docsRepoPath!)}
                    >
                      Open Folder
                    </button>
                  )}
                </div>
              </div>

              <div className="settings-section">
                <span className="settings-section-title">AI Provider &amp; Model</span>
                <div className="muted-sm">
                  Choose the default local AI CLI provider and optional model override used by
                  Generate Map, Explain Logic, Explain WIP, and Screen Memory actions.
                </div>
                <div className="field-row">
                  <div className="field-group">
                    <label>Default Provider</label>
                    <select
                      className="text-input"
                      value={settings.aiProvider ?? ""}
                      onChange={(e) =>
                        void updateSettings({ aiProvider: e.target.value || null })
                      }
                    >
                      <option value="">Auto (first available)</option>
                      <option value="codex">Codex CLI</option>
                      <option value="claude">Claude Code</option>
                      <option value="gemini">Gemini CLI</option>
                      <option value="agy">Antigravity CLI (agy)</option>
                    </select>
                  </div>
                  <div className="field-group">
                    <label>Model Override (optional)</label>
                    <input
                      className="text-input mono-xs"
                      placeholder="CLI default (e.g. gpt-5, claude-sonnet-4)"
                      value={settings.aiModel ?? ""}
                      onChange={(e) =>
                        void updateSettings({ aiModel: e.target.value.trim() || null })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="settings-section">
                <span className="settings-section-title">System Architecture Updates</span>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.autoUpdateArchitecture}
                    onChange={(e) =>
                      void updateSettings({ autoUpdateArchitecture: e.target.checked })
                    }
                  />
                  Update the system architecture with AI after a push
                </label>
                <div className="muted-sm">
                  dCosmos compares each project&apos;s <code>origin</code> branch with the commit saved in{" "}
                  <code>docs/architecture.md</code>, while it is open and when it starts. When this is off,
                  the top bar shows a button for new pushes and you start the update yourself. The AI
                  reads your projects but cannot change them.
                </div>
              </div>

              {docsProjects.length > 0 && (
                <div className="settings-section">
                  <span className="settings-section-title">Per-Repository Docs Overrides</span>
                  <div className="muted-sm">
                    Override the default docs location for individual repositories.
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {docsProjects.map((w) => {
                      const key = w.path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
                      const override = (settings.projectDocsStorage ?? {})[key];
                      const modeVal = override?.docsStorageMode ?? "inherit";
                      return (
                        <div
                          key={w.path}
                          className="update-settings-row"
                          style={{ gap: 8, alignItems: "center" }}
                        >
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12, fontWeight: 500 }}>{w.name}</div>
                            {override?.docsRepoPath && (
                              <div
                                className="mono-xs muted-sm"
                                style={{
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {override.docsRepoPath}
                              </div>
                            )}
                          </div>
                          <select
                            className="text-input"
                            style={{ width: 170 }}
                            value={modeVal}
                            onChange={(e) => {
                              const next = e.target.value;
                              if (next === "inherit") {
                                void setProjectDocsStorage(w.path, null);
                              } else if (next === "dcosmos") {
                                void setProjectDocsStorage(w.path, { docsStorageMode: "dcosmos" });
                              } else if (next === "existingRepo") {
                                void setProjectDocsStorage(w.path, {
                                  docsStorageMode: "existingRepo",
                                  docsRepoPath: w.path,
                                });
                              } else if (next === "separateRepo") {
                                void setProjectDocsStorage(w.path, {
                                  docsStorageMode: "separateRepo",
                                  docsRepoPath: override?.docsRepoPath ?? settings.docsRepoPath,
                                });
                              }
                            }}
                          >
                            <option value="inherit">Inherit Default</option>
                            <option value="dcosmos">dCosmos Storage</option>
                            <option value="existingRepo">Inside Repo</option>
                            <option value="separateRepo">Separate Folder</option>
                          </select>
                          {override?.docsStorageMode === "separateRepo" && (
                            <button
                              className="ghost-btn"
                              onClick={async () => {
                                const chosen = await dcosmosBridge.pickFolderDialog(
                                  override.docsRepoPath ?? settings.workspaceRoots[0],
                                  `Select docs folder for ${w.name}`
                                );
                                if (chosen) {
                                  await setProjectDocsStorage(w.path, {
                                    docsStorageMode: "separateRepo",
                                    docsRepoPath: chosen,
                                  });
                                }
                              }}
                            >
                              Folder...
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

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
            );
          })()}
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
