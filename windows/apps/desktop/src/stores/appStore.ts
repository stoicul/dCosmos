import { create } from "zustand";
import { dcosmosBridge, DEFAULT_SETTINGS } from "../bridge/dcosmosBridge";
import type {
  AgentStreamOverlay,
  AmbientEffect,
  AppSettings,
  ArchitecturePushStatus,
  BlueprintGraph,
  DebugLogEntry,
  DiagramLens,
  DocTargetSummary,
  DocsStorageMode,
  DoctorReport,
  LocalAiCli,
  ManagedBlockPatch,
  ProjectAppearanceOverride,
  ProjectDocsStorageOverride,
  UpdateStatus,
  WorkspaceEntry,
  WorkspaceGroup,
} from "../bridge/types";
import { getAmbientModeSpec, normalizeProjectKey } from "../features/settings/themes";
import { rerouteEdgesForNode } from "../features/canvas/graphGraphics";

export type AddProjectTab = "open" | "create" | "workspace";
export type ProjectTemplate = "markdown-docs" | "astro-starlight" | "init-existing";
export type SettingsTab = "appearance" | "projects" | "docs";
export type WorkspaceViewMode = "code" | "split" | "docs";
export type WorkspaceSurface = "project" | "system" | "docs" | "cloud";

/** Views that show one project in their own way, in place of the diagram canvas. */
export const isProjectPage = (s: WorkspaceSurface) => s === "docs" || s === "cloud";

export type SystemDrillCrumb =
  | { kind: "system"; label: string }
  | {
      kind: "internals";
      label: string;
      repoPath: string;
      elementName: string;
      scopePath: string | null;
    }
  | {
      kind: "logic";
      label: string;
      repoPath: string;
      elementName: string;
      handlerId: string;
    };

export interface NavHistoryEntry {
  workspaceSurface: WorkspaceSurface;
  repoPath: string | null;
  lens: DiagramLens;
  /** The open document, in the Documentation view. */
  docPath?: string | null;
}

export interface CanvasPane {
  id: string;
  lens: DiagramLens;
  scope: string | null;
  graph: BlueprintGraph | null;
  selectedNodeId: string | null;
  loading: boolean;
}

let nextPaneSeq = 1;
let nextLogSeq = 1;

export function orbitLensForZoom(zoom: number): DiagramLens {
  if (zoom < 0.45) return "c4Context";
  if (zoom < 0.95) return "c4Container";
  if (zoom < 1.65) return "c4Component";
  return "c4Code";
}

export function normalizePathKey(p: string): string {
  return p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

function dedupePaths(paths: string[], prepend?: string, max = 20): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const all = prepend ? [prepend, ...paths] : paths;
  for (const raw of all) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = normalizePathKey(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= max) break;
  }
  return out;
}

export interface ActiveAiTask {
  id: string;
  action: string;
  provider: string;
  model?: string | null;
  status: "running" | "succeeded" | "failed";
  startedAtMs: number;
  finishedAtMs?: number | null;
  lastLine?: string | null;
  outputPath?: string | null;
  folderPath?: string | null;
  error?: string | null;
}

