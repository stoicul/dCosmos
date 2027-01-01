import React from "react";
import type { InfraComponent } from "../../bridge/types";
import type { SysEdge, SysNode } from "./sysCanvasRenderer";

interface Props {
  node: SysNode;
  nodes: SysNode[];
  edges: SysEdge[];
  onSelect: (id: string) => void;
  onCopy: (text: string) => void;
  /** Opens the Cloud page of a project. */
  onOpenCloud: (repoPath: string) => void;
}

const projectName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

const Facts: React.FC<{ infra: InfraComponent }> = ({ infra }) => (
  <>
    {(infra.facts.length > 0 || !infra.declared) && (
      <div className="infra-facts">
        {!infra.declared && <span title="No config file declares it">Found in code only</span>}
        {infra.facts.map((f) => (
          <span key={f}>{f}</span>
        ))}
      </div>
    )}
    {infra.items.length > 0 && (
      <details className="infra-section">
        <summary>
          {infra.kind === "ci" ? "Workflows" : "Tables"} ({infra.items.length})
        </summary>
        <div className="infra-items">{infra.items.join(", ")}</div>
      </details>
    )}
  </>
);

/** What a system card is connected to, what it holds, and where it was found. */
export const InfraDetails: React.FC<Props> = ({ node, nodes, edges, onSelect, onCopy, onOpenCloud }) => {
  const labelOf = new Map(nodes.map((n) => [n.id, n.label]));
  const connections = edges
    .filter((e) => e.from === node.id || e.to === node.id)
    .map((e) => {
      const outgoing = e.from === node.id;
      return { id: e.id, other: outgoing ? e.to : e.from, outgoing, label: e.label };
    });
  return (
    <>
      {node.infra && <Facts infra={node.infra} />}
      {node.repoPath && node.deployments && node.deployments.length > 0 && (
        <details className="infra-section" open>
          <summary>Deployed to</summary>
          {node.deployments.map((t) => {
            const how = [...new Set(t.routes.map((r) => (r.kind === "command" ? `by hand (${r.label})` : r.triggers.join(", ") || "pipeline")))];
            return (
              <button key={t.id} type="button" className="infra-row" title="Open the Cloud page of this project" onClick={() => onOpenCloud(node.repoPath!)}>
                <strong>{t.name}</strong>
                <small>{[t.environments.join(", "), how.slice(0, 2).join("; ") || "no pipeline found"].filter(Boolean).join(" · ")}</small>
              </button>
            );
          })}
        </details>
      )}
      {connections.length > 0 && (
        <details className="infra-section" open>
          <summary>Connections ({connections.length})</summary>
          {connections.map((c) => (
            <button key={c.id} type="button" className="infra-row" onClick={() => onSelect(c.other)}>
              <span aria-label={c.outgoing ? "to" : "from"}>{c.outgoing ? "→" : "←"}</span>
              <strong>{labelOf.get(c.other) ?? c.other}</strong>
              {c.label && <small>{c.label}</small>}
            </button>
          ))}
        </details>
      )}
      {node.infra && node.infra.evidence.length > 0 && (
        <details className="infra-section" open={connections.length < 5}>
          <summary>Found in ({node.infra.evidence.length})</summary>
          {node.infra.evidence.map((e) => {
            const place = `${e.file}:${e.line}`;
            return (
              <button
                key={`${e.repoPath}/${place}/${e.note}`}
                type="button"
                className="infra-row is-place"
                title={`Copy ${e.repoPath}/${place}`}
                onClick={() => onCopy(`${e.repoPath}/${place}`)}
              >
                <code>
                  {projectName(e.repoPath)}/{place}
                </code>
                <small>{e.note}</small>
              </button>
            );
          })}
        </details>
      )}
    </>
  );
};
