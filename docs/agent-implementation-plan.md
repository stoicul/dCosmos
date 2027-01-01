# sCosmos — Autonomous Multi-Agent Implementation Plan

**Document:** `docs/agent-implementation-plan.md`  
**Purpose:** Execution-ready engineering specification for coding agents building **sCosmos** from scratch to v1.0 parity across **Windows (`windows/`)**, **macOS (`macos/`)**, and **Headless CI (`dcosmos-cli`)**.  
**Reference Sibling Projects:** Inspect local sibling directories `../gCosmos`, `../tCosmos`, and `../LocalCosmos` whenever replicating Cosmos Suite brand marks (`+32°` orbital ring), 15 theme presets, settings modals, window backdrops, or build scripts.

---

## 1. Mandatory Agent Ground Rules (Read Before Writing Any Code)

1. **NO Cross-Platform Rust/Swift FFI Coupling ([ADR-001](adr/ADR-001-stack-and-architecture.md)):**
   - **`windows/`** is a 100% self-contained **Rust Cargo Workspace + Tauri 2 (WebView2) + React 18 + TypeScript + Zustand** app (plus the cross-platform `dcosmos-cli` crate).
   - **`macos/`** is a 100% standalone **Swift 5.9+ (`Package.swift`, `macOS 13+`) + SwiftUI + AppKit + CoreGraphics** app with **ZERO external Swift Package Manager dependencies** and **ZERO Rust / UniFFI / XCFramework bridges**.
   - Both editions interoperate strictly through the **Shared On-Disk Contract** (Section 2). Never add `uniffi`, `cbindgen`, or Xcode/Cargo cross-build hooks linking `macos/` to `windows/`.
2. **Git & Release Safety (Cosmos Suite Rule):**
   - **NEVER** execute `git commit`, `git push`, `git tag`, or `gh release` unless the user explicitly instructs you to commit, push, or release. Leave verified changes in the working tree.
3. **Mandatory Post-Task Verification Gates:**
   - **Whenever modifying `windows/`:**
     1. `cd windows; cargo test --workspace --exclude dcosmos-desktop`
     2. `cd windows/apps/desktop; npm run typecheck; if ($LASTEXITCODE -ne 0) { exit 1 }; npm test; if ($LASTEXITCODE -ne 0) { exit 1 }; npm run build`
     3. `cd windows; cargo check -p dcosmos-desktop`
     4. Release binary verification (when UI/Tauri tasks complete): `cd windows/apps/desktop; npm run tauri build` (if `dcosmos-desktop.exe` is running and locked, ask the user to close it; never force-kill user processes).
   - **Whenever modifying `macos/` (on a macOS host):**
     1. `cd macos && swift test`
     2. `cd macos && swift build && sh ./scripts/build_app.sh`
4. **Strict Performance Guardrails ([ADR-003](adr/ADR-003-realtime-agent-tracking-ci-sync-and-resource-efficiency.md)):**
   - **Zero Polling Loops:** Never use `setInterval` or `sleep`-loop polling to scan source files or `git status`. Use OS kernel FS notifications (`notify` / `ReadDirectoryChangesW` on Windows; `FSEventStream` on macOS) with a `200 ms` debounce window.
   - **Low Memory:** Free syntax trees/token buffers immediately after extracting structural symbols/edges. Never store raw file contents or multi-megabyte ASTs in React/Zustand or Swift `@Published` state.
   - **Zero Mermaid.js Browser Dependency:** Do **not** install `mermaid`, `dagre`, `elkjs`, or `cytoscape` in `windows/apps/desktop/package.json`. All Mermaid parsing, layout math, and SVG export happen natively in Rust (`windows/crates/`) and Swift (`macos/Sources/dCosmosCore/`).

---

## 2. Shared On-Disk & Wire Contracts (Single Source of Truth)

Both `windows/` (Rust/TS) and `macos/` (Swift) MUST implement these exact schemas and grammars so mixed-OS teams and Linux GitHub Actions runners produce byte-compatible files.

### 2.1 Mermaid `%% @dcosmos` Directive Grammar (Inside `.md`, `.mdx`, `.mmd`)

All managed diagrams are **100% valid standard Mermaid**. sCosmos metadata lives exclusively inside `%%` Mermaid comment lines:

```mermaid
flowchart LR
    %% @dcosmos-sync id="core-arch" lens="c4-container" scope="windows/crates" orbit="container"
    ui["Desktop UI\n(React 18 + Canvas)"] --> ipc["Tauri IPC Bridge"]
    ipc --> extract["Extractor Engine\n(dcosmos-extract)"]
    extract --> cache[("SQLite Symbol Cache")]

    %% @dcosmos-bind ui path="windows/apps/desktop/src" kind="container" anchor="120.0,180.0" pinned="true"
    %% @dcosmos-bind ipc path="windows/apps/desktop/src-tauri/src" kind="ipc" anchor="380.0,180.0"
    %% @dcosmos-bind extract path="windows/crates/dcosmos-extract" kind="crate" anchor="640.0,180.0"
    %% @dcosmos-bind cache path=".git/dcosmos/index.db" kind="datastore" anchor="900.0,180.0"
```

**Parser Rules for Agents:**
1. `%% @dcosmos-sync key="value" ...` marks a fenced ` ```mermaid ` block as **Managed** by sCosmos:
   - `id`: Stable block identifier within the doc file.
   - `lens`: `"c4-context" | "c4-container" | "c4-component" | "sequence" | "er" | "state" | "dataflow" | "blast-radius" | "runtime"`.
   - `scope`: Optional repo-relative glob or folder prefix (e.g., `"crates/auth"`, `"src/api"`).
   - `mode`: `"auto"` (sync all discovered nodes in scope) or `"curated"` (update statuses/edges only for explicitly listed nodes).
2. `%% @dcosmos-bind <nodeId> path="..." symbol="..." kind="..." anchor="x,y" pinned="true|false"` binds a Mermaid node ID to repo code paths/symbols and records its last stable `(x, y)` layout anchor.
3. Any fenced ` ```mermaid ` block **without** `%% @dcosmos-sync` is **Unmanaged (Read-Only Visualization)**: sCosmos renders it at 60/120fps and checks its referenced paths for drift, **never** rewriting it unless the user clicks *"Convert to Managed Block"*.

