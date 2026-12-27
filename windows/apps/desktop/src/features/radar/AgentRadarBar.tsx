import React, { useState } from "react";
import { Activity, Eye, FolderOpen, GitBranch, X } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import { useAppStore } from "../../stores/appStore";

export const AgentRadarBar: React.FC = () => {
  const agents = useAppStore((s) => s.agents);
  const baseRef = useAppStore((s) => s.baseRef);
  const setBaseRef = useAppStore((s) => s.setBaseRef);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const followLiveChanges = useAppStore((s) => s.followLiveChanges);
  const toggleFollowLiveChanges = useAppStore((s) => s.toggleFollowLiveChanges);
  const [openAgentId, setOpenAgentId] = useState<string | null>(null);

  const openAgent = agents.find((a) => a.agentId === openAgentId) ?? null;

  return (
    <div className="radar-bar" style={{ position: "relative" }}>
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
              className={`agent-pill ${a.source === "mcp" ? "mcp" : ""}${
                openAgentId === a.agentId ? " active" : ""
              }`}
              title={`${a.label}: ${a.declaredIntent ?? ""} (click to list files)`}
              onClick={() =>
                setOpenAgentId((cur) => (cur === a.agentId ? null : a.agentId))
              }
            >
              <span className="agent-dot" />
              <strong>{a.label}</strong>
              {a.declaredIntent && <span className="agent-intent">· {a.declaredIntent}</span>}
            </button>
          ))
        )}
      </div>

      {openAgent && (
        <div className="radar-files-popover" role="dialog" aria-label="Changed files">
          <div className="radar-popover-head">
            <strong>
              {openAgent.label}
              {openAgent.declaredIntent ? ` · ${openAgent.declaredIntent}` : ""}
            </strong>
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <button
                className="ghost-btn"
                style={{ padding: "2px 7px", fontSize: 10.5 }}
                onClick={() =>
                  void dcosmosBridge.openExternalApp(openAgent.worktreePath, "explorer")
                }
              >
                <FolderOpen size={11} /> Folder
              </button>
              <button
                className="icon-btn"
                title="Close"
                onClick={() => setOpenAgentId(null)}
              >
                <X size={12} />
              </button>
            </div>
          </div>
          <div className="radar-popover-list">
            {(openAgent.dirtyFiles ?? []).length === 0 ? (
              <div className="muted-sm" style={{ padding: "6px 2px" }}>
                Clean working tree (no modified or untracked source files).
              </div>
            ) : (
              (openAgent.dirtyFiles ?? []).map((entry) => {
                const isUntracked = entry.startsWith("?? ");
                const file = isUntracked ? entry.slice(3) : entry.replace(/^M\s+/, "");
                return (
                  <div key={entry} className="radar-file-row">
                    <span className={`radar-file-tag ${isUntracked ? "is-new" : "is-mod"}`}>
                      {isUntracked ? "??" : "M"}
                    </span>
                    <span className="radar-file-path">{file}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      <div className="radar-right">
        <button
          type="button"
          className={`ghost-btn${followLiveChanges ? " active" : ""}`}
          style={{ padding: "2px 8px", fontSize: 11 }}
          title="Auto-focus and highlight modified nodes and their connection paths as files change"
          onClick={toggleFollowLiveChanges}
        >
          <Eye size={12} /> Follow{followLiveChanges ? ": ON" : ""}
        </button>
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
