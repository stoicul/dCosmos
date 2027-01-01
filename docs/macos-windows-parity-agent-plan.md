# sCosmos — macOS 1:1 Windows Parity Audit & Multi-Agent Implementation Plan

**Document:** `docs/macos-windows-parity-agent-plan.md`  
**Status:** Ready for Multi-Agent Implementation  
**Companion Specs:** [`AGENTS.md`](../AGENTS.md), [`docs/agent-implementation-plan.md`](agent-implementation-plan.md), [`docs/system-view-v2-agent-plan.md`](system-view-v2-agent-plan.md), [`docs/journey-v3-impacted-and-auto-routing-plan.md`](journey-v3-impacted-and-auto-routing-plan.md)

---

## 1. Executive Summary & Architectural Guardrails

The Windows edition (`windows/`) is the reference implementation of sCosmos. A line-by-line audit across `windows/apps/desktop/src/` + `windows/crates/` and `macos/Sources/` identified **78 concrete gaps** spanning broken runtime behaviors, missing subsystems (Request Journey Studio, Documentation Map, Tech Glossary), degraded 2D/3D canvas graphics, incomplete modal workflows, and static analysis / Mermaid / Git / AI CLI discrepancies.

### Mandatory Guardrails for All Agents (`AGENTS.md`)
1. **Strict Architecture Isolation:**
   - `macos/` MUST remain a **standalone pure Swift 5.9+ / SwiftUI / AppKit package** (`macos/Package.swift`, `macOS 13+`) with **zero external SPM dependencies** and **zero Rust/UniFFI coupling**.
   - Cross-platform interoperability happens **strictly** via shared on-disk contracts (`%% @dcosmos-sync`, `%% @dcosmos-bind`, `%% @dcosmos-zone`, `%% @dcosmos-icon`, `.dcosmos/config.toml`, `.dcosmos/rules.toml`, `.dcosmos/notes/*.md`, `.dcosmos/journeys/*.md`, `.dcosmos/system-digest.md`, `.git/dcosmos/agent-intents.jsonl`).
2. **Zero Main-Thread Blocking & 0.0% Idle CPU:**
   - Never run filesystem walks, regex extraction, `Process` (`git` / `lsof` / AI CLIs), or disk writes synchronously on `@MainActor` or inside SwiftUI `body` / `Canvas` closures.
   - `TimelineView` animations (comets, pulses, snowfall) must pause automatically when idle, hidden, or when `NSWorkspace.shared.accessibilityDisplayShouldReduceMotion` is enabled.
3. **Mandatory Verification Before Finishing Any Track:**
   ```sh
   cd macos && sh ./scripts/test.sh && swift build && sh ./scripts/build_app.sh
   ```
4. **Git Discipline:** Never run `git commit`, `git push`, `git tag`, or create releases unless explicitly requested by the user.

---

## 2. Complete Windows vs. macOS Gap Matrix

### 2.1 Critical Broken Behaviors on macOS (Must Fix First)
| ID | Broken Behavior on macOS | Windows Reference | macOS Location |
| :--- | :--- | :--- | :--- |
| **B-01** | **AI CLI overwrites docs with raw stdout & broken flags:** `codex` misses `--approve-for-me --skip-git-repo-check --add-dir`, `agy` misses `-p --mode accept-edits --add-dir`, conversational CLI stdout overwrites `docs/architecture.md` without extracting clean Markdown or stamping `projectCommits`, and zero lines stream to Debug Console. | `src-tauri/src/lib.rs:1633-1800` | `SystemDigestAndNotes.swift:318-470` |
| **B-02** | **`.dcosmos/` metadata marks repo dirty:** `GitWorktreeReader.dirtyFiles` does not exclude `.dcosmos/` files, so pinning nodes or saving notes/digests falsely flags dirty worktrees in Sidebar, WIP, and Changes Radar. | `dcosmos-git/src/lib.rs:84-119` | `GitWorktreeReader.swift:81-93` |
| **B-03** | **`goBack()` infinite A ↔ B ping-pong loop:** `goBack()` pops `navHistory` and calls `openRepo(...)`, which immediately pushes the outgoing page back onto `navHistory`. | `stores/appStore.ts:980-1012` | `ObservatoryStore.swift:408-413, 563-570` |
| **B-04** | **`Escape` traps user in Zen Zoom:** `zenZoom` hides `headerBar` (removing the toggle button from screen), and `onExitCommand` only clears `selectedNodeId` instead of exiting `zenZoom` / `fullscreenPaneId`. | `App.tsx:231-256, 441-546` | `ObservatoryView.swift:27-30`, `BlueprintCanvasView.swift:78-80` |
| **B-05** | **`Follow` live changes button is 100% inert:** `WorkspaceWatcher` drops `FSEvents` file paths and `ObservatoryStore` never reads `followLiveChanges`. | `App.tsx:168-191` | `WorkspaceWatcher.swift:48-60`, `ObservatoryStore.swift:122` |
| **B-06** | **Pinch-to-zoom snaps back to 100%:** `MagnificationGesture` assigns `zoom = $0` directly instead of multiplying a gesture-start base zoom; no scroll-wheel/trackpad zoom or cursor-focal zoom in either canvas; `Fit` ignores node bounds. | `BlueprintCanvas.tsx:229-247, 855-875` | `BlueprintCanvasView.swift:82-86, 189-192`, `SystemArchitectureView.swift:785` |
| **B-07** | **Dragging a Blueprint node detaches its edges & thrashes disk:** `pinNodePosition` mutates `node.x/y` without rerouting connected edge polylines and writes `.dcosmos/anchors.json` synchronously on every drag frame (ignoring `settings.anchorStorage`). | `graphGraphics.ts:678-746`, `appStore.ts:849-876` | `ObservatoryStore.swift:662-699` |
| **B-08** | **Live `BlueprintDiff` skipped on default `vs HEAD`:** `if currentBaseRef != "HEAD"` prevents uncommitted working-tree added/modified/removed diff states and `contractDeltaSummary` from ever computing in default mode. | `src-tauri/src/lib.rs:251-266` | `ObservatoryStore.swift:464-467`, `DocsEngine.swift:269-316` |
| **B-09** | **Right-click context menu targets wrong node:** Both canvases use container `.contextMenu` with `selectedNode ?? nodes.first` instead of cursor hit-testing — right-clicking empty space acts on `nodes[0]`. | `BlueprintCanvas.tsx:1106-1114`, `SystemArchitectureView.tsx:3466-3482` | `BlueprintCanvasView.swift:88-110`, `SystemArchitectureView.swift:786-824` |
| **B-10** | **`MermaidCodec.emitMermaid` destroys non-flowchart diagrams:** Always emits `flowchart LR`, overwriting `sequenceDiagram`, `erDiagram`, and `stateDiagram-v2` blocks on doc sync. | `dcosmos-mermaid/src/emitter.rs:13-77` | `MermaidCodec.swift:124-160` |
| **B-11** | **Split panes & Detached Canvas have no-op callbacks:** Secondary split panes and `DetachedCanvasWindowView` pass `{ _ in }` for `onSelectNode`, `onPinNode`, and `onInspectInSystem`. | `App.tsx:632-654`, `DetachedCanvasApp.tsx:130-140` | `ObservatoryView.swift:562-565`, `ModalsAndPopouts.swift:787-792` |
| **B-12** | **Workspace group switching & removal bugs:** Switching workspace groups leaves stale `activeRepo` / `resolvedDocsStorage` / `systemDrillStack`; `"Remove"` in sidebar always globally hides the repo (`removePinnedProject`) even inside a named workspace group. | `appStore.ts:716-769`, `ProjectsSidebar.tsx:479-498` | `ProjectsSidebarView.swift:54-60, 288-290` |
| **B-13** | **L2 2D Logic Flow layout zig-zags backwards & Trace ignores L0/L1/selection:** `layoutLayeredLogicNodes` buckets by `node.layer` (`0..2`) instead of topological BFS order; `computeActiveTrace` returns `nil` at L0/L1 and hardcodes `nodes.first` at L2. | `SystemArchitectureView.tsx:689-755, 1265-1330` | `SystemArchitectureView.swift:1095-1164` |
| **B-14** | **Command Palette & L1/L2 drill block `@MainActor`:** Keystrokes in `CommandPaletteView` scan up to 24 repos synchronously on `@MainActor`; `loadDepthData` runs `LogicFlowExtractor` synchronously on `@MainActor`. | `CommandPalette.tsx:55-73`, `SystemArchitectureView.tsx:1545-1607` | `ModalsAndPopouts.swift:138-147`, `SystemArchitectureView.swift:1098-1117` |

