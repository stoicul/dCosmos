import React, { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type { DiagramLens, SystemSearchHit } from "../../bridge/types";
import { getActiveWorkspaceProjects, useAppStore } from "../../stores/appStore";

export const CommandPalette: React.FC = () => {
  const open = useAppStore((s) => s.commandPaletteOpen);
  const setOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const setLens = useAppStore((s) => s.setLens);
  const openDocumentation = useAppStore((s) => s.openDocumentation);
  const openCloud = useAppStore((s) => s.openCloud);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const toggleZenZoom = useAppStore((s) => s.toggleZenZoom);
  const setDoctorOpen = useAppStore((s) => s.setDoctorOpen);
  const setCiHooksOpen = useAppStore((s) => s.setCiHooksOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const openAddProjectModal = useAppStore((s) => s.openAddProjectModal);
  const refreshActiveRepo = useAppStore((s) => s.refreshActiveRepo);
  const openRepo = useAppStore((s) => s.openRepo);
  const setWorkspaceSurface = useAppStore((s) => s.setWorkspaceSurface);
  const setSystemDrillStack = useAppStore((s) => s.setSystemDrillStack);
  const resetSystemToTop = useAppStore((s) => s.resetSystemToTop);
  const allWorkspaces = useAppStore((s) => s.workspaces);
  const settings = useAppStore((s) => s.settings);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const updateStatus = useAppStore((s) => s.updateStatus);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const installAvailableUpdate = useAppStore((s) => s.installAvailableUpdate);

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SystemSearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const activeProjects = useMemo(
    () => getActiveWorkspaceProjects(allWorkspaces, settings),
    [allWorkspaces, settings]
  );

  useEffect(() => {
    if (!open) {
      setHits([]);
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setHits([]);
      return;
    }
    const paths = activeProjects.map((w) => w.path);
    if (paths.length === 0 && activeRepo) paths.push(activeRepo);
    if (paths.length === 0) return;

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void dcosmosBridge
        .searchSystem(paths, trimmed, null, 20)
        .then((res) => {
          if (!cancelled) setHits(res);
        })
        .catch(() => {
          if (!cancelled) setHits([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, activeProjects, activeRepo]);

  const actions = useMemo(() => {
    const lensAction = (id: DiagramLens, label: string) => ({
      id,
      label: `Lens: ${label}`,
      run: () => void setLens(id),
    });
    return [
      { id: "sys-top", label: "System Architecture Overview (L0)", run: () => resetSystemToTop() },
      { id: "documentation", label: "Documentation", run: () => void openDocumentation() },
      { id: "cloud", label: "Cloud & Deployment", run: () => void openCloud() },
      lensAction("c4Context", "C4 System Context"),
      lensAction("c4Container", "C4 Containers"),
      lensAction("c4Component", "C4 Components"),
      lensAction("c4Code", "C4 Code Symbols"),
      lensAction("sequence", "Sequence & IPC Flows"),
      lensAction("entityRelation", "Database Schema ER"),
      lensAction("stateMachine", "State Machines"),
      lensAction("dataflow", "Async Dataflow"),
      lensAction("blastRadius", "Blast Radius"),
      lensAction("runtime", "Runtime Listening Ports"),
      { id: "open-proj", label: "Open Existing Project Folder… (Ctrl+O)", run: () => openAddProjectModal("open") },
      { id: "create-proj", label: "Create New Docs Project… (Ctrl+N)", run: () => openAddProjectModal("create") },
      { id: "ws-folders", label: "Manage Workspace Scan Folders…", run: () => openAddProjectModal("workspace") },
      { id: "zen", label: "Toggle Zen Blueprint Zoom (Ctrl+Shift+Z)", run: toggleZenZoom },
      { id: "sb", label: "Toggle Workspaces Sidebar (Ctrl+B)", run: toggleSidebar },
      { id: "doc", label: "Open Docs Doctor", run: () => setDoctorOpen(true) },
      { id: "ci", label: "Git Hooks & GitHub Actions Generator", run: () => setCiHooksOpen(true) },
      { id: "settings", label: "Open Settings & Themes (Ctrl+,)", run: () => setSettingsOpen(true) },
      { id: "refresh", label: "Refresh Active Workspace", run: () => void refreshActiveRepo() },
      { id: "check-updates", label: "Check for Updates", run: () => void checkForUpdates(true) },
      ...((updateStatus.state === "available" ||
        (updateStatus.state === "failed" && updateStatus.release)) &&
      updateStatus.release
        ? [
            {
              id: "install-update",
              label: `Install Update v${updateStatus.release.version} & Restart`,
              run: () => void installAvailableUpdate(),
            },
          ]
        : []),
    ];
  }, [
    resetSystemToTop,
    setLens,
    openDocumentation,
    openCloud,
    toggleZenZoom,
    toggleSidebar,
    setDoctorOpen,
    setCiHooksOpen,
    setSettingsOpen,
    openAddProjectModal,
    refreshActiveRepo,
    checkForUpdates,
    installAvailableUpdate,
    updateStatus,
  ]);

  if (!open) return null;

  const filtered = actions.filter((a) => a.label.toLowerCase().includes(query.toLowerCase()));

  const navigateToHit = (hit: SystemSearchHit) => {
    if (hit.repoPath) {
      void openRepo(hit.repoPath, undefined, undefined, { preserveSurface: true });
    }
    if (hit.handlerId) {
      setSystemDrillStack([
        { kind: "system", label: "System" },
        {
          kind: "internals",
          label: hit.elementName,
          repoPath: hit.repoPath,
          elementName: hit.elementName,
          scopePath: null,
        },
        {
          kind: "logic",
          label: hit.title,
          repoPath: hit.repoPath,
          elementName: hit.elementName,
          handlerId: hit.handlerId,
        },
      ]);
    } else {
      setSystemDrillStack([
        { kind: "system", label: "System" },
        {
          kind: "internals",
          label: hit.elementName,
          repoPath: hit.repoPath,
          elementName: hit.elementName,
          scopePath: null,
        },
      ]);
    }
    setWorkspaceSurface("system");
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div className="palette-card" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-row">
          <Search size={15} />
          <input
            autoFocus
            placeholder="Search services, handlers, KV/DB bindings, memories, or commands…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              if (e.key === "Enter") {
                if (hits[0]) {
                  navigateToHit(hits[0]);
                } else if (filtered[0]) {
                  filtered[0].run();
                  setOpen(false);
                  setQuery("");
                }
              }
            }}
          />
          {searching && <span className="muted-sm">…</span>}
        </div>
        <div className="palette-list">
          {hits.length > 0 && (
            <>
              <div className="palette-section-label">System &amp; Logic Matches</div>
              {hits.map((h) => (
                <button
                  key={h.id}
                  className="palette-item palette-hit-item"
                  onClick={() => navigateToHit(h)}
                >
                  <span className={`palette-zone-pill zone-${h.zone}`}>
                    {String(h.zone).toUpperCase()}
                  </span>
                  <span className="palette-kind-pill">{h.kind}</span>
                  <span className="palette-hit-main">
                    <strong>{h.title}</strong>
                    <small>{h.subtitle}</small>
                  </span>
                </button>
              ))}
            </>
          )}
          {filtered.length > 0 && (
            <>
              {hits.length > 0 && <div className="palette-section-label">Commands &amp; Lenses</div>}
              {filtered.map((a) => (
                <button
                  key={a.id}
                  className="palette-item"
                  onClick={() => {
                    a.run();
                    setOpen(false);
                    setQuery("");
                  }}
                >
                  {a.label}
                </button>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
