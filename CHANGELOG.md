# Changelog

All notable changes to **dCosmos** will be documented in this file.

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
