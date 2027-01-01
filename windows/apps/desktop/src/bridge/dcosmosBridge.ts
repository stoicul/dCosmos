import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppSettings,
  ArchitecturePushStatus,
  AvailableRelease,
  DiagramLens,
  DiffScope,
  ElementInternals,
  ExplainMode,
  ImpactedArtifactReport,
  ImpactedJourneySummary,
  RepoChangeSummary,
  DataFlow,
  SystemInventory,
  LocalAiCli,
  LogicFlowGraph,
  Deployment,
  ManagedBlockPatch,
  ProjectCloud,
  OpenWorkspacePayload,
  DocLibrary,
  LibraryDoc,
  LibraryHit,
  SavedJourneyDoc,
  ScreenMemoryNote,
  SystemSearchHit,
  UpdateProgressEvent,
  WorkingTreeImpactReport,
  WorkspaceEndpointSummary,
  WorkspaceEntry,
} from "./types";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export const DEFAULT_SETTINGS: AppSettings = {
  themeId: "dcosmos-observatory",
  accentColor: null,
  backdropEffect: "mica",
  surfaceOpacity: 0.94,
  translucentChrome: true,
  ambientEffect: "none",
  ambientEffectIntensity: 0.55,
  monoFontSize: 12,
  showTechBadges: true,
  projectAppearances: {},
  workspaceGroups: [],
  activeWorkspaceId: null,
  hiddenRepos: [],
  recentRepos: [],
  workspaceRoots: [],
  autoSyncManagedDocs: false,
  anchorStorage: "inline",
  docsStorageMode: "dcosmos",
  docsRepoPath: null,
  projectDocsStorage: {},
  aiProvider: null,
  aiModel: null,
  autoUpdateArchitecture: true,
};

function makeMockPayload(repoPath: string, lens: DiagramLens): OpenWorkspacePayload {
  return {
    repoRoot: repoPath,
    graph: {
      repoRoot: repoPath,
      lens,
      scope: null,
      baseRef: "HEAD",
      generatedAtMs: Date.now(),
      computeDurationMs: 4.2,
      nodes: [
        {
          id: "ui",
          parentId: null,
          kind: "container",
          label: "Desktop UI (React 18)",
          subtitle: "typescript · 18 sym",
          boundPaths: ["windows/apps/desktop/src"],
          symbolName: null,
          lineRange: null,
          x: 64,
          y: 120,
          width: 210,
          height: 64,
          pinned: false,
          diffState: "unchanged",
          contractDeltaSummary: null,
          activeAgentIds: [],
          driftWarningCount: 0,
          activeRuntimePort: 1422,
        },
        {
          id: "extract",
          parentId: null,
          kind: "crateOrPackage",
          label: "dcosmos-extract",
          subtitle: "rust · 14 sym",
          boundPaths: ["windows/crates/dcosmos-extract"],
          symbolName: null,
          lineRange: null,
          x: 370,
          y: 64,
          width: 196,
          height: 64,
          pinned: false,
          diffState: "modified",
          contractDeltaSummary: "+2 sym, ~imports",
          activeAgentIds: ["wt:main"],
          driftWarningCount: 1,
          activeRuntimePort: null,
        },
        {
          id: "cache",
          parentId: null,
          kind: "dbTable",
          label: "Symbol Cache (blake3)",
          subtitle: "cache · 6 sym",
          boundPaths: ["windows/crates/dcosmos-cache"],
          symbolName: null,
          lineRange: null,
          x: 670,
          y: 120,
          width: 210,
          height: 64,
          pinned: false,
          diffState: "added",
          contractDeltaSummary: "+new cache store",
          activeAgentIds: ["mcp:agent"],
          driftWarningCount: 0,
          activeRuntimePort: null,
        },
        {
          id: "docs",
          parentId: null,
          kind: "module",
          label: "Astro / Markdown Docs",
          subtitle: "mdx · 3 managed",
          boundPaths: ["docs"],
          symbolName: null,
          lineRange: null,
          x: 370,
          y: 184,
          width: 204,
          height: 64,
          pinned: false,
          diffState: "unchanged",
          contractDeltaSummary: null,
          activeAgentIds: [],
          driftWarningCount: 0,
          activeRuntimePort: null,
        },
      ],
      edges: [
        {
          id: "ui->extract:ipc",
          sourceId: "ui",
          targetId: "extract",
          kind: "ipc",
          label: "open_workspace",
          points: [
            [274, 152],
            [322, 152],
            [322, 96],
            [370, 96],
          ],
          diffState: "unchanged",
          violatesRuleId: null,
        },
        {
          id: "extract->cache:readsWrites",
          sourceId: "extract",
          targetId: "cache",
          kind: "readsWrites",
          label: "blake3",
          points: [
            [566, 96],
            [618, 96],
            [618, 152],
            [670, 152],
          ],
          diffState: "added",
          violatesRuleId: null,
        },
        {
          id: "ui->docs:calls",
          sourceId: "ui",
          targetId: "docs",
          kind: "calls",
          label: "sync",
          points: [
            [274, 152],
            [322, 152],
            [322, 216],
            [370, 216],
          ],
          diffState: "unchanged",
          violatesRuleId: null,
        },
      ],
      sequenceSteps: [
        {
          index: 1,
          fromNodeId: "ui",
          toNodeId: "extract",
          message: 'invoke("open_workspace")',
          protocol: "IPC",
          sourcePath: "windows/apps/desktop/src/bridge/dcosmosBridge.ts",
          diffState: "unchanged",
        },
        {
          index: 2,
          fromNodeId: "extract",
          toNodeId: "cache",
          message: "lookup blake3 hash",
          protocol: "CACHE",
          sourcePath: "windows/crates/dcosmos-cache/src/lib.rs",
          diffState: "added",
        },
      ],
      erColumns: {
        cache: [
          {
            name: "rel_path",
            colType: "TEXT",
            isPrimary: true,
            isForeignKey: false,
            nullable: false,
            diffState: "unchanged",
          },
          {
            name: "blake3_hex",
            colType: "TEXT",
            isPrimary: false,
            isForeignKey: false,
            nullable: false,
            diffState: "added",
          },
        ],
      },
    },
    docs: [
      {
        relPath: "docs/dcosmos-product-and-architecture-plan.md",
        framework: "markdown",
        title: "sCosmos Product & Architecture Plan",
        managedBlockCount: 1,
        driftedBlockCount: 0,
        managedBlocks: [
          {
            id: "observatory-live",
            lens: "c4Container",
            scope: null,
            startByte: 0,
            endByte: 10,
            startLine: 10,
            endLine: 22,
            synced: true,
          },
        ],
        brokenRefs: [],
      },
    ],
    agents: [
      {
        agentId: "wt:main",
        label: "Branch main",
        source: "worktree",
        worktreePath: repoPath,
        branchName: "main",
        declaredIntent: "2 modified file(s)",
        touchedNodeIds: ["extract"],
        dirtyFileCount: 2,
        lastActivityAtMs: Date.now(),
      },
      {
        agentId: "mcp:agent",
        label: "Coding Agent (MCP)",
        source: "mcp",
        worktreePath: repoPath,
        branchName: null,
        declaredIntent: "Adding blake3 symbol cache",
        touchedNodeIds: ["cache"],
        dirtyFileCount: 0,
        lastActivityAtMs: Date.now(),
      },
    ],
    doctor: {
      repoRoot: repoPath,
      healthScore: 96,
      totalFilesIndexed: 42,
      cacheHitCount: 38,
      cacheMissCount: 4,
      indexDurationMs: 11.4,
      totalDocFiles: 6,
      managedBlocks: 1,
      driftedBlocks: 0,
      brokenRefCount: 0,
      ruleViolationCount: 0,
      checks: [
        {
          id: "cache",
          label: "SIMD blake3 Symbol Cache",
          status: "ok",
          detail: "42 files (38 hits / 4 misses) in 11.4 ms",
        },
      ],
      undocumentedHotDirs: [],
    },
    mermaidPreview:
      'flowchart LR\n    %% @dcosmos-sync id="observatory-live" lens="c4-container"\n    ui("Desktop UI") --> extract["dcosmos-extract"]',
  };
}

