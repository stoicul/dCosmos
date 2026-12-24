# dCosmos — Product Vision, Visual System Design & Technical Architecture Plan

**Document:** `docs/dcosmos-product-and-architecture-plan.md`  
**Status:** Baseline Architecture & Product Plan · Independent Dual-Native Editions · December 2026  
**Target Platforms:** Dedicated Native Editions matching `LocalCosmos`, `tCosmos` & `gCosmos` — **Windows** (`windows/`: Tauri 2 + React 18 + TS + Zustand + modular Rust `crates/`) & **macOS** (`macos/`: Pure Swift 5.9+ / SwiftUI / AppKit, zero external SPM dependencies, `macOS 13+`)  
**Cosmos Suite Siblings:** `LocalCosmos` (`lCosmos` — Ports & Processes) · `tCosmos` (Terminal Manager) · `gCosmos` (Visual Git Workbench)

---

## 1. Vision & Cosmos Suite Principles

**dCosmos** is a fast, local-first, near-zero-overhead desktop **Systems Architecture & Living Documentation Observatory** engineered so developers can **watch their system design evolve visually in real time as humans and AI coding agents modify code**—while keeping Git-committed documentation (`docs/`, Astro Starlight, MDX, VitePress, Docusaurus, ADRs) continuously accurate locally and in CI/CD.

> **Core Promise:** *Watch what every agent and branch is changing across your system architecture in real time—rendered at 60/120fps with zero CPU stress, stored as 100% standard Git- & Astro-native Markdown/Mermaid, and synchronized from local keystrokes to CI deploy.*

### 1.1 Product Principles (Aligned with `LocalCosmos`, `tCosmos` & `gCosmos`)

1. **100% Git- & Docs-Framework Native (Zero Lock-In):** Never trap documentation or diagrams in a proprietary database. All output lives inside standard `.md` / `.mdx` / `.mmd` files compatible out of the box with **GitHub, GitLab, Astro Starlight, Docusaurus, VitePress, MkDocs, and standard `docs/adr/` trees**.
2. **Two-Speed Hybrid Sync (Instant Deterministic Live + Event-Driven Semantic CI):**
   - **Real-Time Local Tier (`< 50 ms`, Zero-LLM, `0%` Idle CPU):** Incremental Rust Tree-sitter AST + schema/route extraction updates the live visual architecture canvas as files save or agents edit worktrees—burning zero API tokens and near-zero CPU.
   - **Semantic Narrative Tier (On-Demand, Git Hook, or GitHub Action on Push/Deploy):** Optional LLM/agent synthesis updates prose descriptions, sequence explanations, and Astro/MDX pages on commit, PR push, or deploy.
3. **Surgical Human-Safe Edits:** Humans own narrative prose; dCosmos updates bounded **Managed Blueprint Blocks** (`%% @dcosmos-sync` / `<!-- dcosmos:block -->`) via exact byte-range splicing or stages reviewable **Doc Drift Diffs**—never reformatting or clobbering handcrafted paragraphs.
4. **Spatial Stability (Zero Layout Thrashing):** Unlike raw Mermaid.js (which violently reshuffles the entire graph when one edge changes), dCosmos uses **Incremental Anchored Layout** in Rust so existing architecture nodes stay where your brain remembers them while new agent edits pulse smoothly into place.
5. **Strict Resource Discipline:** `0.0%` CPU when idle, Below-Normal worker thread priority during builds, memory-mapped `blake3` symbol cache on disk, `< 95 MB` RAM on macOS native, and `< 150 MB` RAM on Windows Tauri WebView2.
6. **Local-First Privacy:** 100% of structural diagramming, agent tracking, drift detection, and canvas rendering works completely offline with zero cloud accounts or telemetry.

### 1.2 The Cosmos Desktop Suite Identity

| App | Domain | Brand Mark & Accent | Companion Ecosystem Synergy |
| :--- | :--- | :--- | :--- |
| **LocalCosmos (`lCosmos`)** | Ports, Sockets & Processes | Observatory `l` — Dark Navy (`#121726`) + **Emerald-Teal (`#34D399` / `#0D9488`)** | dCosmos overlays live running ports, PIDs, and CPU/RAM health onto service nodes in Runtime Topology diagrams |
| **tCosmos** | Native Terminal Manager | Observatory `t` — Dark Navy (`#121726`) + **Sky-Cyan (`#38BDF8` / `#2563EB`)** | 1-click *"Jump to Agent Terminal in tCosmos"* from any pulsing subsystem node on the dCosmos canvas |
| **gCosmos** | Visual Git Workbench | Observatory `g` — Dark Navy (`#121726`) + **Solar Coral-Amber (`#FB923C`)** + **Cosmic Violet (`#A855F7`)** | Shared `gix` worktree/branch discovery + 1-click *"Inspect Architectural Diff for Commit / Branch / Worktree"* |
| **dCosmos** | Living Systems Architecture & Docs | Observatory `d` — Dark Navy (`#121726`) + **Blueprint Indigo (`#6366F1` / `#818CF8`)** + **Starlight Gold (`#FACC15` / `#EAB308`)** | Turns live code, agent worktrees, and Git history into living system blueprints and synchronized repo docs |