### 2.2 Missing Major Subsystems & UI Views
1. **Request Journey Studio (`DetachedJourneyApp.tsx`) & Inline Journey Dock (`sys-journey-bar`)**: 4-tab launcher (`Impacted` [`WIP`/`HEAD`/`Branch`], `Routes`, `System`, `Saved` `.dcosmos/journeys/*.md`), `L0 → L1 → L2 → Return → L0` call-stack engine, 4 auto-branch modes, ghost branch hover preview, findings & diff hunk inspector, bottom timeline rail.
2. **Documentation Map (`DocsFlowPanel.tsx`)**: Folder-grouped interactive doc cards in `Parallel (Code + Docs)` and `Docs Map` modes with search, drift counters, bi-directional Canvas ↔ Doc selection linking, and empty-state handling (currently blank screen on macOS when `docs.isEmpty`).
3. **Educational Tech Badges & Glossary (`TechBadge.tsx` + `techGlossary.ts`)**: Deterministic tech/protocol/binding detection with hover tooltips, click-to-pin explanation popovers, and `settings.showTechBadges`.
4. **Floating Node Inspector Cards (`.node-floating-card`)**: On both Blueprint Canvas and System Architecture Canvas (showing role/kind, diff state, `contractDeltaSummary`, bindings, `TechBadgeRow`, code snippet, live trace JSON `outputSnapshot`, and 1-click drill/journey/trace actions).
5. **Unreal Smoked-Glass Canvas Aesthetics**: Radial spotlight, 2-tier drafting grid with `+` crosshairs, smoked-glass cards (`22px` header wash, top filament, inner specular rim, contact shadow, pulsing energy aura), 7 `SysRole` geometric silhouettes, `drawPortPin` sockets, `drawArrowHead` directional tips, arc-length tapered comets, and pill-backed edge labels.

---

## 3. Parallel Multi-Agent Execution Plan (7 Workstreams)

```mermaid
flowchart TD
    TrackA["Track A: Store, Git, Watcher & AI CLI Fixes\n(ObservatoryStore + GitWorktreeReader + SystemDigestAndNotes)"]
    TrackB["Track B: Polyglot, Layout, Mermaid & CLI Parity\n(PolyglotExtractor + LogicFlowExtractor + MermaidCodec + DocsEngine)"]
    TrackC["Track C: Blueprint Canvas, Split Panes & Context Menu\n(BlueprintCanvasView + CanvasGraphics)"]
    TrackD["Track D: System View 2D/3D, Trace, Slice, WIP & Memory\n(SystemArchitectureView + TraceSimulator)"]
    TrackE["Track E: Request Journey Studio & Inline Journey Dock\n(JourneyEngine + JourneyStudioView)"]
    TrackF["Track F: Docs Map, Inspector, Markdown Reader & TechBadges\n(DocsAndReaderViews + TechGlossary)"]
    TrackG["Track G: Shell, Sidebar, Radar, Modals, Logo & Snowdrifts\n(ObservatoryView + ProjectsSidebarView + ModalsAndPopouts)"]

    TrackA --> TrackC
    TrackA --> TrackD
    TrackB --> TrackD
    TrackB --> TrackE
    TrackF --> TrackC
    TrackF --> TrackD
    TrackG --> TrackC
```

