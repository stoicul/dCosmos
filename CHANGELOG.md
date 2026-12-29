# Changelog

All notable changes to **dCosmos** will be documented in this file.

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
