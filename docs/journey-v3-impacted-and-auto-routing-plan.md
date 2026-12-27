# dCosmos — Journey v3: Modification-Driven ("Impacted") Journeys & Zero-Pause Auto-Routing Plan

**Document:** `docs/journey-v3-impacted-and-auto-routing-plan.md`  
**Status:** Ready for Multi-Agent Implementation  
**Builds On:** [`docs/journey-navigation-v2-agent-plan.md`](journey-navigation-v2-agent-plan.md), [`AGENTS.md`](../AGENTS.md)

---

## 1. Core Product Thesis: Why Request Journey Exists

Manual clicking/double-clicking in System View only lets a developer inspect **one static layer at a time**, and traditional **Blast Radius / WIP** views only show a **flat list of changed files or neighboring boxes**. Neither answers the real engineering question when reviewing AI-written or human-written changes:

> *"Which real user/system workflows execute my modified lines of code, which branch conditions must be true to reach them, how does payload state mutate across that change, and which downstream databases, queues, or services feel the side effects afterward?"*

**Journey v3** transforms Request Journey Studio from a manual stop-and-go graph walker into an **automated top-to-bottom (`L0 → L1 → L2 → downstream L0`) execution & change-investigation engine**:

1. **Auto-Generated "Impacted Journeys" List (`WIP` / `HEAD` / `Branch`):** Automatically discovers every top-level route, IPC command, queue consumer, cron job, or CLI entrypoint whose execution path passes through modified files/lines (directly or via transitive module imports), presenting them as ready-to-play journeys.
2. **Target-Seeking & Input-Driven Auto-Branching (Zero Stop-and-Go):** Pre-solves `branchChoices` across `L0 → L1 → L2` so playback glides continuously from the top-level client trigger straight into the modified code lines (or evaluates pre-seeded sample inputs / happy-vs-failure presets) without nagging the user at every fork.
3. **Modification & Data-Flow Illumination:** Highlights modified hops on the 2D/3D canvas and timeline rail (`● +14 / -3`), embeds the exact Git diff hunk inside Source Peek, and rolls up end-to-end findings (trust zones crossed, DB/KV/Queue bindings mutated *downstream* of the edit, guards passed/skipped, and reachable failure exits).

---

## 2. Strict Guardrails for Implementing Agents

All agents MUST follow [`AGENTS.md`](../AGENTS.md):
1. **Architecture Isolation:** `windows/` (Tauri 2 + React 18 + TypeScript + Zustand + Rust workspace) and `macos/` (pure Swift 5.9+ / SwiftUI / AppKit, zero external SPM dependencies) interoperate strictly via on-disk contracts.
2. **Forbidden Packages:** **Never** add `mermaid`, `dagre`, `elkjs`, or `cytoscape` to `windows/apps/desktop/package.json`.
3. **0.0% Idle CPU:** `ArchitectureGraphCanvas` must request `requestAnimationFrame` frames **only** during active playback, camera spring motion, or hover transitions.
4. **Git & Process Safety:** **Never** run `git commit`, `git push`, `git tag`, or publish releases unless explicitly requested. Never force-kill `dcosmos-desktop.exe` during `npm run tauri build`.

---

## 3. Architecture & Feature Specification (5 Pillars)

```mermaid
flowchart LR
    GitDiff["1. Git Diff & Line Hunk Mapper\n(WIP / Last Commit / Branch Diff)"] --> Synth["2. Impacted Journey Synthesizer\n(L2 Modified Step -> L1 Handler -> L0 Caller)"]
    Synth --> Solver["3. Auto-Branch Solver\n(Target-Seeking + Confidence Input Match)"]
    Solver --> Studio["4. Journey Studio 'Impacted' Tab\n(Canvas Diff Halos + Inline Hunk Peek)"]
    Solver --> Findings["5. End-to-End Findings Rollup\n(State Delta + Downstream Bindings + Zones)"]
```

### Pillar 1 — Git Modification & Line-Hunk Mapping (`dcosmos-git` + `dcosmos-extract`)

Extend existing working-tree and commit-drift extraction (`preview_working_tree_impact` in `src-tauri/src/lib.rs`, `dcosmos-git`, and `dcosmos-extract::logic_flow`) to map line-level Git diffs onto `L1` handlers and `L2` `LogicFlowNode` ranges:

- **Three Selectable Diff Scopes (`DiffScope`):**
  - `"wip"` *(default when working tree is dirty)*: Uncommitted staged + unstaged + untracked changes against `HEAD`.
  - `"head"`: Most recent commit (`HEAD~1..HEAD`) — automatic fallback when the working tree is clean so developers can immediately inspect what the last commit changed!
  - `"branch"`: Current feature branch vs. default base branch (`merge-base(HEAD, main)..HEAD`).
- **Direct + 1-Hop Transitive Call/Import Attribution:**
  - **Direct Match:** A modified file `rel_path` with changed line ranges `[hunk_start..hunk_end]` overlaps a `LogicFlowGraph` handler (`line_start..line_end`) and one or more `LogicFlowNode` items (`node.file_path`, `node.line_start..node.line_end`).
  - **Helper / Service Import Match:** If a modified file is a shared service/utility (e.g., `src/auth/jwt.service.ts` or `crates/dcosmos-extract/src/logic_flow.rs`) rather than a top-level controller, match workspace endpoints whose file imports or calls symbols from the modified module (reusing `extract_file_content` symbol/import facts) and mark the calling `L2` step (`step` / `io`) as `[calls modified module]`.
- **New Models (`windows/crates/dcosmos-core/src/models.rs`):**
  - `ModifiedLineHunk { old_start: u32, old_lines: u32, new_start: u32, new_lines: u32, added: u32, removed: u32, preview_patch: String }`
  - `ModifiedLogicNodeHit { node_id: String, node_label: String, role: String, state: String /* "added" | "modified" */, added_lines: u32, removed_lines: u32, patch_snippet: String, attribution: String /* "direct" | "imported-helper" */ }`
  - `ImpactedJourneySummary`:
    - `id: String`, `title: String` (e.g. `"backend › POST /v1/auth/login (JWT Guard Modified)"`)
    - `diff_scope: String` (`"wip" | "head" | "branch"`)
    - `repo_path: String`, `element_name: String`, `handler_id: String`, `trigger_kind: String`, `zone: ExecutionZone`
    - `changed_files: Vec<String>`, `total_added: u32`, `total_removed: u32`
    - `modified_nodes: Vec<ModifiedLogicNodeHit>`
    - `precomputed_branch_choices: BTreeMap<String, String>` *(pre-solved `nodeId -> edgeId` map leading straight through the modified step(s)!)*
    - `downstream_bindings_after_edit: Vec<String>` *(e.g. `["MAIN_DB", "AUDIT_QUEUE"]` — bindings executed on or after the modified hop!)*
    - `scenario_variant: Option<String>` *(e.g. `"Happy Path"` vs `"Error Guard Branch"` when a diff touches separate mutually exclusive branches)*

### Pillar 2 — Target-Seeking Branch Solver (`solveBranchesToTargets`)

Eliminate manual fork prompting when investigating modifications:

- **DAG Reverse-Reachability & Shortest Path (`journeyBuilder.ts` / `journeyEngine.ts`):**
  - Add `solveBranchesToTargets(nodes, edges, startNodeId, targetNodeIds): Record<string, string>`.
  - Given one or more modified `targetNodeIds` in a frame (`L0`, `L1`, or `L2`), walk the graph from `startNodeId` (cycle-safe DFS/BFS) to find paths passing through the maximum number of `targetNodeIds`, then emit exact `branchChoices[forkNodeId] = edgeId` for every multi-edge node along that route.
  - **Multi-Branch Diff Splitting:** If modified nodes `M1` and `M2` sit on **mutually exclusive** branches of a decision diamond (e.g., `M1` is inside `if (!token) -> Return 401` and `M2` is inside the `else -> Issue Session` continuation), synthesize **two distinct `ImpactedJourneySummary` entries**:
    1. `POST /v1/auth/login — Modified Happy Path (+12/-2)`
    2. `POST /v1/auth/login — Modified Guard / Error Path (+5/-1)`
    so the developer can play each affected execution scenario end-to-end with one click!
- **Fix Early-Return Priority Bug in `buildRequestJourney` (`journeyBuilder.ts`):**
  - Update `edgePriority` so `branch_true` edges pointing to dead-end early returns (`target.role === "output"` with `outDegree === 0` when a sibling edge continues into deeper `step`/`io`/`decision` nodes) do **not** hijack default happy-path traversal after 2 hops.

### Pillar 3 — Confidence-Aware Input Auto-Resolution & Scenario Modes (`journeyEngine.ts` + `traceSimulator.ts`)

Eliminate stop-and-go fork pauses for **all** journeys (even when no files are modified):

