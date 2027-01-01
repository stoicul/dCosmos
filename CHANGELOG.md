# Changelog

All notable changes to **sCosmos** (called dCosmos up to 0.7.0) will be documented in this file.

## [0.8.0] - 2027-01-01

### Added
- **Cloud & deployment (Windows):**
  - **Cloud**, next to Docs, shows how the opened project is deployed and where it runs. It is read from the files of the project, without AI and without signing in to a cloud account.
  - **How it is deployed** draws each pipeline from what starts it, through its jobs, to the platforms it deploys to. GitHub Actions and GitLab CI are read job by job; Azure Pipelines, Bitbucket, CircleCI, Jenkins, Travis, Buildkite, Cloud Build and CodeBuild line by line. Package scripts, Makefiles and shell scripts are followed, so `npm run deploy` shows as the platform it reaches. Commands that deploy from someone's computer are listed too.
  - **Where it runs** groups hosting, databases, queues, storage and other services by provider, such as AWS or Cloudflare, with external services and local containers apart.
  - Environments such as staging and production can be viewed alone. Selecting a job, platform or service shows its steps, connections and the files and lines where it was found. Secrets are listed by name, never by value.
  - Notes point out a platform that nothing deploys to, a deployment that runs no tests first, and commands that reach production past the pipeline.
- **System view: Clouds layout (Windows):**
  - **View › Layout › Clouds** puts every card in a frame for where it runs: AWS, Cloudflare, Vercel, own servers, external services, local containers or people's devices. It works in 2D and 3D, for the detected system and for `docs/architecture.md`.
  - Projects are placed by what deploys them, read from their files. Lines between frames stand out from those inside one. Cards whose place no file tells are kept apart.
  - The details card of a project lists where it is deployed, its environments and what starts the deployment, and opens the project's **Cloud** page.
- **Documentation (Windows):**
  - **Docs**, next to C4 and the other views, shows all documentation of the opened project: a tree of folders, full-text search (`/`), the document, and its contents. Links between documents, `Alt+Left`, and previous / next work as on a website.
  - Markdown, MDX, Astro, reStructuredText, AsciiDoc, Org, notebooks, HTML, OpenAPI files and plain text are shown as pages. PDF and Office files are listed and open in their own app.
  - Notes, tabs, cards and steps of Starlight, Docusaurus, VitePress and MkDocs are drawn, and so are Mermaid flowcharts, sequences, states and relations. Other diagrams show their source.
  - Documents run no code. Scripts and styles in them are left out, and pictures on the web are not loaded.

### Changed
- **dCosmos is now sCosmos, short for Systems Cosmos (Windows and macOS):**
  - New name and `s` logo in the app, the app icon, the tray or menu bar, window titles and the installer.
  - The Windows installer upgrades an existing dCosmos in place and replaces its shortcuts and its entry in Installed apps. Settings, projects and generated docs stay where they are.
  - `dcosmos-cli`, `dcosmos-mcp`, `.dcosmos/` folders, `@dcosmos` directives, Git hooks and CI workflows keep their names, so existing repositories work unchanged.
- Documents opened from the Docs Map, the System view and their own window use the same reader.

## [0.7.0] - 2026-12-30

### Added
- **System view: real infrastructure without AI (Windows):**
  - Databases, caches, buckets, queues, topics, schedules, gateways and external services are read from Compose, Kubernetes, wrangler, Terraform, CloudFormation / SAM / Serverless, CDK / Pulumi / SST, Bicep, package manifests, imports and API hosts in code. Connections are labelled with what moves over them (`SQL`, `publish`, `consume`, `webhook`).
  - **Diagram | Detected** switches between `docs/architecture.md` and the detected system, and counts detected components the diagram does not mention.
  - The details card lists a component's version, tables, connections and the files and lines where it was found. Environment variable values are never included.
  - The Flow layout draws stores as cylinders, messaging as hexagons and apps as rounded cards, each with its kind.
  - Opening a project shows its databases, queues and external services next to its handlers.
- **System architecture follows your pushes (Windows and macOS):**
  - When commits reach `origin`, dCosmos updates `docs/architecture.md` with AI. It checks every 20 seconds while it is open, and once when it starts. It reads local Git files only: no hook, no CI step and no fetch.
  - Settings, **Update the system architecture with AI after a push**: on by default. When it is off, the top bar shows a button for each new push.
  - The AI reads your projects but cannot change them. dCosmos checks its answer, writes only `docs/architecture.md`, and keeps the version before it in `.dcosmos/architecture.previous.md`.