export interface ResolvedDocsStorage {
  mode: DocsStorageMode;
  docsRepoPath: string | null;
  isPinned: boolean;
  scope: "project" | "workspace" | "global";
  workspaceName: string | null;
  projectPath?: string | null;
  isDefaultDcosmos?: boolean;
  /** The diagram there describes the whole workspace, because all projects are in that repository. */
  coversWorkspace?: boolean;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function slugifyScopeLabel(label: string): string {
  const cleaned = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return cleaned || "default";
}

function repoBaseName(repoPath: string): string {
  const parts = repoPath.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || "repo";
}

export function computeDcosmosScopedDocsPath(
  dcosmosDocsRoot: string,
  scopePrefix: "global" | "workspace" | "repo",
  key: string,
  label: string
): string {
  const root = dcosmosDocsRoot.replace(/[\\/]+$/, "");
  const sep = root.includes("\\") ? "\\" : "/";
  const folder = `${scopePrefix}-${slugifyScopeLabel(label)}-${fnv1aHex(key)}`;
  return `${root}${sep}${folder}`;
}

/** The checkout that holds every project of a workspace, when they are folders of one repository. */
function sharedRepoRoot(group: WorkspaceGroup, workspaces: WorkspaceEntry[]): string | null {
  const keys = new Set(group.projectPaths.map(normalizePathKey));
  const roots = workspaces.filter((w) => keys.has(normalizePathKey(w.path))).map((w) => w.repoRoot);
  const first = roots[0];
  if (!first || roots.length < 2) return null;
  return roots.every((r) => r && normalizePathKey(r) === normalizePathKey(first)) ? first : null;
}

export function resolveDocsRepoConfig(
  settings: AppSettings,
  workspaces: WorkspaceEntry[],
  activeRepo: string | null,
  dcosmosDocsRoot = "dCosmos/docs"
): ResolvedDocsStorage {
  const activeGroup = (settings.workspaceGroups ?? []).find(
    (g) => g.id === settings.activeWorkspaceId
  );

  // 1. Per-repo override takes highest precedence when an activeRepo is selected
  if (activeRepo) {
    const repoKey = normalizePathKey(activeRepo);
    const repoOverride = (settings.projectDocsStorage ?? {})[repoKey];
    if (repoOverride) {
      const mode: DocsStorageMode = repoOverride.docsStorageMode ?? "dcosmos";
      if (mode === "dcosmos") {
        return {
          mode: "dcosmos",
          docsRepoPath: computeDcosmosScopedDocsPath(
            dcosmosDocsRoot,
            "repo",
            repoKey,
            repoBaseName(activeRepo)
          ),
          isPinned: true,
          scope: "project",
          workspaceName: activeGroup?.name ?? null,
          projectPath: activeRepo,
          isDefaultDcosmos: true,
        };
      }
      if (mode === "existingRepo") {
        const pinned = repoOverride.docsRepoPath?.trim() || null;
        return {
          mode: "existingRepo",
          docsRepoPath: pinned ?? activeRepo,
          isPinned: Boolean(pinned),
          scope: "project",
          workspaceName: activeGroup?.name ?? null,
          projectPath: activeRepo,
          isDefaultDcosmos: false,
        };
      }
      const sepPath = repoOverride.docsRepoPath?.trim() || settings.docsRepoPath?.trim() || null;
      return {
        mode: "separateRepo",
        docsRepoPath: sepPath,
        isPinned: Boolean(sepPath),
        scope: "project",
        workspaceName: activeGroup?.name ?? null,
        projectPath: activeRepo,
        isDefaultDcosmos: false,
      };
    }
  }

  // 2. Active workspace group override
  if (activeGroup) {
    const mode: DocsStorageMode =
      activeGroup.docsStorageMode ?? settings.docsStorageMode ?? "dcosmos";
    if (mode === "dcosmos") {
      return {
        mode: "dcosmos",
        docsRepoPath: computeDcosmosScopedDocsPath(
          dcosmosDocsRoot,
          "workspace",
          activeGroup.id,
          activeGroup.name
        ),
        isPinned: false,
        scope: "workspace",
        workspaceName: activeGroup.name,
        projectPath: null,
        isDefaultDcosmos: true,
      };
    }
    const pinnedPath =
      activeGroup.docsRepoPath?.trim() ||
      (mode === "separateRepo" ? settings.docsRepoPath?.trim() : null) ||
      null;
    if (pinnedPath) {
      return {
        mode,
        docsRepoPath: pinnedPath,
        isPinned: true,
        scope: "workspace",
        workspaceName: activeGroup.name,
        projectPath: null,
        isDefaultDcosmos: false,
      };
    }
    const sharedRoot = sharedRepoRoot(activeGroup, workspaces);
    if (sharedRoot) {
      return {
        mode,
        docsRepoPath: sharedRoot,
        isPinned: false,
        scope: "workspace",
        workspaceName: activeGroup.name,
        projectPath: null,
        isDefaultDcosmos: false,
        coversWorkspace: true,
      };
    }
    const activeRepoInGroup =
      activeRepo &&
      activeGroup.projectPaths.some(
        (p) => normalizePathKey(p) === normalizePathKey(activeRepo)
      )
        ? activeRepo
        : null;
    return {
      mode,
      docsRepoPath: activeRepoInGroup ?? activeGroup.projectPaths[0] ?? workspaces[0]?.path ?? null,
      isPinned: false,
      scope: "workspace",
      workspaceName: activeGroup.name,
      projectPath: null,
      isDefaultDcosmos: false,
    };
  }

  // 3. Global default (defaults to sCosmos App Storage)
  const mode: DocsStorageMode = settings.docsStorageMode ?? "dcosmos";
  if (mode === "dcosmos") {
    const key = activeRepo ? normalizePathKey(activeRepo) : "global";
    const label = activeRepo ? repoBaseName(activeRepo) : "global";
    const prefix = activeRepo ? "repo" : "global";
    return {
      mode: "dcosmos",
      docsRepoPath: computeDcosmosScopedDocsPath(dcosmosDocsRoot, prefix, key, label),
      isPinned: false,
      scope: "global",
      workspaceName: null,
      projectPath: activeRepo,
      isDefaultDcosmos: true,
    };
  }
  const pinnedPath = settings.docsRepoPath?.trim() || null;
  return {
    mode,
    docsRepoPath: pinnedPath ?? activeRepo ?? workspaces[0]?.path ?? null,
    isPinned: Boolean(pinnedPath),
    scope: "global",
    workspaceName: null,
    projectPath: activeRepo,
    isDefaultDcosmos: false,
  };
}

export function getActiveWorkspaceProjects(
  workspaces: WorkspaceEntry[],
  settings: AppSettings
): WorkspaceEntry[] {
  const hidden = new Set((settings.hiddenRepos ?? []).map(normalizePathKey));
  const visible = workspaces.filter((ws) => !hidden.has(normalizePathKey(ws.path)));
  const activeId = settings.activeWorkspaceId;
  if (!activeId) return visible;
  const group = (settings.workspaceGroups ?? []).find((g) => g.id === activeId);
  if (!group) return visible;
  const allowed = new Set(group.projectPaths.map(normalizePathKey));
  return visible.filter((ws) => allowed.has(normalizePathKey(ws.path)));
}

interface AppState {
  settings: AppSettings;
  dcosmosDocsRoot: string;
  workspaces: WorkspaceEntry[];
  openTabs: string[];
  activeRepo: string | null;
  lens: DiagramLens;
  scope: string | null;
  baseRef: string;
  graph: BlueprintGraph | null;
  docs: DocTargetSummary[];
  agents: AgentStreamOverlay[];
  doctor: DoctorReport | null;
  mermaidPreview: string;
  selectedNodeId: string | null;
  selectedDocPath: string | null;
  docPatches: ManagedBlockPatch[];
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  zenZoom: boolean;
  fullscreenPaneId: string | null;
  workspaceSurface: WorkspaceSurface;
  systemDrillStack: SystemDrillCrumb[];
  viewMode: WorkspaceViewMode;
  extraPanes: CanvasPane[];
  splitRatio: number;
  showPorts: boolean;
  blastMode: boolean;
  followLiveChanges: boolean;
  previewMode: "live-diff" | "head";
  navHistory: NavHistoryEntry[];
  /** The document last read in each project, by normalized project path. */
  documentationPaths: Record<string, string>;
  commandPaletteOpen: boolean;
  settingsOpen: boolean;
  settingsInitialTab: SettingsTab;
  settingsFocusProject: string | null;
  doctorOpen: boolean;
  ciHooksOpen: boolean;
  addProjectOpen: boolean;
  addProjectInitialTab: AddProjectTab;
  activityPulse: number;
  loading: boolean;
  error: string | null;
  toast: string | null;
  activeAiTask: ActiveAiTask | null;
  debugConsoleOpen: boolean;
  debugLogs: DebugLogEntry[];
  appVersion: string;
  updateStatus: UpdateStatus;
  localAiClis: LocalAiCli[] | null;