---

## 2. Eight Signature Capabilities

### Capability 1: Live Agent Radar ("Mission Control" Over Parallel Agents & Worktrees)
- **Problem Solved:** When 1–5 AI coding agents (Cursor, Claude Code, Antigravity, Codex, Aider) work across your main repo or linked `git worktree` folders, you only see scrolling terminal logs—not *which parts of the system design are being rewired right now*.
- **How It Works Visually:**
  - Every active workspace and linked `git worktree` appears as an **Agent Stream Pill** in the top radar bar (`main · Agent #1 touching Auth + DB`, `wt/payments · Agent #2 touching Stripe Webhook`).
  - On the central architecture canvas, subsystems and components currently being modified illuminate with **Starlight Gold pulsing halos** and real-time **Structural Delta Badges**:
    - `+2 Endpoints` · `~1 IPC Contract Modified` · `+1 SQL Table` · `⚠ New Cross-Layer Dependency (UI → DB)`
  - **Zero-Polling Dual Telemetry:**
    1. *Passive (Works with EVERY tool automatically):* OS kernel filesystem events + `gix` index/worktree diffing + optional `LocalCosmos`-style process CWD attribution detects which agent PID is editing which module in `< 30 ms`.
    2. *Active (Built-in Local MCP Server `dcosmos-mcp`):* Agents connected via MCP can call `dcosmos.report_intent` / `dcosmos.query_architecture` so the canvas even displays the agent's *planned architectural target* before code finishes compiling—while also giving agents an ultra-compact architecture graph instead of burning 50k tokens grepping files!

### Capability 2: Multi-Scenario System Design Lenses (7 Auto-Maintained Diagram Types)
- **Problem Solved:** A single box-and-arrow dependency graph does not explain a system. Different engineering questions require different diagram paradigms.
- **The 7 First-Class Scenario Lenses:**
  1. **C4 Architecture Orbits (Semantic Zoom):**
     - *Orbit 1 — System Context:* External actors, third-party APIs, databases, client apps.
     - *Orbit 2 — Containers / Deployables:* Desktop host, Rust core workspace, API servers, workers, DBs, queues.
     - *Orbit 3 — Components / Modules:* Crates, packages, feature slices, domain services, state stores.
     - *Orbit 4 — Contracts & Symbols:* Public traits/interfaces, IPC commands, structs, exported functions.
  2. **Request, IPC & Sequence Flows (`sequenceDiagram`):** Traces end-to-end call chains (e.g., `React View → Tauri invoke() → Command Handler → Service Trait → SQLite / External API`) extracted from call-graph & route/IPC registrations.
  3. **Data & Schema ER Blueprints (`erDiagram`):** Live Entity-Relationship diagrams parsed directly from SQL migrations, Prisma (`schema.prisma`), Drizzle, Diesel, SeaORM, TypeORM, or JSON Schema—highlighting added columns, foreign keys, and breaking nullable changes live.
  4. **State Machines & Lifecycles (`stateDiagram-v2`):** Visualizes finite state machines (XState, Rust `enum` state transitions, reducer/Zustand workflows, background job lifecycles).
  5. **Async Event & Dataflow Pipelines (`flowchart LR`):** Maps pub/sub channels, message queues, webhooks, Tauri/Swift event emitters, and streaming pipelines.
  6. **Blast-Radius & Dependency Health Lens:** Highlights circular dependencies, architectural boundary violations (e.g., presentation layer importing persistence internals), and the downstream blast radius of uncommitted edits.
  7. **Live Runtime & Deployment Overlay:** Combines static repo config (`docker-compose.yml`, `tauri.conf.json`, k8s/Terraform, `.env.example`) with optional live port/process telemetry from `LocalCosmos` design patterns.

### Capability 3: The "Cosmos Blueprint IR" — 100% Mermaid on Disk, 120fps Rust Canvas Live
- **Problem Solved:** Mermaid is the undisputed standard in Git repos and Astro sites, but Mermaid.js browser SVG layout is sluggish (`300–1500 ms`), drops frames on large graphs, and scrambles node positions on every edit.
- **How dCosmos Solves Both ([ADR-002](adr/ADR-002-diagram-engine-and-cosmos-blueprint-ir.md)):**
  - **Bidirectional Mermaid Codec in Rust:** Reads and writes clean, idiomatic, human-readable ` ```mermaid ` blocks (`flowchart`, `sequenceDiagram`, `erDiagram`, `stateDiagram-v2`, `classDiagram`, `C4*`), plus one-way/two-way adapters for **D2** and **OpenAPI / SQL**.
  - **Invisible Code-Binding Directives:** Uses 100% valid Mermaid comments (`%% @dcosmos node:auth_api symbol:crates/auth/src/lib.rs#AuthService anchor:240,180`)—or an optional `.dcosmos/layout.json` map—so GitHub and Astro render clean diagrams while dCosmos knows the exact source-code binding and pinned coordinates of every node.
  - **Incremental Anchored Rust Layout + Hardware Canvas:** Incremental Sugiyama layered layout + orthogonal edge routing runs in Rust worker threads in `< 5–15 ms` and renders via virtualized 2D Canvas/WebGL (Windows) or CoreGraphics/Metal (macOS) at locked `60/120fps`.

