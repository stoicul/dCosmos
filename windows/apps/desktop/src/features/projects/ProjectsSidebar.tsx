import React from "react";
import { FolderGit2, GitBranch, Layers, RefreshCw, Terminal } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { useAppStore } from "../../stores/appStore";

export const ProjectsSidebar: React.FC = () => {
  const workspaces = useAppStore((s) => s.workspaces);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const openRepo = useAppStore((s) => s.openRepo);
  const bootstrap = useAppStore((s) => s.bootstrap);

  return (
    <aside className="sidebar">
      <div className="pane-header">
        <span>WORKSPACES</span>
        <button className="icon-btn" title="Rescan Workspaces" onClick={() => void bootstrap()}>
          <RefreshCw size={13} />
        </button>
      </div>
      <div className="sidebar-list">
        {workspaces.map((ws) => {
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
                {ws.activeAgentCount > 0 && <span className="pill-gold">{ws.activeAgentCount} active</span>}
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
        })}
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