  bootstrap: () => Promise<void>;
  loadLocalAiClisOnce: () => Promise<LocalAiCli[]>;
  /** Pushed commits the system architecture does not describe yet. */
  architecturePush: ArchitecturePushStatus | null;
  architectureUpdating: boolean;
  /** Goes up when `docs/architecture.md` was rewritten, so open views read it again. */
  architectureRevision: number;
  checkArchitecturePush: () => Promise<void>;
  updateArchitecture: (options?: { includeLocal?: boolean; automatic?: boolean }) => Promise<void>;
  hydrateAppVersion: () => Promise<void>;
  setUpdateStatus: (status: UpdateStatus) => void;
  checkForUpdates: (manual?: boolean) => Promise<void>;
  installAvailableUpdate: () => Promise<void>;
  rescanWorkspaces: () => Promise<void>;
  openRepo: (
    repoPath: string,
    lens?: DiagramLens,
    baseRef?: string,
    options?: { preserveSurface?: boolean }
  ) => Promise<void>;
  addExistingProject: (repoPath: string) => Promise<void>;
  removePinnedProject: (repoPath: string) => Promise<void>;
  restoreHiddenProjects: () => Promise<void>;
  addWorkspaceRoot: (folderPath: string) => Promise<void>;
  removeWorkspaceRoot: (folderPath: string) => Promise<void>;
  createWorkspaceGroup: (name: string, projectPaths?: string[]) => Promise<string>;
  openMonorepoAsWorkspace: (parentName: string, subprojectPaths: string[]) => Promise<string>;
  deleteWorkspaceGroup: (id: string) => Promise<void>;
  setActiveWorkspaceId: (id: string | null) => Promise<void>;
  toggleProjectInWorkspace: (workspaceId: string, repoPath: string) => Promise<void>;
  removeProjectFromWorkspace: (workspaceId: string, repoPath: string) => Promise<void>;
  moveProjectToWorkspace: (
    fromWorkspaceId: string | null,
    toWorkspaceId: string,
    repoPath: string
  ) => Promise<void>;
  createNewProject: (
    parentDir: string,
    name: string,
    template: ProjectTemplate,
    initGit: boolean
  ) => Promise<string | null>;
  closeTab: (repoPath: string) => void;
  setLens: (lens: DiagramLens) => Promise<void>;
  /** Shows the documentation of the open project, or of the first project when none is open. */
  openDocumentation: (docPath?: string) => Promise<void>;
  /** Shows the cloud services and deployments of the open project, or of the first project when none is open. */
  openCloud: () => Promise<void>;
  setBaseRef: (baseRef: string) => Promise<void>;
  selectNode: (nodeId: string | null) => void;
  selectDoc: (relPath: string | null) => Promise<void>;
  syncDoc: (relPath: string) => Promise<void>;
  pinNodePosition: (nodeId: string, x: number, y: number) => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  setDocsStorageConfig: (partial: {
    docsStorageMode?: DocsStorageMode;
    docsRepoPath?: string | null;
  }) => Promise<void>;
  setProjectDocsStorage: (
    projectPath: string,
    override: ProjectDocsStorageOverride | null
  ) => Promise<void>;
  createSeparateDocsRepo: (
    parentDir: string,
    name: string,
    template: "markdown-docs" | "astro-starlight"
  ) => Promise<string | null>;
  applyAmbientMode: (mode: AmbientEffect) => Promise<void>;
  setProjectAppearance: (
    projectPath: string,
    patch: ProjectAppearanceOverride | null
  ) => Promise<void>;
  toggleSidebar: () => void;
  toggleInspector: () => void;
  toggleZenZoom: () => void;
  setFullscreenPaneId: (paneId: string | null) => void;
  setWorkspaceSurface: (surface: WorkspaceSurface) => void;
  setSystemDrillStack: (stack: SystemDrillCrumb[]) => void;
  resetSystemToTop: () => void;
  goBack: () => Promise<void>;
  setViewMode: (mode: WorkspaceViewMode) => void;
  setSplitRatio: (ratio: number) => void;
  toggleShowPorts: () => Promise<void>;
  toggleBlastMode: () => void;
  toggleFollowLiveChanges: () => void;
  setPreviewMode: (mode: "live-diff" | "head") => void;
  addSplitPane: (lens?: DiagramLens, scope?: string | null) => Promise<void>;
  closeSplitPane: (paneId: string) => void;
  setSplitPaneLens: (paneId: string, lens: DiagramLens) => Promise<void>;
  selectSplitPaneNode: (paneId: string, nodeId: string | null) => void;
  pinSplitPaneNode: (paneId: string, nodeId: string, x: number, y: number) => Promise<void>;
  refreshSplitPanes: () => Promise<void>;
  popOutCanvas: (lens?: DiagramLens, scope?: string | null) => Promise<void>;
  setCommandPaletteOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean, tab?: SettingsTab, focusProject?: string | null) => void;
  setDoctorOpen: (open: boolean) => void;
  setCiHooksOpen: (open: boolean) => void;
  openAddProjectModal: (tab?: AddProjectTab) => void;
  closeAddProjectModal: () => void;
  showToast: (msg: string) => void;
  beginAiTask: (params: {
    action: string;
    provider: string;
    model?: string | null;
    folderPath?: string | null;
  }) => void;
  updateAiTaskLog: (line: string) => void;
  finishAiTask: (outputPath?: string | null, folderPath?: string | null) => void;
  failAiTask: (error: string) => void;
  dismissAiTask: () => void;
  setDebugConsoleOpen: (open: boolean) => void;
  toggleDebugConsole: () => void;
  appendDebugLog: (
    source: DebugLogEntry["source"],
    level: DebugLogEntry["level"],
    message: string,
    timestampMs?: number
  ) => void;
  clearDebugLogs: () => void;
  refreshActiveRepo: () => Promise<void>;
}

/** Pushes this session already ran the AI for. */
const handledPushes = new Set<string>();

function architectureScope(s: AppState): { paths: string[]; docsRepo: string | null } {
  const projects = getActiveWorkspaceProjects(s.workspaces, s.settings);
  return {
    paths: projects.map((w) => w.path),
    docsRepo: resolveDocsRepoConfig(s.settings, projects, s.activeRepo, s.dcosmosDocsRoot).docsRepoPath,
  };
}

function historyEntry(s: AppState): NavHistoryEntry {
  return {
    workspaceSurface: s.workspaceSurface,
    repoPath: s.activeRepo,
    lens: s.lens,
    docPath:
      s.workspaceSurface === "docs" && s.activeRepo
        ? s.documentationPaths[normalizePathKey(s.activeRepo)] ?? null
        : null,
  };
}

/** The open project. Opens the first one when there is none. */
async function ensureProject(get: () => AppState, hint: string): Promise<string | null> {
  if (!get().activeRepo) {
    const { workspaces, settings } = get();
    const first = getActiveWorkspaceProjects(workspaces, settings)[0] ?? workspaces[0];
    if (!first) {
      get().showToast(hint);
      return null;
    }
    await get().openRepo(first.path, undefined, undefined, { preserveSurface: true });
  }
  return get().activeRepo;
}

/** "api, web and 2 more" */
export function pushedProjectNames(status: ArchitecturePushStatus | null): string {
  const names = (status?.projects ?? []).filter((p) => p.newCommits > 0).map((p) => p.name);
  return names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", ");
}

