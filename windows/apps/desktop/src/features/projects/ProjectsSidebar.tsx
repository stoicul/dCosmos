import React, { useState } from "react";
import {
  Check,
  FolderGit2,
  FolderPlus,
  GitBranch,
  Layers,
  Network,
  PanelLeftClose,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { getActiveWorkspaceProjects, useAppStore } from "../../stores/appStore";

export const ProjectsSidebar: React.FC = () => {
  const allWorkspaces = useAppStore((s) => s.workspaces);
  const settings = useAppStore((s) => s.settings);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const workspaceSurface = useAppStore((s) => s.workspaceSurface);
  const setWorkspaceSurface = useAppStore((s) => s.setWorkspaceSurface);
  const openRepo = useAppStore((s) => s.openRepo);
  const rescanWorkspaces = useAppStore((s) => s.rescanWorkspaces);
  const openAddProjectModal = useAppStore((s) => s.openAddProjectModal);
  const addExistingProject = useAppStore((s) => s.addExistingProject);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const createWorkspaceGroup = useAppStore((s) => s.createWorkspaceGroup);
  const deleteWorkspaceGroup = useAppStore((s) => s.deleteWorkspaceGroup);
  const setActiveWorkspaceId = useAppStore((s) => s.setActiveWorkspaceId);
  const toggleProjectInWorkspace = useAppStore((s) => s.toggleProjectInWorkspace);

  const [filter, setFilter] = useState("");
  const [creatingWs, setCreatingWs] = useState(false);
  const [newWsName, setNewWsName] = useState("");
  const [managingMembers, setManagingMembers] = useState(false);

  const activeGroup = (settings.workspaceGroups ?? []).find(
    (g) => g.id === settings.activeWorkspaceId
  );
  const workspaces = managingMembers
    ? allWorkspaces
    : getActiveWorkspaceProjects(allWorkspaces, settings);

  const normPath = (p: string) => p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  const memberSet = new Set((activeGroup?.projectPaths ?? []).map(normPath));

  const handleQuickBrowse = async () => {
    const picked = await dcosmosBridge.pickFolderDialog(
      undefined,
      "Open a project or docs repository in dCosmos"
    );
    if (picked) {
      await addExistingProject(picked);
    }
  };

  const q = filter.trim().toLowerCase();
  const filtered = q
    ? workspaces.filter(
        (ws) =>
          ws.name.toLowerCase().includes(q) ||
          ws.path.toLowerCase().includes(q) ||
          (ws.branch ?? "").toLowerCase().includes(q)
      )
    : workspaces;

  return (
    <aside className="sidebar">
      <div className="pane-header">
        <span>WORKSPACES</span>
        <div className="header-btn-group">
          <button
            className="icon-btn"
            title="Create or Add Project (Ctrl+N)"
            onClick={() => openAddProjectModal("create")}
          >
            <Plus size={13} />
          </button>
          <button
            className="icon-btn"
            title="Open Project Folder (Ctrl+O)"
            onClick={() => void handleQuickBrowse()}
          >
            <FolderPlus size={13} />
          </button>
          <button
            className="icon-btn"
            title="Rescan Workspaces"
            onClick={() => void rescanWorkspaces()}
          >
            <RefreshCw size={13} />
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
              void setActiveWorkspaceId(v === "__all__" ? null : v);
            }}
            aria-label="Active workspace"
          >
            <option value="__all__">All Projects ({allWorkspaces.length})</option>
            {(settings.workspaceGroups ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.projectPaths.length})
              </option>
            ))}
          </select>
          <button
            className="icon-btn"
            title="Create named workspace"
            onClick={() => setCreatingWs((v) => !v)}
          >
            <Plus size={13} />
          </button>
          {activeGroup && (
            <button
              className="icon-btn"
              title={`Delete workspace "${activeGroup.name}"`}
              onClick={() => {
                setManagingMembers(false);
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
              placeholder="Workspace name…"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newWsName.trim()) {
                  void createWorkspaceGroup(
                    newWsName,
                    activeRepo ? [activeRepo] : []
                  );
                  setNewWsName("");
                  setCreatingWs(false);
                  setManagingMembers(true);
                } else if (e.key === "Escape") {
                  setCreatingWs(false);
                }
              }}
              autoFocus
            />
            <button
              className="primary-sm"
              disabled={!newWsName.trim()}
              onClick={() => {
                void createWorkspaceGroup(
                  newWsName,
                  activeRepo ? [activeRepo] : []
                );
                setNewWsName("");
                setCreatingWs(false);
                setManagingMembers(true);
              }}
            >
              Create
            </button>
          </div>
        )}

        <button
          className={`system-arch-nav-btn ${workspaceSurface === "system" ? "active" : ""}`}
          onClick={() => setWorkspaceSurface("system")}
          title={
            activeGroup
              ? `System Architecture for workspace "${activeGroup.name}"`
              : "High-level cross-project system architecture"
          }
        >
          <Network size={14} />
          <span className="system-arch-label">System Architecture</span>
          <span className="template-badge">
            {activeGroup ? activeGroup.projectPaths.length : allWorkspaces.length}
          </span>
        </button>

        {activeGroup && (
          <button
            className={`ghost-btn ${managingMembers ? "active" : ""}`}
            style={{ width: "100%", justifyContent: "center", marginTop: 4 }}
            onClick={() => setManagingMembers((v) => !v)}
          >
            {managingMembers ? "Done Assigning Projects" : "Assign Projects to Workspace"}
          </button>
        )}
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
              {workspaces.length === 0 ? "No projects added yet." : "No matching projects."}
            </div>
            <button className="primary-sm" onClick={() => openAddProjectModal("open")}>
              <FolderPlus size={12} /> Open Folder
            </button>
            <button className="ghost-btn" onClick={() => openAddProjectModal("create")}>
              <Plus size={12} /> Create Project
            </button>
          </div>
        ) : (
          filtered.map((ws) => {
            const active = workspaceSurface === "project" && activeRepo === ws.path;
            const inGroup = activeGroup ? memberSet.has(normPath(ws.path)) : false;
            return (
              <button
                key={ws.path}
                className={`repo-item ${active ? "active" : ""}`}
                onClick={() => {
                  if (managingMembers && activeGroup) {
                    void toggleProjectInWorkspace(activeGroup.id, ws.path);
                  } else {
                    void openRepo(ws.path);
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
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