### 2.2 Workspace Configuration (`.dcosmos/config.toml` & `.dcosmos/rules.toml`)

Optional repo-committed config (auto-created with sensible defaults only when the user saves workspace rules or exclusions):

```toml
# .dcosmos/config.toml
version = 1
anchor_storage = "inline" # "inline" (%% @dcosmos-bind comments) | "sidecar" (.dcosmos/anchors.json)
docs_roots = ["docs", "src/content/docs", "README.md", "ARCHITECTURE.md"]
ignore_globs = ["**/fixtures/**", "**/generated/**", "**/*.min.js"]

[sync]
auto_write_on_quiet_ms = 0 # 0 = queue in Drift Inbox (safe default); >0 = auto-splice after quiet window
git_hook = "none"          # "none" | "pre-push" | "post-commit"

# .dcosmos/rules.toml
[[forbid_dependency]]
id = "no-ui-to-db"
from = "apps/desktop/src/features/**"
to = "crates/dcosmos-cache/**"
reason = "UI features must communicate strictly through bridge/dcosmosBridge.ts and Tauri IPC."
```

### 2.3 Canonical Data Models (`serde` Rust ↔ TypeScript IPC ↔ Swift `Codable`)

Use exact `camelCase` JSON serialization across Rust (`#[serde(rename_all = "camelCase")]`), TypeScript (`bridge/types.ts`), and Swift (`Codable`):

```typescript
export type DiagramLens =
  | "c4Context"
  | "c4Container"
  | "c4Component"
  | "c4Code"
  | "sequence"
  | "entityRelation"
  | "stateMachine"
  | "dataflow"
  | "blastRadius"
  | "runtime";

export type NodeKind =
  | "actor"
  | "externalSystem"
  | "container"
  | "crateOrPackage"
  | "module"
  | "routeOrEndpoint"
  | "ipcCommand"
  | "dbTable"
  | "stateNode"
  | "queueOrTopic";

export type DiffState = "unchanged" | "added" | "modified" | "removed";

export interface BlueprintNode {
  id: string;                  // Deterministic slug, e.g. "crate_dcosmos_extract"
  parentId: string | null;     // For C4 hierarchical grouping / semantic zoom
  kind: NodeKind;
  label: string;
  subtitle: string | null;     // e.g. "Rust Crate · 14 symbols" or "POST /api/v1/tokens"
  boundPaths: string[];        // Repo-relative forward-slash paths
  symbolName: string | null;
  lineRange: [number, number] | null;
  // Pre-computed layout geometry (computed in Rust on Windows, Swift on macOS)
  x: number;
  y: number;
  width: number;
  height: number;
  pinned: boolean;
  // Live telemetry & diff overlays
  diffState: DiffState;
  contractDeltaSummary: string | null; // e.g. "+2 fields, ~verifyToken signature"
  activeAgentIds: string[];            // Non-empty triggers pulsing Starlight Gold halo
  driftWarningCount: number;
  activeRuntimePort: number | null;    // Populated by Runtime Topology scanner
}

export interface BlueprintEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: "imports" | "calls" | "ipc" | "http" | "readsWrites" | "foreignKey" | "transitionsTo" | "publishes";
  label: string | null;
  points: Array<[number, number]>; // Pre-routed orthogonal/spline waypoints
  diffState: DiffState;
  violatesRuleId: string | null;   // Lights edge up in Coral-Red if non-null
}

export interface BlueprintGraph {
  repoRoot: string;
  lens: DiagramLens;
  scope: string | null;
  baseRef: string;                 // e.g. "HEAD" or "main"
  generatedAtMs: number;
  computeDurationMs: number;
  nodes: BlueprintNode[];
  edges: BlueprintEdge[];
  sequenceSteps: SequenceStep[];   // Populated when lens === "sequence"
  erColumns: Record<string, ErColumnSpec[]>; // Keyed by node.id when lens === "entityRelation"
}

export interface AgentStreamOverlay {
  agentId: string;                 // e.g. "wt:feat-auth" or "mcp:claude-1"
  label: string;                   // e.g. "Worktree feat/auth" or "Claude Code (MCP)"
  source: "worktree" | "process" | "mcp";
  worktreePath: string;
  branchName: string | null;
  declaredIntent: string | null;   // Populated via dcosmos-mcp report_agent_focus
  touchedNodeIds: string[];
  dirtyFileCount: number;
  lastActivityAtMs: number;
}

export interface DocTargetSummary {
  relPath: string;                 // e.g. "src/content/docs/architecture.mdx"
  framework: "markdown" | "astroStarlight" | "mdx" | "vitepress" | "docusaurus" | "mkdocs" | "adr";
  title: string;
  managedBlockCount: number;
  driftedBlockCount: number;
  brokenRefs: Array<{
    line: number;
    rawRef: string;
    reason: "missingFile" | "renamedSymbol" | "staleRoute" | "staleSchema";
    suggestedReplacement: string | null;
  }>;
}
```

### 2.4 Local MCP Server Tool Contract (`dcosmos-mcp`)

Exposes JSON-RPC 2.0 over `--mcp-stdio` (and optional `127.0.0.1:<port>` SSE/HTTP) with 4 fast deterministic tools:
1. `get_system_blueprint({ lens?, scope?, maxNodes? })` → Returns clean Mermaid + compact node-to-path table (`< 15 ms`).
2. `get_blast_radius({ paths: string[] })` → Returns upstream callers, downstream dependents, affected Astro/Markdown doc files, and any `.dcosmos/rules.toml` constraints.
3. `report_agent_focus({ agentName, taskSummary, targetPaths: string[] })` → Broadcasts live intent to the open sCosmos desktop UI immediately via `.git/dcosmos/agent-intents.jsonl` (watched by both Windows and macOS apps with zero IPC socket fragility!).
4. `sync_managed_docs({ dryRun: boolean, paths?: string[] })` → Runs surgical Mermaid block updates and returns unified diffs or updated file counts.

