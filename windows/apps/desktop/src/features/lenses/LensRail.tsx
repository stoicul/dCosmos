import React from "react";
import {
  Boxes,
  Database,
  Flame,
  GitCommitHorizontal,
  Radio,
  Workflow,
  Zap,
} from "lucide-react";
import type { DiagramLens } from "../../bridge/types";
import { useAppStore } from "../../stores/appStore";

const LENSES: Array<{ id: DiagramLens; label: string; icon: React.ReactNode }> = [
  { id: "c4Container", label: "C4", icon: <Boxes size={16} /> },
  { id: "sequence", label: "Sequence", icon: <Zap size={16} /> },
  { id: "entityRelation", label: "ER", icon: <Database size={16} /> },
  { id: "stateMachine", label: "State", icon: <GitCommitHorizontal size={16} /> },
  { id: "dataflow", label: "Flow", icon: <Workflow size={16} /> },
  { id: "blastRadius", label: "Blast", icon: <Flame size={16} /> },
  { id: "runtime", label: "Ports", icon: <Radio size={16} /> },
];

export const LensRail: React.FC = () => {
  const lens = useAppStore((s) => s.lens);
  const setLens = useAppStore((s) => s.setLens);

  return (
    <nav className="lens-rail" aria-label="Scenario Lenses">
      {LENSES.map((item) => {
        const active =
          lens === item.id || (item.id === "c4Container" && lens.startsWith("c4"));
        return (
          <button
            key={item.id}
            className={`lens-btn ${active ? "active" : ""}`}
            onClick={() => void setLens(item.id)}
            title={item.label}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