> **File Ownership Isolation:**  
> - **Wave 1 (Parallel Foundation):** `Track A`, `Track B`, `Track F`, and `Track G` touch disjoint files (except `BlueprintModels.swift`, whose new model structs should be added first as a 5-minute prerequisite).  
> - **Wave 2 (Parallel Canvas & Journey Surfaces):** `Track C`, `Track D`, and `Track E` build cleanly on Wave 1's models, extractors, and `TechBadgeView`.

---

### Prerequisite Step (Shared Models — `macos/Sources/dCosmosCore/Models/BlueprintModels.swift`)
Add the shared fields required across tracks before fanning out:
1. `AppSettings.showTechBadges: Bool = true` (Codable with custom decode fallback `true` so existing `settings.json` decodes cleanly).
2. `AgentStreamOverlay.dirtyFiles: [String] = []` (preserving `"M path"` and `"?? path"` entries).
3. `WipLogicDelta.handlerId: String? = nil`.
4. Journey models matching Windows (`WorkspaceEndpointEntry`, `ModifiedLineHunk`, `ModifiedLogicNodeHit`, `ImpactedJourneySummary`, `SavedJourneySummary`, `DetachedJourneyPayload`).

---

### Track A — Store, Navigation, Git Worktrees, Watcher & AI CLI Engine
**Owned Files:**
- `macos/Sources/dCosmos/Store/ObservatoryStore.swift`
- `macos/Sources/dCosmosCore/Engine/GitWorktreeReader.swift`
- `macos/Sources/dCosmosCore/Engine/WorkspaceWatcher.swift`
- `macos/Sources/dCosmosCore/Engine/SystemDigestAndNotes.swift`

**Tasks:**
1. **Git Worktree Hygiene (`GitWorktreeReader.swift`):**
   - Filter out `.dcosmos/` paths in `dirtyFiles(at:)` and add `dirtyFilesWithStatus(at:)` returning `"M <path>"` / `"?? <path>"` (mirroring `dcosmos-git/src/lib.rs:84-119`).
   - Follow `.git/worktrees/<name>/commondir` when reading `packed-refs` in `resolveHeadOidFast(at:)`.
   - Add `diffFileLineHunks(at:scope:)` supporting `"wip"`, `"head"` (`HEAD~1..HEAD`), and `"branch"` (`merge-base..HEAD`) unified diff hunk parsing (`@@ -a,b +c,d @@`).
2. **Event-Driven Watcher Path Delivery (`WorkspaceWatcher.swift`):**
   - Pass deduplicated relative changed paths `([String]) -> Void` from the `FSEventStreamCallback` (`cfPaths`) to `ObservatoryStore`.
   - In `ObservatoryStore`, when `followLiveChanges == true`, match the first changed path against `graph.nodes[*].boundPaths` after refresh and auto-select the impacted node (`App.tsx:168-191`).
3. **Store & Navigation Fixes (`ObservatoryStore.swift`):**
   - Fix `goBack()`: capture `remaining = Array(navHistory.dropLast())`, navigate without re-appending the outgoing view, and assign `navHistory = remaining`.
   - Add `setActiveWorkspaceId(_ id: String?)`: reset `systemDrillStack = [.system(label: "System")]`, validate whether `activeRepo` belongs to the new workspace group, and clear `activeRepo`/`graph`/`docs`/`doctor`/`selectedNodeId` if outside the group (`appStore.ts:716-741`).
   - Fix `resolvedDocsStorage` (`L175-180`): verify `activeRepo` is a member of `activeGroup` before falling back to `activeGroup.projectPaths.first`.
   - Sync `activeWorkspaceId` in `openRepo(...)` when clicking an open tab belonging to another workspace group (`appStore.ts:557-575`).
   - Add `removeProjectFromWorkspace(workspaceId:repoPath:)` (distinct from global `removePinnedProject`).
   - Always compute `DocsEngine.computeBlueprintDiff` in `refreshActiveRepo()` even when `baseRef == "HEAD"` (comparing `HEAD` vs working tree) and propagate `doc.driftedBlockCount + doc.brokenRefs.count` onto matching `graph.nodes[i].driftWarningCount`.
   - Match `PolyglotExtractor.detectListeningPorts()` by process CWD / repo name instead of assigning `ports.first` to `nodes[0]`.
   - Fix `pinNodePosition(id:x:y:)`: immediately call `BlueprintLayoutEngine.rerouteEdgesForNode(...)` in memory so wires stay attached during drag, debounce disk persistence by `250ms` off `@MainActor`, and respect `settings.anchorStorage` (`"inline"` updates `%% @dcosmos-bind` in managed docs; `"sidecar"` writes `.dcosmos/anchors.json`).
   - Implement `autoSyncManagedDocs`: when enabled, automatically apply `DocsEngine.applyDocSync` on watcher refresh for clean managed blocks.