---

## 3. Parallel Agent Workstreams & File Ownership Matrix

To run **2 to 4 coding agents simultaneously without merge conflicts**, assign each agent a strictly isolated directory tree:

| Workstream ID | Assigned Agent Role | Exclusive File Ownership | Forbidden Paths |
| :--- | :--- | :--- | :--- |
| **WS-ROOT** | Repo & CI Architect | `README.md`, `AGENTS.md`, `CHANGELOG.md`, `.gitignore`, `assets/**`, `.github/workflows/**` | `windows/**`, `macos/**` |
| **WS-WIN-CORE** | Rust Systems & CLI Engineer | `windows/Cargo.toml`, `windows/crates/**` (`dcosmos-core`, `dcosmos-extract`, `dcosmos-cache`, `dcosmos-layout`, `dcosmos-mermaid`, `dcosmos-docs`, `dcosmos-git`, `dcosmos-watcher`, `dcosmos-mcp`, `dcosmos-cli`) | `windows/apps/**`, `macos/**` |
| **WS-WIN-APP** | Windows Tauri & Canvas UI Engineer | `windows/README.md`, `windows/apps/desktop/**` (Tauri `src-tauri` command bindings + React 18 + TS + Zustand + 2D Canvas UI) | `windows/crates/**` *(read-only)*, `macos/**` |
| **WS-MAC** | macOS Native Swift Engineer | `macos/**` (`Package.swift`, `Sources/dCosmosCore/**`, `Sources/dCosmos/**`, `Tests/**`, `scripts/**`) | `windows/**` |

> **Parallel Execution Rule:** Once **Phase 0 (`WS-ROOT` + Section 2 types)** is laid down, **`WS-WIN-CORE`**, **`WS-WIN-APP`** (using mock `dcosmosBridge.ts` fixtures until `WS-WIN-CORE` Phase 1 finishes), and **`WS-MAC`** can execute **100% in parallel**!

---

## 4. Target Repository File Blueprint

### 4.1 Windows Edition (`windows/`)

```text
windows/
  Cargo.toml
  README.md
  crates/
    dcosmos-core/          # Canonical BlueprintGraph, Node/Edge types, C4 rollup, rule checker, diff math
      Cargo.toml
      src/
        lib.rs
        models.rs
        c4_rollup.rs
        arch_diff.rs
        rules.rs
    dcosmos-cache/         # SIMD blake3 file hasher + rusqlite WAL symbol/edge persistence
      Cargo.toml
      src/lib.rs
    dcosmos-extract/       # Incremental Tree-sitter + fast lexical extractors (Rust, TS/JS, Py, Go, C#, Swift, SQL, Prisma, OpenAPI)
      Cargo.toml
      src/
        lib.rs
        rust_lang.rs
        ts_js_lang.rs
        python_lang.rs
        go_lang.rs
        schema_sql_prisma.rs
        routes_ipc.rs
    dcosmos-layout/        # Deterministic Incremental Anchored Sugiyama + Orthogonal Edge Router + Glyph Width Table
      Cargo.toml
      src/
        lib.rs
        sugiyama.rs
        orthogonal.rs
        text_metrics.rs
    dcosmos-mermaid/       # Native Rust Mermaid parser + emitter + %% @dcosmos directive codec + deterministic SVG exporter
      Cargo.toml
      src/
        lib.rs
        parser.rs
        emitter.rs
        directives.rs
        svg_render.rs
    dcosmos-docs/          # Astro Starlight (.mdx), VitePress, Docusaurus, Markdown & ADR detector + surgical byte-range splicer + drift scanner
      Cargo.toml
      src/
        lib.rs
        frameworks.rs
        splicer.rs
        drift.rs
    dcosmos-git/           # gitoxide (gix) fast repo, branch, commit tree, and linked worktree delta inspector
      Cargo.toml
      src/lib.rs
    dcosmos-watcher/       # notify (ReadDirectoryChangesW) + ignore crate filter + 200ms sliding coalescer + Below-Normal thread QoS
      Cargo.toml
      src/lib.rs
    dcosmos-mcp/           # JSON-RPC 2.0 stdio MCP server + .git/dcosmos/agent-intents.jsonl writer/reader
      Cargo.toml
      src/lib.rs
    dcosmos-cli/           # Standalone static CLI (`dcosmos probe | check | diff | sync | export | mcp`) for Git hooks & CI
      Cargo.toml
      src/main.rs
  apps/
    desktop/
      package.json         # React 18, Zustand 5, Lucide-React, @tauri-apps/api 2.2, Vite 6, Vitest, TypeScript 5.7 (NO mermaid.js!)
      tsconfig.json
      vite.config.ts
      index.html
      src/
        main.tsx
        App.tsx
        bridge/
          types.ts         # Exact mirror of dcosmos-core serde structs
          dcosmosBridge.ts # Typed invoke() + Tauri event listeners + mock fallback for Vitest
        stores/
          appStore.ts
          appStore.test.ts
        components/
          BrandLogo.tsx            # Observatory "d" mark (+32° orbital ring, Blueprint Indigo #6366F1 + Starlight Gold #FACC15)
          AmbientEffectOverlay.tsx # Matches gCosmos ambient modes
        features/
          projects/
            ProjectsSidebar.tsx    # Collapsible workspace scanner (Ctrl+B) with drift & active-agent badges
            ProjectTabBar.tsx      # Repo + linked worktree tabs
          canvas/
            BlueprintCanvas.tsx    # 60/120fps HTML5 2D Canvas (pan, pinch/wheel C4 semantic zoom, node drag-pin, hit-testing, LOD)
            OrbitBreadcrumbBar.tsx # Context -> Container -> Component -> Code switcher + Zen Zoom (Ctrl+Shift+Z)
            MinimapOverlay.tsx
          radar/
            AgentRadarBar.tsx      # Live pulsing worktree & MCP agent stream pills + 1-click open in tCosmos / gCosmos / Explorer
          lenses/
            LensRail.tsx           # 7 system-design scenario lenses
            SequenceCanvasView.tsx # Dedicated lifeline & IPC/HTTP arrow renderer
            SchemaErInspector.tsx  # Table column / FK diff drawer
          diff/
            ArchDiffToolbar.tsx    # WT vs HEAD, Branch vs Base, Commit Time-Slider, Rule Violations badge
          docs-studio/
            DocsInspectorPane.tsx  # Astro Starlight / MDX / Markdown tree, Managed Block preview, Surgical Patch Diff & Drift Inbox
          automation/
            CiHooksModal.tsx       # 1-click local Git hook toggle & .github/workflows/dcosmos-docs.yml generator
          diagnostics/
            DocsDoctorModal.tsx    # Repo health score, dead links, index latency, MCP status
          palette/
            CommandPalette.tsx     # Ctrl+K universal action & symbol jumper
          settings/
            SettingsModal.tsx      # Ctrl+, (15 Cosmos themes, Mica/Acrylic backdrop, per-project overrides, sync preferences)
            themes.ts
        styles/
          app.css
      src-tauri/
        Cargo.toml
        tauri.conf.json
        capabilities/default.json
        src/
          main.rs
          lib.rs           # Wires dcosmos-* crates into async Tauri commands & workspace watcher events
```

