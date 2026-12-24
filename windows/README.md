# dCosmos — Windows Edition

Native Windows Systems Architecture & Living Documentation Observatory built with **Tauri 2 (WebView2)**, **React 18 + TypeScript + Zustand**, a **HiDPI 2D Blueprint Canvas** (zero `mermaid.js` browser bloat), and a modular pure-Rust workspace (`crates/*`).

## Quick Commands

```powershell
# Run Rust core workspace tests
cd windows
cargo test --workspace --exclude dcosmos-desktop

# Run headless diagnostic CLI
cargo run -p dcosmos-cli -- probe --repo ..

# Run MCP server over stdio for coding agents
cargo run -p dcosmos-cli -- mcp --repo ..

# Desktop frontend checks
cd apps\desktop
npm install
npm run typecheck
npm test
npm run build

# Tauri check & release build
cd ..\..
cargo check -p dcosmos-desktop
cd apps\desktop
npm run tauri build
```
