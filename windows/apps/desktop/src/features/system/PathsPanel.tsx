import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, PanelLeftClose, RefreshCw, X } from "lucide-react";
import type { DiffScope, ImpactedJourneySummary, RepoChangeSummary } from "../../bridge/types";
import {
  describeImpact,
  fileFirst,
  filesOffPaths,
  isDirectImpact,
  lineDelta,
  normPath,
  type ChangeMark,
  type CodePath,
} from "./codePaths";

export interface PathsPanelNode {
  id: string;
  label: string;
  subtitle: string;
  color: string;
  filePath?: string | null;
  lineStart?: number | null;
}

interface Props {
  title: string;
  nodes: PathsPanelNode[];
  edgeLabels: Map<string, string>;
  paths: CodePath[];
  activePath: CodePath | null;
  stepIdx: number;
  throughLabel: string | null;
  changes: Map<string, ChangeMark>;
  showChanges: boolean;
  scope: DiffScope;
  changesLoading: boolean;
  changesError: string | null;
  repoChanges: RepoChangeSummary[];
  impacted: ImpactedJourneySummary[];
  activeHandlerId: string | null;
  onlyChanges: boolean;
  onOnlyChanges: (v: boolean) => void;
  onScope: (s: DiffScope) => void;
  onOpenImpact: (i: ImpactedJourneySummary) => void;
  onSelectPath: (p: CodePath | null) => void;
  onStep: (idx: number) => void;
  onClearThrough: () => void;
  onClose: () => void;
}

const SCOPES: Array<{ id: DiffScope; label: string; title: string }> = [
  { id: "wip", label: "Uncommitted", title: "Everything not committed yet" },
  { id: "head", label: "Last commit", title: "What the latest commit changed" },
  { id: "branch", label: "Branch", title: "Committed changes since this branch left main" },
];

const COLLAPSED_IMPACTS = 5;