4. **AI CLI Execution, Streaming & Anchoring (`SystemDigestAndNotes.swift`):**
   - Pass agentic non-interactive flags matching Windows (`src-tauri/src/lib.rs:1633-1715`):
     - `codex`: `["exec", "--approve-for-me", "--skip-git-repo-check", "-C", cwd.path] + peerDirs.flatMap { ["--add-dir", $0] } + [prompt]`
     - `claude`: `["-p", prompt]` (with `--add-dir` for workspace peers when supported)
     - `gemini`: `["-p", prompt]`
     - `agy`: `["--add-dir", cwd.path, "--mode", "accept-edits", "--print-timeout", "180s", "-p", prompt]`
   - Stream stdout/stderr line-by-line via an optional `onLogLine: ((String, Bool) -> Void)?` callback wired to `ObservatoryStore.appendDebugLog(source: "agent", ...)`.
   - Extract clean Markdown (from YAML `---` frontmatter or first `#` / ```` ```mermaid ```` block, stripping CLI banners) when capturing stdout, and stamp `anchoredAt` + per-project `projectCommits` YAML frontmatter on `docs/architecture.md`.
   - Differentiate `explainScreenWithCli` prompts across all 5 `ExplainMode`s (`summary`, `walkthrough`, `logic-flow`, `contracts`, `audit`).
   - Add `explainWipWithCli(projectPaths:cliId:)` writing `.git/dcosmos/wip-preview.md` and add optional `cliId` AI delta sync to `syncImpactedArtifacts`.

**Acceptance Criteria:**
- Clicking Back (`⌥←`) walks backward through history to empty stack without ping-ponging.
- Pinning a node reroutes edges at 60 FPS and does not mark the Git repo dirty.
- Running `Generate Map` with `claude` or `codex` streams live progress to Debug Console and writes valid YAML-anchored Markdown to `docs/architecture.md`.

---

### Track B — Polyglot Extractor, Layout, Mermaid Codec, Docs Engine & Headless CLI
**Owned Files:**
- `macos/Sources/dCosmosCore/Engine/PolyglotExtractor.swift`
- `macos/Sources/dCosmosCore/Engine/LogicFlowExtractor.swift`
- `macos/Sources/dCosmosCore/Engine/BlueprintLayoutEngine.swift`
- `macos/Sources/dCosmosCore/Engine/MermaidCodec.swift`
- `macos/Sources/dCosmosCore/Engine/DocsEngine.swift`
- `macos/Sources/dCosmos/App/dCosmosApp.swift` (CLI argument runner section)

**Tasks:**
1. **Workspace Discovery & `.gitignore` Hygiene (`PolyglotExtractor.swift`):**
   - Respect `.gitignore` / `git ls-files --cached --others --exclude-standard` when walking Git repos (with `.skipsHiddenFiles` fallback for non-Git folders), and fall back cache path to `.dcosmos/cache/symbol-cache.json` when `.git/` is absent.
   - Parse `package.json` `workspaces`, `pnpm-workspace.yaml`, `Cargo.toml` `[workspace] members` (root + depth-1), `.csproj`/`.fsproj`, and docs-site configs in `detectSubprojects`, excluding `tests`/`fixtures`/`scripts`/`vendor`/`assets`.
2. **Blueprint Lens Extraction Parity (`PolyglotExtractor.swift`):**
   - **`sequence`**: Trace 3-tier `Client UI` (`invoke(...)` / `fetch(...)`) → `Backend IPC / Route` → `SQL Table` call chains (`dcosmos-extract/src/lib.rs:400-490`).
   - **`stateMachine`**: Extract `*State` / `*Status` / `*Phase` enums and transitions across Rust, TypeScript, Swift, Python, and Go.
   - **`c4Code`**: Include module nodes + up to 8 public symbols per file linked via `.calls` edges.
   - Extract SQL table reads/writes (`FROM`/`INTO`/`UPDATE`) across Rust/TS/Python/Go and wire `tableNodes` edges.
3. **Logic Flow & Impacted Journeys (`LogicFlowExtractor.swift`):**
   - Add NestJS `@Controller` + `@Get/@Post/@Put/@Patch/@Delete` and Express/Hono/Fastify `.get/.post` route extraction.
   - Parse `wrangler.toml` `[vars]`, `[[services]]`, and `[[send_email]]` bindings; support monorepo `apps/`/`packages/`/`services/`/`workers/`/`crates/` lookup in `resolveScanRoot`.
   - Exclude `.test.` / `.spec.` files and sort entrypoint files (`index.*`, `worker.*`, `main.*`, `*.controller.*`, `server.*`, `lib.rs`) first before capping candidate files.
   - Append synthetic `"Complete"` output node when a handler has no explicit `return`, and extract up to 4 identifiers from compound conditions (`&&`, `||`, dotted paths).
   - Port `listWorkspaceEndpoints(projectPaths:)` and `listImpactedJourneys(projectPaths:diffScope:)` (direct hunk overlap + 1-hop helper import attribution + `solveBranchesToTargets` DFS).
4. **Layout & Orthogonal Routing (`BlueprintLayoutEngine.swift`):**
   - Implement cycle-safe Kahn longest-path layer assignment + 3-pass anchored barycenter crossing minimization (`sugiyama.rs:73-163`).
   - Implement 3-case orthogonal routing (Left→Right elbow, Right→Left back-edge detour above nodes, Top↔Bottom vertical elbow) + `rerouteEdgesForNode(edges:nodes:movedNodeId:)`.
5. **Lens-Aware Mermaid Codec (`MermaidCodec.swift`):**
   - Update `emitMermaid(graph:syncId:)` to emit native `sequenceDiagram`, `erDiagram` (with `{ type col PK/FK }` blocks), `stateDiagram-v2`, or `flowchart LR` matching `graph.lens` (`emitter.rs:13-77`).
   - Parse `%% @dcosmos-bind`, `sequenceDiagram`, `erDiagram`, `stateDiagram`, single-quoted/cylinder/stadium node tokens, and edge kinds (`error`, `branch_true`, `branch_false`).
   - Add `<marker id="arrow">` arrowheads and diff/rule/agent stroke colors in `renderSVG`.
6. **Docs Engine & CI/Hooks (`DocsEngine.swift`, `dCosmosApp.swift`):**
   - Index `.markdown`, `.rst`, `.adoc`, `.asciidoc`, `.qmd` alongside `.md`/`.mdx`.
   - Optimize `computeBlueprintDiff` using `git diff --name-status <baseRef>` (`O(changed files)`) and populate `removedNodes` for deleted files.
   - Add 5th `framework` check to `buildDoctorReport` and align health score formula to `100 - min(85, drifted * 6 + broken * 4 + ruleViolations * 10)`.
   - Replace the 18-line CI stub with the full 105-line PR diff comment + push auto-sync GitHub Actions workflow (`github-actions-dcosmos.yml`), and fix `installRepoHook` to invoke `dcosmos-cli check --ci` or `/Applications/dCosmos.app/Contents/MacOS/dCosmos --check --ci`.
   - Upgrade CLI argument parsing in `dCosmosApp.swift` to support `--repo <path>`, `probe`, `check --ci` (failing on `violations > 0 || drifted > 0`), `sync` (dry-run default) vs `sync --write`, `diff --base <ref> --format json|mermaid|svg|markdown`, `digest`, and `export --lens <lens>`.

**Acceptance Criteria:**
- Syncing an ER, Sequence, or State Machine doc block emits native `erDiagram` / `sequenceDiagram` / `stateDiagram-v2`.
- `sh ./scripts/test.sh` passes unit tests covering lens-specific Mermaid emission, barycenter layout, and impacted journey hunk mapping.

---

### Track C — Blueprint Canvas, Unreal Graphics, Camera, Split Panes & Detached Canvas
**Owned Files:**
- `macos/Sources/dCosmos/Views/BlueprintCanvasView.swift`
- `macos/Sources/dCosmos/Views/CanvasGraphics.swift` *(new shared 2D/3D SwiftUI `GraphicsContext` primitives)*

**Tasks:**
1. **Shared Unreal Canvas Graphics (`CanvasGraphics.swift`):**
   - `drawBlueprintGrid`: Radial spotlight + zoom-faded 28pt minor grid + 140pt accent major grid + `7pt` `+` crosshairs (`graphGraphics.ts:212-302`).
   - `drawGlassCard`: Contact drop shadow, vertical smoked-glass linear gradient, clipped `22pt` tinted header wash + `1pt` divider + `2.5pt` top luminous filament, outer rim + `1pt` inner specular highlight, and dual-pass pulsing/hover/selection energy aura (`graphGraphics.ts:328-449`).
   - `traceRoundedPolyline`, `drawPortPin`, `drawArrowHead`, `drawPillLabel`, and arc-length-sampled 6-segment tapered `drawPolylineComet` / `drawBezierComet`.
2. **Blueprint Nodes, Edges, Sequence & Blast Radius (`BlueprintCanvasView.swift`):**
   - Render `NodeKind` uppercase micro-tags, `+ NEW` / `- REMOVED` / `~ WIP` header tags, title/subtitle truncation + `< 0.45x` zoom LOD culling, sky-blue `#38BDF8` `FK` columns + gold `#FACC15` `PK` columns, top stacked badges (`BLAST`, `UP`, `DOWN`, `+NEW`, `~MOD`, `PIN`, `:port`), and keep non-blast / non-neighbor nodes legible at `0.24` alpha.
   - Draw rounded orthogonal / S-curve edges with dual-pass bloom, dashed `removed` strokes, origin port pins, target arrowheads, pill-backed labels (`! violatesRuleId`), and curve-locked comets (for `wt:*` & `mcp:*` agents, blast edges, hovered neighbors, and `dataflow`/`runtime` lenses, gated by HUD `Flow` toggle).
   - Upgrade `drawSequenceDiagram` with glass participant cards, diff-colored message arrows, port pins, arrowheads, and pill labels.
   - Upgrade Blast Radius to directed BFS (`seedIds` rose `#F43F5E`, `upstreamIds` amber `#F59E0B`, `downstreamIds` sky `#38BDF8`, `impactedEdgeIds` coral `#FB923C`), auto-seeding from modified/agent nodes when `selectedNodeId == nil`, with HUD `Blast: X seed · Y up · Z down` summary.
3. **Camera, Trackpad/Wheel Zoom, Floating Inspector & Context Menu:**
   - Add `NSViewRepresentable` scroll-wheel / trackpad pan & cursor-focal zoom catcher (including `⌃/⌘ + Scroll` semantic C4 orbit switching across `c4Context ↔ c4Container ↔ c4Component ↔ c4Code`), fix `MagnificationGesture` with `pinchBaseZoom`, and implement true bounding-box `fitGraphToView` (`54pt` padding).
   - Add `.onContinuousHover` node hit-testing for 1-hop neighbor highlighting and pointing-hand cursor.
   - Render `.node-floating-card` when a node is selected (title, close `×`, `kind · diffState · pinned`, `contractDeltaSummary`, `boundPaths`, and `TechBadgeRow`).
   - Replace container `.contextMenu` with right-click coordinate capture + custom viewport-clamped glass context menu (`CanvasContextMenuView`) showing exact node actions vs. empty-canvas actions, passing repo basename as `elementName` to `onInspectInSystem`.
   - Upgrade Canvas HUD (`Zoom %`, `Fit`, `Reset`, `Flow`, `Full Screen`, `Pop Out`, `X nodes · Y edges · Z.Z ms`, loading bar/pill).
4. **Resizable Split Panes & Detached Canvas Parity:**
   - Add draggable splitter (`splitRatio` `0.2...0.8`, double-click `50/50` reset), 4-pane cap, auto-switch from `.docs` to `.split`, per-pane header bar + `fullscreenPaneId`, and wire working `onSelectNode` / `onPinNode` / `onInspectInSystem` on all split panes.
   - Add themed `detached-topbar` (`BrandLogoView`, repo name, scope badge, full 10-lens picker, Refresh spinner), `AmbientSnowfallView`, `WorkspaceWatcher` auto-reload, and working node pinning to `DetachedCanvasWindowView`.

**Acceptance Criteria:**
- Two-finger pinch, scroll wheel, `Fit`, node dragging with live edge rerouting, arrowheads, comets, Blast Radius auto-seeding, right-click hit-testing, and split-pane selection/dragging work identically to Windows.

---

### Track D — System Architecture 2D/3D Polish, Trace, Slice, WIP & Screen Memories
**Owned Files:**
- `macos/Sources/dCosmos/Views/SystemArchitectureView.swift`
- `macos/Sources/dCosmosCore/Engine/SystemTopology.swift`
- `macos/Sources/dCosmosCore/Engine/TraceSimulator.swift`

**Tasks:**
1. **Toolbar, `View ▾` Menu, Breadcrumbs, Internals Bar & Drift Banner:**
   - Display `System · <WorkspaceName>` on root crumb, disable active last crumb, reset drill/camera/filter on workspace switch, and add runtime/topology summary badge next to breadcrumbs.
   - Move `loadDepthData` off `@MainActor` (`Task.detached` + 5s cache + 140ms delayed preloader).
   - Expand `View ▾` popover: `Group By: Roles | Zones`, `Tech Badges: On | Off`, `Diff: Live+Diff | HEAD`, `Source: Live Code | AI Flow` (rendering `docs/flows/<slug>.md` Mermaid overlay!), `View Markdown Source` (embedded `DocReaderView`), and fix `Docs: <repo>` to open `store.settingsInitialTab = .docs`.
   - Upgrade Drift & Schema Banner: list drifted projects (`name (+N commits)`), detect & guard against single-subproject `docs/architecture.md` hijacking a multi-project workspace (also checking `docs/system-map.md`), show auto-baseline onboarding banner, provide both `Sync Anchors` and `Update Docs with AI (<cli>)`, plus dismiss `×`.
   - Add L1 `sys-internals-bar` strip with 1-click `Handlers:` buttons and `Bindings:` `TechBadge` chips.
   - Use local `isFullscreen` (`Esc` exits cleanly) instead of trapping global `zenZoom`.
2. **2D & 3D Visual Parity:**
   - Draw `CanvasGraphics.drawBlueprintGrid` behind both 2D and 3D views.
   - Implement `classifyRole` for L0 Mermaid nodes + case-insensitive substring `repoPath` linking, and build the connected 3-tier auto-baseline graph (`Users / Developers` → workspace projects → `Docs & Mermaid IR` + `Git & MCP Contracts`) when no `docs/architecture.md` exists.
   - Render all **7 `SysRole` silhouettes** (pill, diamond, hexagon, folded doc, 3D cylinder, dashed cloud, smoked-glass card) with role header tags, tinted aspect-preserved service icons, yellow `↳ DRILL` badges, and dashed diff rings.
   - Auto-switch to 2D on L2 entry and implement `computeLogicFlowLayout2D` (topological left-to-right BFS DAG layout with error branches below happy path); render 3 horizontal tinted swimlanes at L0/L1 2D (`Roles` or `Zones`), arrowheads, port pins, pill labels, `ZONE_A → ZONE_B` cross-zone pills, `branch_true` (`#34D399`) / `branch_false` (`#FBBF24`) edge colors, and 2D/3D signal comets (`Flow` toggle).
   - Separate 2D `pan` from 3D `cx/cy`, enable 2D node dragging (`nodeOffsets`), add cursor-focal wheel zoom & `pinchBaseZoom`, `.onContinuousHover` 1-hop neighbor illumination, cursor-hit-tested custom context menu, bottom role legend + HUD, floating `.node-floating-card` selection inspector (with trace JSON `outputSnapshot` & drill/journey/trace buttons), and `/` `D` `J` `Esc` keyboard shortcuts.
3. **Trace Simulator, System Slice, WIP Drawer & Screen Memories:**
   - Port `evaluateConditionWithConfidence` (`&&`, `||`, `.length`, nested/suffix param matching with non-error fallback when unconfident) into `TraceSimulator.swift`.
   - Enable Trace at `L0`, `L1`, and `L2` starting from `selectedNodeId ?? firstTrigger`, auto-selecting each stepped node during playback, with `+ Param` custom input injection and `typeHint` labels.
   - Filter `visibleTopology` to sliced subgraph when System Slice is active and show node/edge/cross-zone counts in `sliceBriefCard`.
   - Open WIP drawer immediately with skeleton loader while `loadWipReportLazy()` runs, make L1/L2 deltas clickable to drill directly into the modified handler, and add `Explain WIP Changes (<cli>)`.
   - Align Screen Memory `screenKey` with Windows (`system:<ws>`, `internals:<el>`, `logic:<el>::<handlerId>`), accept existing notes across hash formats without false `STALE` flags when content matches, render formatted Markdown with `Edit Note` toggle in the drawer, and show floating `"View Explanation"` pill on canvas.

**Acceptance Criteria:**
- Drilling `L0 → L1 → L2` renders clean left-to-right DAG flowcharts with smoked-glass silhouettes, arrowheads, comets, working `Live Code | AI Flow` toggle, and live JSON state trace playback.

---

### Track E — Request Journey Studio & Inline Journey Dock
**Owned Files:**
- `macos/Sources/dCosmosCore/Engine/JourneyEngine.swift` *(new — ports `journeyBuilder.ts` + `journeyEngine.ts`)*
- `macos/Sources/dCosmos/Views/JourneyStudioView.swift` *(new — ports `DetachedJourneyApp.tsx` + inline `SystemJourneyDockView`)*
- `macos/Sources/dCosmos/App/dCosmosApp.swift` (`WindowGroup("sCosmos Journey Studio", for: DetachedJourneyPayload.self)`)

**Tasks:**
1. **Stateful Multi-Layer Journey Engine (`JourneyEngine.swift`):**
   - Port `buildRequestJourney` (with early-return guard so dead-end early returns don't hijack happy paths) and `JourneySession` call-stack (`pushLayerFrame`, `popLayerFrame`, `stepForward`, `stepBackward`, `selectBranch`, `jumpToTimelineIndex`) traversing `L0 → L1 → L2 → Return → Resume L0`.
   - Support all 4 `autoResolveMode`s (`target-modified`, `inputs-happy`, `error-paths`, `manual-forks`) and `serializeJourneyToMarkdown` / `.dcosmos/journeys/<slug>.md` reader & writer.
2. **Detached Request Journey Studio Window (`JourneyStudioView.swift`):**
   - Top bar: active journey title, `Auto-Resolve Mode` picker, playback speed (`1x`, `1.5x`, `Manual`), Play/Pause/Prev/Next/Reset, `2D | 3D` switcher, `Save Journey (.dcosmos/journeys/)`.
   - Left 4-tab launcher sidebar:
     - **Impacted**: Scope switcher (`WIP`, `Last Commit`, `Branch`), modified line counts (`+added/-removed`), downstream bindings badges, 1-click zero-pause launch.
     - **Routes**: Grouped & searchable workspace endpoints (`HTTP`, `Email`, `Queue`, `Cron`, `IPC`, `CLI`).
     - **System**: L0 entry node launcher.
     - **Saved**: Replayable `.dcosmos/journeys/*.md` list.
   - Center interactive 2D/3D canvas with **Ghost Branch Hover Preview** (hovering fork card `[1]–[9]` renders dashed `#FACC15` preview arc + accelerated comet).
   - Right Findings & Data Flow Inspector: numbered `[1]–[9]` Fork Cards, `Valid Sample` / `Empty / Invalid` 1-click input presets, `"Jump to Modified Step ⤵"`, inline Git diff hunk viewer, trust zones crossed, guards evaluated, bindings mutated.
   - Bottom full-width Timeline Stepper Rail + keyboard shortcuts (`Space`, `←/h`, `→/l`, `1–9`, `F`, `Enter`, `Backspace`, `/`).
3. **Inline System Architecture Journey Dock (`SystemJourneyDockView`):**
   - Embed compact Journey dock at bottom of `SystemArchitectureView` with entry selector, `L0→L2 Auto` toggle, step narrative, and `"Journey Studio ↗"` window handoff (plus toolbar `Journey` button and `J` shortcut).

**Acceptance Criteria:**
- Pressing `J` or clicking `Journey` opens Request Journey Studio, lists impacted `WIP`/`HEAD` routes, plays seamlessly across `L0 → L1 → L2` without manual fork stalls, and saves/reloads `.dcosmos/journeys/*.md`.

---

### Track F — Documentation Map (`DocsFlowPanel`), Docs Inspector, Markdown Reader & `TechBadge` Glossary
**Owned Files:**
- `macos/Sources/dCosmos/Views/DocsAndReaderViews.swift`
- `macos/Sources/dCosmosCore/Engine/TechGlossary.swift` *(new — ports `techGlossary.ts`)*
- `macos/Sources/dCosmos/Views/TechBadgeView.swift` *(new — ports `TechBadge.tsx`)*

**Tasks:**
1. **Documentation Map (`DocsFlowPanelView` in `DocsAndReaderViews.swift`):**
   - Render `DocsFlowPanelView` in `ObservatoryView` whenever `viewMode == .split || viewMode == .docs` (with draggable resize splitter between Code Flow and Docs in `.split` mode, and clear empty-state card when `store.docs.isEmpty`).
   - Header (`X folders · Y files`, `N synced`, drift/broken status), search filter, collapsible folder sections, and `.doc-node-card` tiles (status icon, framework pill, managed block & broken ref badges, `<Link>` bound `BlueprintNode` pill, `Read` & `Pop Out` buttons).
   - Bi-directional selection: clicking a doc card highlights its bound node on `BlueprintCanvasView`; selecting a canvas node highlights linked doc cards; clicking `Read` / double-clicking opens `DocReaderView` inline with a `← Back to Docs Map` button.
2. **Docs & Drift Inspector (`DocsInspectorView`):**
   - Add empty-state hint, healthy green checkmark vs. warning icon, async `Sync Blocks` spinner, **Broken / Stale References Box** (`L<line>: <rawRef> → <suggestedReplacement>`), and **Pending Surgical Mermaid Patch Box** (`<pre>` preview of `patch.newContent`).
3. **Rich Markdown & Mermaid Reader (`DocReaderView` & `DetachedDocWindowView`):**
   - Parse inline Markdown (`**bold**`, `*italic*`, `` `inline code` ``, clickable `[label](url)` links), GFM pipe tables (`Grid` / table layout), ordered (`1.`) & unordered (`-`, `*`, `+`) lists, joined multi-line paragraphs, `---`/`***`/`___` horizontal rules, and distinct `.is-mermaid` diagram cards.
   - Add `← Back` button, segmented `Preview | Raw` toggle, shimmer skeleton loader, proper inline error banner, and automatic reload on `store.activityPulse` (filesystem watcher updates).
   - Add themed `detached-topbar` (`BrandLogoView`, repo name, `docRelPath` badge) + `AmbientSnowfallView` to `DetachedDocWindowView`.
4. **Educational Tech Glossary & Badges (`TechGlossary.swift` + `TechBadgeView.swift`):**
   - Port deterministic technology/runtime/protocol/binding detector (`detectTechnologies`, including local-zone guard `LOCAL BUS` vs cloud `Queue`) and glossary entries (*category*, *summary*, *whyUsed*, *goodToKnow*).
   - Build `TechBadgeRow` respecting `store.settings.showTechBadges` with hover summary tooltip and click-to-pin `290pt` popover card.

**Acceptance Criteria:**
- Switching to `Docs Map` or `Parallel` displays the folder-grouped Documentation Map with bi-directional canvas node linking, and `DocReaderView` renders tables, bold/code/links, and numbered lists cleanly.

---

### Track G — Shell Chrome, Projects Sidebar, Radar Popover, Modals, BrandLogo & Melting Snowdrifts
**Owned Files:**
- `macos/Sources/dCosmos/Views/ObservatoryView.swift`
- `macos/Sources/dCosmos/Views/ProjectsSidebarView.swift`
- `macos/Sources/dCosmos/Views/ModalsAndPopouts.swift`
- `macos/scripts/generate_icon.swift`

**Tasks:**
1. **Shell Shortcuts, Zen Zoom UX & Exact Dual-Orbit BrandLogo (`ObservatoryView.swift`, `generate_icon.swift`):**
   - Handle `Escape` at root (`onExitCommand` / key monitor) to exit `fullscreenPaneId` first, then `zenZoom`, before clearing node selection; keep `headerBar` & `statusBar` visible in `zenZoom` (matching Windows `App.tsx:441-546` — hiding only sidebar, lens rail, docs pane, and inspector) so users can always click Maximize/Zen to exit.
   - Update `BrandLogoView` (adding `withCard: Bool = true`) and `macos/scripts/generate_icon.swift` to match Windows `BrandLogo.tsx` 1:1: dual crossed orbital rings (`-35°` Gold `#FACC15` + `+35°` Sky Blue `#38BDF8`), radial gradient Indigo core (`#3730A3 → #141A29`) with `#818CF8` border, and both glowing orbital satellite dots + halos.
   - Fix `ObservatoryView` ambient check (`L58`) to use `store.appearance.ambientEffect == .snowfall` (honoring per-project overrides!).
2. **Interactive Changes Radar Popover (`ObservatoryView.swift`):**
   - Render clickable agent pills with pulsing indicator dot, distinct `.mcp` vs `.worktree` styling, no dangling `" · "` when `declaredIntent` is empty, and a `.popover` listing `agent.dirtyFiles` with color-coded `M` vs `??` tags + `Folder` button.
3. **Projects Sidebar 1:1 Parity (`ProjectsSidebarView.swift`):**
   - Add contextual empty states (`Pick Existing` / `Add Folder`), gate active highlight on `store.workspaceSurface == .project`, highlight active subproject rows, show `sub.relPath` + `{N} sub` pill + inline `"Open as '<ws.name>' Workspace"` footer button, display gold `{N} active` agent badge, add visible `...` menu button on each row, add spinning disabled state on Rescan, add dynamic group tooltips, add `"+ New workspace with '<ws.name>'"` seeded workspace flow, filter `activeGroup` out of Move/Add submenu, and use non-destructive `"Remove from '<group>'"` (`store.removeProjectFromWorkspace`) when inside a workspace group vs `"Remove from sCosmos"` in All Projects.
4. **Settings, Add Project, Command Palette, Doctor, CI & Debug Console (`ModalsAndPopouts.swift`):**
   - **`SettingsView` Tab 1**: Add `"Also make sidebar, tab bar & top toolbar translucent"` toggle (`translucentChrome`), `"Show educational tech badges & tooltips"` toggle (`showTechBadges`), widen Surface Opacity slider to `20%–100%` (auto-adjusting from `100%` to `84%` when enabling backdrop/translucent chrome), show `AmbientEffect.description`, and auto-apply `0.6` intensity when enabling Snowfall.
   - **`SettingsView` Tab 2**: Expose full per-project overrides (Color Theme grid, Accent Swatch row, Opacity slider `20%–100%`, Ambient Mode & Intensity), `★ (Custom)` markers in project picker, live resolved preview banner, and prune empty `ProjectAppearanceOverride` entries so `Project Themes (N)` count is exact.
   - **`SettingsView` Tab 3**: Add Host Repository picker in `existingRepo` mode, inline `"Create Docs Repo…"` scaffolding form (`Markdown + System Map` / `Astro Starlight`) in `separateProject` mode, `"Active docs root: ..."` summary banner, `Inline (%% @dcosmos-bind)` vs `Sidecar (.dcosmos/anchors.json)` anchor toggle, and `"Rescan All"` button + empty hint in Workspace Folders.
   - **`AddProjectView`**: Show `"Target workspace: <name>"` banner, rich template cards with badges/descriptions, hide Project Name when `template == .initExisting` (relabeling folder picker to `"Existing Repository Folder"`), default parent folder to `settings.workspaceRoots.first`, add manual path `TextField` + `Enter` submit on Open & Workspace tabs, and complete `createProject` scaffolding (`package.json`, `astro.config.mjs`, `index.mdx`, `README.md`, `docs/adr/ADR-001-architecture.md`, `.dcosmos/rules.toml` via `writeIfAbsent`, plus `git init` fallback).
   - **`CommandPaletteView`**: Auto-focus search input via `@FocusState`, debounce `80ms` and run `SystemSearchEngine.searchProjects` asynchronously in `Task.detached` with cancelation & spinner, and color-code `EDGE`/`CLOUD`/`LOCAL`/`CI`/`EXTERNAL` zone pills.
   - **`DocsDoctorView` & `CiHooksView`**: Handle `doctor == nil` gracefully; surface errors via toast and add busy spinner in `CiHooksView`.
   - **`DebugConsoleView`**: Add 5 filter tabs (`All`, `Agent`, `Watcher`, `System`, `Warnings/Errors`), `[HH:MM:SS]` timestamps, `Copy` filtered logs button, `ScrollViewReader` auto-scroll, empty hint, warn/stderr coloring, and 400-entry ring buffer.
   - **`AmbientSnowfallView`**: Upgrade to 72 depth-layered parallax flakes + dual-wave bottom snowdrifts that accumulate while idle and melt during `store.loading` / `store.activityPulse`, respecting `accessibilityDisplayShouldReduceMotion`.

**Acceptance Criteria:**
- All 3 Settings tabs, Add Project templates, Command Palette (`⌘K` instant focus + non-blocking search), Changes Radar popover, Sidebar workspace actions, Debug Console filters, BrandLogo/AppIcon, and melting snowdrifts match Windows 1:1.

---

## 4. Verification Checklist (Definition of Done)

Every agent track must verify before handoff:
1. **Unit & Contract Tests:** Add/update tests in `macos/Tests/dCosmosTests/` and run `cd macos && sh ./scripts/test.sh`.
2. **Debug + Release Bundle + Code Signature:**
   ```sh
   cd macos && swift build && sh ./scripts/build_app.sh && codesign --verify --verbose=2 dCosmos.app
   ```
3. **Runtime Smoke Verification:**
   - Launch `macos/dCosmos.app` against a multi-project workspace (`10+` repos): confirm `< 100ms` window open, `0.0%` idle CPU when animations settle, zero main-thread stalls on `⌘K` / repo switch / L1–L2 drill, working `claude`/`codex` System Map & Screen Memory generation with live Debug Console logs, working 2D/3D Orbit & Journey Studio playback, and clean `Escape` exit from Fullscreen / Zen Zoom.
