# ADR-001: Independent Dual-Native Editions (`Swift/SwiftUI` on macOS · `Tauri 2 + Rust` on Windows) & Shared On-Disk Contract

- **Status:** Accepted (Cosmos Suite Independent Dual-Native Architecture — Zero FFI Coupling)
- **Date:** 2026-12-25
- **Related Plan:** [dCosmos Product & Architecture Plan](../dcosmos-product-and-architecture-plan.md) · [Agent Implementation Plan](../agent-implementation-plan.md)
- **Context:** Examining the actual shipped implementations of `LocalCosmos`, `tCosmos`, and `gCosmos` reveals a deliberate architectural pattern that makes the Cosmos Suite uniquely fast, reliable, and agent-friendly:
  - **`macos/`** is always a **100% pure, standalone Swift 5.9+ / SwiftUI / AppKit package (`Package.swift`, `macOS 13+`) with ZERO external SPM dependencies and ZERO Rust/UniFFI static-library cross-compilation**. It splits cleanly into `<App>Core` (`Engine/`, `Models/`, `Theme/`) and `<App>` (`App/`, `Components/`, `Store/`, `Views/`), plus native shell build scripts (`scripts/build_app.sh`, `generate_icon.swift`, `install.sh`) and CLI diagnostic flags.
  - **`windows/`** is always a **100% self-contained Tauri 2 (WebView2) + React 18 + TypeScript + Zustand + modular Rust Cargo workspace (`windows/Cargo.toml`: `crates/*` + `apps/desktop/src-tauri`)**, paired with a standalone Rust probe/CLI crate (`dcosmos-cli` / `dcosmos-probe`).

---

## Considered Options

### Option A: Independent Dual-Native Editions (`macos/` Pure Swift · `windows/` Tauri 2 + Modular Rust) Sharing Only On-Disk Specs — *Selected*
- **`windows/` Edition:** Modular Rust Cargo workspace (`crates/dcosmos-core`, `dcosmos-extract`, `dcosmos-layout`, `dcosmos-mermaid`, `dcosmos-docs`, `dcosmos-watcher`, `dcosmos-git`, `dcosmos-mcp`, `dcosmos-cli`) + Tauri 2 (`apps/desktop/src-tauri`) + React 18 + TypeScript + Zustand + HTML5 2D Canvas (`apps/desktop`). Because the Rust crates inside `windows/crates/` (excluding Win32-specific window chrome) use standard cross-platform Rust, `dcosmos-cli` also compiles trivially on Linux/macOS/Windows for headless GitHub Actions CI runners!
- **`macos/` Edition:** Pure Swift 5.9+ (`Sources/dCosmosCore` + `Sources/dCosmos` + `Tests/dCosmosTests`) with **zero external SPM dependencies** and **zero Rust FFI**. Uses Apple's native `FSEvents`, `Foundation.Process` (arg-array `git`), native Swift lexical/structural extractors, Swift `GraphLayoutEngine`, CoreGraphics/SwiftUI `Canvas`, `NSVisualEffectView` vibrancy, and `MenuBarExtra`—plus built-in macOS CLI modes (`dCosmos --check`, `--sync`, `--doctor`).
- **Shared Contract (Zero Build Coupling):** Both editions read and write the **exact same on-disk formats**:
  1. Standard Mermaid blocks with `%% @dcosmos` directives in `.md` / `.mdx` (Astro Starlight, VitePress, Docusaurus, Markdown, ADRs).
  2. Optional `.dcosmos/config.toml`, `.dcosmos/rules.toml`, and `.dcosmos/anchors.json`.
  3. Identical `dcosmos-mcp` JSON-RPC tool schemas for coding agents.

### Option B: Dual-Native UI Coupled via Rust UniFFI XCFramework — *Rejected*
- Requires maintaining a cross-architecture (`arm64` + `x86_64`) Rust-to-Swift C ABI bridge, binding generators, Xcode/SPM binary targets, and C-compiler toolchains on macOS.
- Breaks the `zero external dependencies, single swift build` guarantee of `LocalCosmos`, `tCosmos`, and `gCosmos`, and blocks parallel coding agents from modifying `macos/` or `windows/` independently.

### Option C: Electron + Node.js — *Rejected*
- `400–800+ MB` idle RAM, bundled Chromium bloat, high background CPU—violates every Cosmos Suite performance standard.

---

## Decision Matrix

| Criterion | Option A: Independent Dual-Native (`Swift` + `Tauri/Rust`) | Option B: UniFFI Rust-Bridged Swift | Option C: Electron |
| :--- | :--- | :--- | :--- |
| **Consistency with `LocalCosmos`, `tCosmos`, `gCosmos`** | **100% Exact Match** | Deviates (`Package.swift` needs XCFramework build step) | None |
| **macOS Build Simplicity & RAM** | `swift build` in seconds · `< 90 MB` RAM · 0 external deps | Multi-stage Cargo + `uniffi-bindgen` + `lipo` | `500+ MB` RAM |
| **Windows Build Simplicity & RAM** | `cargo test` + `npm run tauri build` · `< 150 MB` RAM | Same on Windows, coupled ABI surface | `500+ MB` RAM |
| **Multi-Agent Parallel Velocity** | **Maximum** (`macos/` and `windows/` agents never collide) | Low (ABI changes break sibling platform builds) | Medium |
| **Cross-Team Repo Interoperability** | **100%** via shared Mermaid `%% @dcosmos` & `.dcosmos/` spec | 100% | 100% |

**Decision:** Adopt **Option A**. Build `windows/` (Tauri 2 + React 18 + TypeScript + Zustand + modular Rust `crates/`) and `macos/` (pure zero-dependency Swift 5.9+ / SwiftUI / AppKit) as **clean, self-contained platform editions** united by the shared Cosmos UI identity and 100% compatible on-disk Blueprint/Mermaid/Astro contracts.