- **System view: real infrastructure without AI (macOS):**
  - The same detection in native Swift, with the same results as Windows. **Diagram | Detected**, the count of components missing from the diagram, and the details card with tables, connections and source lines work as on Windows.
  - Opening a project shows its databases, queues and external services in their own shapes. The AI prompt for `docs/architecture.md` lists the detected components and connections.
- **System view: readable flow, code paths and changed paths (Windows):**
  - The System view opens in 2D with a new **Flow** layout in which every arrow reads in one direction. **Projects**, **Zones**, **Roles** and 3D remain available.
  - A **Changes & paths** panel (`P`) lists the paths through the current screen. Selecting one numbers its steps on the canvas, and `←` / `→` walk through it with the code for each step.
  - Changed cards and steps are marked on the canvas for uncommitted work, the last commit or the whole branch. Opening a changed function starts on its first changed step and shows the diff.
  - Changed files that are not on a detected code path are listed instead of being left out.
  - `%% @dcosmos-bind <node> path="<repo>/<folder>"` links a card to one folder, so several cards can share a repository.
- **System view: Data flow (Windows and macOS):**
  - **Map | Data flow** shows how data moves through the code of all projects: which screen calls which endpoint, which part of the API handles it, and which tables and services that part uses. It is read from your files, without AI and without a diagram.
  - Calls are matched to endpoints by method and path. NestJS, Next.js, Express, Hono, Fastify, FastAPI, Flask, axum, Go routers and Tauri commands are recognized.
  - 2D is a flow from screens to data in which thicker lines carry more calls. 3D shows each project as a platform and its parts as blocks; taller blocks have more traffic. Selecting a part leaves only its data path standing and lists every call with file and line.
  - **Impact of changes** follows uncommitted work, the last commit or the branch to everything that depends on it, through imports, calls and shared packages in every project. Each change shows how far it reaches and can be viewed alone. **What if I change this?** does the same for any part before you edit it.
- **System view: connected 3D map (Windows and macOS):**
  - 3D shows the whole system on one tilted map. Cards sit inside the frames of the diagram, such as Docker Compose inside a server, and arrows link cards and whole frames across them. It replaces the three stacked layers.
  - Opening a project keeps the rest of the system in view. In 3D the project unfolds in place; in 2D its contents are framed, with the parts that call it on the left and the parts it uses on the right. Double-click one of those to open it.
  - Drag turns the map, Shift-drag moves it.

### Changed
- **Trace** without inputs now shows real paths through a step. **Try inputs** runs the input-driven simulation from the function's entry.
- An unlinked card no longer opens another card's repository.

### Fixed
- In a repository with several projects, changed files are assigned to the project they are in. Before, every project listed the changes of the whole repository under wrong paths (Windows).
- Nested groups and arrows that point at a whole group are read from diagrams (Windows and macOS).
- "Error reporting" services such as Sentry are no longer drawn as failures (Windows and macOS).
- A project named "web" is no longer linked to a card about webhooks (Windows and macOS).
- Double-clicking a card on the right side no longer hits the details card that opens there (Windows).
- When all projects of a workspace are folders of one repository, the diagram at the root of that repository is used. Before, dCosmos looked inside the active folder and found none (Windows and macOS).
- A file change in the open project no longer moves you from the System view to the project view (Windows).
- Generating a workspace diagram now records the commit of every project, not only the first (Windows).
- Git output longer than 64 KB no longer blocks the app (macOS).
- Generated diagrams drew queues as decision diamonds, because the prompt lost one pair of braces. macOS now shows such older diagrams with queues too.
- Labels with brackets, such as `[("Orders (prod)")]`, and `-. text .->` links were not read from diagrams.
- Steps next to an edit were reported as changed, because diff context lines counted as changes.
- Changes in large repositories were missed when the function was outside the overview's handler limit, and new files inside new folders were not listed.
- Functions in a new file each reported the size of the whole file.
- The **Diff** switch in the View menu had no effect. It now shows or hides changes.

## [0.6.0] - 2026-12-29

### Added
- **dCosmos App Storage Default & Per-Repository Docs Overrides (macOS + Windows):**
  - Generated docs (`docs/architecture.md`, `.dcosmos/system-digest.md`, `.dcosmos/notes/`, `.dcosmos/journeys/`) now default to dCosmos's own app storage (`~/Library/Application Support/dCosmos/docs/` on macOS, `%APPDATA%\dCosmos\docs\` on Windows) so project repositories stay clean.
  - Added global, workspace, and per-repository storage overrides (`dCosmos Storage`, `Inside Existing Repo`, `Separate Folder`) plus a one-click **Open Folder** action in Settings → Docs.