- **Three Resolution Modes on `JourneySession` (`autoResolveMode`):**
  1. `"target-modified"` *(auto-selected when launching an Impacted Journey)*: Follows `precomputedBranchChoices` straight through modified nodes across `L0 → L1 → L2`, then continues along the primary non-error path to completion. **Zero manual pauses.**
  2. `"inputs-happy"` *(new default for general exploration)*:
     - Auto-seeds `sampleInputs` immediately from `logic.params` (`defaultSample`) on launch — no manual *"Open Sample Inputs → Apply"* required.
     - Evaluates `node.conditionExpr || node.subtitle || node.label` (fixing `logicToGraph` so `conditionExpr`, `transformHint`, `bindings`, `filePath`, and `lineStart` are preserved on `JourneyInputNode`).
     - **Aggressive Fuzzy & Suffix Parameter Matching (`evaluateConditionWithConfidence`):**
       - Matches exact dotted paths (`dto.email`), nested objects inside top-level params (`params.dto = { email: ... }`), and bare leaf suffixes (`email` matching `dto.email` or `req.body.email`), plus `&&` / `||` compound guards and `.length` checks.
       - Returns `{ matched: boolean, confident: boolean, matchedKeys: string[] }`.
       - **Crucial Guard Safeguard:** When `confident === true` (the expression actually matched a key in `sampleInputs`), follow the evaluated `YES`/`NO` branch. When `confident === false` (the `if (!dbUser)` guard checks an internal local variable from a prior DB query not present in `sampleInputs`), automatically choose the **non-error continuation branch** instead of treating `dbUser` as `undefined` and falsely crashing into a `404` early exit!
     - At non-decision `L0`/`L1` multi-edge forks, auto-selects the highest-priority primary edge without pausing (`status` stays `"playing"`), while keeping numbered `[1]–[9]` Fork Cards visible in the right inspector so the user can click or press `1–9` anytime to reroute.
  3. `"error-paths"` *(1-Click Failure Audit Mode)*: Automatically selects guard rejections, `catch` blocks, and `4xx/5xx` error branches to show how a request fails.
  4. `"manual-forks"` *(Classic Interactive Mode)*: Pauses with `status: "at_fork"` at every unchosen fork.
- **1-Click Input Presets in Studio:**
  - Auto-derive two instant payload buttons from `logic.params`: **`Valid Sample`** (populated defaults) and **`Empty / Invalid Payload`** (`""`, `false`, `0`, `null`) so users can watch decision diamonds flip live on the canvas!

### Pillar 4 — End-to-End Journey Findings & Live State Transformation Rollup

Give developers high-signal architectural answers that manual node clicking cannot compute:

- **Per-Hop State Snapshot & Delta (`computeJourneyFindings` in `journeyEngine.ts`):**
  - Track evolving `stateSnapshot` + concise `stateDelta` across every step (`Initialized { email }`, `Guard (!dto.email) → NO (passed)`, `user = [db.users.findUnique]`, `Modified Step (+8/-2): Added rate-limit check`, `Returned 200 OK`).
- **Session-Wide "What We Found" Summary Card (Right Inspector Top Section):**
  - **Modification Impact:** Number of modified hops hit (`2 modified steps · +18 / -4 lines`) + jump button **`Jump to Modified Step ⤵`**.
  - **Trust & Zone Crossings:** Ordered boundary transitions (e.g., `Local Client → Edge Worker → Cloud API → Cloud DB`).
  - **Data Stores & Bindings Touched:** Grouped into *Read/Queried* vs. *Mutated Downstream of Edit* (highlighting bindings affected *after* a modified code block!).
  - **Guards & Untested Branches:** Count of guards passed along this route vs. alternative error/early-exit branches branching off the active corridor.

### Pillar 5 — Journey Studio UI, Canvas Diff Halos & WIP Drawer Bridge

Surface Modification Journeys cleanly across the UI:

- **New First Tab in Journey Studio Left Sidebar (`Impacted (N)`):**
  - Tabs become: **`Impacted (N)`** *(auto-selected whenever `N > 0`!)* · **`Routes (M)`** · **`System`** · **`Saved`**.
  - Compact scope switcher inside `Impacted`: **`WIP (Uncommitted)`** · **`Last Commit`** · **`Branch`**.
  - Each Impacted Journey card displays:
    - Trigger badge (`POST`, `IPC`, `QUEUE`), route/handler name, service name.
    - Diff pill (`+14 -3` in emerald/rose) + modified step pills (`Verify JWT`, `Insert Session`).
    - Downstream impact micro-tag (`→ touches MAIN_DB, AUTH_KV`).
