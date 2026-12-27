# dCosmos — System View v2, Dual-Audience AI Digest, Omni-Search & Commit-Anchored Sync Plan

**Document:** `docs/system-view-v2-agent-plan.md`  
**Status:** Ready for Multi-Agent Implementation  
**Companion Specs:** [`docs/agent-implementation-plan.md`](agent-implementation-plan.md), [`ADR-001`](adr/ADR-001-stack-and-architecture.md), [`ADR-002`](adr/ADR-002-diagram-engine-and-cosmos-blueprint-ir.md), [`ADR-003`](adr/ADR-003-realtime-agent-tracking-ci-sync-and-resource-efficiency.md)

---

## 1. Architectural Review of Current System View (`v0.3.x`)

### 1.1 What Works Well Today
- **Multi-Depth Drill-Down (`L0 → L1 → L2`):** `SystemArchitectureView.tsx` transitions cleanly in-place from cross-project topology (`L0`) → element internals (`L1`: triggers, handlers, runtime bindings) → handler execution logic (`L2`: decisions, I/O, transforms, error paths) with input-driven branch simulation (`traceSimulator.ts`).
- **Hybrid Static + AI Pipeline:** `dcosmos-extract::logic_flow` extracts triggers, `wrangler.toml` bindings, guards, and downstream steps in milliseconds offline, while local subscription CLIs (`codex`, `claude`, `gemini`, `agy`) enrich human-readable notes in `.dcosmos/notes/*.md` and `docs/flows/*.md`.
- **Zero-Coupling File Contracts:** Everything lives in standard Markdown + YAML frontmatter + `%% @dcosmos-*` Mermaid comments.

### 1.2 Five Key Architectural Gaps Identified
1. **No Cloud vs. Edge vs. Local Environment Boundaries:**
   - `SystemArchitectureView.tsx` groups nodes solely by functional role (`Layer 0: Edge & Clients`, `Layer 1: Projects & Services`, `Layer 2: Data, Docs & Cloud`) and explicitly ignores Mermaid `subgraph` blocks (`trimmed.startsWith("subgraph") || trimmed === "end"`).
   - As a result, a **Cloudflare Email Worker** (Edge), a **hosted Postgres/D1 DB** (Cloud), a **Tauri/Wrangler dev process** (`localhost:8787`, Local), **GitHub Actions** (CI), and **Resend/Stripe** (External SaaS) sit on flat role bands without showing *where* code executes or *which edges cross network/trust boundaries*.
2. **Hard to Isolate & Understand a Specific Portion ("System Slice"):**
   - `focusNodeId` at `L0` only filters immediate 1-hop neighbors. You cannot select a portion of the system (e.g., *"Inbound Email Ingestion"* across Edge Worker → Queue → Backend → DB) and view its end-to-end multi-hop slice + boundary crossings + aggregated summary in isolation.
3. **AI Agents Still Re-Scan Raw Source Code Instead of Reading dCosmos Knowledge:**
   - `dcosmos-mcp` currently exposes 6 structural/sync tools (`get_system_blueprint`, `get_blast_radius`, `report_agent_focus`, `sync_managed_docs`, `get_system_map`, `upsert_system_map`), none of which expose `ElementInternals`, `LogicFlowGraph`, runtime bindings, or `.dcosmos/notes/*.md` screen memories.
   - Coding agents waste 50k–200k tokens per session grepping source files instead of consuming a pre-digested, commit-verified system capsule in `<1,500` tokens.
4. **Blind Exploration (No System / Logic / Binding Search):**
   - `CommandPalette.tsx` (`Ctrl+K`) currently filters 18 static UI command strings. Users cannot search for `"ALLOWLIST_KV"`, `"email"`, `"webhook"`, `"d1"`, or `"reject"` to jump directly to the owning service, handler, logic step, or memory note.
5. **No Commit-Anchored Incremental Re-Analysis Across Projects:**
   - `.dcosmos/notes/*.md` hashes individual files via `blake3`, but `docs/architecture.md` and workspace projects do not record **per-project Git `HEAD` commit IDs**.
   - Without commit anchors, dCosmos cannot tell you *"backend moved 4 commits ahead (`a1b2c3d..9f8e7d6`); 2 files changed; 1 architecture edge and 2 logic memories are impacted"* or trigger a surgical delta-only update.

---

## 2. Guiding Engineering Principles (Strict Guardrails)

