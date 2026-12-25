import React from "react";
import { Activity, FolderOpen, GitBranch } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { useAppStore } from "../../stores/appStore";

export const AgentRadarBar: React.FC = () => {
  const agents = useAppStore((s) => s.agents);
  const baseRef = useAppStore((s) => s.baseRef);
  const setBaseRef = useAppStore((s) => s.setBaseRef);
  const activeRepo = useAppStore((s) => s.activeRepo);

  return (
    <div className="radar-bar">
      <div className="radar-label">
        <Activity size={13} className="pulse-gold" />
        <span>Changes Radar</span>
      </div>
      <div className="radar-streams">
        {agents.length === 0 ? (
          <span className="muted-sm">Idle — zero active file mutations</span>
        ) : (
          agents.map((a) => (
            <button
              key={a.agentId}
              className={`agent-pill ${a.source === "mcp" ? "mcp" : ""}`}
              title={`${a.label}: ${a.declaredIntent ?? ""}`}
              onClick={() => void dcosmosBridge.openExternalApp(a.worktreePath, "explorer")}
            >
              <span className="agent-dot" />
              <strong>{a.label}</strong>
              {a.declaredIntent && <span className="agent-intent">· {a.declaredIntent}</span>}
            </button>
          ))
        )}
      </div>
      <div className="radar-right">
        <label className="base-ref-picker">
          <GitBranch size={12} />
          <select value={baseRef} onChange={(e) => void setBaseRef(e.target.value)}>
            <option value="HEAD">vs HEAD</option>
            <option value="main">vs main</option>
            <option value="master">vs master</option>
          </select>
        </label>
        {activeRepo && (
          <button
            className="icon-btn"
            title="Open Folder"
            onClick={() => void dcosmosBridge.openExternalApp(activeRepo, "explorer")}
          >
            <FolderOpen size={13} />
          </button>
        )}
      </div>
    </div>
  );
};
