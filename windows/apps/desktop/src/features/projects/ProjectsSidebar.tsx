import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  FolderGit2,
  FolderPlus,
  GitBranch,
  Layers,
  MoreHorizontal,
  Network,
  Package,
  PanelLeftClose,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { getActiveWorkspaceProjects, useAppStore } from "../../stores/appStore";

export const ProjectsSidebar: React.FC = () => {
  const allWorkspaces = useAppStore((s) => s.workspaces);
  const settings = useAppStore((s) => s.settings);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const workspaceSurface = useAppStore((s) => s.workspaceSurface);
  const resetSystemToTop = useAppStore((s) => s.resetSystemToTop);
  const openRepo = useAppStore((s) => s.openRepo);
  const rescanWorkspaces = useAppStore((s) => s.rescanWorkspaces);
  const openAddProjectModal = useAppStore((s) => s.openAddProjectModal);
  const addExistingProject = useAppStore((s) => s.addExistingProject);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const createWorkspaceGroup = useAppStore((s) => s.createWorkspaceGroup);
  const openMonorepoAsWorkspace = useAppStore((s) => s.openMonorepoAsWorkspace);
  const deleteWorkspaceGroup = useAppStore((s) => s.deleteWorkspaceGroup);
  const setActiveWorkspaceId = useAppStore((s) => s.setActiveWorkspaceId);
  const toggleProjectInWorkspace = useAppStore((s) => s.toggleProjectInWorkspace);
  const removeProjectFromWorkspace = useAppStore((s) => s.removeProjectFromWorkspace);
  const moveProjectToWorkspace = useAppStore((s) => s.moveProjectToWorkspace);
  const removePinnedProject = useAppStore((s) => s.removePinnedProject);
  const restoreHiddenProjects = useAppStore((s) => s.restoreHiddenProjects);

  const [filter, setFilter] = useState("");
  const [creatingWs, setCreatingWs] = useState(false);
  const [newWsName, setNewWsName] = useState("");
  const [seedProjectForNewWs, setSeedProjectForNewWs] = useState<string | null>(null);
  const [managingMembers, setManagingMembers] = useState(false);
  const [openMenuPath, setOpenMenuPath] = useState<string | null>(null);
  const [expandedRepos, setExpandedRepos] = useState<Record<string, boolean>>({});
  const [rescanning, setRescanning] = useState(false);

  const handleRescan = async () => {
    setRescanning(true);
    try {
      await rescanWorkspaces();
    } finally {
      setRescanning(false);
    }
  };

  const toggleExpandRepo = (path: string) =>
    setExpandedRepos((prev) => ({ ...prev, [path]: !prev[path] }));

  const normPath = (p: string) => p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  const hiddenSet = new Set((settings.hiddenRepos ?? []).map(normPath));
  const visibleAll = allWorkspaces.filter((w) => !hiddenSet.has(normPath(w.path)));
  const removedCount = (settings.hiddenRepos ?? []).length;

  const activeGroup = (settings.workspaceGroups ?? []).find(
    (g) => g.id === settings.activeWorkspaceId
  );
  const workspaces = managingMembers
    ? visibleAll
    : getActiveWorkspaceProjects(allWorkspaces, settings);

  const memberSet = new Set((activeGroup?.projectPaths ?? []).map(normPath));

  const handleQuickBrowse = async () => {
    const picked = await dcosmosBridge.pickFolderDialog(
      undefined,
      activeGroup
        ? `Add project folder to "${activeGroup.name}"`
        : "Open a project or docs repository in dCosmos"
    );
    if (picked) {
      await addExistingProject(picked);
    }
  };

  const handleCreateWorkspace = () => {
    const clean = newWsName.trim();
    if (!clean) return;
    void createWorkspaceGroup(clean, seedProjectForNewWs ? [seedProjectForNewWs] : []);
    setNewWsName("");
    setSeedProjectForNewWs(null);
    setCreatingWs(false);
    setManagingMembers(false);
  };

  const q = filter.trim().toLowerCase();
  const filtered = q
    ? workspaces.filter(
        (ws) =>
          ws.name.toLowerCase().includes(q) ||
          ws.path.toLowerCase().includes(q) ||
          (ws.branch ?? "").toLowerCase().includes(q) ||
          (ws.subprojects ?? []).some(
            (sub) =>
              sub.name.toLowerCase().includes(q) || sub.relPath.toLowerCase().includes(q)
          )
      )
    : workspaces;

  return (
    <aside className="sidebar" onClick={() => openMenuPath && setOpenMenuPath(null)}>
      <div className="pane-header">
        <span>WORKSPACES</span>
        <div className="header-btn-group">
          <button
            className="icon-btn"
            title="Rescan workspace folders"
            disabled={rescanning}
            onClick={() => void handleRescan()}
          >
            <RefreshCw size={13} className={rescanning ? "spin" : ""} />
          </button>
          <button
            className="icon-btn"
            title="Collapse Workspaces (Ctrl+B)"
            onClick={toggleSidebar}
          >
            <PanelLeftClose size={13} />
          </button>
        </div>
      </div>

      <div className="sidebar-system-wrap">
        <div className="ws-switcher-row">
          <select
            className="canvas-pane-select"
            style={{ flex: 1, minWidth: 0 }}
            value={settings.activeWorkspaceId ?? "__all__"}
            onChange={(e) => {
              const v = e.target.value;
              setManagingMembers(false);
              setOpenMenuPath(null);
              void setActiveWorkspaceId(v === "__all__" ? null : v);
            }}
            aria-label="Active workspace"
          >
            <option value="__all__">All Projects ({visibleAll.length})</option>
            {(settings.workspaceGroups ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.projectPaths.length})
              </option>
            ))}
          </select>
          <button
            className="primary-sm"
            style={{ padding: "4px 8px" }}
            title="Create a new named workspace"
            onClick={() => {
              setSeedProjectForNewWs(null);
              setCreatingWs((v) => !v);
            }}
          >
            <Plus size={12} /> New
          </button>
          {activeGroup && (
            <button
              className="icon-btn"
              title={`Delete workspace "${activeGroup.name}"`}
              onClick={() => {
                setManagingMembers(false);
                setOpenMenuPath(null);
                void deleteWorkspaceGroup(activeGroup.id);
              }}
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>

        {creatingWs && (
          <div className="ws-create-row">
            <input
              className="text-input"
              placeholder="New workspace name…"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreateWorkspace();
                else if (e.key === "Escape") setCreatingWs(false);
              }}
              autoFocus
            />
            <button
              className="primary-sm"
              disabled={!newWsName.trim()}
              onClick={handleCreateWorkspace}
            >
              Create
            </button>
          </div>
        )}

        <button
          className={`system-arch-nav-btn ${workspaceSurface === "system" ? "active" : ""}`}
          onClick={() => resetSystemToTop()}
          title={
            activeGroup
              ? `System Architecture for workspace "${activeGroup.name}"`
              : "High-level cross-project system architecture"
          }
        >
          <Network size={14} />
          <span className="system-arch-label">System Architecture</span>
          <span className="template-badge">
            {activeGroup ? activeGroup.projectPaths.length : visibleAll.length}
          </span>
        </button>
      </div>

      <div className="sidebar-subhead">
        <span>
          {managingMembers && activeGroup
            ? `PICK PROJECTS FOR "${activeGroup.name.toUpperCase()}"`
            : activeGroup
            ? `PROJECTS · ${activeGroup.name.toUpperCase()}`
            : "PROJECTS"}
        </span>
        <div className="header-btn-group">
          {activeGroup && (
            <button
              className={`mini-pill-btn ${managingMembers ? "active" : ""}`}
              title={managingMembers ? "Finish picking projects" : "Pick existing projects for this workspace"}
              onClick={() => setManagingMembers((v) => !v)}
            >
              <SlidersHorizontal size={10} /> {managingMembers ? "Done" : "Pick"}
            </button>
          )}
          <button
            className="icon-btn"
            title={
              activeGroup
                ? `Add folder to "${activeGroup.name}" (Ctrl+O)`
                : "Open project folder (Ctrl+O)"
            }
            onClick={() => void handleQuickBrowse()}
          >
            <FolderPlus size={13} />
          </button>
          <button
            className="icon-btn"
            title={
              activeGroup
                ? `Create or add project in "${activeGroup.name}" (Ctrl+N)`
                : "Create or add project (Ctrl+N)"
            }
            onClick={() => openAddProjectModal("open")}
          >
            <Plus size={13} />
          </button>
        </div>
      </div>

      <div className="sidebar-search">
        <Search size={12} />
        <input
          placeholder="Filter projects…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      <div className="sidebar-list">
        {filtered.length === 0 ? (
          <div className="sidebar-empty">
            <div className="muted-sm">
              {activeGroup && workspaces.length === 0
                ? `No projects in "${activeGroup.name}" yet.`
                : workspaces.length === 0
                ? "No projects added yet."
                : "No matching projects."}
            </div>
            <div className="btn-row" style={{ justifyContent: "center" }}>
              {activeGroup && (
                <button className="primary-sm" onClick={() => setManagingMembers(true)}>
                  <SlidersHorizontal size={11} /> Pick Existing
                </button>
              )}
              <button className="ghost-btn" onClick={() => void handleQuickBrowse()}>
                <FolderPlus size={12} /> Add Folder
              </button>
            </div>
          </div>
        ) : (
          filtered.map((ws) => {
            const active = workspaceSurface === "project" && activeRepo === ws.path;
            const inGroup = activeGroup ? memberSet.has(normPath(ws.path)) : false;
            const menuOpen = openMenuPath === ws.path;
            const subprojects = ws.subprojects ?? [];
            const isExpanded = Boolean(expandedRepos[ws.path]);
            const otherGroups = (settings.workspaceGroups ?? []).filter(
              (g) => g.id !== activeGroup?.id
            );
            return (
              <div key={ws.path} className="repo-item-wrap">
                <div
                  className={`repo-item ${active ? "active" : ""}${
                    managingMembers && inGroup ? " selected-member" : ""
                  }`}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (managingMembers && activeGroup) {
                      void toggleProjectInWorkspace(activeGroup.id, ws.path);
                    } else {
                      void openRepo(ws.path);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      if (managingMembers && activeGroup) {
                        void toggleProjectInWorkspace(activeGroup.id, ws.path);
                      } else {
                        void openRepo(ws.path);
                      }
                    }
                  }}
                >
                  <div className="repo-item-top">
                    {managingMembers && activeGroup ? (
                      inGroup ? <Check size={13} color="#34d399" /> : <Plus size={13} />
                    ) : (
                      <FolderGit2 size={14} />
                    )}
                    <span className="repo-name">{ws.name}</span>
                    {ws.activeAgentCount > 0 && (
                      <span className="pill-gold">{ws.activeAgentCount} active</span>
                    )}
                    {!managingMembers && (
                      <button
                        className="repo-more-btn"
                        title="Project actions"
                        aria-label="Project actions"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuPath(menuOpen ? null : ws.path);
                        }}
                      >
                        <MoreHorizontal size={13} />
                      </button>
                    )}
                  </div>
                  <div className="repo-item-meta">
                    {ws.branch && (
                      <span>
                        <GitBranch size={11} /> {ws.branch}
                      </span>
                    )}
                    <span>
                      <Layers size={11} /> {ws.docFramework ?? "repo"}
                    </span>
                    {ws.dirtyCount > 0 && <span className="dirty-dot">{ws.dirtyCount} mod</span>}
                    {subprojects.length > 0 && !managingMembers && (
                      <button
                        className={`subproject-toggle-pill ${isExpanded ? "open" : ""}`}
                        title="Show detected subprojects"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpandRepo(ws.path);
                        }}
                      >
                        {isExpanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                        {subprojects.length} sub
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && subprojects.length > 0 && !managingMembers && (
                  <div className="subproject-list">
                    {subprojects.map((sub) => {
                      const subActive =
                        workspaceSurface === "project" &&
                        activeRepo !== null &&
                        normPath(activeRepo) === normPath(sub.path);
                      return (
                        <button
                          key={sub.path}
                          className={`subproject-item ${subActive ? "active" : ""}`}
                          title={sub.path}
                          onClick={(e) => {
                            e.stopPropagation();
                            void openRepo(sub.path);
                          }}
                        >
                          <Package size={11} />
                          <span className="subproject-name">{sub.relPath}</span>
                          <span className="subproject-kind">{sub.kind}</span>
                        </button>
                      );
                    })}
                    <button
                      className="subproject-promote-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openMonorepoAsWorkspace(
                          ws.name,
                          subprojects.map((s) => s.path)
                        );
                      }}
                    >
                      <Network size={11} /> Open as &ldquo;{ws.name}&rdquo; Workspace
                    </button>
                  </div>
                )}

                {menuOpen && (
                  <div className="repo-menu-card" onClick={(e) => e.stopPropagation()}>
                    {subprojects.length > 0 && (
                      <button
                        className="repo-menu-btn"
                        onClick={() => {
                          void openMonorepoAsWorkspace(
                            ws.name,
                            subprojects.map((s) => s.path)
                          );
                          setOpenMenuPath(null);
                        }}
                      >
                        Open as Workspace ({subprojects.length} subprojects)
                      </button>
                    )}
                    {otherGroups.length > 0 && (
                      <div className="repo-menu-row">
                        <span className="mono-xs">
                          {activeGroup ? "Move to:" : "Add to:"}
                        </span>
                        <select
                          className="canvas-pane-select"
                          style={{ flex: 1, minWidth: 0 }}
                          defaultValue=""
                          onChange={(e) => {
                            const toId = e.target.value;
                            if (!toId) return;
                            void moveProjectToWorkspace(activeGroup?.id ?? null, toId, ws.path);
                            setOpenMenuPath(null);
                          }}
                        >
                          <option value="">Choose workspace…</option>
                          {otherGroups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <button
                      className="repo-menu-btn"
                      onClick={() => {
                        setSeedProjectForNewWs(ws.path);
                        setCreatingWs(true);
                        setOpenMenuPath(null);
                      }}
                    >
                      + New workspace with &ldquo;{ws.name}&rdquo;
                    </button>
                    {activeGroup ? (
                      <button
                        className="repo-menu-btn danger"
                        onClick={() => {
                          void removeProjectFromWorkspace(activeGroup.id, ws.path);
                          setOpenMenuPath(null);
                        }}
                      >
                        Remove from &ldquo;{activeGroup.name}&rdquo;
                      </button>
                    ) : (
                      <button
                        className="repo-menu-btn danger"
                        onClick={() => {
                          void removePinnedProject(ws.path);
                          setOpenMenuPath(null);
                        }}
                      >
                        Remove from dCosmos (keep files)
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {removedCount > 0 && (
        <div className="sidebar-footer">
          <button
            className="ghost-btn"
            style={{ justifyContent: "center" }}
            onClick={() => void restoreHiddenProjects()}
          >
            Restore {removedCount} removed project{removedCount === 1 ? "" : "s"}
          </button>
        </div>
      )}
    </aside>
  );
};
