import React from "react";
import type { AmbientEffect } from "../bridge/types";

export const AmbientEffectOverlay: React.FC<{ mode: AmbientEffect }> = ({ mode }) => {
  if (mode !== "snowfall") return null;
  return (
    <div className="ambient-overlay" aria-hidden="true">
      {Array.from({ length: 18 }).map((_, i) => (
        <span
          key={i}
          className="ambient-flake"
          style={{
            left: `${(i * 19 + 7) % 100}%`,
            animationDelay: `${(i * 0.7) % 6}s`,
            animationDuration: `${7 + (i % 5)}s`,
          }}
        />
      ))}
    </div>
  );
};
