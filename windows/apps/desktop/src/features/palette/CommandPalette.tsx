import React, { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { DiagramLens } from "../../bridge/types";
import { useAppStore } from "../../stores/appStore";

export const CommandPalette: React.FC = () => {
  const open = useAppStore((s) => s.commandPaletteOpen);
  const setOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const setLens = useAppStore((s) => s.setLens);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const toggleZenZoom = useAppStore((s) => s.toggleZenZoom);
  const setDoctorOpen = useAppStore((s) => s.setDoctorOpen);
  const setCiHooksOpen = useAppStore((s) => s.setCiHooksOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const openAddProjectModal = useAppStore((s) => s.openAddProjectModal);
  const refreshActiveRepo = useAppStore((s) => s.refreshActiveRepo);

  const [query, setQuery] = useState("");

  const actions = useMemo(() => {
    const lensAction = (id: DiagramLens, label: string) => ({
      id,
      label: `Lens: ${label}`,
      run: () => void setLens(id),
    });
    return [
      lensAction("c4Context", "C4 System Context"),
      lensAction("c4Container", "C4 Containers"),
      lensAction("c4Component", "C4 Components"),
      lensAction("c4Code", "C4 Code Symbols"),
      lensAction("sequence", "Sequence & IPC Flows"),
      lensAction("entityRelation", "Database Schema ER"),
      lensAction("stateMachine", "State Machines"),
      lensAction("dataflow", "Async Dataflow"),
      lensAction("blastRadius", "Blast Radius"),
      lensAction("runtime", "Runtime Listening Ports"),
      { id: "open-proj", label: "Open Existing Project Folder… (Ctrl+O)", run: () => openAddProjectModal("open") },
      { id: "create-proj", label: "Create New Docs Project… (Ctrl+N)", run: () => openAddProjectModal("create") },
      { id: "ws-folders", label: "Manage Workspace Scan Folders…", run: () => openAddProjectModal("workspace") },
      { id: "zen", label: "Toggle Zen Blueprint Zoom (Ctrl+Shift+Z)", run: toggleZenZoom },
      { id: "sb", label: "Toggle Workspaces Sidebar (Ctrl+B)", run: toggleSidebar },
      { id: "doc", label: "Open Docs Doctor", run: () => setDoctorOpen(true) },
      { id: "ci", label: "Git Hooks & GitHub Actions Generator", run: () => setCiHooksOpen(true) },
      { id: "settings", label: "Open Settings & Themes (Ctrl+,)", run: () => setSettingsOpen(true) },
      { id: "refresh", label: "Refresh Active Workspace", run: () => void refreshActiveRepo() },
    ];
  }, [setLens, toggleZenZoom, toggleSidebar, setDoctorOpen, setCiHooksOpen, setSettingsOpen, openAddProjectModal, refreshActiveRepo]);

  if (!open) return null;

  const filtered = actions.filter((a) => a.label.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div className="palette-card" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-row">
          <Search size={15} />
          <input
            autoFocus
            placeholder="Type a lens, action, or setting…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              if (e.key === "Enter" && filtered[0]) {
                filtered[0].run();
                setOpen(false);
                setQuery("");
              }
            }}
          />
        </div>
        <div className="palette-list">
          {filtered.map((a) => (
            <button
              key={a.id}
              className="palette-item"
              onClick={() => {
                a.run();
                setOpen(false);
                setQuery("");
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
