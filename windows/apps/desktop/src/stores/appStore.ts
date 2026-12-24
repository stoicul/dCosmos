import { create } from "zustand";
import { dcosmosBridge, DEFAULT_SETTINGS } from "../bridge/dcosmosBridge";
import type {
  AgentStreamOverlay,
  AppSettings,
  BlueprintGraph,
  DiagramLens,
  DocTargetSummary,
  DoctorReport,
  ManagedBlockPatch,
  WorkspaceEntry,
} from "../bridge/types";

export function orbitLensForZoom(zoom: number): DiagramLens {
  if (zoom < 0.45) return "c4Context";
  if (zoom < 0.95) return "c4Container";
  if (zoom < 1.65) return "c4Component";
  return "c4Code";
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
  commandPaletteOpen: boolean;
  settingsOpen: boolean;
  doctorOpen: boolean;
  ciHooksOpen: boolean;
  loading: boolean;
  error: string | null;
  toast: string | null;

  bootstrap: () => Promise<void>;
  openRepo: (repoPath: string, lens?: DiagramLens, baseRef?: string) => Promise<void>;
  closeTab: (repoPath: string) => void;
  setLens: (lens: DiagramLens) => Promise<void>;
  setBaseRef: (baseRef: string) => Promise<void>;
  selectNode: (nodeId: string | null) => void;
  selectDoc: (relPath: string | null) => Promise<void>;
  syncDoc: (relPath: string) => Promise<void>;
  pinNodePosition: (nodeId: string, x: number, y: number) => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  toggleSidebar: () => void;
  toggleInspector: () => void;
  toggleZenZoom: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setDoctorOpen: (open: boolean) => void;
  setCiHooksOpen: (open: boolean) => void;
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
  commandPaletteOpen: false,
  settingsOpen: false,
  doctorOpen: false,
  ciHooksOpen: false,
  loading: false,
  error: null,
  toast: null,

  bootstrap: async () => {
    const settings = await dcosmosBridge.loadSettings();
    set({ settings });
    const roots = settings.workspaceRoots.length > 0 ? settings.workspaceRoots : ["D:\\development"];
    const workspaces = await dcosmosBridge.scanWorkspaces(roots);
    set({ workspaces });
    const first = settings.recentRepos[0] ?? workspaces[0]?.path;
    if (first) {
      await get().openRepo(first);
    }
  },

  openRepo: async (repoPath, lens, baseRef) => {
    const useLens = lens ?? get().lens;
    const useBase = baseRef ?? get().baseRef;
    set({ loading: true, error: null });
    try {
      const payload = await dcosmosBridge.openWorkspace(repoPath, useLens, get().scope, useBase);
      const tabs = get().openTabs.includes(repoPath)
        ? get().openTabs
        : [...get().openTabs, repoPath];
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
        loading: false,
      });
    } catch (err) {
      set({ loading: false, error: String(err) });
    }
  },

  closeTab: (repoPath) => {
    const nextTabs = get().openTabs.filter((t) => t !== repoPath);
    const active = get().activeRepo === repoPath ? nextTabs[0] ?? null : get().activeRepo;
    set({ openTabs: nextTabs, activeRepo: active });
    if (active && active !== get().activeRepo) {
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

  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
  toggleZenZoom: () => set((s) => ({ zenZoom: !s.zenZoom })),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setDoctorOpen: (open) => set({ doctorOpen: open }),
  setCiHooksOpen: (open) => set({ ciHooksOpen: open }),

  showToast: (msg) => {
    set({ toast: msg });
    window.setTimeout(() => {
      if (get().toast === msg) set({ toast: null });
    }, 3200);
  },

  refreshActiveRepo: async () => {
    const repo = get().activeRepo;
    if (!repo) return;
    await get().openRepo(repo, get().lens, get().baseRef);
  },
}));
