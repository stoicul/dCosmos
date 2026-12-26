import React, { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface ContextMenuItem {
  id: string;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  danger?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

interface CanvasContextMenuProps {
  x: number;
  y: number;
  header?: string;
  subHeader?: string;
  items: ContextMenuItem[];
  onClose: () => void;
}

export const CanvasContextMenu: React.FC<CanvasContextMenuProps> = ({
  x,
  y,
  header,
  subHeader,
  items,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) {
      setPos({ left: x, top: y });
      return;
    }
    const pr = parent.getBoundingClientRect();
    const mr = el.getBoundingClientRect();
    const maxLeft = Math.max(8, pr.width - mr.width - 8);
    const maxTop = Math.max(8, pr.height - mr.height - 8);
    setPos({
      left: Math.max(8, Math.min(x, maxLeft)),
      top: Math.max(8, Math.min(y, maxTop)),
    });
  }, [x, y, items.length]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      className="canvas-context-menu"
      style={{ left: pos.left, top: pos.top }}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      {header && (
        <div className="ctx-menu-header">
          <div className="ctx-menu-title">{header}</div>
          {subHeader && <div className="ctx-menu-sub">{subHeader}</div>}
        </div>
      )}
      {items.map((item) => (
        <React.Fragment key={item.id}>
          {item.dividerBefore && <div className="ctx-menu-divider" />}
          <button
            className={`ctx-menu-item${item.danger ? " danger" : ""}`}
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            {item.icon && <span className="ctx-menu-icon">{item.icon}</span>}
            <span className="ctx-menu-label">{item.label}</span>
            {item.hint && <span className="ctx-menu-hint">{item.hint}</span>}
          </button>
        </React.Fragment>
      ))}
    </div>
  );
};