### 4.2 macOS Edition (`macos/`)

```text
macos/
  Package.swift            # swift-tools-version: 5.9, macOS(.v13), ZERO external dependencies!
  README.md
  Assets/
    AppIcon.icns
    AppIcon.iconset/
  scripts/
    generate_icon.swift    # CoreGraphics generator for Observatory "d" Indigo-Gold iconset
    build_app.sh           # Bundles .build/release/dCosmos into dCosmos.app with Info.plist & entitlements
    install.sh             # Copies dCosmos.app to /Applications
    test.sh
  Sources/
    dCosmosCore/
      Models/
        BlueprintModels.swift      # Codable structs matching Section 2.3 1:1
      Theme/
        ThemeEngine.swift          # 15 Cosmos themes + custom accent swatches + surface opacity
      Engine/
        WorkspaceWatcher.swift     # FSEventStream + .gitignore glob filter + 200ms DispatchWorkItem coalescer (QoS .utility)
        GitWorktreeReader.swift    # Safe arg-array Foundation.Process `git` status/worktree/diff tree reader
        PolyglotExtractor.swift    # Fast zero-dep Swift structural scanner (Rust, TS/JS, Swift, Py, Go, SQL, Prisma, OpenAPI) + SHA256/SQLite3 C-API cache
        BlueprintLayoutEngine.swift# Incremental Anchored Sugiyama + Orthogonal Router in pure Swift
        MermaidCodec.swift         # Bidirectional Mermaid + %% @dcosmos directive parser/emitter + SVG exporter
        DocSurgicalSplicer.swift   # Astro Starlight (.mdx) & Markdown UTF-8 byte-range splicer + drift detector
        McpStdioServer.swift       # Native Swift JSON-RPC 2.0 MCP mode (`dCosmos --mcp-stdio`) + agent-intents.jsonl reader
        DoctorEngine.swift         # Docs Doctor health & broken-reference auditor
        SettingsStore.swift
    dCosmos/
      App/
        dCosmosApp.swift           # CLI flag interceptor (--check, --sync, --doctor, --mcp-stdio) + WindowGroup + MenuBarExtra
      Store/
        ObservatoryStore.swift     # @MainActor ObservableObject driving live BlueprintGraph & Drift Inbox
      Components/
        BrandLogo.swift
        BadgePill.swift
        CosmosControls.swift
        VisualEffectBackground.swift # NSVisualEffectView macOS vibrancy
        AmbientEffectOverlay.swift
      Views/
        ObservatoryView.swift      # 3-pane split layout + Zen Zoom (Cmd+Shift+Z) + Cmd+K Command Palette
        Projects/
          ProjectsSidebarView.swift
          ProjectTabBarView.swift
        Canvas/
          BlueprintCanvasView.swift # SwiftUI Canvas / CoreGraphics 60/120fps renderer + magnification gesture C4 semantic zoom
        Radar/
          AgentRadarBarView.swift
        DocsStudio/
          DocsStudioInspectorView.swift
        Modals/
          CiHooksModalView.swift
          DocsDoctorModalView.swift
        Settings/
          SettingsModalView.swift
  Tests/
    dCosmosTests/
      MermaidCodecTests.swift
      DocSurgicalSplicerTests.swift
      PolyglotExtractorTests.swift
      BlueprintLayoutTests.swift
```

---

## 5. Detailed Phase-by-Phase Tasks for Executing Agents

### Phase 0: Repository Foundation, Contracts & Benchmarks

#### Task `P0.1` — Root Workspace & Cosmos Governance (`WS-ROOT`)
- **Files:** `.gitignore`, `AGENTS.md`, `README.md`, `CHANGELOG.md`, `assets/brand/logo-spec.md`.
- **Implementation Details:**
  - Model `AGENTS.md` directly after `../gCosmos/AGENTS.md` and `../tCosmos/AGENTS.md` documenting both `windows/` and `macos/` verification gates and the strict no-auto-commit rule.
  - Configure `.gitignore` to exclude `windows/target/`, `windows/apps/desktop/node_modules/`, `windows/apps/desktop/dist/`, `macos/.build/`, `macos/*.app`, `.DS_Store`, and `.dcosmos/cache/`.
- **Acceptance Gate:** Root files exist and links to `docs/` resolve cleanly.