- **Persisted AI Provider & Model Selection + Continuous Agent Status Bar (macOS + Windows):**
  - Added `aiProvider` and `aiModel` settings (passed via `--model <model>` to local AI CLIs and `--allowedTools Read,Glob,Grep` + `--add-dir` for headless Claude Code inspection).
  - Added a persistent AI Agent Status Bar above the bottom status bar showing the active provider/model, live elapsed timer, latest streamed log line, and completion/failure actions (**Open Folder**, **Console**, **Dismiss**).
- **Detailed Cloud & Tech-Stack System Architecture (macOS + Windows):**
  - Added static infrastructure & tech pre-scanners (`serverless*.yml`, `Pulumi*.yaml`, `ecs-*.json`, `docker-compose*.yml`, `Dockerfile`, `wrangler.*`, `host.json`, `*.tf`, `cdk.json`, `.github/workflows`, and package manifests) feeding a rich cloud-architecture prompt.
  - Upgraded Mermaid parsing for hexagon queues (`{{...}}`), cylinders (`[(...)]`), stadiums (`([...])`), two-line `<br/>` tech subtitles, `%% @dcosmos-bind` repo links, and semantic role/icon colors.
- **Spacious Project-Framed 2D & 3D Architecture Layout:**
  - Added **Group By → Projects** (new default) framing services by repository with wide alleys for cross-project interactions in both 2D and 3D views.
  - De-cluttered edges at rest with progressive disclosure: protocol label pills, bloom, and arrowheads illuminate on hover, selection, or trace.
- **macOS Full Parity & UX Fixes:**
  - Added native macOS Journey Studio, Tech Glossary & Badges, Canvas Graphics, and App Icon generator.
  - Fixed stuck sidebar refresh spinner (`isRescanningWorkspaces`), stale delayed depth spinner, empty **View → Markdown Source** modal, and zero-width characters in generated Markdown fences.

## [0.4.0] - 2026-12-27

### Added
- **System View v2 — Execution Zones & Multi-Hop Portion Slicing:**
  - Deterministic & directive-driven Execution Zones (`edge`, `cloud`, `local`, `ci`, `external`) with `subgraph` and `%% @dcosmos-zone` / `%% @dcosmos-icon` support in 2D and 3D views.
  - Multi-hop System Slice isolation (`1 hop`, `2 hops`, `Full Chain` + `Shift+Click` multi-select) with a Slice Brief card summarizing crossed zones, triggers, and stores.
- **Dual-Audience AI Digest, Screen Memories & Commit-Anchored Drift Sync:**
  - Deterministic `.dcosmos/system-digest.md` generator (`dcosmos-docs::digest`) and `.dcosmos/notes/*.md` Screen Memories with source-file hash and Git `HEAD` commit anchoring.
  - Zero-spawn `.git/HEAD` OID reader (`dcosmos-git`) and one-click `Sync Impacted & Digest` across workspace projects.
  - Extended `dcosmos-mcp` with `query_system_context`, `search_system`, and `get_architecture_drift_since_commit`.
- **Instant System & Logic Omni-Search:**
  - Ranked pure-Rust search (`dcosmos-extract::search`) across services, handlers, runtime bindings, tables, symbols, and Screen Memories wired into `CommandPalette` (`Ctrl+K`) and in-canvas quick filter (`/`).
- **Interactive Logic Trace Simulator & In-App Windows Updater:**
  - Input-driven branch evaluation (`traceSimulator.ts`) with editable handler parameters and step-by-step input/output state deltas.
  - Built-in GitHub Releases updater (`updater.rs`) with check, download, and one-click install/restart.
- **macOS Native Edition (`macos/`) Full Parity:**
  - Pure Swift 5.9+ / SwiftUI / AppKit (`macOS 13+`) implementations for System View (`L0 → L1 → L2`), Execution Zones, System Slice, Trace Simulator, Omni-Search (`⌘K`), `.dcosmos/system-digest.md`, Screen Memories, Commit Drift, 9-tool MCP stdio server, Split/Detached pop-out windows, Docs Doctor, CI/Hooks, Debug Console, and CLI modes.

## [0.3.0] - 2026-12-27

