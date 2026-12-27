import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, FileCode2, PanelRightClose, RefreshCw } from "lucide-react";
import { useAppStore } from "../../stores/appStore";

export const DocsInspectorPane: React.FC = () => {
  const docs = useAppStore((s) => s.docs);
  const selectedDocPath = useAppStore((s) => s.selectedDocPath);
  const selectDoc = useAppStore((s) => s.selectDoc);
  const syncDoc = useAppStore((s) => s.syncDoc);
  const docPatches = useAppStore((s) => s.docPatches);
  const mermaidPreview = useAppStore((s) => s.mermaidPreview);
  const showToast = useAppStore((s) => s.showToast);
  const toggleInspector = useAppStore((s) => s.toggleInspector);

  const selectedDoc = docs.find((d) => d.relPath === selectedDocPath) ?? null;
  const [syncingPath, setSyncingPath] = useState<string | null>(null);

  const handleSyncDoc = async (relPath: string) => {
    setSyncingPath(relPath);
    try {
      await syncDoc(relPath);
    } finally {
      setSyncingPath(null);
    }
  };

  const copyMermaid = async () => {
    try {
      await navigator.clipboard.writeText(mermaidPreview);
      showToast("Copied standard Mermaid blueprint to clipboard");
    } catch {
      showToast("Clipboard unavailable");
    }
  };

  return (
    <aside className="inspector">
      <div className="pane-header">
        <span>DOCS &amp; DRIFT STUDIO</span>
        <div className="header-btn-group">
          <button className="icon-btn" title="Copy live Mermaid" onClick={() => void copyMermaid()}>
            <Copy size={13} />
          </button>
          <button className="icon-btn" title="Collapse Docs Panel" onClick={toggleInspector}>
            <PanelRightClose size={13} />
          </button>
        </div>
      </div>

      <div className="doc-list">
        {docs.length === 0 ? (
          <div className="empty-hint">No Markdown / Astro MDX docs found in workspace.</div>
        ) : (
          docs.map((doc) => {
            const active = doc.relPath === selectedDocPath;
            const hasIssues = doc.driftedBlockCount > 0 || doc.brokenRefs.length > 0;
            return (
              <button
                key={doc.relPath}
                className={`doc-item ${active ? "active" : ""}`}
                onClick={() => void selectDoc(doc.relPath)}
              >
                <div className="doc-item-row">
                  <FileCode2 size={13} />
                  <span className="doc-title">{doc.title}</span>
                  {hasIssues ? (
                    <AlertTriangle size={12} className="warn-ico" />
                  ) : (
                    <CheckCircle2 size={12} className="ok-ico" />
                  )}
                </div>
                <div className="doc-meta">
                  <span>{doc.framework}</span>
                  {doc.managedBlockCount > 0 && <span>· {doc.managedBlockCount} managed</span>}
                  {doc.brokenRefs.length > 0 && <span className="warn-txt">· {doc.brokenRefs.length} broken</span>}
                </div>
              </button>
            );
          })
        )}
      </div>

      {selectedDoc && (
        <div className="doc-detail">
          <div className="doc-detail-head">
            <span className="mono-xs">{selectedDoc.relPath}</span>
            {selectedDoc.managedBlockCount > 0 && (
              <button
                className="primary-sm"
                disabled={syncingPath === selectedDoc.relPath}
                onClick={() => void handleSyncDoc(selectedDoc.relPath)}
              >
                <RefreshCw
                  size={12}
                  className={syncingPath === selectedDoc.relPath ? "spin" : ""}
                />{" "}
                {syncingPath === selectedDoc.relPath ? "Syncing…" : "Sync Blocks"}
              </button>
            )}
          </div>

          {selectedDoc.brokenRefs.length > 0 && (
            <div className="drift-box">
              <div className="drift-title">Broken / Stale References</div>
              {selectedDoc.brokenRefs.slice(0, 6).map((b, i) => (
                <div key={i} className="drift-row">
                  <span className="mono-xs">L{b.line}:</span> <code>{b.rawRef}</code>
                  {b.suggestedReplacement && (
                    <span className="suggest-txt"> → {b.suggestedReplacement}</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {docPatches.filter((p) => p.changed).length > 0 && (
            <div className="drift-box">
              <div className="drift-title">Pending Surgical Mermaid Patch</div>
              {docPatches
                .filter((p) => p.changed)
                .map((p) => (
                  <pre key={p.blockId} className="code-preview">
                    {p.newContent}
                  </pre>
                ))}
            </div>
          )}

          <div className="mermaid-box">
            <div className="mermaid-box-head">Live Standard Mermaid (GitHub / Astro)</div>
            <pre className="code-preview">{mermaidPreview}</pre>
          </div>
        </div>
      )}
    </aside>
  );
};