export const useAppStore = create<AppState>((set, get) => ({
  architecturePush: null,
  architectureUpdating: false,
  architectureRevision: 0,
  settings: DEFAULT_SETTINGS,
  dcosmosDocsRoot: "dCosmos/docs",
  workspaces: [],
  openTabs: [],
  activeRepo: null,
  lens: "c4Container",
  scope: null,
  baseRef: "HEAD",
  graph: null,
  docs: [],
  agents: [],
  doctor: null,
  mermaidPreview: "",
  selectedNodeId: null,
  selectedDocPath: null,
  docPatches: [],
  sidebarOpen: true,
  inspectorOpen: false,
  zenZoom: false,
  fullscreenPaneId: null,
  workspaceSurface: "system",
  systemDrillStack: [{ kind: "system", label: "System" }],
  viewMode: "code",
  extraPanes: [],
  splitRatio: 0.5,
  showPorts: false,
  blastMode: false,
  followLiveChanges: false,
  previewMode: "live-diff",
  navHistory: [],
  documentationPaths: {},
  commandPaletteOpen: false,
  settingsOpen: false,
  settingsInitialTab: "appearance",
  settingsFocusProject: null,
  doctorOpen: false,
  ciHooksOpen: false,
  addProjectOpen: false,
  addProjectInitialTab: "open",
  activityPulse: 0,
  loading: false,
  error: null,
  toast: null,
  activeAiTask: null,
  debugConsoleOpen: false,
  debugLogs: [],
  appVersion: "0.4.0",
  updateStatus: { state: "idle" },
  localAiClis: null,

  loadLocalAiClisOnce: async () => {
    const cached = get().localAiClis;
    if (cached) return cached;
    const list = await dcosmosBridge.detectLocalAiClis();
    set({ localAiClis: list });
    return list;
  },

  checkArchitecturePush: async () => {
    const { paths, docsRepo } = architectureScope(get());
    if (paths.length === 0 || !docsRepo) {
      set({ architecturePush: null });
      return;
    }
    const status = await dcosmosBridge.getArchitecturePushStatus(paths, docsRepo).catch(() => null);
    // The user may have switched to another workspace in the meantime.
    const now = architectureScope(get());
    if (!status || now.docsRepo !== docsRepo || now.paths.join("|") !== paths.join("|")) return;
    set({ architecturePush: status });
    if (
      status.key &&
      get().settings.autoUpdateArchitecture &&
      !handledPushes.has(status.key) &&
      get().activeAiTask?.status !== "running"
    ) {
      await get().updateArchitecture({ automatic: true });
    }
  },

  updateArchitecture: async ({ includeLocal = false, automatic = false } = {}) => {
    if (get().architectureUpdating) return;
    if (get().activeAiTask?.status === "running") {
      get().showToast("Another AI task is running. Try again when it is done.");
      return;
    }
    const { paths, docsRepo } = architectureScope(get());
    if (paths.length === 0 || !docsRepo) return;
    set({ architectureUpdating: true });
    try {
      const status = get().architecturePush;
      const { aiProvider, aiModel } = get().settings;
      const clis = (await get().loadLocalAiClisOnce()).filter((c) => c.available);
      const cli = clis.find((c) => c.id === aiProvider) ?? clis[0];
      // One automatic try per push: a failed one waits for the user instead of running again and again.
      if (status?.key) handledPushes.add(status.key);
      if (!cli) {
        get().showToast("No AI tool found (codex, claude, gemini or agy), so the architecture was not updated");
        return;
      }
      const names = pushedProjectNames(status);
      get().beginAiTask({
        action: automatic ? `New push in ${names}: updating the system architecture` : "Updating the system architecture",
        provider: cli.id,
        model: aiModel,
        folderPath: docsRepo,
      });
      const changed = await dcosmosBridge.updateArchitectureWithCli(paths, docsRepo, cli.id, aiModel, includeLocal);
      get().finishAiTask(changed ? "docs/architecture.md" : null, docsRepo);
      get().showToast(
        changed ? "System architecture updated" : "Checked the new commits: the system architecture is still correct"
      );
      set((s) => ({ architectureRevision: s.architectureRevision + 1 }));
    } catch (err) {
      const message = String(err);
      get().failAiTask(message);
      get().showToast(`The system architecture was not updated: ${message}`);
    } finally {
      set({ architectureUpdating: false });
    }
    await get().checkArchitecturePush();
  },

  hydrateAppVersion: async () => {
    try {
      const version = await dcosmosBridge.updaterAppVersion();
      if (version) set({ appVersion: version });
    } catch {
      // keep default version
    }
  },
  setUpdateStatus: (updateStatus) => set({ updateStatus }),
  checkForUpdates: async (manual = false) => {
    const current = get().updateStatus;
    if (current.state === "downloading" || current.state === "installing") return;
    const priorRelease =
      current.state === "available" || current.state === "failed"
        ? current.release
        : null;
    if (manual) {
      set({ updateStatus: { state: "checking" } });
    }
    try {
      const release = await dcosmosBridge.updaterCheck(manual);
      if (release) {
        const isNewDiscovery = priorRelease?.version !== release.version;
        set({ updateStatus: { state: "available", release } });
        if (manual || isNewDiscovery) {
          get().showToast(`Update v${release.version} available — click to install & restart`);
        }
      } else {
        set({ updateStatus: { state: "upToDate", checkedAt: Date.now() } });
        if (manual) {
          get().showToast(`sCosmos is up to date (v${get().appVersion})`);
        }
      }
    } catch (err) {
      const message = String(err);
      if (manual || priorRelease === null) {
        set({
          updateStatus: { state: "failed", message, release: priorRelease },
        });
        if (manual) {
          get().showToast(`Update check failed: ${message}`);
        }
      }
    }
  },
  installAvailableUpdate: async () => {
    const current = get().updateStatus;
    const release =
      current.state === "available" || current.state === "failed"
        ? current.release
        : null;
    if (!release) return;
    set({ updateStatus: { state: "downloading", release } });
    try {
      await dcosmosBridge.updaterInstallAndRestart(release);
      set({ updateStatus: { state: "installing", release } });
    } catch (err) {
      const message = String(err);
      set({
        updateStatus: { state: "failed", message, release },
      });
      get().showToast(`Auto-update failed: ${message}`);
    }
  },

  bootstrap: async () => {
    const [raw, dcosmosDocsRoot] = await Promise.all([
      dcosmosBridge.loadSettings(),
      dcosmosBridge.getDcosmosDocsRoot().catch(() => "dCosmos/docs"),
    ]);
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...raw,
      projectAppearances: raw.projectAppearances ?? {},
      projectDocsStorage: raw.projectDocsStorage ?? {},
      workspaceGroups: raw.workspaceGroups ?? [],
      activeWorkspaceId: raw.activeWorkspaceId ?? null,
      hiddenRepos: raw.hiddenRepos ?? [],
    };
    set({ settings, dcosmosDocsRoot });
    if (settings.backdropEffect) {
      await dcosmosBridge.applyBackdropEffect(settings.backdropEffect);
    }
    const firstRecent = settings.recentRepos[0];
    if (firstRecent && !get().activeRepo) {
      // Open the last project in parallel with workspace scanning while starting on System level.
      await Promise.all([
        get().openRepo(firstRecent, undefined, undefined, { preserveSurface: true }),
        get().rescanWorkspaces(),
      ]);
    } else {
      await get().rescanWorkspaces();
      const first = get().workspaces[0]?.path;
      if (first && !get().activeRepo) {
        await get().openRepo(first, undefined, undefined, { preserveSurface: true });
      }
    }
  },

  rescanWorkspaces: async () => {
    const { settings } = get();
    const roots = settings.workspaceRoots.length > 0 ? settings.workspaceRoots : ["D:\\development"];
    const groupPaths = (settings.workspaceGroups ?? []).flatMap((g) => g.projectPaths);
    const pinned = dedupePaths([...settings.recentRepos, ...groupPaths], undefined, 200);
    const workspaces = await dcosmosBridge.scanWorkspaces(roots, pinned);
    set({ workspaces });
  },

  openRepo: async (repoPath, lens, baseRef, options) => {
    const trimmed = repoPath.trim();
    if (!trimmed) return;
    const useLens = lens ?? get().lens;
    const useBase = baseRef ?? get().baseRef;
    const nextSurface: WorkspaceSurface = options?.preserveSurface
      ? get().workspaceSurface
      : isProjectPage(get().workspaceSurface) && !lens
        ? get().workspaceSurface // Choosing another project shows the same page of that project.
        : "project";
    set({ loading: true, error: null });
    try {
      const payload = await dcosmosBridge.openWorkspace(
        trimmed,
        useLens,
        get().scope,
        useBase,
        get().showPorts
      );
      const currentTabs = get().openTabs;
      const tabKey = normalizePathKey(payload.repoRoot);
      const tabs = currentTabs.some((t) => normalizePathKey(t) === tabKey)
        ? currentTabs
        : [...currentTabs, payload.repoRoot];

      const prevSettings = get().settings;
      const prevRecent = prevSettings.recentRepos;
      const nextRecent = options?.preserveSurface
        ? prevRecent
        : dedupePaths(prevRecent, payload.repoRoot, 20);
      const recentChanged =
        nextRecent.length !== prevRecent.length ||
        nextRecent.some((p, i) => p !== prevRecent[i]);

      // Keep activeWorkspaceId synchronized with the repo tab the user explicitly clicked.
      let nextActiveWorkspaceId = prevSettings.activeWorkspaceId;
      if (!options?.preserveSurface && (prevSettings.workspaceGroups?.length ?? 0) > 0) {
        const activeGrp = prevSettings.workspaceGroups?.find(
          (g) => g.id === prevSettings.activeWorkspaceId
        );
        const alreadyInActiveGrp = activeGrp?.projectPaths.some(
          (p) => normalizePathKey(p) === tabKey
        );
        if (!alreadyInActiveGrp) {
          const owningGrp = prevSettings.workspaceGroups?.find((g) =>
            g.projectPaths.some((p) => normalizePathKey(p) === tabKey)
          );
          if (owningGrp) {
            nextActiveWorkspaceId = owningGrp.id;
          }
        }
      }
      const workspaceChanged = nextActiveWorkspaceId !== prevSettings.activeWorkspaceId;
      const settingsChanged = recentChanged || workspaceChanged;
      const nextSettings: AppSettings = settingsChanged
        ? {
            ...prevSettings,
            recentRepos: nextRecent,
            activeWorkspaceId: nextActiveWorkspaceId,
          }
        : prevSettings;

      const prevState = get();
      const prevChanged =
        prevState.workspaceSurface !== nextSurface ||
        prevState.activeRepo !== payload.repoRoot ||
        prevState.lens !== useLens;
      const nextHistory =
        prevChanged && (prevState.activeRepo || prevState.workspaceSurface === "system")
          ? [
              ...prevState.navHistory.slice(-24),
              historyEntry(prevState),
            ]
          : prevState.navHistory;

      const repoChanged =
        !prevState.activeRepo ||
        normalizePathKey(prevState.activeRepo) !== normalizePathKey(payload.repoRoot);

      set({
        activeRepo: payload.repoRoot,
        workspaceSurface: nextSurface,
        ...(!options?.preserveSurface && repoChanged
          ? { systemDrillStack: [{ kind: "system", label: "System" }] }
          : {}),
        openTabs: tabs,
        lens: useLens,
        baseRef: useBase,
        graph: payload.graph,
        docs: payload.docs,
        agents: payload.agents,
        doctor: payload.doctor,
        mermaidPreview: payload.mermaidPreview,
        selectedDocPath: payload.docs[0]?.relPath ?? null,
        settings: nextSettings,
        navHistory: nextHistory,
        loading: false,
      });

      if (settingsChanged) {
        await dcosmosBridge.saveSettings(nextSettings);
      }
    } catch (err) {
      const message = String(err);
      set({ loading: false, error: message });
      get().showToast(`Failed to open project: ${message}`);
    }
  },

  addExistingProject: async (repoPath) => {
    const trimmed = repoPath.trim();
    if (!trimmed) return;
    const key = normalizePathKey(trimmed);
    const curSettings = get().settings;
    const nextHidden = (curSettings.hiddenRepos ?? []).filter(
      (p) => normalizePathKey(p) !== key
    );
    const activeId = curSettings.activeWorkspaceId;
    let nextGroups = curSettings.workspaceGroups ?? [];
    let addedGroupName: string | null = null;
    if (activeId) {
      nextGroups = nextGroups.map((g) => {
        if (g.id !== activeId) return g;
        addedGroupName = g.name;
        const exists = g.projectPaths.some((p) => normalizePathKey(p) === key);
        return exists ? g : { ...g, projectPaths: [...g.projectPaths, trimmed] };
      });
    }
    if (
      nextHidden.length !== (curSettings.hiddenRepos ?? []).length ||
      addedGroupName !== null
    ) {
      await get().updateSettings({ hiddenRepos: nextHidden, workspaceGroups: nextGroups });
    }
    await get().openRepo(trimmed);
    if (!get().error) {
      await get().rescanWorkspaces();
      set({ addProjectOpen: false });
      const name = trimmed.split(/[\\/]/).filter(Boolean).pop() || trimmed;
      get().showToast(
        addedGroupName ? `Added ${name} to "${addedGroupName}"` : `Added project: ${name}`
      );
    }
  },

  removePinnedProject: async (repoPath) => {
    const key = normalizePathKey(repoPath);
    const nextRecent = get().settings.recentRepos.filter((p) => normalizePathKey(p) !== key);
    const nextHidden = dedupePaths(get().settings.hiddenRepos ?? [], repoPath, 200);
    await get().updateSettings({ recentRepos: nextRecent, hiddenRepos: nextHidden });
    const name = repoPath.split(/[\\/]/).filter(Boolean).pop() || repoPath;
    get().showToast(`Removed ${name} from sCosmos (files untouched)`);
  },

  restoreHiddenProjects: async () => {
    await get().updateSettings({ hiddenRepos: [] });
    get().showToast("Restored removed projects");
  },

  addWorkspaceRoot: async (folderPath) => {
    const trimmed = folderPath.trim();
    if (!trimmed) return;
    const nextRoots = dedupePaths(get().settings.workspaceRoots, trimmed, 20);
    await get().updateSettings({ workspaceRoots: nextRoots });
    await get().rescanWorkspaces();
    get().showToast(`Added workspace folder: ${trimmed}`);
  },

  removeWorkspaceRoot: async (folderPath) => {
    const key = normalizePathKey(folderPath);
    const nextRoots = get().settings.workspaceRoots.filter((p) => normalizePathKey(p) !== key);
    await get().updateSettings({ workspaceRoots: nextRoots });
    await get().rescanWorkspaces();
  },

  createWorkspaceGroup: async (name, projectPaths = []) => {
    const clean = name.trim();
    const id = `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const group: WorkspaceGroup = {
      id,
      name: clean || "New Workspace",
      projectPaths: dedupePaths(projectPaths, undefined, 100),
    };
    const nextGroups = [...(get().settings.workspaceGroups ?? []), group];
    await get().updateSettings({ workspaceGroups: nextGroups, activeWorkspaceId: id });
    get().showToast(`Created workspace: ${group.name}`);
    return id;
  },

  openMonorepoAsWorkspace: async (parentName, subprojectPaths) => {
    const clean = parentName.trim() || "Monorepo";
    const uniquePaths = dedupePaths(subprojectPaths, undefined, 100);
    const curSettings = get().settings;
    const subKeys = new Set(uniquePaths.map(normalizePathKey));
    const nextHidden = (curSettings.hiddenRepos ?? []).filter(
      (p) => !subKeys.has(normalizePathKey(p))
    );
    const existing = (curSettings.workspaceGroups ?? []).find(
      (g) => g.name.toLowerCase() === clean.toLowerCase()
    );
    let targetId: string;
    let nextGroups: WorkspaceGroup[];
    if (existing) {
      targetId = existing.id;
      const merged = dedupePaths([...existing.projectPaths, ...uniquePaths], undefined, 100);
      nextGroups = (curSettings.workspaceGroups ?? []).map((g) =>
        g.id === existing.id ? { ...g, projectPaths: merged } : g
      );
    } else {
      targetId = `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      nextGroups = [
        ...(curSettings.workspaceGroups ?? []),
        { id: targetId, name: clean, projectPaths: uniquePaths },
      ];
    }
    await get().updateSettings({
      hiddenRepos: nextHidden,
      workspaceGroups: nextGroups,
      activeWorkspaceId: targetId,
    });
    await get().rescanWorkspaces();
    get().showToast(
      `Opened "${clean}" workspace with ${uniquePaths.length} subproject${
        uniquePaths.length === 1 ? "" : "s"
      }`
    );
    return targetId;
  },

  deleteWorkspaceGroup: async (id) => {
    const nextGroups = (get().settings.workspaceGroups ?? []).filter((g) => g.id !== id);
    const nextActive =
      get().settings.activeWorkspaceId === id ? null : get().settings.activeWorkspaceId;
    await get().updateSettings({ workspaceGroups: nextGroups, activeWorkspaceId: nextActive });
    get().showToast("Deleted workspace");
  },

  setActiveWorkspaceId: async (id) => {
    const prevId = get().settings.activeWorkspaceId;
    await get().updateSettings({ activeWorkspaceId: id });
    if (prevId !== id) {
      set({ systemDrillStack: [{ kind: "system", label: "System" }] });
    }
    const nextSettings = get().settings;
    const scoped = getActiveWorkspaceProjects(get().workspaces, nextSettings);
    const activeRepo = get().activeRepo;
    const inScoped =
      activeRepo != null &&
      scoped.some((w) => normalizePathKey(w.path) === normalizePathKey(activeRepo));
    // Never auto-select the first project when switching workspaces; clear stale selection instead.
    if (prevId !== id && !inScoped) {
      set({
        activeRepo: null,
        selectedNodeId: null,
        selectedDocPath: null,
        graph: null,
        docs: [],
        agents: [],
        doctor: null,
        mermaidPreview: "",
      });
    }
  },

  toggleProjectInWorkspace: async (workspaceId, repoPath) => {
    const targetKey = normalizePathKey(repoPath);
    const nextGroups = (get().settings.workspaceGroups ?? []).map((g) => {
      if (g.id !== workspaceId) return g;
      const exists = g.projectPaths.some((p) => normalizePathKey(p) === targetKey);
      return {
        ...g,
        projectPaths: exists
          ? g.projectPaths.filter((p) => normalizePathKey(p) !== targetKey)
          : [...g.projectPaths, repoPath],
      };
    });
    await get().updateSettings({ workspaceGroups: nextGroups });
  },

  removeProjectFromWorkspace: async (workspaceId, repoPath) => {
    const targetKey = normalizePathKey(repoPath);
    const group = (get().settings.workspaceGroups ?? []).find((g) => g.id === workspaceId);
    const nextGroups = (get().settings.workspaceGroups ?? []).map((g) =>
      g.id === workspaceId
        ? { ...g, projectPaths: g.projectPaths.filter((p) => normalizePathKey(p) !== targetKey) }
        : g
    );
    await get().updateSettings({ workspaceGroups: nextGroups });
    const name = repoPath.split(/[\\/]/).filter(Boolean).pop() || repoPath;
    get().showToast(
      `Removed ${name} from "${group?.name ?? "workspace"}" (kept in All Projects)`
    );
  },

  moveProjectToWorkspace: async (fromWorkspaceId, toWorkspaceId, repoPath) => {
    const targetKey = normalizePathKey(repoPath);
    const targetGroup = (get().settings.workspaceGroups ?? []).find((g) => g.id === toWorkspaceId);
    const nextGroups = (get().settings.workspaceGroups ?? []).map((g) => {
      if (g.id === fromWorkspaceId && g.id !== toWorkspaceId) {
        return {
          ...g,
          projectPaths: g.projectPaths.filter((p) => normalizePathKey(p) !== targetKey),
        };
      }
      if (g.id === toWorkspaceId) {
        const exists = g.projectPaths.some((p) => normalizePathKey(p) === targetKey);
        return exists ? g : { ...g, projectPaths: [...g.projectPaths, repoPath] };
      }
      return g;
    });
    await get().updateSettings({ workspaceGroups: nextGroups });
    const name = repoPath.split(/[\\/]/).filter(Boolean).pop() || repoPath;
    get().showToast(`Moved ${name} → "${targetGroup?.name ?? "workspace"}"`);
  },

  createNewProject: async (parentDir, name, template, initGit) => {
    set({ loading: true, error: null });
    try {
      const createdPath = await dcosmosBridge.createProject(parentDir, name, template, initGit);
      const curSettings = get().settings;
      const activeId = curSettings.activeWorkspaceId;
      if (activeId) {
        const key = normalizePathKey(createdPath);
        const nextGroups = (curSettings.workspaceGroups ?? []).map((g) => {
          if (g.id !== activeId) return g;
          const exists = g.projectPaths.some((p) => normalizePathKey(p) === key);
          return exists ? g : { ...g, projectPaths: [...g.projectPaths, createdPath] };
        });
        await get().updateSettings({ workspaceGroups: nextGroups });
      }
      set({ loading: false, addProjectOpen: false });
      await get().openRepo(createdPath);
      await get().rescanWorkspaces();
      const label = createdPath.split(/[\\/]/).filter(Boolean).pop() || createdPath;
      get().showToast(`Ready: ${label}`);
      return createdPath;
    } catch (err) {
      const message = String(err);
      set({ loading: false, error: message });
      get().showToast(`Create failed: ${message}`);
      return null;
    }
  },

  closeTab: (repoPath) => {
    const prevActive = get().activeRepo;
    const nextTabs = get().openTabs.filter((t) => t !== repoPath);
    const active = prevActive === repoPath ? nextTabs[0] ?? null : prevActive;
    set({
      openTabs: nextTabs,
      activeRepo: active,
      ...(active === null
        ? { graph: null, docs: [], agents: [], doctor: null, mermaidPreview: "", selectedNodeId: null, selectedDocPath: null }
        : {}),
    });
    if (active && active !== prevActive) {
      void get().openRepo(active);
    }
  },

  setLens: async (lens) => {
    // Recorded here, because `openRepo` only sees the view after the change.
    set((s) => ({
      lens,
      workspaceSurface: "project",
      navHistory:
        isProjectPage(s.workspaceSurface) ? [...s.navHistory.slice(-24), historyEntry(s)] : s.navHistory,
    }));
    const repo = get().activeRepo;
    if (repo) {
      await get().openRepo(repo, lens);
    }
  },

  openDocumentation: async (docPath) => {
    const repo = await ensureProject(get, "Open a project to read its documentation");
    if (!repo) return;
    const key = normalizePathKey(repo);
    set((s) => {
      const current = s.documentationPaths[key];
      const next = docPath ?? current;
      const moved = s.workspaceSurface !== "docs" || (next !== current && current !== undefined);
      return {
        workspaceSurface: "docs",
        fullscreenPaneId: null,
        documentationPaths: next ? { ...s.documentationPaths, [key]: next } : s.documentationPaths,
        navHistory: moved ? [...s.navHistory.slice(-24), historyEntry(s)] : s.navHistory,
      };
    });
  },

  openCloud: async () => {
    if (await ensureProject(get, "Open a project to see its cloud and deployments")) {
      get().setWorkspaceSurface("cloud");
    }
  },

  setBaseRef: async (baseRef) => {
    set({ baseRef });
    const repo = get().activeRepo;
    if (repo) {
      await get().openRepo(repo, get().lens, baseRef);
    }
  },

  selectNode: (nodeId) => set({ selectedNodeId: nodeId }),

  selectDoc: async (relPath) => {
    set({ selectedDocPath: relPath, docPatches: [] });
    const repo = get().activeRepo;
    if (repo && relPath) {
      const patches = await dcosmosBridge.previewDocSync(repo, relPath);
      set({ docPatches: patches });
    }
  },

  syncDoc: async (relPath) => {
    const repo = get().activeRepo;
    if (!repo) return;
    const count = await dcosmosBridge.applyDocSync(repo, relPath);
    get().showToast(`Synced ${count} managed Mermaid block(s) in ${relPath}`);
    await get().refreshActiveRepo();
    await get().selectDoc(relPath);
  },

  pinNodePosition: async (nodeId, x, y) => {
    const repo = get().activeRepo;
    const g = get().graph;
    if (!g) return;
    const updatedNodes = g.nodes.map((n) => (n.id === nodeId ? { ...n, x, y, pinned: true } : n));
    const updatedEdges = rerouteEdgesForNode(g.edges, updatedNodes, nodeId);
    set({ graph: { ...g, nodes: updatedNodes, edges: updatedEdges } });
    if (repo) {
      await dcosmosBridge.pinNode(repo, nodeId, x, y, true);
    }
  },

  updateSettings: async (partial) => {
    const merged = { ...get().settings, ...partial };
    set({ settings: merged });
    await dcosmosBridge.saveSettings(merged);
    if (partial.backdropEffect !== undefined) {
      await dcosmosBridge.applyBackdropEffect(partial.backdropEffect);
    }
  },

  setDocsStorageConfig: async (partial) => {
    const cur = get().settings;
    const activeId = cur.activeWorkspaceId;
    if (activeId && (cur.workspaceGroups ?? []).some((g) => g.id === activeId)) {
      const nextGroups = (cur.workspaceGroups ?? []).map((g) => {
        if (g.id !== activeId) return g;
        const clearPath =
          partial.docsStorageMode === "dcosmos" && partial.docsRepoPath === undefined;
        return {
          ...g,
          ...(partial.docsStorageMode !== undefined
            ? { docsStorageMode: partial.docsStorageMode }
            : {}),
          ...(clearPath
            ? { docsRepoPath: null }
            : partial.docsRepoPath !== undefined
              ? { docsRepoPath: partial.docsRepoPath }
              : {}),
        };
      });
      await get().updateSettings({ workspaceGroups: nextGroups });
    } else {
      const clearPath =
        partial.docsStorageMode === "dcosmos" && partial.docsRepoPath === undefined;
      await get().updateSettings({
        ...(partial.docsStorageMode !== undefined
          ? { docsStorageMode: partial.docsStorageMode }
          : {}),
        ...(clearPath
          ? { docsRepoPath: null }
          : partial.docsRepoPath !== undefined
            ? { docsRepoPath: partial.docsRepoPath }
            : {}),
      });
    }
  },

  setProjectDocsStorage: async (projectPath, override) => {
    const key = normalizePathKey(projectPath);
    const next = { ...(get().settings.projectDocsStorage ?? {}) };
    if (override) {
      next[key] = override;
    } else {
      delete next[key];
    }
    await get().updateSettings({ projectDocsStorage: next });
  },

  createSeparateDocsRepo: async (parentDir, name, template) => {
    const cleanParent = parentDir.trim();
    const cleanName = name.trim();
    if (!cleanParent || !cleanName) return null;
    try {
      const createdPath = await dcosmosBridge.createProject(
        cleanParent,
        cleanName,
        template,
        true
      );
      await dcosmosBridge.createSystemMap(createdPath);
      const nextRoots = dedupePaths(get().settings.workspaceRoots, cleanParent, 20);
      await get().updateSettings({ workspaceRoots: nextRoots });
      await get().setDocsStorageConfig({
        docsStorageMode: "separateRepo",
        docsRepoPath: createdPath,
      });
      await get().rescanWorkspaces();
      get().showToast(`Created dedicated docs project: ${cleanName}`);
      return createdPath;
    } catch (err) {
      get().showToast(`Failed to create docs project: ${String(err)}`);
      return null;
    }
  },

  applyAmbientMode: async (mode) => {
    const spec = getAmbientModeSpec(mode);
    const patch: Partial<AppSettings> = { ambientEffect: mode };
    if (mode !== "none" && spec.defaultIntensity != null && get().settings.ambientEffect === "none") {
      patch.ambientEffectIntensity = spec.defaultIntensity;
    }
    await get().updateSettings(patch);
  },

  setProjectAppearance: async (projectPath, patch) => {
    const key = normalizeProjectKey(projectPath);
    if (!key) return;
    const current = { ...(get().settings.projectAppearances ?? {}) };
    if (patch === null) {
      delete current[key];
    } else {
      const next: ProjectAppearanceOverride = { ...(current[key] ?? {}), ...patch };
      const hasAny = Boolean(
        next.themeId ||
          next.accentColor ||
          next.surfaceOpacity != null ||
          next.ambientEffect ||
          next.ambientEffectIntensity != null
      );
      if (hasAny) {
        current[key] = next;
      } else {
        delete current[key];
      }
    }
    await get().updateSettings({ projectAppearances: current });
  },

  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
  toggleZenZoom: () =>
    set((s) => ({
      zenZoom: !s.zenZoom,
      fullscreenPaneId: !s.zenZoom ? null : s.fullscreenPaneId,
    })),
  setFullscreenPaneId: (fullscreenPaneId) =>
    set({ fullscreenPaneId, zenZoom: false }),
  setWorkspaceSurface: (workspaceSurface) =>
    set((s) => {
      if (s.workspaceSurface === workspaceSurface) {
        return { zenZoom: false, fullscreenPaneId: null };
      }
      return {
        workspaceSurface,
        zenZoom: false,
        fullscreenPaneId: null,
        navHistory: [
          ...s.navHistory.slice(-24),
          historyEntry(s),
        ],
      };
    }),
  setSystemDrillStack: (systemDrillStack) => set({ systemDrillStack }),
  resetSystemToTop: () =>
    set((s) => ({
      workspaceSurface: "system",
      systemDrillStack: [{ kind: "system", label: "System" }],
      zenZoom: false,
      fullscreenPaneId: null,
      navHistory:
        s.workspaceSurface !== "system" || s.systemDrillStack.length > 1
          ? [
              ...s.navHistory.slice(-24),
              historyEntry(s),
            ]
          : s.navHistory,
    })),
  goBack: async () => {
    const history = get().navHistory;
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    const remaining = history.slice(0, -1);
    set({
      navHistory: remaining,
      workspaceSurface: prev.workspaceSurface,
      zenZoom: false,
      fullscreenPaneId: null,
    });
    if (isProjectPage(prev.workspaceSurface) && prev.repoPath) {
      if (prev.docPath) {
        set((s) => ({
          documentationPaths: {
            ...s.documentationPaths,
            [normalizePathKey(prev.repoPath!)]: prev.docPath!,
          },
        }));
      }
      if (prev.repoPath !== get().activeRepo) {
        await get().openRepo(prev.repoPath, undefined, undefined, { preserveSurface: true });
        set({ navHistory: remaining });
      }
    } else if (prev.workspaceSurface === "project" && prev.repoPath) {
      await get().openRepo(prev.repoPath, prev.lens);
      // openRepo pushed a history entry; restore exact popped stack
      set({ navHistory: remaining });
    }
  },
  setViewMode: (viewMode) => set({ viewMode }),
  setSplitRatio: (ratio) =>
    set({ splitRatio: Math.max(0.2, Math.min(0.8, ratio)) }),
  toggleShowPorts: async () => {
    const next = !get().showPorts;
    set({ showPorts: next });
    await get().refreshActiveRepo();
  },
  toggleBlastMode: () => set((s) => ({ blastMode: !s.blastMode })),
  toggleFollowLiveChanges: () => set((s) => ({ followLiveChanges: !s.followLiveChanges })),
  setPreviewMode: (previewMode) => set({ previewMode }),

  addSplitPane: async (requestedLens, scope = null) => {
    const { activeRepo, lens: primaryLens, extraPanes, baseRef } = get();
    if (!activeRepo) return;
    if (extraPanes.length >= 3) {
      get().showToast("Maximum 4 parallel canvases in one window — use Pop Out for more");
      return;
    }
    const chosenLens = requestedLens ?? primaryLens;
    const id = `pane-${nextPaneSeq++}`;
    const newPane: CanvasPane = {
      id,
      lens: chosenLens,
      scope,
      graph: null,
      selectedNodeId: null,
      loading: true,
    };
    set({
      extraPanes: [...extraPanes, newPane],
      ...(get().viewMode === "docs" ? { viewMode: "split" as WorkspaceViewMode } : {}),
    });
    try {
      const payload = await dcosmosBridge.openWorkspace(activeRepo, chosenLens, scope, baseRef);
      set((s) => ({
        extraPanes: s.extraPanes.map((p) =>
          p.id === id ? { ...p, graph: payload.graph, loading: false } : p
        ),
      }));
    } catch (err) {
      set((s) => ({
        extraPanes: s.extraPanes.map((p) => (p.id === id ? { ...p, loading: false } : p)),
      }));
      get().showToast(`Failed to load canvas pane: ${String(err)}`);
    }
  },

  closeSplitPane: (paneId) =>
    set((s) => ({
      extraPanes: s.extraPanes.filter((p) => p.id !== paneId),
      fullscreenPaneId: s.fullscreenPaneId === paneId ? null : s.fullscreenPaneId,
    })),

  setSplitPaneLens: async (paneId, lens) => {
    const { activeRepo, baseRef, extraPanes } = get();
    const target = extraPanes.find((p) => p.id === paneId);
    if (!target) return;
    set((s) => ({
      extraPanes: s.extraPanes.map((p) =>
        p.id === paneId ? { ...p, lens, loading: true } : p
      ),
    }));
    if (!activeRepo) return;
    try {
      const payload = await dcosmosBridge.openWorkspace(activeRepo, lens, target.scope, baseRef);
      set((s) => ({
        extraPanes: s.extraPanes.map((p) =>
          p.id === paneId ? { ...p, graph: payload.graph, loading: false } : p
        ),
      }));
    } catch (err) {
      set((s) => ({
        extraPanes: s.extraPanes.map((p) => (p.id === paneId ? { ...p, loading: false } : p)),
      }));
      get().showToast(`Failed to switch pane lens: ${String(err)}`);
    }
  },

  selectSplitPaneNode: (paneId, nodeId) =>
    set((s) => ({
      extraPanes: s.extraPanes.map((p) =>
        p.id === paneId ? { ...p, selectedNodeId: nodeId } : p
      ),
    })),

  pinSplitPaneNode: async (paneId, nodeId, x, y) => {
    const { activeRepo, extraPanes } = get();
    const target = extraPanes.find((p) => p.id === paneId);
    if (!target?.graph) return;
    const updatedNodes = target.graph.nodes.map((n) =>
      n.id === nodeId ? { ...n, x, y, pinned: true } : n
    );
    const updatedEdges = rerouteEdgesForNode(target.graph.edges, updatedNodes, nodeId);
    set((s) => ({
      extraPanes: s.extraPanes.map((p) =>
        p.id === paneId && p.graph
          ? { ...p, graph: { ...p.graph, nodes: updatedNodes, edges: updatedEdges } }
          : p
      ),
    }));
    if (activeRepo) {
      await dcosmosBridge.pinNode(activeRepo, nodeId, x, y, true);
    }
  },

  refreshSplitPanes: async () => {
    const { activeRepo, baseRef, extraPanes } = get();
    if (!activeRepo || extraPanes.length === 0) return;
    await Promise.all(
      extraPanes.map(async (pane) => {
        try {
          const payload = await dcosmosBridge.openWorkspace(
            activeRepo,
            pane.lens,
            pane.scope,
            baseRef
          );
          set((s) => ({
            extraPanes: s.extraPanes.map((p) =>
              p.id === pane.id ? { ...p, graph: payload.graph, loading: false } : p
            ),
          }));
        } catch {
          // leave existing graph intact on transient error
        }
      })
    );
  },

  popOutCanvas: async (lens, scope = null) => {
    const { activeRepo, lens: primaryLens } = get();
    if (!activeRepo) {
      get().showToast("Open a project first to pop out a canvas window");
      return;
    }
    try {
      await dcosmosBridge.openCanvasWindow(activeRepo, lens ?? primaryLens, scope);
      get().showToast("Opened detached canvas window");
    } catch (err) {
      get().showToast(`Could not open window: ${String(err)}`);
    }
  },
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setSettingsOpen: (open, tab, focusProject) =>
    set((s) => ({
      settingsOpen: open,
      settingsInitialTab: tab ?? s.settingsInitialTab,
      settingsFocusProject: focusProject !== undefined ? focusProject : s.settingsFocusProject,
    })),
  setDoctorOpen: (open) => set({ doctorOpen: open }),
  setCiHooksOpen: (open) => set({ ciHooksOpen: open }),
  openAddProjectModal: (tab = "open") =>
    set({ addProjectOpen: true, addProjectInitialTab: tab, error: null }),
  closeAddProjectModal: () => set({ addProjectOpen: false }),

  showToast: (msg) => {
    set({ toast: msg });
    globalThis.setTimeout(() => {
      if (get().toast === msg) set({ toast: null });
    }, 3200);
  },

  beginAiTask: ({ action, provider, model, folderPath }) =>
    set({
      activeAiTask: {
        id: `${Date.now()}`,
        action,
        provider,
        model: model?.trim() || null,
        status: "running",
        startedAtMs: Date.now(),
        finishedAtMs: null,
        lastLine: `Starting ${provider}…`,
        outputPath: null,
        folderPath: folderPath ?? null,
        error: null,
      },
    }),

  updateAiTaskLog: (line) =>
    set((s) => {
      const clean = line.trim();
      if (!clean || !s.activeAiTask || s.activeAiTask.status !== "running") return s;
      return { activeAiTask: { ...s.activeAiTask, lastLine: clean } };
    }),

  finishAiTask: (outputPath, folderPath) =>
    set((s) => {
      if (!s.activeAiTask) return s;
      return {
        activeAiTask: {
          ...s.activeAiTask,
          status: "succeeded",
          finishedAtMs: Date.now(),
          outputPath: outputPath ?? s.activeAiTask.outputPath,
          folderPath: folderPath ?? s.activeAiTask.folderPath,
        },
      };
    }),

  failAiTask: (error) =>
    set((s) => {
      if (!s.activeAiTask) return s;
      return {
        activeAiTask: {
          ...s.activeAiTask,
          status: "failed",
          finishedAtMs: Date.now(),
          error,
        },
      };
    }),

  dismissAiTask: () => set({ activeAiTask: null }),

  setDebugConsoleOpen: (debugConsoleOpen) => set({ debugConsoleOpen }),
  toggleDebugConsole: () => set((s) => ({ debugConsoleOpen: !s.debugConsoleOpen })),
  appendDebugLog: (source, level, message, timestampMs) =>
    set((s) => {
      const entry: DebugLogEntry = {
        id: nextLogSeq++,
        timestampMs: timestampMs ?? Date.now(),
        source,
        level,
        message,
      };
      const next = [...s.debugLogs, entry];
      const nextTask =
        source === "agent" && s.activeAiTask?.status === "running" && message.trim()
          ? { ...s.activeAiTask, lastLine: message.trim() }
          : s.activeAiTask;
      return {
        debugLogs: next.length > 400 ? next.slice(next.length - 400) : next,
        activeAiTask: nextTask,
      };
    }),
  clearDebugLogs: () => set({ debugLogs: [] }),

  refreshActiveRepo: async () => {
    const repo = get().activeRepo;
    if (!repo) return;
    // A refresh must not move the user from the System view to the project view.
    await get().openRepo(repo, get().lens, get().baseRef, { preserveSurface: true });
    if (get().extraPanes.length > 0) {
      await get().refreshSplitPanes();
    }
  },
}));
