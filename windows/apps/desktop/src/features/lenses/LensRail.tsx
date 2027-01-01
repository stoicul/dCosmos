import React from "react";
import {
  BookOpen,
  Boxes,
  Cloud,
  Database,
  GitCommitHorizontal,
  Network,
  Workflow,
  Zap,
} from "lucide-react";
import type { DiagramLens } from "../../bridge/types";
import { getActiveWorkspaceProjects, useAppStore } from "../../stores/appStore";

const LENSES: Array<{ id: DiagramLens; label: string; icon: React.ReactNode }> = [
  { id: "c4Container", label: "C4", icon: <Boxes size={16} /> },
  { id: "sequence", label: "Sequence", icon: <Zap size={16} /> },
  { id: "entityRelation", label: "ER", icon: <Database size={16} /> },
  { id: "stateMachine", label: "State", icon: <GitCommitHorizontal size={16} /> },
  { id: "dataflow", label: "Flow", icon: <Workflow size={16} /> },
];

export const LensRail: React.FC = () => {
  const lens = useAppStore((s) => s.lens);
  const setLens = useAppStore((s) => s.setLens);
  const workspaceSurface = useAppStore((s) => s.workspaceSurface);
  const setWorkspaceSurface = useAppStore((s) => s.setWorkspaceSurface);
  const openDocumentation = useAppStore((s) => s.openDocumentation);
  const openCloud = useAppStore((s) => s.openCloud);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const openRepo = useAppStore((s) => s.openRepo);
  const workspaces = useAppStore((s) => s.workspaces);
  const settings = useAppStore((s) => s.settings);

  const handleSelectLens = (targetLens: DiagramLens) => {
    if (activeRepo) {
      void setLens(targetLens);
      return;
    }
    const fallback = getActiveWorkspaceProjects(workspaces, settings)[0]?.path ?? workspaces[0]?.path;
    if (fallback) {
      void openRepo(fallback, targetLens);
    } else {
      void setLens(targetLens);
    }
  };

  return (
    <nav className="lens-rail" aria-label="Scenario Lenses">
      <button
        className={`lens-btn ${workspaceSurface === "system" ? "active" : ""}`}
        onClick={() => setWorkspaceSurface("system")}
        title="System Architecture & Logic Flow"
      >
        <Network size={16} />
        <span>System</span>
      </button>
      {LENSES.map((item) => {
        const active =
          workspaceSurface === "project" &&
          (lens === item.id || (item.id === "c4Container" && lens.startsWith("c4")));
        return (
          <button
            key={item.id}
            className={`lens-btn ${active ? "active" : ""}`}
            onClick={() => handleSelectLens(item.id)}
            title={item.label}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}
      <button
        className={`lens-btn ${workspaceSurface === "docs" ? "active" : ""}`}
        onClick={() => void openDocumentation()}
        title="Documentation"
        aria-label="Documentation"
      >
        <BookOpen size={16} />
        <span>Docs</span>
      </button>
      <button
        className={`lens-btn ${workspaceSurface === "cloud" ? "active" : ""}`}
        onClick={() => void openCloud()}
        title="Cloud & deployment"
        aria-label="Cloud and deployment"
      >
        <Cloud size={16} />
        <span>Cloud</span>
      </button>
    </nav>
  );
};