#### Task `P0.2` — Rust Workspace Skeleton, Core Domain & `blake3` SQLite Cache (`WS-WIN-CORE`)
- **Depends On:** `P0.1`
- **Files:** `windows/Cargo.toml`, `windows/crates/dcosmos-core/**`, `windows/crates/dcosmos-cache/**`.
- **Implementation Details:**
  - Create Cargo workspace (`resolver = "2"`, `edition = "2021"`). Pin core dependencies: `serde`, `serde_json`, `thiserror`, `blake3`, `rusqlite` (`features = ["bundled"]`), `ignore`, `globset`, `toml`, `clap`.
  - Implement `BlueprintGraph`, `BlueprintNode`, `BlueprintEdge`, `AgentStreamOverlay`, `DocTargetSummary` in `dcosmos-core` with `#[serde(rename_all = "camelCase")]`.
  - Implement `c4_rollup.rs` (collapses file/symbol nodes into `Module` → `Crate/Package` → `Container` capsules with aggregated edge weights and bubbled-up `diffState` / `activeAgentIds`) and `rules.rs` (`.dcosmos/rules.toml` glob boundary evaluator).
  - Implement `dcosmos-cache`: stores `(rel_path, blake3_hash, mtime_ns, extracted_symbols_json, extracted_edges_json)` in SQLite with `PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;`.
- **Mandatory Tests:** Unit tests verifying C4 rollup bubbles `DiffState::Modified` and active agent IDs up to parent containers, rule violation detection, and `< 20 ms` warm cache hit for 5,000 synthetic file records.
- **Verification Gate:** `cd windows; cargo test -p dcosmos-core -p dcosmos-cache`

---

### Phase 1: Diagram Engine — Mermaid Codec, Anchored Layout & 60/120fps Canvas

#### Task `P1.1` — Bidirectional Rust Mermaid Codec & Deterministic SVG Exporter (`WS-WIN-CORE`)
- **Depends On:** `P0.2`
- **Files:** `windows/crates/dcosmos-mermaid/**`.
- **Implementation Details:**
  - Write a zero-regex-backtracking hand-rolled lexer/parser supporting Mermaid `flowchart` (`TD`/`TB`/`LR`/`RL`, subgraphs, node shapes `[]`, `()`, `[()]`, `{}`), `sequenceDiagram`, `erDiagram`, `stateDiagram-v2`, and `C4Context`/`C4Container`/`C4Component`.
  - Parse `%% @dcosmos-sync` and `%% @dcosmos-bind` comments into `BlueprintGraph` metadata without failing on unknown comments.
  - Write a deterministic Mermaid emitter (`emit_mermaid(&BlueprintGraph) -> String`) producing stable, sorted, human-clean Mermaid + `%% @dcosmos-bind` anchor lines.
  - Write a pure-Rust `svg_render.rs` emitter converting laid-out `BlueprintGraph` geometry directly into crisp standalone `<svg>` (Observatory Dark & Light themes) for CI PR artifacts—requiring zero browser!
- **Mandatory Tests:** Round-trip property tests (`parse -> emit -> parse` AST equivalence), valid rendering of Astro/GitHub sample Mermaid blocks, and unrecognized Mermaid pass-through safety.
- **Verification Gate:** `cd windows; cargo test -p dcosmos-mermaid`

#### Task `P1.2` — Incremental Anchored Sugiyama & Orthogonal Layout Engine (`WS-WIN-CORE`)
- **Depends On:** `P0.2`
- **Files:** `windows/crates/dcosmos-layout/**`.
- **Implementation Details:**
  - **`text_metrics.rs`:** Pre-computed character width lookup table for `Inter` (labels) and `JetBrains Mono` (subtitles/types) so node `(width, height)` sizing needs zero DOM calls.
  - **`sugiyama.rs`:**
    1. Cycle breaking via greedy feedback-arc reversal.
    2. Longest-path + network-simplex rank assignment respecting `pinned` or previously anchored node ranks.
    3. **Anchored Barycenter Crossing Minimization:** Blend neighbor barycenter (`0.65`) with the node's previous normalized coordinate (`0.35`, or `1.0` if `pinned == true`). **Critical invariant:** Adding 1 new node to a 50-node graph MUST move `< 15%` of unaffected sibling nodes beyond their immediate local spacing adjustment!
  - **`orthogonal.rs`:** Manhattan/rounded-corner edge waypoint router avoiding node bounding-box intersections.
- **Mandatory Tests:** Layout benchmark test (`1,000 nodes, 2,200 edges` lays out in `< 25 ms` in release/test mode) + **Stability Regression Test** asserting existing unpinned nodes shift minimally when 1 leaf node is inserted.
- **Verification Gate:** `cd windows; cargo test -p dcosmos-layout`

#### Task `P1.3` — Windows Tauri 2 Host & 60/120fps Hardware Blueprint Canvas (`WS-WIN-APP`)
- **Depends On:** `P0.2` (can start immediately against `bridge/types.ts` mock graph, then wire `src-tauri` once `P1.1`/`P1.2` pass)
- **Files:** `windows/apps/desktop/**`.
- **Implementation Details:**
  - Replicate Cosmos Suite shell ergonomics from `../gCosmos/windows/apps/desktop`:
    - `BrandLogo.tsx`: Observatory `d` emblem (`+32°` tilted orbital ring, Dark Navy `#121726`, Blueprint Indigo `#6366F1` -> `#818CF8`, Starlight Gold `#FACC15` orbital spark).
    - `themes.ts` & `SettingsModal.tsx`: 15 presets (`Cosmos Observatory`, `Blueprint Midnight`, `Starlight Daylight`, `Developer`, etc.), Win11 Mica/Acrylic toggle, custom accent picker.
    - `ProjectsSidebar.tsx` (`Ctrl+B`) + `ProjectTabBar.tsx` + `CommandPalette.tsx` (`Ctrl+K`) + Zen Zoom (`Ctrl+Shift+Z`).
  - **`BlueprintCanvas.tsx`:**
    - Render onto a HiDPI (`devicePixelRatio`-scaled) `<canvas>` using `requestAnimationFrame` dirty-flag rendering (**`0%` GPU/CPU redraw when camera and graph are stationary!**).
    - Spatial hash / quadtree viewport culling + hit-testing for hover cards, node click selection, and drag-to-pin (`onNodePin(nodeId, x, y)`).
    - Smooth wheel/pinch **Semantic Zoom**: crossing zoom thresholds (`0.35x`, `0.75x`, `1.6x`) seamlessly transitions across C4 `Context → Container → Component → Code` orbits!