export const PathsPanel: React.FC<Props> = (p) => {
  const [showAllImpacts, setShowAllImpacts] = useState(false);
  const stepRef = useRef<HTMLButtonElement | null>(null);
  const nodeById = useMemo(() => new Map(p.nodes.map((n) => [n.id, n])), [p.nodes]);
  const labelOf = (id: string) => nodeById.get(id)?.label ?? id;

  useEffect(() => {
    stepRef.current?.scrollIntoView({ block: "nearest" });
  }, [p.stepIdx, p.activePath?.id]);

  const fileCount = p.repoChanges.reduce((n, r) => n + r.files.length, 0);
  const offPath = useMemo(() => filesOffPaths(p.repoChanges, p.impacted), [p.repoChanges, p.impacted]);
  const impacts = showAllImpacts ? p.impacted : p.impacted.slice(0, COLLAPSED_IMPACTS);
  const isChanged = (path: CodePath) => path.nodeIds.some((id) => p.changes.has(id));
  const sortedPaths = useMemo(
    () => [...p.paths].sort((a, b) => Number(isChanged(b)) - Number(isChanged(a))),
    [p.paths, p.changes]
  );

  return (
    <aside className="paths-panel" aria-label="Changes and code paths">
      <div className="paths-panel-head">
        <strong>Changes &amp; paths</strong>
        <button className="icon-btn" title="Hide panel (P)" onClick={p.onClose}>
          <PanelLeftClose size={13} />
        </button>
      </div>

      {p.showChanges && (
        <section className="paths-section paths-changes">
          <div className="paths-scope" role="group" aria-label="Which changes to show">
            {SCOPES.map((s) => (
              <button
                key={s.id}
                title={s.title}
                aria-pressed={p.scope === s.id}
                className={p.scope === s.id ? "active" : ""}
                onClick={() => p.onScope(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="paths-summary" role="status">
            {p.changesLoading ? (
              <>
                <RefreshCw size={11} className="spin" /> Reading changes…
              </>
            ) : p.changesError ? (
              <span className="inline-error">Could not read changes: {p.changesError}</span>
            ) : fileCount === 0 ? (
              "No changes here."
            ) : (
              <>
                {fileCount} file{fileCount === 1 ? "" : "s"} changed, touching {p.impacted.length} code path
                {p.impacted.length === 1 ? "" : "s"}
              </>
            )}
          </div>

          {!p.changesLoading &&
            impacts.map((i) => (
              <button
                key={i.id}
                className={`paths-item${p.activeHandlerId === i.handlerId ? " active" : ""}`}
                title={describeImpact(i)}
                onClick={() => p.onOpenImpact(i)}
              >
                <span className="paths-item-main">
                  <span className="paths-item-name">
                    {i.handlerName}
                    {i.scenarioVariant ? ` · ${i.scenarioVariant}` : ""}
                  </span>
                  <span className="paths-item-sub">
                    {isDirectImpact(i) ? fileFirst(i.filePath) : `uses ${i.changedFiles.map(fileFirst).join(", ")}`}
                  </span>
                </span>
                <span className="paths-delta">{lineDelta(i.totalAdded, i.totalRemoved)}</span>
              </button>
            ))}
          {p.impacted.length > COLLAPSED_IMPACTS && (
            <button className="paths-link" onClick={() => setShowAllImpacts((v) => !v)}>
              {showAllImpacts ? "Show fewer" : `Show all ${p.impacted.length}`}
            </button>
          )}

          {!p.changesLoading && offPath.length > 0 && (
            <details className="paths-off">
              <summary>
                {offPath.length} changed file{offPath.length === 1 ? "" : "s"} not on a detected path
              </summary>
              <ul>
                {offPath.slice(0, 60).map((f) => (
                  <li key={`${normPath(f.repoPath)}|${f.path}`} title={f.path}>
                    <span>{fileFirst(f.path)}</span>
                    <span className="paths-delta">{lineDelta(f.added, f.removed)}</span>
                  </li>
                ))}
                {offPath.length > 60 && <li>and {offPath.length - 60} more</li>}
              </ul>
            </details>
          )}

          {p.changes.size > 0 && (
            <label className="paths-only">
              <input
                type="checkbox"
                checked={p.onlyChanges}
                onChange={(e) => p.onOnlyChanges(e.target.checked)}
              />
              Fade everything a change does not reach
            </label>
          )}
        </section>
      )}

      <section className="paths-section paths-list">
        <div className="paths-section-title">
          <span>
            Paths in {p.title} ({p.paths.length})
          </span>
        </div>
        {p.throughLabel && (
          <button className="paths-through" onClick={p.onClearThrough} title="Show all paths">
            Through {p.throughLabel} <X size={11} />
          </button>
        )}
        {p.paths.length > 1 && !p.activePath && (
          <div className="paths-summary">Every connection appears in at least one path.</div>
        )}
        {p.paths.length === 0 && <div className="paths-summary">No connected steps to trace here.</div>}

        {sortedPaths.map((path) => {
          const active = p.activePath?.id === path.id;
          const end = path.nodeIds[path.nodeIds.length - 1];
          return (
            <div key={path.id} className={`paths-path${active ? " active" : ""}`}>
              <button
                className={`paths-item${active ? " active" : ""}`}
                aria-expanded={active}
                onClick={() => p.onSelectPath(active ? null : path)}
              >
                <span className="paths-item-main">
                  <span className="paths-item-name">
                    {labelOf(path.nodeIds[0])} → {labelOf(end)}
                  </span>
                  <span className="paths-item-sub">
                    {path.nodeIds.length} steps
                    {path.nodeIds.length > 2 &&
                      ` via ${path.nodeIds.slice(1, -1).map(labelOf).join(", ")}`}
                  </span>
                </span>
                {isChanged(path) && <span className="paths-changed">changed</span>}
              </button>

              {active && (
                <ol className="paths-steps">
                  {path.nodeIds.map((id, idx) => {
                    const n = nodeById.get(id);
                    const mark = p.changes.get(id);
                    const via = idx > 0 ? p.edgeLabels.get(path.edgeIds[idx - 1]) : undefined;
                    return (
                      <li key={id}>
                        {via && <div className="paths-via">{via}</div>}
                        <button
                          ref={idx === p.stepIdx ? stepRef : undefined}
                          className={`paths-step${idx === p.stepIdx ? " current" : ""}`}
                          aria-current={idx === p.stepIdx ? "step" : undefined}
                          onClick={() => p.onStep(idx)}
                        >
                          <span className="paths-step-num">{idx + 1}</span>
                          <span className="paths-item-main">
                            <span className="paths-item-name">{n?.label ?? id}</span>
                            <span className="paths-item-sub">
                              {n?.filePath
                                ? `${n.filePath.split("/").pop()}${n.lineStart ? `:${n.lineStart}` : ""}`
                                : n?.subtitle}
                            </span>
                          </span>
                          {mark && <span className={`paths-delta state-${mark.state}`}>{mark.badge}</span>}
                        </button>
                      </li>
                    );
                  })}
                  {path.loopsTo && (
                    <li className="paths-via">loops back to {labelOf(path.loopsTo)}</li>
                  )}
                </ol>
              )}
            </div>
          );
        })}
      </section>

      {p.activePath && (
        <div className="paths-stepper">
          <button
            className="ghost-btn"
            disabled={p.stepIdx === 0}
            title="Previous step (←)"
            onClick={() => p.onStep(p.stepIdx - 1)}
          >
            <ChevronLeft size={13} /> Back
          </button>
          <span>
            Step {p.stepIdx + 1} of {p.activePath.nodeIds.length}
          </span>
          <button
            className="primary-sm"
            disabled={p.stepIdx >= p.activePath.nodeIds.length - 1}
            title="Next step (→)"
            onClick={() => p.onStep(p.stepIdx + 1)}
          >
            Next <ChevronRight size={13} />
          </button>
        </div>
      )}
    </aside>
  );
};