Agents implementing this plan MUST obey [`AGENTS.md`](../AGENTS.md) and these optimization constraints:

1. **Minimal Modifications & Reuse First:** Extend existing crates (`dcosmos-core`, `dcosmos-git`, `dcosmos-extract`, `dcosmos-docs`, `dcosmos-mcp`) and UI components (`SystemArchitectureView.tsx`, `CommandPalette.tsx`) rather than introducing new frameworks, databases, or heavy dependencies.
2. **O(Changed Files) Incremental Work:** Checking freshness across a 15-repo workspace must take **`< 10 ms`** (reading `.git/HEAD` refs, zero full-tree file walks). Re-analyzing after commits must touch **only** files returned by `git diff --name-only <anchored_commit>..HEAD` plus uncommitted dirty files.
3. **File-First Source of Truth:** Keep Markdown + YAML frontmatter + `.dcosmos/` JSON/TOML files as canonical storage so Git diffs, PR reviews, AI CLIs, Windows (`windows/`), and macOS (`macos/`) interoperate with zero FFI or DB coupling.
4. **Zero Browser Graph Libraries:** Never add `mermaid`, `dagre`, `elkjs`, or `cytoscape` to `windows/apps/desktop/package.json`.

---

## 3. Pillar 1 — Environment Zones (Cloud / Edge / Local / CI / External) & Portion Slicing

### 3.1 On-Disk Mermaid Zone Contract (100% Standard Mermaid Compatible)

Support standard Mermaid `subgraph` blocks **and** optional `%% @dcosmos-zone` directives in `docs/architecture.md` and `docs/flows/*.md`:

```mermaid
flowchart LR
    %% @dcosmos-sync id="system-map" lens="c4-context"
    %% @dcosmos-zone id="zone_edge" kind="edge" label="Cloudflare Edge"
    %% @dcosmos-zone id="zone_cloud" kind="cloud" label="Production Cloud (Fly / AWS)"
    %% @dcosmos-zone id="zone_local" kind="local" label="Local Developer Machine"
    %% @dcosmos-zone id="zone_ext" kind="external" label="External SaaS"

    subgraph zone_edge ["Cloudflare Edge"]
        email_worker["cloudflare-email-worker"]
        allow_kv[("ALLOWLIST_KV")]
    end

    subgraph zone_cloud ["Production Cloud"]
        api["familyOS Backend API"]
        mail_db[("Postgres / D1")]
    end

    subgraph zone_local ["Local Machine"]
        desktop["dCosmos Desktop (Tauri)"]
    end

    email_worker -->|HTTPS Webhook| api
    email_worker --> allow_kv
    api --> mail_db
```

### 3.2 Deterministic Zone Inference (Zero-AI Fallback)
When no `subgraph` or `%% @dcosmos-zone` is present, infer `ExecutionZone` (`"edge" | "cloud" | "local" | "ci" | "external"`) deterministically:
- **`edge`**: `wrangler.toml` / `wrangler.jsonc`, Cloudflare Workers/Pages, Vercel Edge, Deno Deploy.
- **`local`**: Tauri/Electron/SwiftUI desktop apps, CLI binaries, `.git`/MCP local bus, or nodes with an active local listening TCP port (`RuntimePortBinding` on `127.0.0.1` / `localhost`).
- **`cloud`**: Dockerized services (`Dockerfile`, `fly.toml`, `railway.json`, `render.yaml`, `k8s/`), hosted databases (`postgres`, `d1`, `rds`, `supabase`, `redis`), cloud queues/buckets (`r2`, `s3`, `sqs`).
- **`ci`**: `.github/workflows`, GitHub Actions, build pipelines.
- **`external`**: Third-party APIs/SaaS (`Stripe`, `Resend`, `OpenAI`, `GitHub API`, `Slack`, `Auth0`).

