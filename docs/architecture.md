---
title: dCosmos System Architecture
type: system-map
---

# dCosmos System Architecture

dCosmos analyzes local Git worktrees. Its Windows and macOS editions run independently and interoperate through on-disk repository contracts.

```mermaid
flowchart LR
    %% @dcosmos-bind win_ui path="dCosmos/windows/apps/desktop/src"
    %% @dcosmos-bind win_core path="dCosmos/windows"
    %% @dcosmos-bind rust_cli path="dCosmos/windows/crates/dcosmos-cli"
    %% @dcosmos-bind mac_ui path="dCosmos/macos/Sources/dCosmos"
    %% @dcosmos-bind mac_core path="dCosmos/macos/Sources/dCosmosCore"
    user["Developer"] --> win_ui["Windows desktop (React, Zustand, WebView2)"]
    user --> mac_ui["macOS desktop (SwiftUI and AppKit)"]
    win_ui -->|Tauri commands and events| win_core["Windows Rust engine (scan, watch, diff, docs, layout)"]
    mac_ui -->|In-process calls| mac_core["Swift dCosmosCore (scan, watch, docs, layout)"]

    agents["Coding agents"] -->|MCP over stdio| rust_cli["dcosmos-cli (check, diff, sync, MCP)"]
    agents -->|MCP over stdio| swift_cli["macOS dCosmos executable (check, sync, MCP)"]
    rust_cli --> win_core
    swift_cli --> mac_core

    win_core -->|Scan sources and Git state| worktree["Local Git worktrees and source files"]
    mac_core -->|Scan sources and Git state| worktree
    win_core -->|Discover and update diagrams| docs["Markdown and MDX docs (Mermaid sync and bind directives)"]
    mac_core -->|Index Mermaid blocks in docs| docs
    win_core -->|Read architecture rules| config["Repository TOML contracts (.dcosmos/config.toml and rules.toml)"]
    win_core -->|Read and write| cache["Local JSON symbol cache (symbol-cache.json)"]
    rust_cli -->|MCP appends focus reports| intents["Local agent focus log (.git/dcosmos/agent-intents.jsonl)"]
    intents -->|Watcher reads focus reports| win_core

    win_core -.->|Launch with path| terminal["tCosmos (terminal manager)"]
    win_core -.->|Launch with path| git_ui["gCosmos (Git workbench)"]
    win_core -.->|Delegate system-map generation| ai_cli["Installed Codex, Claude Code, or Gemini CLI"]
    ai_cli -.->|Update system map| docs

    ci["GitHub Actions (optional docs workflow)"] -.->|Run checks, diffs, and docs sync| rust_cli
    ci -.->|Post architecture diff to PR| github_api["External API (GitHub REST issue comments)"]
```

Dashed arrows show optional integrations. LocalCosmos is the suite's ports and processes inspector. dCosmos collects Windows port data locally through `netstat`. Release builds also run in GitHub Actions.

The repository configures no hosted application backend, database, or message broker. This hand-maintained map stays outside automatic Mermaid regeneration.
