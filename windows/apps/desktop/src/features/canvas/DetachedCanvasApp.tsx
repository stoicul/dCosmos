import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type { BlueprintGraph, DiagramLens } from "../../bridge/types";
import { AmbientEffectOverlay } from "../../components/AmbientEffectOverlay";
import { BrandLogo } from "../../components/BrandLogo";
import { buildThemeCssVars, resolveEffectiveAppearance } from "../settings/themes";
import { useAppStore } from "../../stores/appStore";
import { BlueprintCanvas } from "./BlueprintCanvas";
import { rerouteEdgesForNode } from "./graphGraphics";

const LENS_OPTIONS: Array<{ id: DiagramLens; label: string }> = [
  { id: "c4Context", label: "C4 Context" },
  { id: "c4Container", label: "C4 Container" },
  { id: "c4Component", label: "C4 Component" },
  { id: "c4Code", label: "C4 Code" },
  { id: "sequence", label: "Sequence" },
  { id: "entityRelation", label: "Entity Relation" },
  { id: "stateMachine", label: "State Machine" },
  { id: "dataflow", label: "Dataflow" },
  { id: "blastRadius", label: "Blast Radius" },
  { id: "runtime", label: "Runtime Ports" },
];

interface Props {
  repoPath: string;
  initialLens: DiagramLens;
  scope: string | null;
}

export const DetachedCanvasApp: React.FC<Props> = ({ repoPath, initialLens, scope }) => {
  const settings = useAppStore((s) => s.settings);
  const [lens, setLens] = useState<DiagramLens>(initialLens);
  const [graph, setGraph] = useState<BlueprintGraph | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadGraph = useCallback(
    async (nextLens: DiagramLens) => {
      setLoading(true);
      try {
        const payload = await dcosmosBridge.openWorkspace(repoPath, nextLens, scope, "HEAD");
        setGraph(payload.graph);
      } finally {
        setLoading(false);
      }
    },
    [repoPath, scope]
  );

  useEffect(() => {
    void dcosmosBridge.loadSettings().then((raw) => {
      useAppStore.setState({ settings: raw });
    });
    void loadGraph(lens);
  }, [loadGraph, lens]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const norm = (p: string) => p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
    void dcosmosBridge
      .onWorkspaceDelta((payload) => {
        if (norm(payload.repoRoot) !== norm(repoPath)) return;
        void loadGraph(lens);
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => unlisten?.();
  }, [repoPath, lens, loadGraph]);

  const appearance = resolveEffectiveAppearance(settings, repoPath);
  const cssVars = buildThemeCssVars(
    appearance,
    settings.translucentChrome ?? true,
    settings.monoFontSize ?? 12
  );
  const repoName = repoPath.split(/[\\/]/).filter(Boolean).pop() || repoPath;

  return (
    <div
      className={`app-shell detached-shell${appearance.isWinter ? " theme-winter" : ""}${
        appearance.theme.isLight ? " theme-light" : ""
      }`}
      style={cssVars}
    >
      <AmbientEffectOverlay
        mode={appearance.ambientEffect}
        intensity={appearance.ambientEffectIntensity}
        isBusy={loading}
      />
      <header className="topbar detached-topbar">
        <div className="brand-group">
          <BrandLogo size={22} withCard />
          <span className="repo-name">{repoName}</span>
          {scope && <span className="template-badge">{scope}</span>}
        </div>
        <div className="topbar-actions">
          <select
            className="canvas-pane-select"
            value={lens}
            onChange={(e) => setLens(e.target.value as DiagramLens)}
            aria-label="Canvas lens"
          >
            {LENS_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            className="icon-btn"
            title="Refresh canvas"
            onClick={() => void loadGraph(lens)}
          >
            <RefreshCw size={13} className={loading ? "spin" : ""} />
          </button>
        </div>
      </header>
      <main className="detached-body">
        <BlueprintCanvas
          pane={{
            id: "detached",
            lens,
            scope,
            graph,
            selectedNodeId,
            loading,
            onSelectNode: setSelectedNodeId,
            onPinNode: async (nodeId, x, y) => {
              setGraph((prev) => {
                if (!prev) return prev;
                const nodes = prev.nodes.map((n) =>
                  n.id === nodeId ? { ...n, x, y, pinned: true } : n
                );
                const edges = rerouteEdgesForNode(prev.edges, nodes, nodeId);
                return { ...prev, nodes, edges };
              });
              await dcosmosBridge.pinNode(repoPath, nodeId, x, y, true);
            },
            onChangeLens: async (nextLens) => setLens(nextLens),
          }}
        />
      </main>
    </div>
  );
};