### Capability 4: Visual Architecture Diff & Time-Slider (`HEAD` vs. Working Tree / PR / Any Commit)
- **Problem Solved:** Reviewing a 40-file agent PR via text diffs hides structural regressions until production.
- **Visual Design:**
  - Toggle **Blueprint Diff Mode** (`Ctrl+D` / `⌘D`) comparing `Working Tree vs HEAD`, `Worktree A vs main`, or scrubbing across recent commits:
    - **Emerald Green (`+Added`):** Newly created modules, endpoints, tables, or edges.
    - **Starlight Amber (`~Modified`):** Signature/contract changes, new fields, mutated state transitions (click any glowing node to pop open a focused signature/code mini-diff).
    - **Rose Ghost (`-Removed`):** Translucent dashed nodes/edges showing deleted routes or decoupled dependencies.
  - **Architecture Guardrails:** Define lightweight rules in `.dcosmos/rules.toml` (e.g., `"apps/desktop/src/ui/** cannot directly depend on crates/db-internal/**"`). Violations light up in Coral-Red the instant an agent writes the offending `import` or `use`.

### Capability 5: Native Support for Existing Git Docs (Astro Starlight, MDX, VitePress, Docusaurus, Markdown/ADRs)
- **Problem Solved:** Teams already invest heavily in **Astro Starlight** (`src/content/docs/**/*.mdx`), **Docusaurus**, **VitePress**, **MkDocs**, and repo `docs/` folders. They need those exact files kept alive—not a parallel wiki.
- **Framework-Aware Adapters (`dcosmos-docs`):**
  - Auto-detects `astro.config.mjs` (Starlight), `vitepress`, `docusaurus.config.ts`, `mkdocs.yml`, or standard `docs/` + `README.md` workspaces on repo open.
  - **Live Dual-Pane Doc Studio:** View your rendered Astro/MDX page structure (frontmatter, `<CardGrid>`, `<Steps>`, `<Tabs>`, callout asides, prose, and interactive Blueprint diagrams) side-by-side with the live system architecture.
  - **Code-Symbol Reference Links & Staleness Radar:** Tracks file paths, CLI flags, config keys, endpoints, and Mermaid nodes mentioned inside `.md`/`.mdx` files. When an agent renames `AuthSession` → `TokenGrant` or changes port `4321` → `4400`, dCosmos flags the exact stale paragraph in `src/content/docs/guides/auth.mdx:L48` with a 1-click **Sync Reference** action!

### Capability 6: Event-Driven Sync Pipeline — Local Watch, Git Hooks & GitHub Actions (`dcosmos-cli`)
- **Problem Solved:** Continuous doc synchronization must adapt to team workflows: instant visual awareness locally, deterministic drift checks on PRs, and automated doc updates on push/deploy.
- **Three Seamless Trigger Modes Powered by One Shared Rust Engine ([ADR-003](adr/ADR-003-realtime-agent-tracking-ci-sync-and-resource-efficiency.md)):**
  1. **Real-Time Desktop Mode (Local Working Tree):** Instant visual diagram updates in memory; writes back to `.md`/`.mdx` either automatically on save (for opted-in managed diagram files) or via a 1-click **"Apply 3 Blueprint Updates to `docs/`"** review pill.
  2. **Local Git Hook Mode (`pre-commit` / `post-commit` / `pre-push`):** Ultra-fast (`< 120 ms`) `dcosmos sync --staged` check that updates deterministic Mermaid diagrams or warns if an architectural contract changed without updating its paired doc page.
  3. **CI / GitHub Actions / Deploy Mode (`dcosmos-cli` static binary):**
     - **On Pull Request:** Posts a rendered **Visual Architecture Diff Summary** (Mermaid + SVG artifact) directly in the PR comment and flags broken doc references (`dcosmos check --ci`).
     - **On Push to `main` / Release Deploy:** Runs `dcosmos sync --ci` (optionally invoking configured LLM API keys only on changed architectural boundaries to refresh prose summaries in Astro Starlight / `docs/`) and either commits directly or opens an automated `docs: sync architecture blueprints` PR before Astro/Vercel/Cloudflare Pages deploys!

### Capability 7: Architecture Guard & Doc-Drift Health Score ("Docs Doctor")
- **Inspired by `tCosmos` System Doctor & `gCosmos` Git Doctor:**
  - Instant repository documentation health audit:
    - **Dead Code-Link Detector:** Finds broken file links, renamed symbols, deleted CLI flags, and missing anchor headers across all `.md`/`.mdx` files in `< 80 ms`.
    - **Diagram Drift Score:** Compares committed Mermaid diagrams in `docs/` against the actual live AST dependency/route/schema graph (`94% Synchronized · 2 undocumented routes in payments-api`).
    - **Undocumented Subsystem Radar:** Highlights high-churn crates/folders modified heavily by recent commits that lack module overview docs or ADRs.