### Added
- **Dynamic Multi-Depth System View (Beyond C4):**
  - In-place breadcrumb drill-down: `System` › `<Element Internals>` › `<Handler Logic Flow>` › `<Helper>`.
  - Instant pure-Rust static logic & runtime bindings extractor (`dcosmos-extract::logic_flow`) supporting Cloudflare Workers (`wrangler.toml`/`json`/`jsonc` KV, D1, R2, Queues, Cron, Email), HTTP routes, Tauri IPC commands, and `if`/`catch`/`await`/I/O control flow.
  - 2D topological logic flowchart (with diamond decisions and labeled `yes`/`no`/`on error`/`binding` edges) and 3D layered mode at every depth, plus interactive BFS execution path tracing (`Play`/`Pause`/`Step`) and inline source-code peek.
  - Optional AI logic enrichment (`Explain Logic`) via local subscription CLIs (`codex`, `claude`, `gemini`, `agy`) saved to `docs/flows/<element>.md`.
- **System-First Navigation & Context Preservation:**
  - App starts at the **System** level by default, with **System** placed above **C4** in the left lens rail.
  - Switching between **System**, **C4**, **Sequence**, **ER**, **State**, and **Flow** preserves the active subject and drill context, while the sidebar's **System Architecture** button always returns to the top-level overview.
- **Canvas Right-Click Context Menu:**
  - Unified right-click context menu on both the System/Logic Flow canvas and BlueprintCanvas (inspect internals/logic, open in C4, split/pop-out scoped panes, highlight blast radius, trace execution, reveal in Explorer, copy paths).
- **Branding Everywhere:**
  - Updated app icons, Windows system tray icon, and SVG favicon to the Observatory `d` mark.

## [0.1.0] - 2026-12-25

### Added
- **Windows Edition (`windows/`):** Self-contained Tauri 2 + React 18 + TypeScript + Zustand + HiDPI 2D Blueprint Canvas desktop app with 15 Cosmos themes, Observatory `d` (`+32°` Indigo/Gold) branding, collapsible Projects Sidebar (`Ctrl+B`), Command Palette (`Ctrl+K`), Zen Zoom (`Ctrl+Shift+Z`), Live Agent Radar, 7 Scenario Lenses, Docs Studio Inspector, Docs Doctor, and CI/Git Hooks generator.
- **Modular Pure-Rust Core (`windows/crates/`):**
  - `dcosmos-core`: Canonical Blueprint IR, C4 semantic rollup, structural architecture diff, and `.dcosmos/rules.toml` boundary checker.
  - `dcosmos-cache`: Pure-Rust SIMD `blake3` atomic disk symbol cache.
  - `dcosmos-extract`: Fast pure-Rust structural extractors for Rust, TypeScript/JS, Python, Go, Swift, SQL, Prisma, and OpenAPI (including cross-language `invoke()` ↔ `#[tauri::command]` linking).
  - `dcosmos-layout`: Deterministic text metrics, Incremental Anchored Sugiyama layout, and orthogonal edge routing.
  - `dcosmos-mermaid`: Bidirectional Mermaid + `%% @dcosmos-sync`/`%% @dcosmos-bind` codec and standalone pure-Rust SVG exporter.
  - `dcosmos-docs`: Astro Starlight, VitePress, Docusaurus, MkDocs, and Markdown detector, exact byte-range CRLF/LF-preserving splicer, and broken-reference drift scanner.
  - `dcosmos-git`: Safe arg-array `git` runner, worktree discovery, dirty status, ref blob reading, and hook shim installer.
  - `dcosmos-watcher`: Coalesced kernel FS watcher (`200 ms` debounce, Below-Normal thread priority), `agent-intents.jsonl` watcher, and on-demand Windows `netstat -ano` runtime port correlator.
  - `dcosmos-mcp`: Local JSON-RPC 2.0 stdio MCP server (`get_system_blueprint`, `get_blast_radius`, `report_agent_focus`, `sync_managed_docs`).
  - `dcosmos-cli`: Standalone CLI (`probe`, `check`, `diff`, `sync`, `export`, `hooks`, `mcp`).
- **macOS Edition (`macos/`):** Standalone pure Swift 5.9+ / SwiftUI / AppKit package (`Package.swift`, zero external SPM dependencies, zero FFI coupling) with matching `dCosmosCore` engines, CoreGraphics Blueprint Canvas, `MenuBarExtra`, `NSVisualEffectView` vibrancy, and CLI flags (`--check`, `--sync`, `--diff`, `--doctor`, `--mcp-stdio`).
- **CI Templates & Release Workflows:** Drop-in `.github/workflows/dcosmos-docs.yml` template under `assets/templates/` plus Windows, macOS, and CLI release workflows under `.github/workflows/`.
