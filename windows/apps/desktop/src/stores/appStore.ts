import { create } from "zustand";
import { dcosmosBridge, DEFAULT_SETTINGS } from "../bridge/dcosmosBridge";
import type {
  AgentStreamOverlay,
  AmbientEffect,
  AppSettings,
  BlueprintGraph,
  DiagramLens,
  DocTargetSummary,
  DoctorReport,
  ManagedBlockPatch,
  ProjectAppearanceOverride,
  WorkspaceEntry,
} from "../bridge/types";
import { getAmbientModeSpec, normalizeProjectKey } from "../features/settings/themes";

export type AddProjectTab = "open" | "create" | "workspace";
export type ProjectTemplate = "markdown-docs" | "astro-starlight" | "init-existing";
export type SettingsTab = "appearance" | "projects" | "docs";
export type WorkspaceViewMode = "code" | "split" | "docs";

export function orbitLensForZoom(zoom: number): DiagramLens {
  if (zoom < 0.45) return "c4Context";
  if (zoom < 0.95) return "c4Container";
  if (zoom < 1.65) return "c4Component";
  return "c4Code";
}

function normalizePathKey(p: string): string {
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

interface AppState {
  settings: AppSettings;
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
  viewMode: WorkspaceViewMode;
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

  bootstrap: () => Promise<void>;
  rescanWorkspaces: () => Promise<void>;
  openRepo: (repoPath: string, lens?: DiagramLens, baseRef?: string) => Promise<void>;
  addExistingProject: (repoPath: string) => Promise<void>;
  removePinnedProject: (repoPath: string) => Promise<void>;
  addWorkspaceRoot: (folderPath: string) => Promise<void>;
  removeWorkspaceRoot: (folderPath: string) => Promise<void>;
  createNewProject: (
    parentDir: string,
    name: string,
    template: ProjectTemplate,
    initGit: boolean
  ) => Promise<string | null>;
  closeTab: (repoPath: string) => void;
  setLens: (lens: DiagramLens) => Promise<void>;
  setBaseRef: (baseRef: string) => Promise<void>;
  selectNode: (nodeId: string | null) => void;
  selectDoc: (relPath: string | null) => Promise<void>;
  syncDoc: (relPath: string) => Promise<void>;
  pinNodePosition: (nodeId: string, x: number, y: number) => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  applyAmbientMode: (mode: AmbientEffect) => Promise<void>;
  setProjectAppearance: (
    projectPath: string,
    patch: ProjectAppearanceOverride | null
  ) => Promise<void>;
  toggleSidebar: () => void;
  toggleInspector: () => void;
  toggleZenZoom: () => void;
  setViewMode: (mode: WorkspaceViewMode) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean, tab?: SettingsTab, focusProject?: string | null) => void;
  setDoctorOpen: (open: boolean) => void;
  setCiHooksOpen: (open: boolean) => void;
  openAddProjectModal: (tab?: AddProjectTab) => void;
  closeAddProjectModal: () => void;
  showToast: (msg: string) => void;
  refreshActiveRepo: () => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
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
  inspectorOpen: true,
  zenZoom: false,
  viewMode: "split",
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

  bootstrap: async () => {
    const raw = await dcosmosBridge.loadSettings();
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...raw,
      projectAppearances: raw.projectAppearances ?? {},
    };
    set({ settings });
    if (settings.backdropEffect) {
      await dcosmosBridge.applyBackdropEffect(settings.backdropEffect);
    }
    await get().rescanWorkspaces();
    const first = settings.recentRepos[0] ?? get().workspaces[0]?.path;
    if (first && !get().activeRepo) {
      await get().openRepo(first);
    }
  },

  rescanWorkspaces: async () => {
    const { settings } = get();
    const roots = settings.workspaceRoots.length > 0 ? settings.workspaceRoots : ["D:\\development"];
    const workspaces = await dcosmosBridge.scanWorkspaces(roots, settings.recentRepos);
    set({ workspaces });
  },

  openRepo: async (repoPath, lens, baseRef) => {
    const trimmed = repoPath.trim();
    if (!trimmed) return;
    const useLens = lens ?? get().lens;
    const useBase = baseRef ?? get().baseRef;
    set({ loading: true, error: null });
    try {
      const payload = await dcosmosBridge.openWorkspace(trimmed, useLens, get().scope, useBase);
      const currentTabs = get().openTabs;
      const tabKey = normalizePathKey(payload.repoRoot);
      const tabs = currentTabs.some((t) => normalizePathKey(t) === tabKey)
        ? currentTabs
        : [...currentTabs, payload.repoRoot];

      const nextRecent = dedupePaths(get().settings.recentRepos, payload.repoRoot, 20);
      const nextSettings: AppSettings = { ...get().settings, recentRepos: nextRecent };

      set({
        activeRepo: payload.repoRoot,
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
        loading: false,
      });

      await dcosmosBridge.saveSettings(nextSettings);
    } catch (err) {
      const message = String(err);
      set({ loading: false, error: message });
      get().showToast(`Failed to open project: ${message}`);
    }
  },

  addExistingProject: async (repoPath) => {
    const trimmed = repoPath.trim();
    if (!trimmed) return;
    await get().openRepo(trimmed);
    if (!get().error) {
      await get().rescanWorkspaces();
      set({ addProjectOpen: false });
      const name = trimmed.split(/[\\/]/).filter(Boolean).pop() || trimmed;
      get().showToast(`Added project: ${name}`);
    }
  },

  removePinnedProject: async (repoPath) => {
    const key = normalizePathKey(repoPath);
    const nextRecent = get().settings.recentRepos.filter((p) => normalizePathKey(p) !== key);
    await get().updateSettings({ recentRepos: nextRecent });
    await get().rescanWorkspaces();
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

  createNewProject: async (parentDir, name, template, initGit) => {
    set({ loading: true, error: null });
    try {
      const createdPath = await dcosmosBridge.createProject(parentDir, name, template, initGit);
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
    set({ lens });
    const repo = get().activeRepo;
    if (repo) {
      await get().openRepo(repo, lens);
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
    set({ graph: { ...g, nodes: updatedNodes } });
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
  toggleZenZoom: () => set((s) => ({ zenZoom: !s.zenZoom })),
  setViewMode: (viewMode) => set({ viewMode }),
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

  refreshActiveRepo: async () => {
    const repo = get().activeRepo;
    if (!repo) return;
    await get().openRepo(repo, get().lens, get().baseRef);
  },
}));