### Capability 8: Built-In Local MCP Server (`dcosmos-mcp`) — Bi-Directional Agent Acceleration
- **Problem Solved:** Coding agents waste huge context windows and latency running dozens of `grep`/`find` commands just to understand project architecture—and still miss high-level invariants.
- **How It Works:**
  - dCosmos exposes an optional, zero-config **local stdio/HTTP MCP endpoint** (`dcosmos-mcp`) to Claude Code, Cursor, Antigravity, Windsurf, and Codex:
    - `get_system_blueprint(scope, lens)` → Returns a compact, token-efficient Mermaid/JSON architecture slice + architectural rules in `< 10 ms`.
    - `get_blast_radius(paths[])` → Tells the agent every downstream module, schema, and Astro doc page affected by its planned change.
    - `report_agent_focus(task, target_modules[])` → Lights up the dCosmos desktop canvas immediately so the user sees what the agent is doing and why.

---

## 3. Feature Matrix & Release Roadmap Scope

| Domain | Capabilities | v0.1 (MVP) | v1.0 | v1.5+ |
| :--- | :--- | :---: | :---: | :---: |
| **Workspace & Git Tracking** | Open repo/monorepo, OS kernel FS watcher, `gix` HEAD/index/worktree delta detection, `.gitignore` respect | ✅ | ✅ | ✅ |
| **Polyglot AST Extraction** | Incremental Tree-sitter symbol/import/module graph (`Rust`, `TypeScript/JS`, `Python`, `Go`, `Swift`, `C#`, `SQL`) | ✅ (TS/JS, Rust, Python, SQL) | ✅ (+ Go, Swift, C#) | ✅ (+ Java/Kotlin, Protobuf, GraphQL) |
| **Blueprint Diagram Engine** | Native Rust Mermaid parser/serializer, Cosmos Blueprint IR, Incremental Anchored Layout, 60/120fps Canvas | ✅ (`flowchart`, `C4`, `erDiagram`) | ✅ (+ `sequence`, `state`, `class`, `D2` import) | ✅ (+ Custom interactive overlays) |
| **Semantic Zoom Orbits** | 4-level C4 drilldown (Context → Container → Component → Symbol/Code preview) with smooth camera transitions | ✅ (3 levels) | ✅ (4 levels + pinned orbits) | ✅ |
| **Live Agent Radar** | Multi-worktree live edit halos, changed-contract badges, process PID attribution, 1-click open in `tCosmos`/`gCosmos`/IDE | ✅ (FS + Worktree halos) | ✅ (+ PID & `dcosmos-mcp` live intent) | ✅ (+ Multi-repo agent fleet map) |
| **Visual Architecture Diff** | Live `Working Tree vs HEAD` & `Branch vs Base` structural diff (`+Added`, `~Modified`, `-Removed` ghost nodes) | ✅ (`WT vs HEAD`) | ✅ (Any Commit/Branch/PR + Time-Slider) | ✅ (+ Architecture Rule violation alerts) |
| **Existing Docs Adapters** | Standard Markdown (`docs/`, `README.md`, `ADR`s), **Astro Starlight** (`.md`/`.mdx` + frontmatter), VitePress, Docusaurus | ✅ (Markdown + Astro Starlight MDX) | ✅ (+ VitePress, Docusaurus, MkDocs) | ✅ (+ OpenAPI / AsyncAPI sync) |
| **Surgical Sync & Drift** | Managed Mermaid block splicing (`%% @dcosmos-sync`), dead symbol/path link checker, Doc-Drift Inbox | ✅ | ✅ | ✅ |
| **Git Hooks & CI Action** | `dcosmos-cli` headless binary, Git `pre-push`/`post-commit` hooks, GitHub Actions workflow generator (PR visual diff + deploy sync) | — | ✅ | ✅ (+ GitLab CI / Bitbucket Pipelines) |
| **Optional Semantic AI Tier** | 100% opt-in BYOK / Local Ollama / Agent MCP prose & sequence summary synthesizer triggered on commit/CI | — | ✅ (Opt-in BYOK / Ollama / MCP) | ✅ (+ ADR draft generator from major diffs) |

---

## 4. Visual Design System & Desktop UX Layout

### 4.1 Spatial Window Layout

```text
+-------------------------------------------------------------------------------------------------------+
| [d] Workspace v | Orbit: [Context | Container* | Component | Code] | [Live Radar: 2 Agents*] | [Cmd+K]|
+----+--------------------+----------------------------------------------+------------------------------+
| L  | DOCS & BLUEPRINTS  | CENTRAL ARCHITECTURE OBSERVATORY CANVAS      | LIVE DOCS & DRIFT INSPECTOR  |
| E  |                    | (60/120fps Hardware Canvas · Anchored Layout)| (Astro MDX / Markdown / Diff)|
| N  | * Astro Starlight  |                                              |                              |
| S  |   - architecture   |   +------------------+      +-------------+  | src/content/docs/arch.mdx    |
|    |   - auth-flow  [~] |   | Desktop UI (TS)  |----->| Tauri IPC   |  | ---------------------------- |
| R  |   - db-schema  [+] |   +------------------+      +------+------+  | ## Auth & Session Flow       |
| A  | * ADRs (3)         |                                    |         | [Managed Blueprint: Synced]  |
| I  |                    |          *** AGENT #1 (wt/auth) ***|         |                              |
| L  | SCENARIO LENSES    |          * +1 Command  ~TokenStore *         | ! DRIFT DETECTED (Line 64):  |
|    | [1] C4 Topology  * |          v                         v         | Symbol `verifyJwt` renamed   |
|    | [2] Sequence IPC   |   +------------------+      +-------------+  | to `verifySessionGrant` in   |
|    | [3] Schema ER      |   | crates/auth  [~] |----->| SQLite WAL  |  | crates/auth/src/lib.rs       |
|    | [4] Statechart     |   +------------------+      +-------------+  |                              |
|    | [5] Blast Radius   |                                 |            | [Preview Patch] [Sync Block] |
|    |                    |   [Diff: Live WT vs HEAD]  [+1 Table: grants]|                              |
+----+--------------------+----------------------------------------------+------------------------------+
| (*) Idle 0.0% CPU · Cache: 4,820 files (11ms delta) · MCP :4777 active · [Git Hook: Ready] [Doctor ^] |
+-------------------------------------------------------------------------------------------------------+
```

### 4.2 Visual Craft & Ergonomics Standards
- **Platform-Native Chrome:**
  - **Windows (`windows/`):** Tauri 2 (WebView2) + Windows 11 DWM Mica / Acrylic backdrop, custom titlebar with native Win11 snap layouts, crisp Inter/Segoe + JetBrains Mono typography, system tray quick-radar indicator.
  - **macOS (`macos/`):** Native Swift 5.9+ / SwiftUI + AppKit (`NSVisualEffectView` vibrancy, trackpad pinch-to-semantic-zoom across C4 orbits, Metal/CoreGraphics blueprint canvas, macOS menu bar drift/agent popover).
- **Zen Blueprint Zoom (`Ctrl+Shift+Z` / `⌘⇧↩`):** Expands the Architecture Canvas to 100% full-bleed viewport for system design reviews or live dual-monitor "Agent Mission Control" while coding in an IDE or `tCosmos`.
- **Keyboard-First Navigation:** `Ctrl+K` / `⌘K` Command Palette (*"Focus module..."*, *"Switch lens to Sequence..."*, *"Diff against main..."*, *"Sync Astro docs..."*, *"Copy as clean Mermaid"*).

---

## 5. System Architecture & Efficiency Engineering

### 5.1 Logical Architecture Diagram

```mermaid
flowchart TD
    subgraph Sources["Watched Workspace & Ecosystem (100% Shared On-Disk Spec)"]
        FS["Source Code & Schemas (Rust, TS, Py, Go, Swift, SQL, Prisma, OpenAPI)"]
        GIT[("Standard .git & Worktrees")]
        DOCS["Existing Git Docs (Astro Starlight .mdx, VitePress, docs/*.md, ADRs)"]
        AGENTS["Coding Agents (Passive FS/PID or Active dcosmos-mcp)"]
    end

    subgraph WinEdition["Windows Edition (windows/ — Rust Workspace + Tauri 2)"]
        W_ENGINE["Rust Crates (Watcher + gix + Tree-sitter + blake3 SQLite + Layout + Mermaid/MDX Splicer)"]
        W_UI["Tauri 2 (WebView2 + Mica) + React 18 + Zustand + 60/120fps Canvas"]
        CLI["dcosmos-cli Static Binary (Git Hooks & Linux/Win/Mac GitHub Actions CI)"]
        W_ENGINE --> W_UI
        W_ENGINE --> CLI
    end

    subgraph MacEdition["macOS Edition (macos/ — Pure Zero-Dep Swift 5.9+)"]
        M_CORE["dCosmosCore (FSEvents + GitProcessRunner + Swift Extractor + Layout + Mermaid/MDX Splicer)"]
        M_UI["dCosmos App (SwiftUI + AppKit Vibrancy + CoreGraphics Canvas + MenuBarExtra)"]
        M_CLI["dCosmos CLI Flags (--check / --sync / --doctor)"]
        M_CORE --> M_UI
        M_CORE --> M_CLI
    end

    FS --> W_ENGINE
    GIT --> W_ENGINE
    DOCS <--> W_ENGINE
    AGENTS <--> W_ENGINE

    FS --> M_CORE
    GIT --> M_CORE
    DOCS <--> M_CORE
    AGENTS <--> M_CORE
```

### 5.2 How We Guarantee Speed, Scalability & Zero Processor/Memory Stress

1. **Zero Polling (`0.0%` Idle CPU):** Relies strictly on OS kernel notifications (`ReadDirectoryChangesW` on Windows, `FSEvents` on macOS) with hard pre-filters dropping `node_modules/`, `target/`, `dist/`, `.astro/`, `.next/`, and `.git/objects/` before paths even cross into the indexer queue.
2. **Content-Addressed Incremental Parsing (`blake3` + Tree-sitter + SQLite WAL):**
   - Every source file is hashed via SIMD-accelerated `blake3` (`> 4 GB/s`). Unchanged files cost **zero** parse work across restarts.
   - Changed files re-parse incrementally in `< 1–4 ms` via native C/Rust Tree-sitter queries, writing *only compact architectural symbols & edges* (not bloated raw AST nodes!) into a local memory-mapped SQLite WAL database (`.git/dcosmos/index.db` or OS cache dir) and immediately dropping the syntax tree from RAM.
3. **Compiler-Friendly Thread QoS & Backpressure:**
   - Background indexing runs on a bounded worker pool capped at `max(1, cores / 4)` threads using `THREAD_PRIORITY_BELOW_NORMAL` (Windows) and `QoS_CLASS_UTILITY` (macOS).
   - **Burst Coalescing:** During a `git checkout`, `npm install`, or rapid 50-file agent edit burst, events coalesce inside a sliding `200 ms` quiet window with single-flight cancellation—so intermediate half-written files never cause redundant graph layouts.
4. **Level-of-Detail (LOD) Semantic Clustering & Viewport Culling:**
   - A 100,000-file monorepo never renders 100,000 boxes at once. The Blueprint IR aggregates leaf files into their parent **Containers / Components** (typically 8–60 visible capsules per viewport) and streams child subgraphs on demand as you zoom into a capsule.

### 5.3 Quantitative Performance & Resource Budgets

| Metric | Target Gate (MVP / v1.0) |
| :--- | :--- |
| **Cold App Launch (Cached Workspace to Interactive Canvas)** | `< 450 ms` (macOS) · `< 750 ms` (Windows 11) |
| **Idle CPU Usage (Workspace Open, No Active File Writes)** | **`0.0%` CPU** (zero timers / zero polling loops) |
| **Single-File Save → Visual Canvas Delta Update** | **`< 35 ms` end-to-end** (`blake3` + Tree-sitter + IR diff + incremental layout) |
| **Cold Initial Index of 10,000-File Repo** | `< 1.8 s` (parallel `blake3` + Tree-sitter scan, persisted to SQLite WAL) |
| **Memory Footprint (50k-File Monorepo Open)** | **`< 95 MB` RAM** (macOS native) · **`< 150 MB` RAM** (Windows Tauri WebView2) |
| **Canvas Pan / Semantic Zoom Frame Rate (1,000+ Node Graph)** | Locked **`60 fps` / `120 fps`** with viewport culling & LOD |
| **Headless CI Drift Check (`dcosmos check --ci`)** | `< 400 ms` on cached CI runner / `< 2.5 s` cold |

---

## 6. Proposed Repository Structure

Aligned directly with `LocalCosmos`, `tCosmos`, and `gCosmos`:

```text
dCosmos/
  README.md
  CHANGELOG.md
  AGENTS.md
  assets/
    brand/                        # Observatory "d" icon sources (Blueprint Indigo + Starlight Gold)
    themes/                       # Dark/Daylight Observatory blueprint tokens
  docs/
    competitive-landscape-and-ux-research.md
    dcosmos-product-and-architecture-plan.md
    agent-implementation-plan.md  # Detailed workstream & file-by-file playbook for agents
    adr/
      ADR-001-stack-and-architecture.md
      ADR-002-diagram-engine-and-cosmos-blueprint-ir.md
      ADR-003-realtime-agent-tracking-ci-sync-and-resource-efficiency.md
  macos/                          # Standalone pure-Swift macOS edition (zero external SPM deps, zero FFI)
    Package.swift
    README.md
    Assets/
    scripts/                      # build_app.sh, generate_icon.swift, install.sh, test.sh
    Sources/
      dCosmosCore/                # Engine/, Models/, Theme/ in pure Swift 5.9+
      dCosmos/                    # App/, Components/, Store/, Views/ in SwiftUI + AppKit
    Tests/
      dCosmosTests/
  windows/                        # Standalone Windows Tauri 2 + React 18 + Modular Rust Workspace
    Cargo.toml
    README.md
    apps/
      desktop/
        package.json
        src/
          features/
            canvas/               # 60/120fps Virtualized Blueprint Canvas + C4 Semantic Zoom
            radar/                # Live Agent Radar + Worktree Stream Pills + Blast Radius
            lenses/               # C4, Sequence, Schema ER, Statechart, Dataflow, Runtime overlays
            diff/                 # Visual Architecture Diff & Commit Time-Slider
            docs-studio/          # Astro Starlight / MDX / Markdown live inspector & Drift Inbox
            automation/           # Git Hooks & GitHub Actions workflow configurator
            diagnostics/          # Docs Doctor & Index Telemetry Bar
          bridge/                 # Typed Tauri IPC contracts
          stores/                 # Lightweight Zustand viewport & selection stores
        src-tauri/
    crates/
      dcosmos-core/               # Platform-neutral Blueprint IR, C4 hierarchy, diff & rule models
      dcosmos-watcher/            # Coalesced ReadDirectoryChangesW / FSEvents + ignore filter
      dcosmos-git/                # gitoxide (gix) HEAD, index, branch, commit & worktree delta reader
      dcosmos-extract/            # Incremental Tree-sitter polyglot AST + SQL/Prisma/OpenAPI extractors
      dcosmos-cache/              # blake3 content-addressed SQLite WAL symbol & edge store
      dcosmos-layout/             # Incremental anchored Sugiyama & orthogonal edge router in Rust
      dcosmos-mermaid/            # Fast Rust Mermaid + @dcosmos directive parser/emitter (& D2 importer)
      dcosmos-docs/               # Astro Starlight, MDX, VitePress, Docusaurus & ADR surgical splicer
      dcosmos-mcp/                # Built-in local MCP server for bi-directional AI coding agent sync
      dcosmos-cli/                # Static CLI binary (`dcosmos check/sync/export/probe`) for hooks & CI
```

---

## 7. Core Domain Contracts (Platform-Neutral Rust Core)

- `BlueprintGraph`: `{ id, repoId, lens (C4 | Sequence | EntityRelation | StateMachine | Dataflow | BlastRadius | Runtime), orbitLevel (Context | Container | Component | Code), nodes[], edges[], groups[], rulesStatus }`
- `BlueprintNode`: `{ id, stableKey, kind (Actor | System | Service | Crate | Module | Route | IpcCommand | DbTable | State | Queue), label, subtitle, boundPaths[], symbolRange?, anchoredPos?, metrics { loc, churn30d, activePort? }, diffState (Unchanged | Added | Modified | Removed), driftCount }`
- `AgentActivityOverlay`: `{ streamId, source (Worktree | ProcessPid | McpSession), worktreePath, branchName, agentLabel?, activeIntent?, touchedNodeIds[], recentMutations[], lastEventAt }`
- `DocTargetFile`: `{ path, framework (Markdown | AstroStarlight | Mdx | VitePress | Docusaurus | MkDocs | Adr), frontmatter, managedBlocks[{ blockId, byteRange, diagramLens, syncStatus (Synced | Drifted | Unbound) }], brokenReferences[] }`
- `BlueprintDiff`: `{ baseRef, targetRef, addedNodes[], modifiedNodes[{ nodeId, contractChanges[] }], removedNodes[], addedEdges[], removedEdges[], ruleViolations[] }`

---

## 8. Existing Git Documentation & CI/CD Workflows in Detail

### 8.1 Supporting Astro Starlight & MDX Natively
When dCosmos opens a repo containing an Astro docs site (e.g., `apps/docs/astro.config.mjs` or `src/content/docs/`):
1. **Frontmatter & Sidebar Integrity:** Preserves YAML frontmatter (`title`, `description`, `sidebar.order`) and MDX imports (`import { Steps, Aside, Tabs } from '@astrojs/starlight/components'`).
2. **Surgical Block Sync:** Uses `markdown-rs` / `mdast` byte-offset parsing to locate fenced ` ```mermaid ` blocks carrying `%% @dcosmos-sync lens=c4 scope=crates/auth` (or `<Blueprint />` MDX wrappers) and updates **only** the diagram inner lines—leaving surrounding JSX components and prose 100% untouched byte-for-byte.
3. **Zero Custom Runtime Required in Production:** Because updated blocks emit standard Mermaid, the user's deployed Astro site builds statically with standard `rehype-mermaid` / Starlight plugins with zero runtime dependency on dCosmos!

### 8.2 GitHub Actions / Git Push & Deploy Integration
`dcosmos` generates a drop-in `.github/workflows/dcosmos-docs.yml` using the single ~12 MB static `dcosmos-cli` binary:
- **PR Mode (`on: pull_request`):** Runs `dcosmos diff --base ${{ github.base_ref }} --format github-comment` in `< 2 seconds`—posting a clean Mermaid architectural diff + blast-radius table + broken-doc-link warning right on the PR.
- **Push / Pre-Deploy Mode (`on: push` to `main`):** Runs `dcosmos sync --write` to update managed Mermaid architecture diagrams (and optionally invokes a configured LLM endpoint *only* for drifted narrative blocks when `DCOSMOS_AI_SYNC=true`), committing changes cleanly before the Astro / Cloudflare / Vercel docs deployment triggers.

---

## 9. Security, Privacy & Safety Model

1. **Offline-First & Zero Source Exfiltration:** Structural extraction, C4/ER/Sequence diagramming, agent tracking, layout, and Astro/Markdown splicing execute **100% locally in native Rust**. Source code never leaves the machine unless the user explicitly configures an API key for optional Tier-2 AI prose generation.
2. **Non-Destructive File Writes:** dCosmos never overwrites uncommitted prose silently. Managed blocks are byte-range verified via `blake3` checksums before writing, and unmanaged doc files require explicit user approval in the **Drift Inbox**.
3. **Safe Read-Only Git & Parser Sandboxing:** Uses in-process `gix` read-only inspection and memory-safe Rust/Tree-sitter parsers (no `eval`, no executing project build scripts or untrusted repo hooks to extract architecture).
4. **Local-Only MCP Binding:** `dcosmos-mcp` binds strictly to stdio or `127.0.0.1` with a per-workspace ephemeral session token.

---

## 10. Phased Implementation Roadmap (Phase 0 – Phase 6)

| Phase | Milestone | Key Deliverables & Verification Gate |
| :--- | :--- | :--- |
| **Phase 0** | **Foundation, Benchmarks & `dcosmos-cli probe` (Windows-First)** | Repo scaffolding (`windows/` + shared Rust `crates/`), Observatory `d` Indigo-Gold brand assets, `dcosmos-cli probe` benchmarking `blake3` + incremental Tree-sitter + `dcosmos-mermaid` + incremental Rust Sugiyama layout on a 25k+ file repo (`< 35 ms` single-file delta gate, `< 150 MB` RAM). |
| **Phase 1** | **Blueprint Canvas v1, Mermaid Codec & C4 Semantic Orbits** | 60/120fps virtualized Blueprint Canvas, bidirectional Rust Mermaid parser/emitter with `%% @dcosmos` spatial anchor pinning (zero layout thrashing), C4 semantic zoom orbits (Context → Container → Component → Code), `Ctrl+K` Command Palette, Zen Zoom. |
| **Phase 2** | **Live Agent Radar & Visual Architecture Diff** | Coalesced kernel FS watcher (`0.0%` idle CPU, Below-Normal QoS) + `gix` multi-worktree tracking, pulsing Starlight Gold agent activity halos, live `Working Tree vs HEAD` & `Branch vs main` structural architecture diff (`+Added`, `~Modified`, `-Removed`), 1-click jump to `tCosmos`/`gCosmos`/IDE. |
| **Phase 3** | **Multi-Scenario Lenses (Sequence, Schema ER, State, Blast Radius)** | SQL / Prisma / Drizzle live `erDiagram` extractor, HTTP / Tauri IPC / RPC `sequenceDiagram` flow tracer, state-machine extractor, Blast-Radius & circular-dependency rule engine (`.dcosmos/rules.toml`). |
| **Phase 4** | **Astro Starlight, MDX & Markdown Surgical Studio + Docs Doctor** | Astro Starlight (`.md`/`.mdx`), VitePress, Docusaurus, and `docs/adr/` adapters; surgical managed-block splicer; dead symbol/file reference scanner; Doc-Drift Review Inbox; Docs Doctor health dashboard. |
| **Phase 5** | **`dcosmos-mcp` Agent Server, Git Hooks & GitHub Actions CI** | Built-in local MCP server (`get_system_blueprint`, `get_blast_radius`, `report_agent_focus`), 1-click Git Hook installer, `dcosmos-cli` GitHub Actions PR architecture-diff commenter & push/deploy doc auto-sync, optional BYOK/Ollama narrative summarizer. |
| **Phase 6** | **Live Runtime Topology (`LocalCosmos` Bridge) & macOS Native Edition** | Live active-port/PID health overlay on runtime diagrams, multi-repo microservice constellation map, system tray / menu bar radar companion, and standalone `macos/` pure Swift 5.9+ (`dCosmosCore` + `dCosmos` SwiftUI/AppKit, zero external SPM deps) built in parallel or sequentially to full parity. |

---

## 11. Confirmed Architectural Baseline (Ready for Agent Execution)

1. **Desktop Stack ([ADR-001](adr/ADR-001-stack-and-architecture.md)):** **Cosmos Suite Independent Dual-Native Editions (Zero UniFFI/FFI Coupling)** — `windows/` self-contained Tauri 2 + React 18 + TypeScript + Zustand + modular Rust `crates/` (including cross-platform `dcosmos-cli` for CI), and `macos/` standalone pure Swift 5.9+ / SwiftUI / AppKit (`dCosmosCore` + `dCosmos`, zero external SPM dependencies)—united by 100% identical on-disk Blueprint/Mermaid/Astro contracts.
2. **Diagramming Strategy ([ADR-002](adr/ADR-002-diagram-engine-and-cosmos-blueprint-ir.md)):** **100% Standard Mermaid on Disk + Native Incremental Anchored Layout & 60/120fps Hardware Canvas Live** (full GitHub & Astro Starlight compatibility with zero Mermaid.js DOM lag or layout jumping).
3. **Sync & Efficiency Architecture ([ADR-003](adr/ADR-003-realtime-agent-tracking-ci-sync-and-resource-efficiency.md)):** **Two-Tier Sync** (instant zero-LLM incremental code extraction locally at `0.0%` idle CPU + event-driven Git Hooks / GitHub Actions / MCP for push & deploy documentation updates).
4. **Multi-Agent Execution Playbook:** See **[agent-implementation-plan.md](agent-implementation-plan.md)** for workstream assignments, exact crate/module boundaries, JSON/on-disk schemas, and verification gates.
