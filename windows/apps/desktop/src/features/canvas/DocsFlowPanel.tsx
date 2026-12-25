import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Link2,
  Search,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type { BlueprintNode, DocTargetSummary } from "../../bridge/types";
import { DocReaderView } from "../docs-studio/DocReaderView";
import { useAppStore } from "../../stores/appStore";

function folderOf(relPath: string): string {
  const norm = relPath.replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  return idx === -1 ? "/" : norm.slice(0, idx);
}

function fileNameOf(relPath: string): string {
  const norm = relPath.replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  return idx === -1 ? norm : norm.slice(idx + 1);
}

function findRelatedNode(doc: DocTargetSummary, nodes: BlueprintNode[]): BlueprintNode | null {
  const normDoc = doc.relPath.replace(/\\/g, "/").toLowerCase();
  const docFolder = folderOf(normDoc).toLowerCase();
  for (const n of nodes) {
    if (
      n.boundPaths.some((bp) => {
        const normBp = bp.replace(/\\/g, "/").toLowerCase();
        return normDoc.startsWith(normBp) || (docFolder !== "/" && normBp.startsWith(docFolder));
      })
    ) {
      return n;
    }
  }
  return null;
}

export const DocsFlowPanel: React.FC = () => {
  const docs = useAppStore((s) => s.docs);
  const graph = useAppStore((s) => s.graph);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const selectedDocPath = useAppStore((s) => s.selectedDocPath);
  const selectedNodeId = useAppStore((s) => s.selectedNodeId);
  const selectDoc = useAppStore((s) => s.selectDoc);
  const selectNode = useAppStore((s) => s.selectNode);
  const showToast = useAppStore((s) => s.showToast);

  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [readingDocPath, setReadingDocPath] = useState<string | null>(null);

  const nodes = graph?.nodes ?? [];
  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, DocTargetSummary[]>();
    for (const doc of docs) {
      if (
        q &&
        !doc.relPath.toLowerCase().includes(q) &&
        !doc.title.toLowerCase().includes(q) &&
        !doc.framework.toLowerCase().includes(q)
      ) {
        continue;
      }
      const folder = folderOf(doc.relPath);
      const list = map.get(folder) ?? [];
      list.push(doc);
      map.set(folder, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [docs, query]);

  const totalManaged = useMemo(
    () => docs.reduce((sum, d) => sum + d.managedBlockCount, 0),
    [docs]
  );
  const totalIssues = useMemo(
    () => docs.reduce((sum, d) => sum + d.driftedBlockCount + d.brokenRefs.length, 0),
    [docs]
  );

  const isDocRelatedToSelectedNode = (doc: DocTargetSummary): boolean => {
    if (!selectedNode) return false;
    const normDoc = doc.relPath.replace(/\\/g, "/").toLowerCase();
    return selectedNode.boundPaths.some((bp) => {
      const normBp = bp.replace(/\\/g, "/").toLowerCase();
      return normDoc.startsWith(normBp) || normBp.startsWith(folderOf(normDoc).toLowerCase());
    });
  };

  if (readingDocPath && activeRepo) {
    return (
      <div className="docs-flow-panel" aria-label="Documentation Reader">
        <DocReaderView
          repoPath={activeRepo}
          docRelPath={readingDocPath}
          onBack={() => setReadingDocPath(null)}
          onPopOut={() =>
            void dcosmosBridge
              .openDocWindow(activeRepo, readingDocPath)
              .catch((err) => showToast(String(err)))
          }
        />
      </div>
    );
  }

  return (
    <div className="docs-flow-panel" aria-label="Documentation Map">
      <div className="docs-flow-head">
        <div className="docs-flow-title">
          <BookOpen size={14} color="var(--accent)" />
          <span>Documentation Map</span>
          <span className="template-badge">
            {groups.length} folder{groups.length === 1 ? "" : "s"} · {docs.length} file
            {docs.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="docs-flow-stats">
          {totalManaged > 0 && <span className="mono-xs">{totalManaged} synced</span>}
          {totalIssues > 0 ? (
            <span className="warn-txt">
              <AlertTriangle size={11} /> {totalIssues} issue{totalIssues === 1 ? "" : "s"}
            </span>
          ) : (
            <span className="ok-ico">
              <CheckCircle2 size={11} /> aligned
            </span>
          )}
        </div>
      </div>

      <div className="docs-flow-search">
        <Search size={12} />
        <input
          placeholder="Filter docs folders & files (.md, .mdx, .rst, .adoc)…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="docs-flow-body">
        {groups.length === 0 ? (
          <div className="empty-hint">
            {docs.length === 0
              ? "No documentation files (.md, .mdx, .rst, .adoc, .qmd) found in this project."
              : "No documentation files match your filter."}
          </div>
        ) : (
          groups.map(([folder, items]) => {
            const isCollapsed = Boolean(collapsed[folder]);
            const folderIssues = items.reduce(
              (sum, d) => sum + d.driftedBlockCount + d.brokenRefs.length,
              0
            );
            if (readingDocPath && activeRepo) {
    return (
      <div className="docs-flow-panel" aria-label="Documentation Reader">
        <DocReaderView
          repoPath={activeRepo}
          docRelPath={readingDocPath}
          onBack={() => setReadingDocPath(null)}
          onPopOut={() =>
            void dcosmosBridge
              .openDocWindow(activeRepo, readingDocPath)
              .catch((err) => showToast(String(err)))
          }
        />
      </div>
    );
  }

  return (
              <div key={folder} className="doc-folder-card">
                <button
                  className="doc-folder-head"
                  onClick={() =>
                    setCollapsed((prev) => ({ ...prev, [folder]: !prev[folder] }))
                  }
                >
                  {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  <FolderOpen size={13} color="var(--accent)" />
                  <span className="doc-folder-path">{folder === "/" ? "Root" : folder}</span>
                  <span className="mono-xs">{items.length}</span>
                  {folderIssues > 0 && (
                    <span className="doc-issue-pill">{folderIssues}</span>
                  )}
                </button>

                {!isCollapsed && (
                  <div className="doc-folder-grid">
                    {items.map((doc) => {
                      const active = doc.relPath === selectedDocPath;
                      const relatedNode = findRelatedNode(doc, nodes);
                      const highlighted = isDocRelatedToSelectedNode(doc);
                      const hasIssue = doc.driftedBlockCount > 0 || doc.brokenRefs.length > 0;
                      if (readingDocPath && activeRepo) {
    return (
      <div className="docs-flow-panel" aria-label="Documentation Reader">
        <DocReaderView
          repoPath={activeRepo}
          docRelPath={readingDocPath}
          onBack={() => setReadingDocPath(null)}
          onPopOut={() =>
            void dcosmosBridge
              .openDocWindow(activeRepo, readingDocPath)
              .catch((err) => showToast(String(err)))
          }
        />
      </div>
    );
  }

  return (
                        <div
                          key={doc.relPath}
                          className={`doc-node-card${active ? " active" : ""}${
                            highlighted ? " linked" : ""
                          }${hasIssue ? " has-issue" : ""}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            void selectDoc(doc.relPath);
                            if (relatedNode) {
                              selectNode(relatedNode.id);
                            }
                          }}
                          onDoubleClick={() => setReadingDocPath(doc.relPath)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              void selectDoc(doc.relPath);
                              setReadingDocPath(doc.relPath);
                            }
                          }}
                          title="Click to highlight linked node · Double-click to read"
                        >
                          <div className="doc-node-top">
                            <FileText size={12} />
                            <span className="doc-node-title">{doc.title}</span>
                            {hasIssue ? (
                              <AlertTriangle size={12} className="warn-ico" />
                            ) : (
                              <CheckCircle2 size={12} className="ok-ico" />
                            )}
                          </div>
                          <div className="doc-node-file">{fileNameOf(doc.relPath)}</div>
                          <div className="doc-node-meta">
                            <span className="doc-fw-pill">{doc.framework}</span>
                            {doc.managedBlockCount > 0 && (
                              <span>{doc.managedBlockCount} block{doc.managedBlockCount === 1 ? "" : "s"}</span>
                            )}
                            {doc.brokenRefs.length > 0 && (
                              <span className="warn-txt">{doc.brokenRefs.length} broken</span>
                            )}
                            {relatedNode && (
                              <span className="doc-link-badge" title={`Linked to ${relatedNode.label}`}>
                                <Link2 size={10} /> {relatedNode.label}
                              </span>
                            )}
                          </div>
                          {activeRepo && (
                            <div className="doc-node-actions">
                              <button
                                className="doc-card-action"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void selectDoc(doc.relPath);
                                  setReadingDocPath(doc.relPath);
                                }}
                              >
                                <BookOpen size={10} /> Read
                              </button>
                              <button
                                className="doc-card-action"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void dcosmosBridge
                                    .openDocWindow(activeRepo, doc.relPath)
                                    .catch((err) => showToast(String(err)));
                                }}
                              >
                                <ExternalLink size={10} /> Pop Out
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
