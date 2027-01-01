# sCosmos — macOS Native Edition

Standalone pure **Swift 5.9+ / SwiftUI / AppKit** Systems Architecture & Living Documentation Observatory (`macOS 13+`) with **zero external Swift Package Manager dependencies** and **zero Rust/UniFFI coupling**.

## Features

- **System-First Multi-Depth Architecture (`L0 → L1 → L2`):**
  - `L0` Cross-Project Topology with Execution Zones (`Local`, `Edge`, `Cloud`, `CI`, `External`), `subgraph` / `%% @dcosmos-zone` / `%% @dcosmos-icon` parsing, **2D & 3D Layered** projection, and multi-hop **System Slice** isolation.
  - `L1` Element Internals (triggers, handlers, Cloudflare `wrangler.toml`/`.jsonc` KV/D1/R2/Queues/Cron, Tauri IPC, HTTP routes, runtime bindings).
  - `L2` Handler Logic Flow with diamond decisions, interactive **Trace Simulator** (`Play`/`Pause`/`Step` + editable parameters), and inline Source Code Peek.
- **Dual-Audience AI Digest, Screen Memories & Commit-Anchored Sync:**
  - Deterministic `.dcosmos/system-digest.md` generator, `.dcosmos/notes/*.md` Screen Memories with SHA-256 + commit staleness tracking, and optional local AI CLI integration (`codex`, `claude`, `gemini`, `agy`).
  - Fast zero-spawn `.git/HEAD` reader for workspace commit drift & one-click `Sync Impacted & Digest`.
- **10 Scenario Lenses, Split & Pop-Out Windows:**
  - Left Lens Rail (`System`, `C4`, `Sequence`, `ER`, `State`, `Flow`), Blast Radius mode, live `lsof` Runtime Ports overlay, multi-pane Split views, and detached `WindowGroup` pop-out windows (Canvas, System View, Doc Reader).
- **Command Palette (`⌘K`) Omni-Search & Observatory Settings (`⌘,`):**
  - Ranked search across services, handlers, bindings, tables, symbols, and screen memories.
  - 15 Cosmos / Developer / macOS Classic themes, per-project theme overrides, accent swatches, `NSVisualEffectView` vibrancy, Ambient Snowfall mode, Named Workspaces, Docs Doctor, CI/Hooks generator, and Debug Console.

## Build, Test & Install (on macOS)

```sh
cd macos
swift test
swift build
sh ./scripts/build_app.sh
sh ./scripts/install.sh
```

## CLI Modes

```sh
swift run dCosmos --doctor
swift run dCosmos --check
swift run dCosmos --diff
swift run dCosmos --sync
swift run dCosmos --export
swift run dCosmos --export --svg
swift run dCosmos --search ALLOWLIST_KV
swift run dCosmos --hooks pre-push
swift run dCosmos --mcp-stdio
```
