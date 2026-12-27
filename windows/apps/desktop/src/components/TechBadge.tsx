import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HelpCircle, X } from "lucide-react";
import {
  TECH_CATEGORY_COLORS,
  TECH_CATEGORY_LABELS,
  type TechEntry,
} from "../features/learn/techGlossary";

interface PopoverPos {
  left: number;
  top: number;
}

function computePopoverPos(rect: DOMRect, width: number, height: number): PopoverPos {
  const pad = 10;
  let left = rect.left + rect.width / 2 - width / 2;
  left = Math.max(pad, Math.min(window.innerWidth - width - pad, left));
  let top = rect.top - height - 8;
  if (top < pad) {
    top = Math.min(window.innerHeight - height - pad, rect.bottom + 8);
  }
  return { left, top };
}

export interface TechBadgeProps {
  entry: TechEntry;
  /** Override visible badge text (e.g., for binding chips like `KV: SESSIONS`). */
  displayLabel?: string;
  /** Compact inline styling for dense bars & cards. */
  compact?: boolean;
  /** Optional custom class name (e.g., `sys-binding-chip`). */
  className?: string;
}

/**
 * Interactive technology/concept badge: hover shows a quick tooltip;
 * click opens a full plain-English card explaining what it is and why projects use it.
 */
export const TechBadge: React.FC<TechBadgeProps> = ({
  entry,
  displayLabel,
  compact = false,
  className,
}) => {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<PopoverPos>({ left: 16, top: 16 });

  const open = hovered || pinned;
  const color = TECH_CATEGORY_COLORS[entry.category];

  useEffect(() => {
    if (!open || !btnRef.current) return;
    const width = pinned ? 290 : 250;
    const estHeight = pinned ? 185 : 74;
    setPos(computePopoverPos(btnRef.current.getBoundingClientRect(), width, estHeight));
  }, [open, pinned]);

  useEffect(() => {
    if (!pinned) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setPinned(false);
      }
    };
    window.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [pinned]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`tech-badge${compact ? " is-compact" : ""}${pinned ? " is-pinned" : ""}${
          className ? ` ${className}` : ""
        }`}
        style={{ "--tech-color": color } as React.CSSProperties}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onClick={(e) => {
          e.stopPropagation();
          setPinned((v) => !v);
        }}
        aria-expanded={pinned}
        aria-label={`${entry.label}: ${entry.summary}`}
      >
        <span className="tech-badge-dot" aria-hidden="true" />
        <span className="tech-badge-label">{displayLabel ?? entry.label}</span>
        {!displayLabel && <HelpCircle size={compact ? 9 : 10} className="tech-badge-help" />}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popRef}
            className={`tech-popover${pinned ? " is-card" : " is-tooltip"}`}
            style={{
              left: pos.left,
              top: pos.top,
              width: pinned ? 290 : 250,
              "--tech-color": color,
            } as React.CSSProperties}
            role={pinned ? "dialog" : "tooltip"}
            aria-label={entry.label}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tech-popover-head">
              <div className="tech-popover-title-wrap">
                <span className="tech-badge-dot" />
                <strong>{entry.label}</strong>
                <span className="tech-category-pill">{TECH_CATEGORY_LABELS[entry.category]}</span>
              </div>
              {pinned && (
                <button
                  type="button"
                  className="icon-btn tech-popover-close"
                  aria-label="Close explanation"
                  onClick={() => setPinned(false)}
                >
                  <X size={11} />
                </button>
              )}
            </div>
            <p className="tech-popover-summary">{entry.summary}</p>
            {pinned ? (
              <>
                <div className="tech-popover-section">
                  <span className="tech-popover-label">Why it&apos;s used</span>
                  <p>{entry.whyUsed}</p>
                </div>
                {entry.watchOut && (
                  <div className="tech-popover-section is-note">
                    <span className="tech-popover-label">Good to know</span>
                    <p>{entry.watchOut}</p>
                  </div>
                )}
              </>
            ) : (
              <div className="tech-popover-hint">Click badge for full explanation</div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};

export const TechBadgeRow: React.FC<{
  entries: TechEntry[];
  compact?: boolean;
  className?: string;
}> = ({ entries, compact = true, className }) => {
  if (entries.length === 0) return null;
  return (
    <div
      className={`tech-badge-row${className ? ` ${className}` : ""}`}
      aria-label="Detected technologies and concepts"
    >
      {entries.map((entry) => (
        <TechBadge key={entry.id} entry={entry} compact={compact} />
      ))}
    </div>
  );
};
