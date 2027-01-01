# sCosmos

**sCosmos** is a fast, local-first, near-zero-overhead desktop **Systems Architecture & Living Documentation Observatory** built so you can watch how humans and AI coding agents reshape your system design in real time — while keeping Git-committed documentation (`docs/`, Astro Starlight `.mdx`, VitePress, Docusaurus, ADRs) continuously accurate locally and in CI/CD.

sCosmos stands for **Systems Cosmos**. It was called dCosmos up to 0.7.0, and the repository, the `dcosmos-cli` command, `.dcosmos/` folders and `@dcosmos` directives keep that name.

Part of the **Cosmos Suite** alongside [`LocalCosmos`](../LocalCosmos) (ports & processes), [`tCosmos`](../tCosmos) (native terminal manager), and [`gCosmos`](../gCosmos) (visual Git workbench).

## Platforms (Independent Dual-Native Editions)

- **[Windows](./windows)** *(Tauri 2 + Rust)*: Tauri 2 (WebView2 + Win11 Mica/Acrylic + System Tray) + React 18 + TypeScript + Zustand + HiDPI 2D Canvas backed by a modular pure-Rust workspace (`windows/crates/*`), plus standalone headless **`dcosmos-cli`** and **`dcosmos-mcp`**.
- **[macOS](./macos)** *(Pure Swift 5.9+)*: Standalone Swift 5.9+ / SwiftUI / AppKit (`NSVisualEffectView`, `MenuBarExtra`, `macOS 13+`) with **zero external SPM dependencies** and **zero FFI coupling**, plus built-in CLI flags (`--check`, `--sync`, `--diff`, `--doctor`, `--mcp-stdio`).

## Core Capabilities

- **Cosmos Blueprint IR (Standard Mermaid on Disk, 60/120fps Canvas Live):** Stores 100% valid GitHub/Astro-compatible Mermaid blocks (`%% @dcosmos-sync` / `%% @dcosmos-bind`) and renders them natively with Incremental Anchored Sugiyama layout (zero node jumping, zero `mermaid.js` browser bloat).
- **7 System-Design Scenario Lenses:** C4 Semantic Zoom Orbits (`Context → Container → Component → Code`), Request/IPC Sequence flows, Schema ER (`SQL` / `Prisma` / `OpenAPI`), State Machines, Async Dataflow, Blast-Radius Dependency Health, and Runtime Port Topology.
- **Live Agent Radar & Structural Architecture Diff:** Coalesced kernel FS watcher (`0.0%` idle CPU), multi-worktree tracking, pulsing Starlight Gold halos on actively modified modules, `Working Tree vs HEAD` structural diffs (`+Added`, `~Modified`, `-Removed`), and `.dcosmos/rules.toml` boundary enforcement.
- **Surgical Astro Starlight / MDX Studio & Docs Doctor:** Byte-range splicing inside fenced ` ```mermaid ` blocks preserves YAML frontmatter, JSX components (`<Steps>`, `<Tabs>`, `<Aside>`), line endings (`CRLF`/`LF`), and human prose 100% intact. Detects dead paths and renamed symbol references.
- **Headless `dcosmos-cli` & Built-in `dcosmos-mcp`:** Run deterministic checks in Git hooks and GitHub Actions (PR architecture diff comments + pre-deploy docs sync), and let coding agents query blueprints/blast radius or broadcast live focus.

## Architecture & Planning Docs

- [Product Vision & Architecture Plan](docs/dcosmos-product-and-architecture-plan.md)
- [Autonomous Multi-Agent Implementation Plan](docs/agent-implementation-plan.md)
- [Competitive Landscape & UX Research](docs/competitive-landscape-and-ux-research.md)
- [ADR-001: Independent Dual-Native Editions](docs/adr/ADR-001-stack-and-architecture.md)
- [ADR-002: Cosmos Blueprint IR & Diagram Engine](docs/adr/ADR-002-diagram-engine-and-cosmos-blueprint-ir.md)
- [ADR-003: Real-Time Agent Tracking, CI Sync & Efficiency](docs/adr/ADR-003-realtime-agent-tracking-ci-sync-and-resource-efficiency.md)

## Quick Start (Windows)

```powershell
# Rust core workspace tests
cd windows
cargo test --workspace --exclude dcosmos-desktop

# CLI diagnostic probe
cargo run -p dcosmos-cli -- probe --repo ..

# Desktop app checks & dev
cd apps\desktop
npm install
npm run typecheck
npm test
npm run build
npm run tauri dev
```

## Quick Start (macOS)

```sh
cd macos
swift test
swift build
sh ./scripts/build_app.sh
```