- **Mandatory Tests:** Vitest store tests (`appStore.test.ts`), semantic-zoom threshold transition unit tests, and viewport culling math tests.
- **Verification Gate:** `cd windows/apps/desktop; npm run typecheck; npm test; npm run build` and `cd windows; cargo check -p dcosmos-desktop`

---

### Phase 2: Polyglot Extraction, Live Agent Radar & Visual Architecture Diff

#### Task `P2.1` — Polyglot Code, Route, IPC & Schema Extractor (`WS-WIN-CORE`)
- **Depends On:** `P0.2`
- **Files:** `windows/crates/dcosmos-extract/**`.
- **Implementation Details:**
  - Use incremental `tree-sitter` grammars (`tree-sitter-rust`, `tree-sitter-typescript`, `tree-sitter-python`, `tree-sitter-go`) plus fast deterministic scanners for **SQL (`CREATE TABLE`, `ALTER TABLE`, `REFERENCES`)**, **Prisma (`model ...`)**, **OpenAPI (`.yaml`/`.json` paths)**, and **Framework Routes/IPC**:
    - Rust: `#[tauri::command]`, Axum/Actix `.route("/...", ...)`, crate `Cargo.toml` dependencies, `mod`/`use` edges, `pub struct`/`pub trait`/`pub enum`.
    - TypeScript/JS: ES `import`/`export`, `invoke("cmd")` (links frontend directly to Rust `#[tauri::command]`!), Next.js/Astro/Express/Fastify routes, Zustand/XState state definitions.
    - Python: `import`/`from`, FastAPI/Flask `@app.get/post`, SQLAlchemy/Pydantic models.
  - **Memory Rule:** Parse one file → extract `ExtractedFileFacts` → drop `tree_sitter::Tree` immediately → persist facts to `dcosmos-cache`.
- **Mandatory Tests:** Fixture tests covering a sample Tauri+Rust+React+SQL workspace verifying automatic cross-language edge linking (`React invoke("login") -> Rust #[tauri::command] fn login -> SQLite users table`!).
- **Verification Gate:** `cd windows; cargo test -p dcosmos-extract`

#### Task `P2.2` — Coalesced `0.0%`-Idle Watcher, `gix` Worktree Reader & Live Agent Radar (`WS-WIN-CORE` + `WS-WIN-APP`)
- **Depends On:** `P2.1`, `P1.3`
- **Files:** `windows/crates/dcosmos-git/**`, `windows/crates/dcosmos-watcher/**`, `windows/apps/desktop/src/features/radar/**`, `windows/apps/desktop/src/features/diff/**`.
- **Implementation Details:**
  - `dcosmos-git`: Use `gix` to discover the main repo + all `.git/worktrees/*`, read `HEAD` tree blobs vs working-tree dirty files, and compute structural `BlueprintDiff` (`Working Tree vs HEAD` or `Branch vs main`) by comparing cached `ExtractedFileFacts` at `HEAD` against current working-tree facts.
  - `dcosmos-watcher`: Wrap `notify::RecommendedWatcher` with `ignore::gitignore::Gitignore` filtering (dropping `target/`, `node_modules/`, `.astro/`, `.next/`, `dist/`, `.git/objects/`), a `200 ms` sliding quiet-window coalescer, and worker thread spawning wrapped with Win32 `SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL)`.
  - Also watch `.git/dcosmos/agent-intents.jsonl` so active MCP coding agents appear instantaneously with task labels.
  - UI (`AgentRadarBar.tsx` & `BlueprintCanvas.tsx`): Render pulsing Starlight Gold (`#FACC15`) outer rings on touched nodes, green `+Added` / amber `~Modified` / dashed rose `-Removed` ghost edges in Diff Mode, and 1-click *"Open Worktree in tCosmos / gCosmos / Explorer"* buttons.
- **Mandatory Tests:** Coalescer burst test (100 synthetic file events within 50 ms collapse into exactly 1 index delta run) + worktree structural diff test (`+1 endpoint`, `-1 dependency`, `1 rule violation`).
- **Verification Gate:** Full `windows/` Rust + Desktop verification suite.

---

### Phase 3: Surgical Astro Starlight / MDX Studio & Docs Doctor

#### Task `P3.1` — Surgical Byte-Range Splicer & Framework Adapters (`WS-WIN-CORE`)
- **Depends On:** `P1.1`, `P2.1`
- **Files:** `windows/crates/dcosmos-docs/**`.
- **Implementation Details:**
  - **`frameworks.rs`:** Auto-detect:
    - **Astro Starlight:** `astro.config.{mjs,ts,js}` containing `@astrojs/starlight` or `src/content/docs/**/*.{md,mdx}`. Parse YAML frontmatter (`title`, `description`, `sidebar`) read-only.
    - **VitePress** (`.vitepress/config.*`), **Docusaurus** (`docusaurus.config.*`), **MkDocs** (`mkdocs.yml`), and **Standard Repo Docs** (`README.md`, `ARCHITECTURE.md`, `docs/**/*.md`, `docs/adr/ADR-*.md`).
  - **`splicer.rs` (CRITICAL SAFETY INVARIANT):**
    - Locate fenced ` ```mermaid ... ``` ` blocks using exact byte offsets while tracking original line-ending style (`\r\n` vs `\n`).
    - When splicing an updated `%% @dcosmos-sync` block, replace **only** `content[inner_start_byte..inner_end_byte]`.
    - Verify via unit tests that JSX tags (`<Steps>`, `<Tabs>`, `<Aside>`), frontmatter, raw `$` math, tables, and prose outside the fenced block remain **100% byte-for-byte identical**!
  - **`drift.rs`:** Scan backticked paths (`` `crates/auth/src/lib.rs` ``), symbol names, HTTP routes, and markdown `[links](./foo.md)` inside `.md`/`.mdx` against the `dcosmos-cache` symbol table; emit `brokenRefs` with fuzzy rename suggestions when a symbol was renamed in `WT vs HEAD`.