### 3.3 Visual Representation (2D & 3D) + Portion Slicing
- **2D View:** Render translucent, labeled **Zone Containers** (dashed rounded boundary boxes with subtle semantic tint: Cyan = Edge, Indigo = Cloud, Emerald = Local, Amber = External, Violet = CI) enclosing their member nodes. Highlight **cross-zone boundary edges** (e.g., `Local → Cloud` or `Edge → Cloud`) with a distinct protocol pill (`HTTPS`, `SMTP`, `IPC`, `Binding`).
- **3D View:** Keep the 3 vertical architectural planes or toggle **"Zone Planes"** (`Edge & External` / `Cloud Services & Data` / `Local & Developer Runtime`) so users can visually separate Cloud vs. Local execution in 3D space.
- **Portion / Slice Mode ("Understand This Portion"):**
  - Right-click any node (or multi-select `Shift+Click` 2+ nodes) → **"Isolate System Slice"** (with hop depth selector: `1 hop`, `2 hops`, `Full Upstream → Downstream Chain`).
  - Dims or hides unrelated subsystems and opens a compact **Slice Brief Card** summarizing:
    1. **Zones crossed** (e.g., `Cloudflare Edge → Production Cloud`),
    2. **Entry triggers & protocols**,
    3. **Data stores / bindings mutated**, and
    4. **Linked Screen Memories** for every node in the slice.

---

## 4. Pillar 2 — Dual-Audience AI Digest (MCP + Files Instead of Scanning Raw Code)

### 4.1 `.dcosmos/system-digest.md` (Deterministic AI Entry File)
Whenever a workspace or project is indexed or synced, dCosmos writes/updates a compact, deterministic file at `.dcosmos/system-digest.md` (target size: **2–6 KB**, `<1,500 tokens`).

**Structure of `.dcosmos/system-digest.md`:**
1. **YAML Frontmatter:** `generatedAt`, `projectCommits` map, `schemaVersion: 1`.
2. **Zones & Services Table:** `id | zone (edge/cloud/local) | runtime | repoPath | entryHandlers | bindings`.
3. **Key Contracts & Entrypoints:** Concise list of discovered handlers (`file:line`), parameters, and outbound I/O (`KV`, `D1`, `SQL`, `HTTP`, `IPC`).
4. **Curated Memory Index:** Pointers to `.dcosmos/notes/*.md` and `docs/flows/*.md` with `fresh | stale` status and 1-line summaries.

> **Agent Workflow Impact:** Adding a 2-line rule in a repo's `AGENTS.md` / `CLAUDE.md` (*"Read `.dcosmos/system-digest.md` or call `dcosmos-mcp` `query_system_context` before scanning source directories"*) allows any AI agent to understand the architecture and locate exact handler `file:line` coordinates in **one tool call**, skipping 95% of exploratory file reads.

### 4.2 Three New Zero-Scan MCP Tools in `windows/crates/dcosmos-mcp/src/lib.rs` (and `macos/` `--mcp-stdio`)

Extend `tools/list` and `execute_tool` with:

1. **`query_system_context`**
   - **Input:** `{ "element"?: string, "handlerId"?: string, "depth"?: "overview" | "internals" | "logic", "includeMemories"?: boolean }`
   - **Behavior:** Reads directly from warm `SymbolCache` + `extract_element_internals` / `extract_handler_logic_flow` + `.dcosmos/notes/*.md`. Returns structured JSON containing execution zone, runtime bindings, handler parameters, decision branches, downstream transforms, commit freshness, and human/AI memory notes.
   - **Latency Budget:** `< 10 ms` warm cache, zero full-repo walk.

2. **`search_system`**
   - **Input:** `{ "query": string, "kind"?: "all" | "service" | "handler" | "binding" | "table" | "note", "limit"?: number }`
   - **Behavior:** Calls the shared Rust `search_system_index` engine (Section 5) so agents can ask *"where is `ALLOWLIST_KV` used?"* or *"find email rejection logic"* and receive exact node IDs, handler IDs, and `file:line` anchors.

3. **`get_architecture_drift_since_commit`**
   - **Input:** `{ "projectPaths"?: string[] }`
   - **Behavior:** Compares each project's current `HEAD` + dirty files against `anchoredCommit` (Section 6) and returns **only** the changed files, impacted architecture nodes, and stale `.dcosmos/notes/*.md` / `docs/*.md` files requiring update.

---

## 5. Pillar 3 — Instant System & Logic Omni-Search (No Blind Exploration)