export const dcosmosBridge = {
  isTauri: isTauriRuntime,

  async openWorkspace(
    repoPath: string,
    lens: DiagramLens = "c4Container",
    scope?: string | null,
    baseRef = "HEAD",
    includePorts = false
  ): Promise<OpenWorkspacePayload> {
    if (!isTauriRuntime()) {
      return makeMockPayload(repoPath, lens);
    }
    return invoke<OpenWorkspacePayload>("open_workspace", {
      repoPath,
      lens,
      scope: scope ?? null,
      baseRef,
      includePorts,
    });
  },

  async scanWorkspaces(roots: string[], pinnedRepos?: string[]): Promise<WorkspaceEntry[]> {
    if (!isTauriRuntime()) {
      const mock: WorkspaceEntry[] = [
        {
          path: "D:\\development\\dCosmos",
          name: "dCosmos",
          docFramework: "markdown",
          branch: "main",
          dirtyCount: 2,
          worktreeCount: 1,
          driftCount: 0,
          activeAgentCount: 1,
          subprojects: [
            {
              path: "D:\\development\\dCosmos\\windows",
              relPath: "windows",
              name: "windows",
              kind: "rust",
            },
            {
              path: "D:\\development\\dCosmos\\macos",
              relPath: "macos",
              name: "macos",
              kind: "swift",
            },
          ],
        },
      ];
      for (const p of pinnedRepos ?? []) {
        if (!mock.some((e) => e.path.toLowerCase() === p.toLowerCase())) {
          mock.push({
            path: p,
            name: p.split(/[\\/]/).filter(Boolean).pop() || p,
            docFramework: "markdown",
            branch: "main",
            dirtyCount: 0,
            worktreeCount: 1,
            driftCount: 0,
            activeAgentCount: 0,
          });
        }
      }
      return mock;
    }
    return invoke<WorkspaceEntry[]>("scan_workspaces", {
      roots,
      pinnedRepos: pinnedRepos ?? null,
    });
  },

  async pickFolderDialog(initialPath?: string, description?: string): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>("pick_folder_dialog", {
      initialPath: initialPath ?? null,
      description: description ?? null,
    });
  },

  async createProject(
    parentDir: string,
    name: string,
    template: "markdown-docs" | "astro-starlight" | "init-existing",
    initGit: boolean
  ): Promise<string> {
    if (!isTauriRuntime()) {
      return template === "init-existing" ? parentDir : `${parentDir}\\${name}`;
    }
    return invoke<string>("create_project", {
      parentDir,
      name,
      template,
      initGit,
    });
  },

  async pinNode(repoPath: string, nodeId: string, x: number, y: number, pinned: boolean): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("pin_node", { repoPath, nodeId, x, y, pinned });
  },

  async previewDocSync(repoPath: string, docRelPath: string): Promise<ManagedBlockPatch[]> {
    if (!isTauriRuntime()) return [];
    return invoke<ManagedBlockPatch[]>("preview_doc_sync", { repoPath, docRelPath });
  },

  async applyDocSync(repoPath: string, docRelPath: string): Promise<number> {
    if (!isTauriRuntime()) return 0;
    return invoke<number>("apply_doc_sync", { repoPath, docRelPath });
  },

  async installRepoHook(repoPath: string, mode: "pre-push" | "post-commit"): Promise<string> {
    if (!isTauriRuntime()) return `${repoPath}/.git/hooks/${mode}`;
    return invoke<string>("install_repo_hook", { repoPath, mode });
  },

  async generateCiWorkflow(repoPath: string): Promise<string> {
    if (!isTauriRuntime()) return `${repoPath}/.github/workflows/dcosmos-docs.yml`;
    return invoke<string>("generate_ci_workflow", { repoPath });
  },

  async openExternalApp(targetPath: string, appKind: "explorer" | "tcosmos" | "gcosmos"): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("open_external_app", { targetPath, appKind });
  },

  async loadSettings(): Promise<AppSettings> {
    if (!isTauriRuntime()) return DEFAULT_SETTINGS;
    return invoke<AppSettings>("load_settings");
  },

  async getDcosmosDocsRoot(): Promise<string> {
    if (!isTauriRuntime()) return "dCosmos/docs";
    return invoke<string>("get_dcosmos_docs_root");
  },

  async openDocsFolder(path: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("open_docs_folder", { path });
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("save_settings", { settings });
  },

  async applyBackdropEffect(effect: string): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("apply_backdrop_effect", { effect });
  },

  async createSystemMap(repoPath: string): Promise<string> {
    if (!isTauriRuntime()) {
      return "docs/architecture.md";
    }
    return invoke<string>("create_system_map", { repoPath });
  },

  async detectLocalAiClis(): Promise<LocalAiCli[]> {
    if (!isTauriRuntime()) {
      return [
        { id: "codex", label: "Codex CLI (ChatGPT sub)", executable: "codex", available: true },
        { id: "agy", label: "Antigravity CLI (agy)", executable: "agy", available: true },
        { id: "claude", label: "Claude Code (Claude sub)", executable: "claude", available: false },
        { id: "gemini", label: "Gemini CLI (Google sub)", executable: "gemini", available: false },
      ];
    }
    return invoke<LocalAiCli[]>("detect_local_ai_clis");
  },

  async generateSystemMapWithCli(
    repoPath: string,
    cliId: string,
    workspacePaths?: string[],
    model?: string | null
  ): Promise<string> {
    if (!isTauriRuntime()) {
      return "docs/architecture.md";
    }
    return invoke<string>("generate_system_map_with_cli", {
      repoPath,
      cliId,
      workspacePaths: workspacePaths ?? null,
      model: model?.trim() || null,
    });
  },

  async inspectElementInternals(
    repoPath: string,
    elementName: string,
    scopePath?: string | null
  ): Promise<ElementInternals> {
    if (!isTauriRuntime()) {
      return {
        repoRoot: repoPath,
        elementName,
        scopePath: scopePath ?? null,
        runtimeKind: "Cloudflare Email Worker",
        zone: "edge",
        handlers: [
          {
            id: "src/index.ts::email::6",
            name: "email",
            triggerKind: "email",
            filePath: "src/index.ts",
            lineStart: 6,
            lineEnd: 24,
            summary: "19 lines · 4 awaits · 2 branches",
            bindings: ["ALLOWLIST_KV", "MAIL_DB", "EMAIL_QUEUE", "email.forward"],
          },
        ],
        bindings: [
          { name: "ALLOWLIST_KV", kind: "kv", detail: "wrangler.toml · kv_namespaces", sourcePath: "wrangler.toml" },
          { name: "MAIL_DB", kind: "d1", detail: "wrangler.toml · d1_databases", sourcePath: "wrangler.toml" },
          { name: "EMAIL_QUEUE", kind: "queue", detail: "wrangler.toml · queues.producers", sourcePath: "wrangler.toml" },
        ],
        nodes: [
          {
            id: "trig_email",
            role: "trigger",
            label: "Incoming Email",
            detail: "SMTP / Cloudflare Email",
            layer: 0,
            filePath: "src/index.ts",
            lineStart: 6,
            lineEnd: 24,
            codeSnippet: null,
            bindings: [],
            drillTarget: null,
          },
          {
            id: "hdl_email",
            role: "step",
            label: "email",
            detail: "email · 19 lines · 4 awaits",
            layer: 1,
            filePath: "src/index.ts",
            lineStart: 6,
            lineEnd: 24,
            codeSnippet: "   6 | async email(message, env, ctx) {",
            bindings: ["ALLOWLIST_KV", "MAIL_DB", "EMAIL_QUEUE"],
            drillTarget: "src/index.ts::email::6",
          },
          {
            id: "bind_kv",
            role: "io",
            label: "ALLOWLIST_KV",
            detail: "wrangler.toml · kv_namespaces",
            layer: 2,
            filePath: "wrangler.toml",
            lineStart: null,
            lineEnd: null,
            codeSnippet: null,
            bindings: ["ALLOWLIST_KV"],
            drillTarget: null,
          },
          {
            id: "bind_db",
            role: "io",
            label: "MAIL_DB",
            detail: "wrangler.toml · d1_databases",
            layer: 2,
            filePath: "wrangler.toml",
            lineStart: null,
            lineEnd: null,
            codeSnippet: null,
            bindings: ["MAIL_DB"],
            drillTarget: null,
          },
        ],
        edges: [
          { id: "e1", from: "trig_email", to: "hdl_email", label: "email", kind: "flow" },
          { id: "e2", from: "hdl_email", to: "bind_kv", label: "uses", kind: "io" },
          { id: "e3", from: "hdl_email", to: "bind_db", label: "uses", kind: "io" },
        ],
        aiFlowDocPath: null,
      };
    }
    return invoke<ElementInternals>("inspect_element_internals", {
      repoPath,
      elementName,
      scopePath: scopePath ?? null,
    });
  },

  async inspectElementLogic(
    repoPath: string,
    elementName: string,
    handlerId: string
  ): Promise<LogicFlowGraph> {
    if (!isTauriRuntime()) {
      return {
        repoRoot: repoPath,
        elementName,
        handlerId,
        handlerName: "email",
        filePath: "src/index.ts",
        lineStart: 6,
        lineEnd: 24,
        summary: "7 steps · 1 decision · 3 I/O · 2 error paths",
        params: [
          {
            name: "message",
            typeHint: "ForwardableEmailMessage",
            defaultSample: '{"from":"alice@example.com","to":"inbox@example.com"}',
          },
          {
            name: "env",
            typeHint: "Env",
            defaultSample: '{"ALLOWLIST_KV":"ready"}',
          },
          {
            name: "allowed",
            typeHint: "inferred",
            defaultSample: "true",
          },
        ],
        bindings: [
          { name: "ALLOWLIST_KV", kind: "kv", detail: "KV namespace", sourcePath: "wrangler.toml" },
          { name: "MAIL_DB", kind: "d1", detail: "D1 database", sourcePath: "wrangler.toml" },
        ],
        nodes: [
          {
            id: "step_0_trigger",
            role: "trigger",
            label: "Entry: email",
            detail: "async email(message, env, ctx)",
            layer: 0,
            filePath: "src/index.ts",
            lineStart: 6,
            lineEnd: 7,
            codeSnippet: "   6 | async email(message, env, ctx) {",
            bindings: [],
            drillTarget: null,
          },
          {
            id: "step_1_io",
            role: "io",
            label: "ALLOWLIST_KV.get()",
            detail: "const allowed = await env.ALLOWLIST_KV.get(message.from)",
            layer: 2,
            filePath: "src/index.ts",
            lineStart: 8,
            lineEnd: 8,
            codeSnippet: "   8 | const allowed = await env.ALLOWLIST_KV.get(message.from);",
            bindings: ["ALLOWLIST_KV"],
            drillTarget: null,
          },
          {
            id: "step_2_decision",
            role: "decision",
            label: "Missing allowed?",
            detail: "!allowed",
            layer: 0,
            filePath: "src/index.ts",
            lineStart: 9,
            lineEnd: 12,
            codeSnippet: "   9 | if (!allowed) {\n  10 |   message.setReject('Sender not allowed');\n  11 |   return;\n  12 | }",
            bindings: [],
            drillTarget: null,
          },
          {
            id: "step_3_error",
            role: "error",
            label: "Reject: Sender not allowed",
            detail: "guard reject / error",
            layer: 2,
            filePath: "src/index.ts",
            lineStart: 10,
            lineEnd: 11,
            codeSnippet: "  10 | message.setReject('Sender not allowed');",
            bindings: [],
            drillTarget: null,
          },
          {
            id: "step_4_proc",
            role: "step",
            label: "Call parseMime()",
            detail: "const parsed = await parseMime(message.raw)",
            layer: 1,
            filePath: "src/index.ts",
            lineStart: 13,
            lineEnd: 13,
            codeSnippet: "  13 | const parsed = await parseMime(message.raw);",
            bindings: [],
            drillTarget: "src/index.ts::parseMime::1",
          },
          {
            id: "step_5_io",
            role: "io",
            label: "Forward → inbox@example.com",
            detail: "Email forward",
            layer: 2,
            filePath: "src/index.ts",
            lineStart: 15,
            lineEnd: 15,
            codeSnippet: "  15 | await message.forward('inbox@example.com');",
            bindings: ["email.forward"],
            drillTarget: null,
          },
        ],
        edges: [
          { id: "l1", from: "step_0_trigger", to: "step_1_io", label: "binding", kind: "io" },
          { id: "l2", from: "step_1_io", to: "step_2_decision", label: null, kind: "flow" },
          { id: "l3", from: "step_2_decision", to: "step_3_error", label: "yes", kind: "error" },
          { id: "l4", from: "step_2_decision", to: "step_4_proc", label: "no", kind: "branch_false" },
          { id: "l5", from: "step_4_proc", to: "step_5_io", label: "forward", kind: "io" },
        ],
        aiFlowDocPath: null,
      };
    }
    return invoke<LogicFlowGraph>("inspect_element_logic", {
      repoPath,
      elementName,
      handlerId,
    });
  },

  async generateElementLogicWithCli(
    repoPath: string,
    elementName: string,
    scopePath: string | null,
    cliId: string,
    docsRepoPath?: string | null,
    model?: string | null
  ): Promise<string> {
    if (!isTauriRuntime()) {
      return `docs/flows/${elementName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.md`;
    }
    return invoke<string>("generate_element_logic_with_cli", {
      repoPath,
      elementName,
      scopePath,
      cliId,
      docsRepoPath: docsRepoPath ?? null,
      model: model?.trim() || null,
    });
  },

  async loadScreenMemory(
    repoPath: string,
    screenKey: string,
    sourceFiles: string[],
    docsRepoPath?: string | null
  ): Promise<ScreenMemoryNote | null> {
    if (!isTauriRuntime()) {
      try {
        const storageKey = `dcosmos:mem:${docsRepoPath ?? repoPath}:${screenKey}`;
        const raw = window.localStorage.getItem(storageKey);
        return raw ? (JSON.parse(raw) as ScreenMemoryNote) : null;
      } catch {
        return null;
      }
    }
    return invoke<ScreenMemoryNote | null>("load_screen_memory", {
      repoPath,
      screenKey,
      sourceFiles,
      docsRepoPath: docsRepoPath ?? null,
    });
  },

  async saveScreenMemory(
    repoPath: string,
    screenKey: string,
    title: string,
    mode: string,
    sourceFiles: string[],
    body: string,
    docsRepoPath?: string | null
  ): Promise<ScreenMemoryNote> {
    if (!isTauriRuntime()) {
      const note: ScreenMemoryNote = {
        screenKey,
        title,
        mode,
        relPath: `.dcosmos/notes/${screenKey.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.md`,
        sourceFiles,
        sourceHash: "mock-hash",
        currentHash: "mock-hash",
        isStale: false,
        updatedAt: new Date().toISOString(),
        body,
      };
      try {
        window.localStorage.setItem(
          `dcosmos:mem:${docsRepoPath ?? repoPath}:${screenKey}`,
          JSON.stringify(note)
        );
      } catch {
        // ignore storage quota errors in preview
      }
      return note;
    }
    return invoke<ScreenMemoryNote>("save_screen_memory", {
      repoPath,
      screenKey,
      title,
      mode,
      sourceFiles,
      body,
      docsRepoPath: docsRepoPath ?? null,
    });
  },

  async explainScreenWithCli(
    repoPath: string,
    screenKey: string,
    elementName: string,
    scopePath: string | null,
    mode: ExplainMode,
    sourceFiles: string[],
    cliId: string,
    docsRepoPath?: string | null,
    model?: string | null
  ): Promise<ScreenMemoryNote> {
    if (!isTauriRuntime()) {
      const mockBody = `### ${elementName} (${mode})\n\n- **Context:** \`${screenKey}\`\n- **Mode:** \`${mode}\`\n- Generated preview note for browser dev mode.`;
      return this.saveScreenMemory(
        repoPath,
        screenKey,
        elementName,
        mode,
        sourceFiles,
        mockBody,
        docsRepoPath
      );
    }
    return invoke<ScreenMemoryNote>("explain_screen_with_cli", {
      repoPath,
      screenKey,
      elementName,
      scopePath,
      mode,
      sourceFiles,
      cliId,
      docsRepoPath: docsRepoPath ?? null,
      model: model?.trim() || null,
    });
  },

  async searchSystem(
    projectPaths: string[],
    query: string,
    kind?: string | null,
    limit = 24
  ): Promise<SystemSearchHit[]> {
    if (!isTauriRuntime()) {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      const repo = projectPaths[0] ?? "D:\\development\\dCosmos";
      const demo: SystemSearchHit[] = [
        {
          id: "demo_email",
          kind: "handler",
          title: "email()",
          subtitle: "email · src/index.ts:6",
          repoPath: repo,
          elementName: "cloudflare-email-worker",
          zone: "edge",
          handlerId: "src/index.ts::email::6",
          filePath: "src/index.ts",
          line: 6,
          score: 90,
        },
        {
          id: "demo_kv",
          kind: "binding",
          title: "ALLOWLIST_KV",
          subtitle: "KV · wrangler.toml",
          repoPath: repo,
          elementName: "cloudflare-email-worker",
          zone: "edge",
          handlerId: null,
          filePath: "wrangler.toml",
          line: null,
          score: 85,
        },
      ];
      return demo.filter(
        (h) => h.title.toLowerCase().includes(q) || h.subtitle.toLowerCase().includes(q)
      );
    }
    return invoke<SystemSearchHit[]>("search_system", {
      projectPaths,
      query,
      kind: kind ?? null,
      limit,
    });
  },

  async getWorkspaceCommitDrift(
    projectPaths: string[],
    archRepoPath?: string | null
  ): Promise<ImpactedArtifactReport> {
    if (!isTauriRuntime()) {
      return {
        projects: [],
        totalCommitsAhead: 0,
        totalImpactedArtifacts: 0,
        digestPath: null,
        syncedFiles: [],
        message: "All anchored architecture docs are up to date",
      };
    }
    return invoke<ImpactedArtifactReport>("get_workspace_commit_drift", {
      projectPaths,
      archRepoPath: archRepoPath ?? null,
    });
  },

  async syncImpactedArtifacts(
    projectPaths: string[],
    archRepoPath?: string | null
  ): Promise<ImpactedArtifactReport> {
    if (!isTauriRuntime()) {
      return {
        projects: [],
        totalCommitsAhead: 0,
        totalDirtyFiles: 0,
        totalImpactedArtifacts: 0,
        digestPath: ".dcosmos/system-digest.md",
        syncedFiles: [".dcosmos/system-digest.md"],
        message: "Synced .dcosmos/system-digest.md",
      };
    }
    return invoke<ImpactedArtifactReport>("sync_impacted_artifacts", {
      projectPaths,
      archRepoPath: archRepoPath ?? null,
    });
  },

  async getArchitecturePushStatus(
    projectPaths: string[],
    docsRepoPath: string
  ): Promise<ArchitecturePushStatus> {
    if (!isTauriRuntime()) return { key: "", projects: [] };
    return invoke<ArchitecturePushStatus>("get_architecture_push_status", {
      projectPaths,
      docsRepoPath,
    });
  },

  /** Returns whether the diagram changed. */
  async updateArchitectureWithCli(
    projectPaths: string[],
    docsRepoPath: string,
    cliId: string,
    model: string | null | undefined,
    includeLocal: boolean
  ): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    return invoke<boolean>("update_architecture_with_cli", {
      projectPaths,
      docsRepoPath,
      cliId,
      model: model?.trim() || null,
      includeLocal,
    });
  },

  async previewWorkingTreeImpact(
    projectPaths: string[]
  ): Promise<WorkingTreeImpactReport> {
    if (!isTauriRuntime()) {
      return {
        totalDirtyFiles: 0,
        dirtyFiles: [],
        nodeDeltas: [],
        logicDeltas: [],
        staleNotesIfCommitted: [],
        draftDocPreviews: [],
        ruleViolationCount: 0,
        hasUncommittedChanges: false,
        aiWipSummary: null,
        message: "Working tree is clean — canvas matches committed HEAD",
      };
    }
    return invoke<WorkingTreeImpactReport>("preview_working_tree_impact", {
      projectPaths,
    });
  },

  async explainWipWithCli(
    repoPath: string,
    cliId: string,
    model?: string | null
  ): Promise<string> {
    if (!isTauriRuntime()) {
      return "### WIP Preview Summary\n\nPreview mode — run inside the desktop app with a local AI CLI to generate an ephemeral `.git/dcosmos/wip-preview.md` summary.";
    }
    return invoke<string>("explain_wip_with_cli", {
      repoPath,
      cliId,
      model: model?.trim() || null,
    });
  },

  async readDocFile(repoPath: string, docRelPath: string): Promise<string> {
    if (!isTauriRuntime()) {
      return `# ${docRelPath}\n\nPreview content for **${docRelPath}** in \`${repoPath}\`.\n\n- Supports headings, lists, **bold**, *italic*, \`inline code\`, and fenced blocks.\n\n\`\`\`mermaid\nflowchart LR\n    ui["Desktop UI"] --> core["dcosmos-core"]\n\`\`\`\n`;
    }
    return invoke<string>("read_doc_file", { repoPath, docRelPath });
  },

  async listDocumentation(repoPath: string): Promise<DocLibrary> {
    if (!isTauriRuntime()) {
      const entry = (relPath: string, title: string) => ({
        relPath,
        title,
        description: null,
        format: "markdown" as const,
        order: null,
        sizeBytes: 400,
        modifiedMs: 0,
      });
      return {
        entries: [entry("README.md", "Sample project"), entry("docs/architecture.md", "Architecture")],
        truncated: false,
      };
    }
    return invoke<DocLibrary>("list_documentation", { repoPath });
  },

  async readDocumentation(repoPath: string, docRelPath: string): Promise<LibraryDoc> {
    if (!isTauriRuntime()) {
      const content = await dcosmosBridge.readDocFile(repoPath, docRelPath);
      return { relPath: docRelPath, format: "markdown", content, truncated: false, sizeBytes: content.length, modifiedMs: 0 };
    }
    return invoke<LibraryDoc>("read_documentation", { repoPath, docRelPath });
  },

  /** A `data:` URL of the first candidate that is an image in the project. */
  async readDocumentationImage(repoPath: string, candidates: string[]): Promise<string> {
    if (!isTauriRuntime()) throw new Error("Image not found");
    return invoke<string>("read_documentation_image", { repoPath, candidates });
  },

  async searchDocumentation(repoPath: string, query: string): Promise<LibraryHit[]> {
    if (!isTauriRuntime()) return [];
    return invoke<LibraryHit[]>("search_documentation", { repoPath, query });
  },

  async openDocumentationFile(repoPath: string, docRelPath: string): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("open_documentation_file", { repoPath, docRelPath });
  },

  async openDocumentationLink(url: string): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("open_documentation_link", { url });
  },

  async openSystemWindow(repoPath?: string | null): Promise<string> {
    if (!isTauriRuntime()) {
      const qs = new URLSearchParams({
        detachedSystem: "1",
        ...(repoPath ? { repo: repoPath } : {}),
      });
      if (typeof window !== "undefined") {
        window.open(`/?${qs.toString()}`, "_blank", "width=1160,height=780");
      }
      return "browser-system-popup";
    }
    return invoke<string>("open_system_window", { repoPath: repoPath ?? null });
  },

  async openDocWindow(repoPath: string, docRelPath: string): Promise<string> {
    if (!isTauriRuntime()) {
      const qs = new URLSearchParams({
        detachedDoc: "1",
        repo: repoPath,
        doc: docRelPath,
      });
      if (typeof window !== "undefined") {
        window.open(`/?${qs.toString()}`, "_blank", "width=860,height=740");
      }
      return "browser-doc-popup";
    }
    return invoke<string>("open_doc_window", { repoPath, docRelPath });
  },

  async openCanvasWindow(
    repoPath: string,
    lens: DiagramLens,
    scope?: string | null,
    title?: string
  ): Promise<string> {
    if (!isTauriRuntime()) {
      const qs = new URLSearchParams({
        detached: "1",
        repo: repoPath,
        lens,
        ...(scope ? { scope } : {}),
      });
      if (typeof window !== "undefined") {
        window.open(`/?${qs.toString()}`, "_blank", "width=1040,height=720");
      }
      return "browser-popup";
    }
    return invoke<string>("open_canvas_window", {
      repoPath,
      lens,
      scope: scope ?? null,
      title: title ?? null,
    });
  },

  async updaterAppVersion(): Promise<string> {
    if (!isTauriRuntime()) {
      return "0.4.0";
    }
    return invoke<string>("updater_app_version");
  },

  async updaterCheck(force = false): Promise<AvailableRelease | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    return invoke<AvailableRelease | null>("updater_check", { force });
  },

  async updaterInstallAndRestart(release: AvailableRelease): Promise<void> {
    if (!isTauriRuntime()) {
      throw new Error("Auto-update requires the desktop Tauri runtime.");
    }
    return invoke<void>("updater_install_and_restart", { release });
  },

  async onUpdaterProgress(
    cb: (payload: UpdateProgressEvent) => void
  ): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      return () => {};
    }
    return listen<UpdateProgressEvent>("updater-progress", (ev) => {
      cb(ev.payload);
    });
  },

  async onWorkspaceDelta(
    cb: (payload: { repoRoot: string; changedPaths: string[]; timestampMs: number }) => void
  ): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      return () => {};
    }
    return listen("dcosmos://workspace-delta", (ev) => {
      cb(ev.payload as { repoRoot: string; changedPaths: string[]; timestampMs: number });
    });
  },

  async listWorkspaceEndpoints(
    repoPaths: string[],
    query?: string
  ): Promise<WorkspaceEndpointSummary[]> {
    if (!isTauriRuntime()) {
      const mock: WorkspaceEndpointSummary[] = [
        {
          id: "ep_mock_login",
          repoPath: repoPaths[0] ?? "D:\\development\\dCosmos",
          elementName: "backend",
          handlerId: "src/auth.controller.ts::POST /v1/auth/login::12",
          name: "POST /v1/auth/login",
          triggerKind: "http",
          filePath: "src/auth.controller.ts",
          lineStart: 12,
          lineEnd: 48,
          summary: "36 lines · 3 awaits · 2 branches",
          bindings: ["DB", "AUTH_KV"],
          zone: "cloud",
        },
        {
          id: "ep_mock_email",
          repoPath: repoPaths[0] ?? "D:\\development\\dCosmos",
          elementName: "email-worker",
          handlerId: "src/index.ts::email::8",
          name: "email",
          triggerKind: "email",
          filePath: "src/index.ts",
          lineStart: 8,
          lineEnd: 42,
          summary: "34 lines · 2 awaits · 1 branches",
          bindings: ["EMAIL_QUEUE", "ALLOWLIST_KV"],
          zone: "edge",
        },
      ];
      const q = query?.trim().toLowerCase();
      return q
        ? mock.filter((m) =>
            `${m.elementName} ${m.name} ${m.triggerKind} ${m.bindings.join(" ")}`
              .toLowerCase()
              .includes(q)
          )
        : mock;
    }
    return invoke<WorkspaceEndpointSummary[]>("list_workspace_endpoints", {
      repoPaths,
      query: query ?? null,
    });
  },

  async scanSystemInventory(repoPaths: string[]): Promise<SystemInventory | null> {
    if (!isTauriRuntime()) return null;
    return invoke<SystemInventory>("scan_system_inventory", { repoPaths });
  },

  async scanProjectCloud(repoPath: string): Promise<ProjectCloud> {
    if (!isTauriRuntime()) {
      const inventory = { units: [], components: [], links: [], truncated: false };
      return { targets: [], pipelines: [], images: [], environments: [], inventory, truncated: false };
    }
    return invoke<ProjectCloud>("scan_project_cloud", { repoPath });
  },

  async scanDeployments(paths: string[]): Promise<Deployment[]> {
    if (!isTauriRuntime()) return [];
    return invoke<Deployment[]>("scan_deployments", { paths });
  },

  async scanDataFlow(repoPaths: string[]): Promise<DataFlow | null> {
    if (!isTauriRuntime()) return null;
    return invoke<DataFlow>("scan_data_flow", { repoPaths });
  },

  async listRepoChanges(
    repoPaths: string[],
    diffScope: DiffScope = "wip"
  ): Promise<RepoChangeSummary[]> {
    if (!isTauriRuntime()) return [];
    return invoke<RepoChangeSummary[]>("list_repo_changes", { repoPaths, diffScope });
  },

  async listImpactedJourneys(
    repoPaths: string[],
    diffScope: DiffScope = "wip"
  ): Promise<ImpactedJourneySummary[]> {
    if (!isTauriRuntime()) return [];
    return invoke<ImpactedJourneySummary[]>("list_impacted_journeys", {
      repoPaths,
      diffScope,
    });
  },

  async listSavedJourneys(repoPath: string): Promise<SavedJourneyDoc[]> {
    if (!isTauriRuntime()) return [];
    return invoke<SavedJourneyDoc[]>("list_saved_journeys", { repoPath });
  },

  async openJourneyWindow(opts: {
    repoPath?: string | null;
    workspacePaths?: string[];
    entryNodeId?: string | null;
    entryHandlerId?: string | null;
    initialTab?: "impacted" | "routes" | "system" | "saved" | null;
    diffScope?: DiffScope | null;
  }): Promise<void> {
    if (!isTauriRuntime()) {
      const qs = new URLSearchParams({ detachedJourney: "1" });
      if (opts.repoPath) qs.set("repo", opts.repoPath);
      if (opts.entryNodeId) qs.set("entryNode", opts.entryNodeId);
      if (opts.entryHandlerId) qs.set("entryHandler", opts.entryHandlerId);
      if (opts.initialTab) qs.set("tab", opts.initialTab);
      if (opts.diffScope) qs.set("scope", opts.diffScope);
      window.open(`${window.location.pathname}?${qs.toString()}`, "_blank");
      return;
    }
    await invoke("open_journey_window", {
      repoPath: opts.repoPath ?? null,
      workspacePaths: opts.workspacePaths ?? [],
      entryNodeId: opts.entryNodeId ?? null,
      entryHandlerId: opts.entryHandlerId ?? null,
      initialTab: opts.initialTab ?? null,
      diffScope: opts.diffScope ?? null,
    });
  },

  async saveJourneyDoc(
    repoPath: string,
    id: string,
    content: string
  ): Promise<string> {
    if (!isTauriRuntime()) {
      return `.dcosmos/journeys/${id}.md`;
    }
    return invoke<string>("save_journey_doc", { repoPath, id, content });
  },

  async onDebugLog(
    cb: (payload: { timestampMs: number; source: string; level: string; message: string }) => void
  ): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      return () => {};
    }
    return listen("dcosmos://debug-log", (ev) => {
      cb(
        ev.payload as {
          timestampMs: number;
          source: string;
          level: string;
          message: string;
        }
      );
    });
  },
};
