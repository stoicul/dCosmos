# dCosmos Workspace Rules

## Architecture Isolation
- **`windows/`** is a self-contained Tauri 2 (WebView2) + React 18 + TypeScript + Zustand + modular Rust workspace (`windows/Cargo.toml`).
- **`macos/`** is a standalone pure Swift 5.9+ / SwiftUI / AppKit package (`macos/Package.swift`, `macOS 13+`) with **zero external SPM dependencies** and **zero Rust/UniFFI coupling**.
- Both editions interoperate strictly through the shared on-disk contracts (`%% @dcosmos-sync` / `%% @dcosmos-bind` Mermaid directives, `.dcosmos/config.toml`, `.dcosmos/rules.toml`, and `.git/dcosmos/agent-intents.jsonl`).
- **Never** add `mermaid`, `dagre`, `elkjs`, or `cytoscape` to `windows/apps/desktop/package.json`.

## Post-Fix Verification (`windows/`)
Whenever you modify Rust crates or frontend code under `windows/`, verify before finishing:
1. Rust workspace tests: `cd windows; cargo test --workspace --exclude dcosmos-desktop`
2. Desktop frontend checks: `cd windows/apps/desktop; npm run typecheck; npm test; npm run build`
3. Desktop Tauri binary check: `cd windows; cargo check -p dcosmos-desktop`
4. Desktop release rebuild (so the user can test immediately): `cd windows/apps/desktop; npm run tauri build` (if `dcosmos-desktop.exe` is currently running and locked, tell the user to close it rather than force-killing it).

## macOS Post-Fix Build (`macos/`)
On macOS, whenever you modify code under `macos/`, verify before finishing:
```sh
cd macos && swift test && swift build && sh ./scripts/build_app.sh
```

## Git & Releases
- **Never** run `git commit`, `git push`, `git tag`, or create/publish a GitHub release unless the user explicitly asks to commit, push, or create a release.
- Leave changes in the local working tree and report only verified file paths, commands, and test outputs.