- **2D / 3D Blueprint Canvas Diff Illumination (`sysCanvasRenderer.ts` & `ArchitectureGraphCanvas.tsx`):**
  - Add optional `diffState?: "added" | "modified" | "removed"` and `diffBadge?: string` (e.g. `"+14/-3"`) on `SysNode`.
  - Render a crisp amber/emerald modification ring + top-right `+14/-3` pill on modified nodes so you immediately spot *where* in the 2D/3D architecture graph the code changed as the comet signal travels toward it.
  - Timeline chips in the bottom stepper rail also display an amber `●` modification dot so users can click straight to the modified hop in one click.
- **Inline Unified Diff in Right Inspector Source Peek:**
  - When inspecting a modified `L2` hop, toggle/display the color-coded unified diff hunk (`+` emerald / `-` rose lines) right inside **Source Peek** above or alongside the current snippet.
- **1-Click Launch from System View WIP Drawer (`SystemArchitectureView.tsx`):**
  - Add a **`Trace Impacted Journey ↗`** button on modified handler/file rows inside `.wip-impact-drawer` (and a top **"Open N Impacted Journeys"** CTA in the WIP drawer header) that calls `openJourneyWindow` with `initialTab: "impacted"` (and optional `entryHandlerId`).

---

## 4. Multi-Agent Implementation Breakdown (Parallel Workstreams)

Each workstream owns cleanly separated files so multiple agents can build in parallel waves.

### Workstream 1 — Rust Git Hunk Mapper & `list_impacted_journeys` Backend (`Rust` + Bridge)
- **Owner Scope:** Rust crates + Tauri command + TS bridge types.
- **Files:**
  - `windows/crates/dcosmos-core/src/models.rs`: Add `DiffScope`, `ModifiedLineHunk`, `ModifiedLogicNodeHit`, `ImpactedJourneySummary`.
  - `windows/crates/dcosmos-git/src/lib.rs`: Add fast unified line-hunk parser (`diff_file_line_hunks(repo_root, scope)` supporting `"wip"`, `"head"`, `"branch"` without shelling out when possible or with `CREATE_NO_WINDOW` git fallback).
  - `windows/crates/dcosmos-extract/src/logic_flow.rs`: Add `list_impacted_journeys(repo_roots, diff_scope)` mapping changed file hunks + 1-hop imported helper files onto `LogicFlowGraph` nodes and precomputing `precomputed_branch_choices` + `downstream_bindings_after_edit`.
  - `windows/apps/desktop/src-tauri/src/lib.rs`: Expose `list_impacted_journeys` Tauri command and pass optional `initial_tab` / `diff_scope` in `open_journey_window`.
  - `windows/apps/desktop/src/bridge/types.ts` & `windows/apps/desktop/src/bridge/dcosmosBridge.ts`: Add typed wrappers.
- **Acceptance Criteria:**
  - Rust unit tests verify: (a) modified lines inside an `if` branch produce an `ImpactedJourneySummary` with `precomputed_branch_choices` routing into that branch, (b) edits to two mutually exclusive branches emit two scenario journeys, (c) clean working tree falls back cleanly or inspects `HEAD~1..HEAD` when `scope == "head"`.