- **Mandatory Tests:** CRLF and LF Astro Starlight `.mdx` surgical splice tests (proving 0 unintended byte mutations outside the Mermaid fence) + renamed-symbol drift detection test.
- **Verification Gate:** `cd windows; cargo test -p dcosmos-docs`

#### Task `P3.2` — Docs Studio Inspector, Drift Inbox & Docs Doctor UI (`WS-WIN-APP`)
- **Depends On:** `P3.1`, `P1.3`
- **Files:** `windows/apps/desktop/src/features/docs-studio/**`, `windows/apps/desktop/src/features/diagnostics/**`.
- **Implementation Details:**
  - Right-hand **Docs Studio Inspector** listing detected Astro Starlight / Markdown pages with `Synced` (Emerald) and `Drifted` (Starlight Gold / Coral) pills.
  - Side-by-side **Preview Patch** view showing the exact Mermaid/reference diff before clicking **Sync Block** or **Sync All Managed Blocks (N)**.
  - **Docs Doctor Modal:** Repository Documentation Health Score (`0–100%`), broken code-reference list with click-to-jump, undocumented high-churn modules, and watcher/cache latency diagnostics.
- **Verification Gate:** Full `windows/` verification suite.

---

### Phase 4: Headless `dcosmos-cli`, Local MCP Server & GitHub Actions Sync

#### Task `P4.1` — `dcosmos-mcp` & `dcosmos-cli` Static Binary (`WS-WIN-CORE`)
- **Depends On:** `P2.2`, `P3.1`
- **Files:** `windows/crates/dcosmos-mcp/**`, `windows/crates/dcosmos-cli/**`.
- **Implementation Details:**
  - Build `dcosmos` CLI (`clap` subcommands):
    - `dcosmos probe --repo <path>`: Benchmarks scan time, cache hit rate, memory, and prints Docs Doctor summary.
    - `dcosmos check --repo <path> [--ci]`: Exits `1` if managed Mermaid blocks are out of sync, `.dcosmos/rules.toml` boundaries are violated, or broken code references exist in `docs/` / Astro `.mdx`.
    - `dcosmos diff --repo <path> --base <ref> --format <mermaid|markdown|svg|json>`: Outputs a ready-to-post GitHub PR comment containing the architectural Mermaid diff, blast-radius summary, and affected doc pages.
    - `dcosmos sync --repo <path> [--write | --dry-run]`: Surgically updates all `%% @dcosmos-sync` blocks across Markdown & Astro Starlight `.mdx` files in `< 200 ms`.
    - `dcosmos hooks install --mode <pre-push|post-commit>`: Installs non-destructive local `.git/hooks/` shim.
    - `dcosmos mcp`: Runs the stdio JSON-RPC 2.0 MCP server implementing Section 2.4 tools.
- **Mandatory Tests:** CLI integration tests running `check`, `diff`, `sync --write`, and `mcp` JSON-RPC request/response framing against temporary Git repo fixtures.
- **Verification Gate:** `cd windows; cargo test -p dcosmos-mcp -p dcosmos-cli` and `cargo run -p dcosmos-cli -- probe --repo ..`

#### Task `P4.2` — CI / Git Hooks UI Generator & Drop-In Workflow Templates (`WS-WIN-APP` + `WS-ROOT`)
- **Depends On:** `P4.1`
- **Files:** `windows/apps/desktop/src/features/automation/CiHooksModal.tsx`, `assets/templates/github-actions-dcosmos.yml`.
- **Implementation Details:**
  - In-app **Git Hooks & CI Configurator** allowing 1-click installation of local `pre-push` / `post-commit` sync hooks and 1-click generation of `.github/workflows/dcosmos-docs.yml` (supports *PR Architecture Diff Comment* mode and *Push-to-Main Pre-Deploy Astro/Docs Sync* mode).
- **Verification Gate:** Full `windows/` verification suite + `npm run tauri build` release verification.

---

### Phase 5: Standalone Native macOS Edition (`macos/` — Pure Zero-Dep Swift 5.9+)

> **Note for Multi-Agent Scheduling:** Tasks `P5.1`–`P5.3` touch **only `macos/**`** and have **zero build dependency on `windows/`**. A macOS Swift agent can execute Phase 5 concurrently with Phases 1–4!

#### Task `P5.1` — `dCosmosCore` Pure-Swift Engine (`WS-MAC`)
- **Files:** `macos/Package.swift`, `macos/Sources/dCosmosCore/**`, `macos/Tests/dCosmosTests/**`.
- **Implementation Details:**
  - Configure `Package.swift` (`swift-tools-version: 5.9`, `.macOS(.v13)`, zero external dependencies; link system `sqlite3` via `import SQLite3` for the persistent file-hash symbol cache!).
  - Implement `BlueprintModels.swift` matching Section 2.3 JSON contracts 1:1.
  - Implement `MermaidCodec.swift` (bidirectional Mermaid + `%% @dcosmos-sync` / `%% @dcosmos-bind` parser/emitter + SVG exporter—passing the exact same fixture test cases as Rust `dcosmos-mermaid`).
  - Implement `PolyglotExtractor.swift` (fast zero-dep Swift brace/token state-machine scanner extracting imports, modules, structs/classes/traits, `#[tauri::command]`/HTTP routes, and SQL/Prisma tables across Swift, Rust, TS/JS, Python, Go, SQL).
  - Implement `BlueprintLayoutEngine.swift` (Incremental Anchored Sugiyama + Orthogonal Router using CoreText / pre-computed glyph widths).
  - Implement `DocSurgicalSplicer.swift` (UTF-8 byte-range splicer for Astro Starlight `.mdx` & Markdown preserving frontmatter, JSX, and line endings) + `DoctorEngine.swift`.
  - Implement `WorkspaceWatcher.swift` (`FSEventStreamCreate` with `kFSEventStreamCreateFlagFileEvents`, `200 ms` coalescing on `DispatchQueue.global(qos: .utility)` -> `0.0%` idle CPU) + `GitWorktreeReader.swift` (arg-array `/usr/bin/git` worktree & tree-diff reader) + `McpStdioServer.swift`.
