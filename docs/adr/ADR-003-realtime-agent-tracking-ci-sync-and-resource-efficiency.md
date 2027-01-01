# ADR-003: Real-Time Agent Tracking, Push/Deploy CI Sync & Strict Resource Efficiency

- **Status:** Accepted
- **Date:** 2026-12-25
- **Related Plan:** [sCosmos Product & Architecture Plan](../dcosmos-product-and-architecture-plan.md)

---

## Context

sCosmos watches active repositories—often while compilers (`cargo`, `tsc`, `vite`, `swift build`), test runners, and multiple AI coding agents hammer the filesystem simultaneously. If sCosmos runs naive file watchers, full-repo AST re-parses, or continuous background LLM calls on every keystroke:
1. It will spike CPU and slow down the user's actual build/IDE.
2. It will bloat RAM (`> 1 GB`) holding syntax trees in memory.
3. It will churn files on disk mid-edit, causing race conditions with coding agents or IDE buffers.

At the same time, users want **both** real-time visual feedback while agents work locally **and** rock-solid documentation updates in Git (including **Astro Starlight** `.mdx` sites and `docs/` folders) on commit, push, PR, or deploy.

---

## Decision

We implement a **Two-Tier Sync Pipeline** paired with a **Zero-Polling Resource Budget**:

### 1. Strict Resource Governance (Zero Processor or Memory Stress)
- **`0.0%` Idle CPU (Event-Driven Only):** Uses native OS kernel watchers (`ReadDirectoryChangesW` on Windows, `FSEvents` on macOS) with zero background polling timers.
- **Early Kernel-Boundary Path Filtering:** Drops high-churn build/dependency directories (`target/`, `node_modules/`, `.git/objects/`, `.astro/`, `.next/`, `dist/`, `build/`, `.turbo/`) immediately via pre-compiled `.gitignore` glob sets (`ignore` crate) before allocating tasks.
- **200 ms Sliding Coalescer & Single-Flight Cancellation:** Rapid multi-file writes from an agent or `git checkout` coalesce into a single batch; if a newer write arrives mid-layout, in-flight stale layout jobs cancel cooperatively via atomic generation tokens.
- **OS Thread Priority Yielding:** Worker threads run at `THREAD_PRIORITY_BELOW_NORMAL` (Windows) / `QOS_CLASS_UTILITY` (macOS) on at most `max(1, logical_cores / 4)` threads—guaranteeing compilers, games, and IDEs always preempt sCosmos instantaneously.
- **Disk-Backed `blake3` + SQLite WAL Symbol Cache (Low RAM):**
  - Files are hashed with SIMD `blake3`. Only files whose content hash changed are passed to incremental **Tree-sitter**.
  - Tree-sitter concrete syntax trees (`TSTree`) are **freed immediately** after extracting compact structural facts (`Module`, `Import`, `PublicSymbol`, `Route`, `IpcHandler`, `DbTable`) into a local SQLite WAL cache—keeping steady-state RAM under `< 95–150 MB` even on 50k–100k file monorepos.

### 2. Tier 1 — Real-Time Local Visual Sync (`< 35 ms`, Deterministic, Zero-LLM)
- Triggered automatically on local file saves, `.git/index` updates, and linked `git worktree` mutations (`gix`).
- Updates the **in-memory Cosmos Blueprint IR**, animates **Live Agent Radar** activity halos, computes **Visual Architecture Diffs (`WT vs HEAD`)**, and evaluates **Doc-Drift Checks** (flagging renamed symbols or new undocumented routes in the UI).
- **Never Blindly Mutates Open Editor Files Mid-Agent-Turn:** By default during active coding bursts, disk writes to `.md`/`.mdx` are queued in the **Drift Review Inbox** (or auto-flushed only when the workspace enters an idle quiet window and no agent lock/process is actively writing the target doc file).
- **Bi-Directional Local MCP Bridge (`dcosmos-mcp`):** Optional local MCP server lets coding agents declare active intent (`report_agent_focus`) and read compact architectural context (`get_system_blueprint`, `get_blast_radius`) in `< 10 ms` without polling.

### 3. Tier 2 — Git Hook & GitHub Actions Push/PR/Deploy Sync (`dcosmos-cli`)
- Powered by the standalone static `dcosmos-cli` binary so local hooks and cloud CI share 100% identical extraction and surgical MDX splicing logic:
  1. **Local Git Hooks (`pre-push` / `post-commit`, opt-in):** Runs `dcosmos sync --managed` in `< 150 ms` to keep deterministic Mermaid blocks up to date before pushing, or warns on broken doc symbol references.
  2. **Pull Request CI (`dcosmos diff --ci`):** Runs in GitHub Actions / GitLab CI to post an automated **Visual Architecture Delta** comment (Mermaid diagram diff + blast-radius summary + Astro/Markdown drift audit) on every PR.
  3. **Push / Deploy Sync (`dcosmos sync --ci`):** Triggered on merge to `main` or release workflows. Splices updated Mermaid blueprints into Astro Starlight (`src/content/docs/**/*.mdx`), VitePress, Docusaurus, or `docs/**/*.md`—and *only here* (or on explicit user click) optionally invokes configured BYOK/local LLMs to refresh human-prose summaries for changed architectural contracts before static docs deployment.

### 4. Surgical Byte-Range Splicing for Existing Docs (Astro Starlight / MDX Safety)
- `dcosmos-docs` parses `.md` and `.mdx` with byte-accurate AST offsets (`markdown-rs`).
- When updating a managed diagram block, it splices **only `[start_byte..end_byte]`** of that fenced block—guaranteeing zero unwanted diffs to YAML frontmatter, JSX imports (`<Tabs>`, `<Steps>`, `<CardGrid>`), indentation, line endings (`LF`/`CRLF` preserved), or human-written paragraphs elsewhere in the file.

---

## Consequences

- **Positive:**
  - Instant, 60/120fps visual awareness of what agents are building locally at `0.0%` idle CPU and zero API token cost.
  - Zero risk of fighting an IDE or coding agent over `.mdx` files mid-edit, while guaranteeing committed Git/Astro docs stay synchronized on commit, PR, and deploy.
- **Negative / Mitigations:**
  - Pure static Tree-sitter extraction is heuristic for dynamic metaprogramming (e.g., runtime-constructed route strings). *Mitigation:* Ship curated Tree-sitter query packs for common frameworks (Tauri IPC, Axum/Actix, Next.js/Astro/Express/Fastify, FastAPI, Prisma/SQL, SwiftUI/Rust crates) and allow user-pinned edges in `%% @dcosmos` comments that survive automated refreshes.