### 5.1 Shared Rust Search Engine (`dcosmos-extract` / `dcosmos-core`)
Add `SystemSearchHit` to `dcosmos-core/src/models.rs`:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSearchHit {
    pub id: String,
    pub kind: String, // "service" | "zone" | "handler" | "binding" | "table" | "symbol" | "note"
    pub title: String,
    pub subtitle: String,
    pub repo_path: String,
    pub element_name: String,
    pub zone: String, // "edge" | "cloud" | "local" | "ci" | "external"
    pub handler_id: Option<String>,
    pub file_path: Option<String>,
    pub line: Option<u32>,
    pub score: u32,
}
```

**Indexing Strategy (Zero Database Needed):**
- Query across already-cached `SymbolCache::all_facts()`, manifest bindings (`wrangler.toml`, `Cargo.toml`, `package.json`), `docs/architecture.md` nodes, and `.dcosmos/notes/*.md` frontmatter/headings.
- Pure-Rust case-insensitive prefix + token + camelCase/snake_case scorer (`exact match = 100`, `prefix = 75`, `word boundary = 55`, `substring = 30`, `note body match = 15`), returning top `N` (default `25`) in **`< 3 ms`** for typical workspaces.

### 5.2 UI Integration (`CommandPalette.tsx` + In-Canvas Filter)
1. **Upgrade `CommandPalette.tsx` (`Ctrl+K`):**
   - Keep existing app commands, and debounce (`80 ms`) calls to `dcosmosBridge.searchSystem(query)` whenever `query.trim().length >= 2`.
   - Group hits with clear badges (`[EDGE]`, `[CLOUD]`, `[LOCAL]`, `[HANDLER]`, `[KV/DB]`, `[MEMORY]`).
   - Selecting a hit navigates **directly to that exact context**:
     - `service` → opens `System` at `L1 Internals` for that service.
     - `handler` → drills `systemDrillStack` straight to `L2 Logic Flow` for that handler and centers the camera.
     - `binding` / `table` → highlights the binding node and all handlers reading/writing it.
     - `note` → navigates to `note.screenKey` and opens the `ScreenMemoryDrawer`.
2. **In-Canvas Quick Filter (`/` shortcut in `SystemArchitectureView.tsx`):**
   - Compact search pill in the System toolbar that live-highlights matching nodes/zones in 2D/3D and dims non-matching nodes, with a `"Slice Matches"` button to isolate them.

---

## 6. Pillar 4 — Commit-Anchored Incremental Architecture & Docs Sync

### 6.1 Commit Anchor Schema (Minimal & Git-Friendly)

1. **Overall System Architecture (`docs/architecture.md` YAML frontmatter):**
   ```yaml
   ---
   title: familyOS System Architecture
   type: system-map
   anchoredAt: "2026-12-27T01:00:00Z"
   projectCommits:
     familyOS/backend: "a1b2c3d4e5f6"
     cloudflare-email-worker: "9f8e7d6c5b4a"
   ---
   ```
2. **Screen Memory Notes (`.dcosmos/notes/<slug>.md` YAML frontmatter):**
   Add `anchoredCommit: "<short-or-full-oid>"` alongside the existing `sourceFiles` and `sourceHash` fields!
3. **Fast Local Ledger (`.git/dcosmos/commit-ledger.json` — gitignored ephemeral cache):**
   Caches `{ repoPath -> { headOid, dirtyCount, lastCheckedMs, reverseDeps: { relFilePath -> [ArtifactRef] } } }` so cross-workspace drift status renders instantaneously on launch.

### 6.2 Fast Zero-Spawn `HEAD` Reader in `dcosmos-git`
Add `dcosmos_git::resolve_head_oid_fast(repo_root: &Path) -> Option<String>`:
- First attempts direct file read of `.git/HEAD` (and `.git/refs/heads/<branch>` or `.git/packed-refs`, supporting worktree `.git` gitdir files) in **`< 0.15 ms`** with zero process spawn!
- Falls back to `run_git(repo_root, &["rev-parse", "HEAD"])` only for exotic ref formats.

### 6.3 Ultra-Optimized Incremental Sync Pipeline

```mermaid
flowchart LR
    check(["1. Fast HEAD Check\n(<0.2ms/repo via .git/HEAD)"]) --> cmp{"HEAD == anchoredCommit\n& clean tree?"}
    cmp -->|yes| fresh(["100% Fresh\n(0 CPU / 0 I/O)"])
    cmp -->|no| diff["2. git diff --name-only\nanchoredCommit..HEAD + dirty"]
    diff --> intersect["3. Reverse-Dep Intersection\n(boundPaths + sourceFiles + manifests)"]
    intersect --> tier1["4a. Tier-1 Instant Rust Sync\n(SymbolCache delta + @dcosmos-sync\n+ .dcosmos/system-digest.md)"]
    intersect --> tier2["4b. Tier-2 Targeted AI Delta\n(Only impacted notes/system-map,\npassing compact git diff)"]
```

**Impact Classification Rules (Preventing Unnecessary Updates):**
- **File edit inside a handler body** (no signature/import/manifest change):
  - **Impacted:** `L2 LogicFlowGraph` for that handler + any `.dcosmos/notes/logic_*.md` referencing that file.
  - **NOT Impacted:** `L0 docs/architecture.md` system map (stays **Fresh** — commit anchor can advance cleanly after verifying no topology-bearing files changed!).
- **New route / handler / `#[tauri::command]` / exported entrypoint:**
  - **Impacted:** `L1 ElementInternals` + `.dcosmos/system-digest.md` + `internals_*.md` note.
- **Manifest / Infrastructure edit** (`wrangler.toml`, `Cargo.toml`, `package.json`, `Dockerfile`, `docker-compose.yml`, `.env.example`, `schema.prisma`, `migrations/*.sql`):
  - **Impacted:** `L0 docs/architecture.md` system topology + `L1 ElementInternals` + `.dcosmos/system-digest.md`.

### 6.4 One-Click "Sync Impacted Docs" UX + Targeted AI Delta Prompt
- **Commit Status Pill in `SystemArchitectureView.tsx` Top Strip:**
  - Shows `Commit a1b2c3d · Up to date` (green) or `4 commits ahead · 2 docs impacted` (amber) with a 1-click **"Sync Impacted (2)"** button.
- **Targeted AI Delta Prompt (90–98% Token Reduction):**
  - Instead of asking the AI CLI to re-read the entire repository, dCosmos passes:
    1. The existing note / `docs/architecture.md` content,
    2. The compact structural diff from `dcosmos_core::compute_blueprint_diff`, and
    3. `git diff <anchoredCommit>..HEAD -- <impacted_files>` (capped to relevant hunks).
  - The AI updates **only** the affected paragraphs/nodes in seconds, and dCosmos stamps the new `anchoredCommit` + `blake3` `sourceHash`.

---

## 7. Phased Implementation Plan for Coding Agents

Each phase is self-contained, leaves the workspace buildable and passing all tests, and touches the minimum number of files.

### Phase 1 — Commit Anchors & Fast Incremental Impact Engine
- **Files to Modify:**
  - `windows/crates/dcosmos-git/src/lib.rs`: Add `resolve_head_oid_fast(&Path) -> Option<String>` and `diff_stat_between(&Path, &str, &[String]) -> String`.
  - `windows/crates/dcosmos-core/src/models.rs`: Add `anchored_commit: Option<String>` to `ScreenMemoryNote`, plus `ProjectCommitStatus` and `ImpactedArtifactReport` models.
  - `windows/apps/desktop/src-tauri/src/lib.rs`:
    - Stamp `anchoredCommit` in `.dcosmos/notes/*.md` and `projectCommits` in `docs/architecture.md`.
    - Add `get_workspace_commit_drift(project_paths)` and `sync_impacted_artifacts(project_paths, cli_id?)` commands.
  - `windows/apps/desktop/src/bridge/types.ts` & `dcosmosBridge.ts`: Wire typed IPC methods.
  - `windows/apps/desktop/src/features/system/SystemArchitectureView.tsx`: Display commit anchor badge + `"Sync Impacted (N)"` action.
- **Acceptance Test:** Unit test in `dcosmos-git` verifying `resolve_head_oid_fast` matches `git rev-parse HEAD` and detects exact changed files between two commits without full-repo scanning.

### Phase 2 — Cloud / Edge / Local Zones & Portion Slicing
- **Files to Modify:**
  - `windows/crates/dcosmos-core/src/models.rs`: Add `ExecutionZone` (`Edge | Cloud | Local | Ci | External`) to `ElementInternals` and `BlueprintNode` (optional `#[serde(default)]`).
  - `windows/crates/dcosmos-extract/src/logic_flow.rs`: Infer `ExecutionZone` from manifests (`wrangler.toml`, `Dockerfile`, `src-tauri`, etc.).
  - `windows/apps/desktop/src/features/system/SystemArchitectureView.tsx`:
    - Parse Mermaid `subgraph id ["Label"] ... end` and `%% @dcosmos-zone` directives in `parseMermaidTopology`.
    - Render 2D translucent Zone enclosures + cross-zone protocol badges, and add 3D Zone-plane toggle.
    - Upgrade `focusNodeId` to multi-hop **System Slice Isolation** (`1 hop`, `2 hops`, `Full Chain`) with a **Slice Brief Card**.
- **Acceptance Test:** Frontend Vitest suite verifying `parseMermaidTopology` preserves `subgraph` zones, `%% @dcosmos-zone` overrides, and deterministic zone fallback.

### Phase 3 — Instant System & Logic Omni-Search (`Ctrl+K` + Canvas Filter)
- **Files to Modify:**
  - `windows/crates/dcosmos-core/src/models.rs`: Add `SystemSearchHit`.
  - `windows/crates/dcosmos-extract/src/lib.rs` (or `search.rs`): Implement `search_system_index` over warm `SymbolCache`, manifest bindings, architecture nodes, and `.dcosmos/notes/*.md`.
  - `windows/apps/desktop/src-tauri/src/lib.rs`, `types.ts`, `dcosmosBridge.ts`: Expose `search_system`.
  - `windows/apps/desktop/src/features/palette/CommandPalette.tsx`: Render categorized search hits and deep-link selection directly into `systemDrillStack` + node selection.
  - `windows/apps/desktop/src/features/system/SystemArchitectureView.tsx`: Add `/` quick-filter input in the top strip to highlight/slice matching nodes live.
- **Acceptance Test:** Rust unit test verifying sub-5ms ranking across services, handlers, `ALLOWLIST_KV` bindings, and memory notes.

### Phase 4 — Dual-Audience AI Digest (`.dcosmos/system-digest.md` + MCP v2)
- **Files to Modify:**
  - `windows/crates/dcosmos-docs/src/lib.rs` (or `digest.rs`): Generate deterministic `.dcosmos/system-digest.md` from cached facts, zones, handlers, bindings, commit anchors, and memory summaries.
  - `windows/crates/dcosmos-mcp/src/lib.rs`: Add `query_system_context`, `search_system`, and `get_architecture_drift_since_commit` MCP tools.
  - `windows/crates/dcosmos-cli/src/main.rs`: Add `dcosmos-cli digest` and `dcosmos-cli sync --since-anchored` subcommands for CI and headless agent workflows.
- **Acceptance Test:** Extend `dcosmos-mcp` unit tests verifying `query_system_context` returns zones, bindings, logic branches, and memory notes in valid JSON-RPC 2.0 format.

### Phase 5 — macOS Parity (`macos/`)
- Mirror the shared on-disk contracts (`%% @dcosmos-zone`, `%% @dcosmos-icon`, `projectCommits` YAML frontmatter, `.dcosmos/notes/*.md`, `.dcosmos/system-digest.md`, and the 3 new `--mcp-stdio` tools) in pure Swift 5.9+ under `macos/Sources/dCosmosCore/` and `macos/Sources/dCosmos/` with zero external SPM dependencies.

---

## 8. Future Horizon (v0.5+ Roadmap, No Immediate Complexity Cost)

1. **Cross-Repo Contract & Queue/API Linker:**
   - Match outbound HTTP paths, queue names, and webhook payloads across sibling repos in a named Workspace Group (e.g., `cloudflare-email-worker` producer → `familyOS/backend` consumer) and flag mismatched payload contracts before deploy.
2. **Live Cloud + Local Telemetry Overlay (`.git/dcosmos/runtime-spans.jsonl`):**
   - Optional lightweight pipe from `wrangler tail`, OpenTelemetry stdout, or local dev logs into `.git/dcosmos/runtime-spans.jsonl` so real requests animate across Edge → Cloud → Local nodes with live latency/error badges.
3. **Ephemeral Scale Index (`.git/dcosmos/search.idx`):**
   - Keep Markdown + TOML files as the permanent source of truth forever. Only when a workspace exceeds `50,000+` symbols or `500+` memory notes, materialize a gitignored trigram/SQLite FTS5 cache under `.git/dcosmos/` that can be deleted and rebuilt from `.md` + source files in `< 200 ms`.

---

## 9. Mandatory Verification Checklist for Implementing Agents

Before marking any phase complete:
- **Windows (`windows/`):**
  1. `cd windows; cargo test --workspace --exclude dcosmos-desktop`
  2. `cd windows/apps/desktop; npm run typecheck; npm test; npm run build`
  3. `cd windows; cargo check -p dcosmos-desktop`
  4. `cd windows/apps/desktop; npm run tauri build`
- **macOS (`macos/` on macOS host):**
  1. `cd macos && swift test && swift build && sh ./scripts/build_app.sh`
