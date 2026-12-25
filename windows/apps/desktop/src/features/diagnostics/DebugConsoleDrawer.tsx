import React, { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Terminal, Trash2, X } from "lucide-react";
import { useAppStore } from "../../stores/appStore";

type FilterKind = "all" | "agent" | "watcher" | "system" | "error";

function formatTime(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour12: false });
}

export const DebugConsoleDrawer: React.FC = () => {
  const open = useAppStore((s) => s.debugConsoleOpen);
  const logs = useAppStore((s) => s.debugLogs);
  const clearDebugLogs = useAppStore((s) => s.clearDebugLogs);
  const setDebugConsoleOpen = useAppStore((s) => s.setDebugConsoleOpen);
  const showToast = useAppStore((s) => s.showToast);

  const [filter, setFilter] = useState<FilterKind>("all");
  const listRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    if (filter === "all") return logs;
    if (filter === "error") {
      return logs.filter((l) => l.level === "error" || l.level === "stderr" || l.level === "warn");
    }
    return logs.filter((l) => l.source === filter);
  }, [logs, filter]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [filtered.length, open]);

  if (!open) return null;

  const copyAll = async () => {
    const text = filtered
      .map((l) => `[${formatTime(l.timestampMs)}] [${l.source}/${l.level}] ${l.message}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      showToast("Copied console logs to clipboard");
    } catch {
      showToast("Clipboard unavailable");
    }
  };

  return (
    <section className="debug-console" aria-label="Debug Console">
      <div className="debug-console-head">
        <div className="debug-console-title">
          <Terminal size={13} color="var(--accent)" />
          <span>Debug &amp; Agent Console</span>
          <span className="mono-xs">{filtered.length}</span>
        </div>
        <div className="orbit-switcher">
          {(
            [
              ["all", "All"],
              ["agent", "Agent"],
              ["watcher", "Watcher"],
              ["system", "System"],
              ["error", "Warnings/Errors"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              className={`orbit-btn ${filter === id ? "active" : ""}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="debug-console-actions">
          <button className="icon-btn" title="Copy logs" onClick={() => void copyAll()}>
            <Copy size={12} />
          </button>
          <button className="icon-btn" title="Clear logs" onClick={clearDebugLogs}>
            <Trash2 size={12} />
          </button>
          <button
            className="icon-btn"
            title="Close console"
            onClick={() => setDebugConsoleOpen(false)}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div ref={listRef} className="debug-console-body">
        {filtered.length === 0 ? (
          <div className="empty-hint">
            No log entries yet. Click &ldquo;Analyze with Agent&rdquo; or modify a file to see live activity.
          </div>
        ) : (
          filtered.map((entry) => (
            <div key={entry.id} className={`debug-row level-${entry.level}`}>
              <span className="debug-time">{formatTime(entry.timestampMs)}</span>
              <span className={`debug-tag src-${entry.source}`}>{entry.source}</span>
              <span className="debug-msg">{entry.message}</span>
            </div>
          ))
        )}
      </div>
    </section>
  );
};