- **Mandatory Tests:** `XCTest` suite covering Mermaid round-trip, anchored layout stability, surgical `.mdx` byte-range splicing, and polyglot symbol extraction.
- **Verification Gate (macOS):** `cd macos && swift test`

#### Task `P5.2` — Native SwiftUI / AppKit Observatory UI, CoreGraphics Canvas & CLI Modes (`WS-MAC`)
- **Depends On:** `P5.1`
- **Files:** `macos/Sources/dCosmos/**`, `macos/scripts/**`, `macos/README.md`.
- **Implementation Details:**
  - Replicate sibling macOS craft from `../gCosmos/macos` and `../LocalCosmos/macos`:
    - `BrandLogo.swift` & `scripts/generate_icon.swift`: Observatory `d` mark (`+32°` orbital ring, Blueprint Indigo + Starlight Gold).
    - `VisualEffectBackground.swift` (`NSVisualEffectView` vibrancy), 15 theme presets in `ThemeEngine.swift`, `SettingsModalView.swift` (`⌘,`), `ProjectsSidebarView.swift` (`⌘B`), `ProjectTabBarView.swift`, Command Palette (`⌘K`), Zen Zoom (`⌘⇧Z`), and `MenuBarExtra` popover showing active agents & doc-drift count.
  - **`BlueprintCanvasView.swift`:** 60/120fps ProMotion SwiftUI `Canvas` / CoreGraphics renderer with trackpad `MagnificationGesture` semantic zoom across C4 orbits, drag-to-pin nodes, pulsing Starlight Gold agent halos, and structural diff overlays.
  - **CLI Flag Interceptor in `dCosmosApp.swift`:** Support `dCosmos --check`, `dCosmos --sync`, `dCosmos --diff --base main`, `dCosmos --doctor`, and `dCosmos --mcp-stdio` directly from the binary (matching `tCosmos --doctor` and `LocalCosmos --scan`).
  - Provide `scripts/build_app.sh` and `scripts/install.sh` generating `dCosmos.app`.
- **Verification Gate (macOS):** `cd macos && swift test && swift build && sh ./scripts/build_app.sh`

---

### Phase 6: Runtime Port Overlay (`LocalCosmos` Synergy) & Release Packaging

#### Task `P6.1` — Live Runtime Port & Process Overlay + Release Workflows (`WS-WIN-CORE`, `WS-WIN-APP`, `WS-MAC`, `WS-ROOT`)
- **Depends On:** Phase 4 & Phase 5
- **Files:** Runtime port correlator in `dcosmos-watcher` / `dCosmosCore`, `.github/workflows/release-windows.yml`, `.github/workflows/release-macos.yml`, `.github/workflows/release-cli.yml`.
- **Implementation Details:**
  - On user toggle of the **Runtime Topology Lens** (never polling continuously when hidden!), snapshot listening local TCP ports (`netstat -ano` / `sysinfo` on Windows; `lsof -iTCP -sTCP:LISTEN -P -n` on macOS, mirroring `../LocalCosmos`) and correlate process `CWD` to `BlueprintNode` containers—displaying live `:3000 · 24 MB` Emerald health badges right on architecture nodes!
  - Add cross-platform GitHub Actions workflows modeled on `../tCosmos/.github/workflows/` building the Windows NSIS/MSI installer, macOS universal `.app`/`.dmg`, and standalone `dcosmos-cli` binaries (`x86_64`/`aarch64` Linux, Windows, macOS).

---

## 6. Agent Definition of Done Checklist (Every PR / Milestone)

Before an agent reports any phase or task complete, it MUST verify all 8 items:
- [ ] **Zero FFI Coupling Preserved:** `macos/Package.swift` has `dependencies: []` and builds standalone; `windows/Cargo.toml` builds standalone.
- [ ] **Zero Browser Diagram Bloat:** `mermaid.js` / `dagre` / `elkjs` are absent from `package.json`; layout & Mermaid parsing run in native Rust/Swift.
- [ ] **Layout Stability Verified:** Automated test passes proving incremental node addition does not scramble unaffected sibling node coordinates.
- [ ] **Surgical MDX Safety Verified:** Automated test passes proving Astro Starlight `.mdx` frontmatter, JSX components, prose, and CRLF/LF line endings outside `%% @dcosmos-sync` fences remain 100% byte-identical.
- [ ] **`0.0%` Idle CPU Verified:** Watcher uses OS kernel events + `200 ms` coalescing with zero background `setInterval` or polling loops; canvas only redraws on dirty frames.
- [ ] **Cosmos Suite Identity:** Observatory `d` (`+32°` ring, Blueprint Indigo `#6366F1` + Starlight Gold `#FACC15`), 15 themes, `Ctrl+K`/`⌘K` palette, `Ctrl+B`/`⌘B` projects sidebar, and Zen Zoom (`Ctrl+Shift+Z`/`⌘⇧Z`) work smoothly.
- [ ] **All Automated Tests Green:** `cargo test --workspace` + `npm run typecheck && npm test && npm run build` (Windows) and/or `swift test && swift build` (macOS) exit with code `0`.
- [ ] **Clean Git Discipline:** No unauthorized `git commit`, `git push`, or `git tag` was executed.
