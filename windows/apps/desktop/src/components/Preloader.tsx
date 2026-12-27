import React from "react";
import { RefreshCw } from "lucide-react";

/** Thin indeterminate progress bar pinned to the top edge of a relative container. */
export const LoadingBar: React.FC<{ label?: string }> = ({ label }) => (
  <div className="preloader-bar" role="progressbar" aria-label={label ?? "Loading"}>
    <div className="preloader-bar-fill" />
  </div>
);

/** Compact translucent spinner pill centered near the top of a canvas or stage. */
export const LoaderPill: React.FC<{ message: string; className?: string }> = ({
  message,
  className,
}) => (
  <div
    className={`preloader-pill${className ? ` ${className}` : ""}`}
    role="status"
    aria-live="polite"
  >
    <RefreshCw size={13} className="spin preloader-spinner" />
    <span>{message}</span>
  </div>
);

/** Shimmer skeleton block for drawers, lists, and document previews. */
export const SkeletonLines: React.FC<{ rows?: number; card?: boolean }> = ({
  rows = 3,
  card = false,
}) => (
  <div className={card ? "skeleton-card" : "skeleton-stack"} aria-hidden="true">
    {Array.from({ length: rows }).map((_, i) => (
      <div
        key={i}
        className="skeleton-line"
        style={{ width: i === rows - 1 ? "62%" : i % 2 === 1 ? "88%" : "100%" }}
      />
    ))}
  </div>
);
