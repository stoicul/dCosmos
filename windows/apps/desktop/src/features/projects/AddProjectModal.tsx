import React, { useEffect, useState } from "react";
import {
  FileCode2,
  FolderOpen,
  FolderPlus,
  FolderTree,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import {
  type AddProjectTab,
  type ProjectTemplate,
  useAppStore,
} from "../../stores/appStore";

const TEMPLATES: Array<{
  id: ProjectTemplate;
  title: string;
  desc: string;
  badge: string;
}> = [
  {
    id: "markdown-docs",
    title: "Markdown + ADRs",
    desc: "Creates README.md, docs/architecture.md with a managed Mermaid block, ADR-001, and .dcosmos/ config.",
    badge: "Git-Native",
  },
  {
    id: "astro-starlight",
    title: "Astro Starlight (.mdx)",
    desc: "Scaffolds astro.config.mjs, src/content/docs/index.mdx, and architecture.mdx with <Aside>/<Steps>.",
    badge: "Docs Site",
  },
  {
    id: "init-existing",
    title: "Initialize Existing Repo",
    desc: "Adds docs/architecture.md and .dcosmos/ config into an existing project without overwriting files.",
    badge: "Non-Destructive",
  },
];

export const AddProjectModal: React.FC = () => {
  const open = useAppStore((s) => s.addProjectOpen);
  const initialTab = useAppStore((s) => s.addProjectInitialTab);
  const settings = useAppStore((s) => s.settings);
  const loading = useAppStore((s) => s.loading);
  const close = useAppStore((s) => s.closeAddProjectModal);
  const addExistingProject = useAppStore((s) => s.addExistingProject);
  const createNewProject = useAppStore((s) => s.createNewProject);
  const addWorkspaceRoot = useAppStore((s) => s.addWorkspaceRoot);
  const removeWorkspaceRoot = useAppStore((s) => s.removeWorkspaceRoot);

  const defaultParent = settings.workspaceRoots[0] ?? "D:\\development";
  const activeGroup = (settings.workspaceGroups ?? []).find(
    (g) => g.id === settings.activeWorkspaceId
  );

  const [tab, setTab] = useState<AddProjectTab>(initialTab);
  const [openPath, setOpenPath] = useState("");
  const [parentDir, setParentDir] = useState(defaultParent);
  const [projectName, setProjectName] = useState("my-system-docs");
  const [template, setTemplate] = useState<ProjectTemplate>("markdown-docs");
  const [initGit, setInitGit] = useState(true);
  const [workspaceInput, setWorkspaceInput] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setParentDir(settings.workspaceRoots[0] ?? "D:\\development");
      setLocalError(null);
    }
  }, [open, initialTab, settings.workspaceRoots]);

  if (!open) return null;

  const browseFor = async (
    current: string,
    description: string,
    onPicked: (path: string) => void
  ) => {
    const picked = await dcosmosBridge.pickFolderDialog(current || defaultParent, description);
    if (picked) {
      onPicked(picked);
      setLocalError(null);
    }
  };

  const handleOpenSubmit = async () => {
    const target = openPath.trim();
    if (!target) {
      setLocalError("Choose or enter a project folder path.");
      return;
    }
    setLocalError(null);
    await addExistingProject(target);
  };

  const handleCreateSubmit = async () => {
    if (!parentDir.trim()) {
      setLocalError("Select a target parent directory.");
      return;
    }
    if (template !== "init-existing" && !projectName.trim()) {
      setLocalError("Enter a project folder name.");
      return;
    }
    setLocalError(null);
    await createNewProject(parentDir.trim(), projectName.trim(), template, initGit);
  };

  const handleAddWorkspace = async (overridePath?: string) => {
    const target = (overridePath ?? workspaceInput).trim();
    if (!target) return;
    await addWorkspaceRoot(target);
    setWorkspaceInput("");
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="seg-row">
            <button
              className={`seg-btn ${tab === "open" ? "active" : ""}`}
              onClick={() => {
                setTab("open");
                setLocalError(null);
              }}
            >
              <FolderOpen size={12} /> Open Project
            </button>
            <button
              className={`seg-btn ${tab === "create" ? "active" : ""}`}
              onClick={() => {
                setTab("create");
                setLocalError(null);
              }}
            >
              <Plus size={12} /> Create Project
            </button>
            <button
              className={`seg-btn ${tab === "workspace" ? "active" : ""}`}
              onClick={() => {
                setTab("workspace");
                setLocalError(null);
              }}
            >
              <FolderTree size={12} /> Workspace Folders
            </button>
          </div>
          <button className="icon-btn" onClick={close} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {localError && <div className="inline-error">{localError}</div>}
          {activeGroup && (tab === "open" || tab === "create") && (
            <div className="modal-ws-banner">
              <span>
                Target workspace: <strong>{activeGroup.name}</strong> — this project will be added
                directly to it.
              </span>
            </div>
          )}

          {tab === "open" && (
            <>
              <div className="field-group">
                <label>Existing Project or Docs Repository</label>
                <div className="input-with-btn">
                  <input
                    className="text-input"
                    placeholder="D:\development\my-project"
                    value={openPath}
                    onChange={(e) => setOpenPath(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleOpenSubmit();
                    }}
                  />
                  <button
                    className="ghost-btn"
                    onClick={() =>
                      void browseFor(
                        openPath,
                        "Select an existing project or docs repository for sCosmos",
                        (picked) => setOpenPath(picked)
                      )
                    }
                  >
                    <FolderOpen size={13} /> Browse…
                  </button>
                </div>
                <span className="muted-sm">
                  Works with any Git repo, Astro Starlight site, Markdown <code>docs/</code> folder, or
                  source directory.
                </span>
              </div>

              <div className="modal-footer-row">
                <button className="ghost-btn" onClick={close}>
                  Cancel
                </button>
                <button
                  className="primary-sm"
                  disabled={!openPath.trim() || loading}
                  onClick={() => void handleOpenSubmit()}
                >
                  {loading ? (
                    <RefreshCw size={13} className="spin" />
                  ) : (
                    <FolderPlus size={13} />
                  )}{" "}
                  {loading
                    ? "Opening…"
                    : activeGroup
                    ? `Add to "${activeGroup.name}"`
                    : "Add & Open"}
                </button>
              </div>
            </>
          )}

          {tab === "create" && (
            <>
              <div className="field-group">
                <label>
                  {template === "init-existing" ? "Existing Repository Folder" : "Parent Folder"}
                </label>
                <div className="input-with-btn">
                  <input
                    className="text-input"
                    value={parentDir}
                    onChange={(e) => setParentDir(e.target.value)}
                    placeholder="D:\development"
                  />
                  <button
                    className="ghost-btn"
                    onClick={() =>
                      void browseFor(
                        parentDir,
                        template === "init-existing"
                          ? "Select existing repository to initialize with sCosmos docs"
                          : "Select parent folder for the new sCosmos project",
                        (picked) => setParentDir(picked)
                      )
                    }
                  >
                    <FolderOpen size={13} /> Browse…
                  </button>
                </div>
              </div>

              {template !== "init-existing" && (
                <div className="field-group">
                  <label>Project Folder Name</label>
                  <input
                    className="text-input"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="my-system-docs"
                  />
                </div>
              )}

              <div className="field-group">
                <label>Starter Template</label>
                <div className="template-grid">
                  {TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      className={`template-card ${template === tpl.id ? "active" : ""}`}
                      onClick={() => setTemplate(tpl.id)}
                    >
                      <div className="template-card-head">
                        <FileCode2 size={14} />
                        <strong>{tpl.title}</strong>
                        <span className="template-badge">{tpl.badge}</span>
                      </div>
                      <span className="muted-sm">{tpl.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={initGit}
                  onChange={(e) => setInitGit(e.target.checked)}
                />
                <span>Initialize Git repository (<code>git init -b main</code>) if missing</span>
              </label>

              <div className="modal-footer-row">
                <button className="ghost-btn" onClick={close}>
                  Cancel
                </button>
                <button
                  className="primary-sm"
                  disabled={loading}
                  onClick={() => void handleCreateSubmit()}
                >
                  {loading ? (
                    <RefreshCw size={13} className="spin" />
                  ) : (
                    <Sparkles size={13} />
                  )}{" "}
                  {loading
                    ? template === "init-existing"
                      ? "Initializing…"
                      : "Creating…"
                    : template === "init-existing"
                    ? "Initialize & Open"
                    : "Create & Open"}
                </button>
              </div>
            </>
          )}

          {tab === "workspace" && (
            <>
              <div className="field-group">
                <label>Add Workspace Scan Folder</label>
                <p className="muted-sm" style={{ margin: 0 }}>
                  sCosmos automatically discovers every Git repo, Astro site, and <code>docs/</code>{" "}
                  project directly inside these folders.
                </p>
                <div className="input-with-btn">
                  <input
                    className="text-input"
                    placeholder="D:\development"
                    value={workspaceInput}
                    onChange={(e) => setWorkspaceInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleAddWorkspace();
                    }}
                  />
                  <button
                    className="ghost-btn"
                    onClick={() =>
                      void browseFor(
                        workspaceInput || defaultParent,
                        "Select workspace folder to scan for projects",
                        (picked) => void handleAddWorkspace(picked)
                      )
                    }
                  >
                    <FolderOpen size={13} /> Browse &amp; Add…
                  </button>
                  <button
                    className="primary-sm"
                    disabled={!workspaceInput.trim()}
                    onClick={() => void handleAddWorkspace()}
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="workspace-roots-list">
                {settings.workspaceRoots.length === 0 ? (
                  <div className="empty-hint">
                    No workspace folders configured yet (defaulting to <code>D:\development</code>).
                  </div>
                ) : (
                  settings.workspaceRoots.map((root) => (
                    <div key={root} className="root-row">
                      <FolderTree size={13} />
                      <span className="root-path">{root}</span>
                      <button
                        className="icon-btn"
                        title="Remove workspace folder"
                        onClick={() => void removeWorkspaceRoot(root)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="modal-footer-row">
                <button className="primary-sm" onClick={close}>
                  Done
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