### Workstream 2 — Auto-Branch Solver, Confidence Input Matcher & Findings Engine (`TypeScript Core`)
- **Owner Scope:** Pure TypeScript engine modules + Vitest suite (zero React/CSS edits).
- **Files:**
  - `windows/apps/desktop/src/features/system/traceSimulator.ts`: Add `evaluateConditionWithConfidence` (fuzzy suffix & nested param resolution, `&&`/`||` support, confidence flag so unbound internal variables don't misfire negation guards).
  - `windows/apps/desktop/src/features/system/journeyBuilder.ts`: Add `conditionExpr`, `transformHint`, `bindings`, `filePath`, `lineStart`, `diffState`, `diffPatch` to `JourneyInputNode` / `JourneyStep`; fix early-return `edgePriority`; add `solveBranchesToTargets`.
  - `windows/apps/desktop/src/features/system/journeyEngine.ts`: Add `autoResolveMode` (`"target-modified" | "inputs-happy" | "error-paths" | "manual-forks"`), continuous zero-pause `stepForward`, and `computeJourneyFindings(session)` (per-step state deltas, zones crossed, bindings mutated after edit, guards evaluated, reachable error exits).
  - `windows/apps/desktop/src/features/system/journeyEngine.test.ts`: Add comprehensive unit tests for all 4 resolution modes, fuzzy input matching, target-seeking branch solving, early-return avoidance, and findings rollup.
- **Acceptance Criteria:**
  - `npm test` passes 100% with new tests proving zero `at_fork` stalls in `"inputs-happy"`, `"error-paths"`, and `"target-modified"` modes.

### Workstream 3 — Canvas Diff Halos & Journey Studio UI (`React` + `Canvas` + `CSS`)
- **Owner Scope:** Studio UI, shared canvas node diff badge rendering, and WIP drawer launch button.
- **Files:**
  - `windows/apps/desktop/src/features/system/sysCanvasRenderer.ts` & `ArchitectureGraphCanvas.tsx`: Render `diffState` glow ring and `+added/-removed` micro-pill on modified nodes.
  - `windows/apps/desktop/src/features/system/DetachedJourneyApp.tsx`:
    - Add **`Impacted (N)`** tab (`WIP` / `Last Commit` / `Branch` scope toggle) and auto-focus it when modifications exist.
    - Preserve `conditionExpr`, `transformHint`, `bindings`, `filePath`, and `diffPatch` in `internalsToGraph` / `logicToGraph` and auto-seed `sampleInputs` on endpoint load.
    - Add topbar/inspector **Resolution Mode pill** (`Auto: Inputs & Happy` · `Auto: To Modified` · `Failure Audit` · `Ask at Forks`) + 1-click **`Valid` / `Invalid`** input presets.
    - Add **"Journey Findings & Data Flow"** rollup card + **`Jump to Modified Step`** CTA + colorized inline unified diff in **Source Peek**.
    - Auto-drill `L0 → L1 → L2` seamlessly during `Play` when starting from a `System (L0)` node in auto-resolve modes.
  - `windows/apps/desktop/src/features/system/SystemArchitectureView.tsx`: Add **`Trace Impacted Journey ↗`** CTA in the WIP Impact Drawer.
  - `windows/apps/desktop/src/styles/app.css`: Styles for `.journey-impacted-card`, `.diff-pill`, `.journey-findings-card`, `.logic-diff-peek`, and mode switcher pills (dark + light themes).
- **Acceptance Criteria:**
  - Opening Journey Studio on a repo with uncommitted changes immediately lists the affected end-to-end journeys, lights up modified hops on the 2D/3D canvas, plays top-to-bottom without manual fork prompts, and displays inline Git diff hunks + state transformations.

### Workstream 4 — macOS SwiftUI Parity (`macos/`)
- **Owner Scope:** Pure Swift 5.9+ / SwiftUI (`macos/Package.swift`).
- **Files:**
  - `macos/Sources/dCosmosCore/Engine/JourneyEngine.swift`
  - `macos/Sources/dCosmos/Views/SystemArchitectureView.swift`
- **Acceptance Criteria:**
  - Zero external SPM dependencies; matches `Impacted` journey synthesis and `.dcosmos/journeys/*.md` portability.

---

## 5. Recommended Execution Waves

1. **Wave 1 (Parallel — Zero File Overlap):**
   - **Agent A** executes **Workstream 1** (Rust hunk mapper + `list_impacted_journeys` + IPC bridge).
   - **Agent B** executes **Workstream 2** (`traceSimulator.ts` + `journeyBuilder.ts` + `journeyEngine.ts` + Vitest tests).
2. **Wave 2 (Integration & Studio UX):**
   - **Agent C** executes **Workstream 3** (`sysCanvasRenderer.ts`, `DetachedJourneyApp.tsx`, `SystemArchitectureView.tsx` WIP bridge, `app.css`) consuming Wave 1 & Wave 2 APIs.
3. **Wave 3 (Optional / macOS Host):**
   - **Agent D** executes **Workstream 4** (`macos/`).

---

## 6. Mandatory Verification Checklist (`AGENTS.md`)

Before finishing, the final integration agent on `windows/` MUST run and pass:

1. `cd windows; cargo test --workspace --exclude dcosmos-desktop`
2. `cd windows/apps/desktop; npm run typecheck; npm test; npm run build`
3. `cd windows; cargo check -p dcosmos-desktop`
4. Check `Get-Process -Name dcosmos-desktop -ErrorAction SilentlyContinue` — if closed, run `cd windows/apps/desktop; npm run tauri build`; if running, ask the user to close it rather than force-killing it.
