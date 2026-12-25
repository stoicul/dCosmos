import React, { useState } from "react";
import {
  FolderGit2,
  FolderPlus,
  GitBranch,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Terminal,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { useAppStore } from "../../stores/appStore";

export const ProjectsSidebar: React.FC = () => {
  const workspaces = useAppStore((s) => s.workspaces);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const openRepo = useAppStore((s) => s.openRepo);
  const rescanWorkspaces = useAppStore((s) => s.rescanWorkspaces);
  const openAddProjectModal = useAppStore((s) => s.openAddProjectModal);
  const addExistingProject = useAppStore((s) => s.addExistingProject);

  const [filter, setFilter] = useState("");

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
            const active = activeRepo === ws.path;
            return (
              <button
                key={ws.path}
                className={`repo-item ${active ? "active" : ""}`}
                onClick={() => void openRepo(ws.path)}
              >
                <div className="repo-item-top">
                  <FolderGit2 size={14} />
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

      {activeRepo && (
        <div className="sidebar-footer">
          <button
            className="ghost-btn"
            onClick={() => void dcosmosBridge.openExternalApp(activeRepo, "tcosmos")}
          >
            <Terminal size={13} /> Open in tCosmos
          </button>
          <button
            className="ghost-btn"
            onClick={() => void dcosmosBridge.openExternalApp(activeRepo, "gcosmos")}
          >
            <GitBranch size={13} /> Open in gCosmos
          </button>
        </div>
      )}
    </aside>
  );
};
