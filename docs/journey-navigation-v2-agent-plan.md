# dCosmos — Journey Navigation v2: End-to-End UX, UI & Cross-Layer Execution Plan

**Document:** `docs/journey-navigation-v2-agent-plan.md`  
**Status:** Ready for Multi-Agent Implementation  
**Companion Specs:** [`AGENTS.md`](../AGENTS.md), [`docs/system-view-v2-agent-plan.md`](system-view-v2-agent-plan.md), [`ADR-001`](adr/ADR-001-stack-and-architecture.md), [`ADR-002`](adr/ADR-002-diagram-engine-and-cosmos-blueprint-ir.md)

---

## 1. UX, UI & Architectural Audit of Current Journey (`v0.4.0`)

### 1.1 What Already Works
- **Deterministic Offline Extraction:** `dcosmos-extract::logic_flow` discovers Cloudflare Workers, Express/Hono/Fastify routes, NestJS `@Controller` / `@Get` / `@Post` decorators, Tauri IPC commands, Rust/TS/Python/Go functions, and runtime bindings (`KV`, `D1`, `R2`, `Queue`, `SQL`) in milliseconds with zero AI latency.
- **Basic Cross-Layer Drilling (`L0 → L1 → L2`):** `SystemArchitectureView.tsx` can transition from System (`L0`) into Element Internals (`L1`) and Handler Logic Flow (`L2`), pausing at multi-route services and stopping at `Return` instead of looping infinitely.

### 1.2 Eight Root UX & Engine Problems to Solve

1. **Fragmented State ("Three Disconnected Graphs" Instead of One Story):**
   - `activeJourney` only computes steps for the *currently visible* layer (`L0` OR `L1` OR `L2`), while `journeyTrail` stores a flat `slice(-6)` history of prior layers.
   - Consequence: Step counters jump erratically (`1/2` on `L0` → `1/1` on `L1` → `1/6` on `L2`), pressing **`← Prev`** at step 1 of `L2` cannot step smoothly back out to `L1`/`L0`, and finishing `Return` inside `Service A` (`L2`) **terminates** the Journey instead of popping back up to `L0` to continue into downstream `Service B`, `Queue`, or `Database`!

2. **Overloaded Bottom Bar ("Wall of Controls"):**
   - `.sys-journey-bar` packs raw `<select>` dropdowns, `L0→L2 Auto`, playback transport, two different chip formats, `Choose route (N):`, `Choose path:`, and a plain text caption into a single dense bar.
   - First-time users don't have a clear **3-step workflow**: *(1) Pick what request/scenario to trace → (2) Follow each hop clearly → (3) Choose branches at forks*.

3. **Arbitrary `.slice(0, 8)` Route Truncation & Poor Route Discovery:**
   - Real backends (e.g., `familyOS/backend` with dozens of HTTP endpoints) have their routes truncated to 8 unsorted pills with no search filter, no grouping by trigger type (`HTTP`, `Queue`, `Cron`, `Email`, `IPC`), and no preview of which DB tables/bindings a route touches.

4. **Zero Camera Choreography (Active Step Can Move Off-Screen):**
   - Advancing a Journey updates `selectedNodeId` **without** smoothly panning/zooming the 2D camera (`syncCamera2D`) or rotating the 3D orbit (`syncOrbit`) to frame the active node and its incoming/outgoing conduit.

5. **Blind Forks (No Canvas Hover Preview Before Choosing a Path):**
   - At a fork (`Users → web | mobile | admin | backend`, or an `L2` decision diamond `if (!token)` → `yes` / `no`), hovering a choice button does not preview-highlight that candidate edge and target node on the canvas before committing.

6. **Unstructured Viewport Overlays (Collision With Drawers, Legend & HUD):**
   - `.sys-legend`, `.node-floating-card`, `.screen-memory-drawer` / `.wip-impact-drawer`, `.sys-journey-bar`, and `.canvas-hud` use independent `position: absolute` offsets. Opening **WIP** or **Memory & AI** while **Journey** is active causes right-side overlap with the floating node inspector and dock.

7. **Missing Keyboard Navigation:**
   - Users expect `Space` (Play/Pause), `→` / `←` (Next/Prev hop across layers), `1`–`9` (pick branch option at fork), `Enter` (drill into current hop), `Backspace` (pop out a layer), and `Esc` (close Journey).

8. **Confusing Split Between `Journey` and `Trace`, Plus No Saved Team Journeys:**
   - Toolbar shows both `Journey` and `Trace` without clarifying that `Journey` is an **end-to-end guided story** while `Trace` is **input-driven branch simulation / blast highlight**. Furthermore, teams cannot save curated onboarding flows (e.g., *"Checkout & Stripe Webhook"*) into Git.

---

## 2. Strict Guardrails for Implementing Agents

All agents MUST follow [`AGENTS.md`](../AGENTS.md):
1. **Architecture Isolation:** `windows/` (Tauri 2 + React 18 + TypeScript + Zustand + Rust workspace) and `macos/` (pure Swift 5.9+ / SwiftUI / AppKit, zero external SPM dependencies) communicate strictly via shared on-disk Markdown/TOML/JSONL contracts.
2. **Forbidden Packages:** **Never** add `mermaid`, `dagre`, `elkjs`, or `cytoscape` to `windows/apps/desktop/package.json`.
3. **0.0% Idle CPU:** Request `requestAnimationFrame` frames **only** while camera damping, active playback, or hover transitions are in motion.
4. **Git Policy:** **Never** run `git commit`, `git push`, `git tag`, or publish releases unless explicitly asked by the user.

---

## 3. Target UX & System Design (6 Pillars)

```mermaid
flowchart LR
    Launcher["1. Journey Launcher\n(Search Routes / Entrypoints / Saved Tours)"] --> Engine["2. Call-Stack Journey Engine\n(L0 -> L1 -> L2 -> pop back to L0)"]
    Engine --> Dock["3. Floating Story Dock\n(Progress Rail + Structured Hop Card)"]
    Engine --> Camera["4. 2D/3D Camera Director\n(Auto-Frame + Hover Branch Preview)"]
    Dock --> Fork["5. Interactive Fork & Route Picker\n(Keyboard 1-9 + Filterable Endpoints)"]
    Engine --> Saved["6. Saved Journeys\n(.dcosmos/journeys/*.md)"]
```

### Pillar 1 — Call-Stack Cross-Layer Journey Engine (`journeyEngine.ts`)
Replace the single-layer greedy array with a **stateful call-stack timeline** (`JourneySession`) in a dedicated pure-TypeScript module (`windows/apps/desktop/src/features/system/journeyEngine.ts`):

- **Call-Stack Frames (`L0 → L1 → L2 → resume L0`):**
  - When stepping across `L0` (`Mobile App → Backend API → Postgres DB`), drilling into `Backend API` **pushes** an `L1/L2` frame onto a return stack while remembering the remaining `L0` continuation (`→ Postgres DB`).
  - When `L2` reaches an `output` / `Return` step inside `Backend API`, pressing **Next** (or auto-play) **pops** cleanly back to `L0` (or shows a clear `"Return to System Map → Postgres DB"` continuation step) instead of dead-ending!
  - Pressing **`← Prev`** at the first step of `L2` steps cleanly back out to `L1` / `L0`.
- **Unified Step Addressing & Progress:**
  - Maintain a single flat ordered `timeline: JourneyTimelineItem[]` across visited + projected steps so the user sees coherent progress (`Step 4 of 9 · Inside backend › POST /v1/auth/login`) and can click **any** past or upcoming step chip to jump directly to its layer and node.
- **Unify `Journey` & `Trace Inputs`:**
  - Allow attaching optional **Sample Inputs** (`Record<string, unknown>`, reusing `evaluateCondition` from `traceSimulator.ts`) to a Journey session. When sample inputs are present, `L2` decision diamonds automatically highlight which branch (`YES` vs `NO`) evaluates true, while still letting the user override any fork manually.

### Pillar 2 — Journey LauncherPopover & Searchable Endpoint Picker
Replace the cramped `From: <select>` dropdown with a clean **Journey Launcher** popover/modal triggered from the `Journey` button (or `J` shortcut):

- **Three Quick Tabs / Sections:**
  1. **Saved Journeys** (`.dcosmos/journeys/*.md`, when present — e.g., *"User Sign-In"*, *"Document Upload"*).
  2. **API Routes & Entrypoints (Across Workspace):** Aggregates HTTP routes, IPC commands, Queue consumers, Cron jobs, and Email handlers across workspace services with an **instant search box** (`/` to filter `login`, `/v1/budget`, `webhook`), HTTP method color pills (`GET`, `POST`, `DELETE`), and binding chips (`DB`, `KV`, `Queue`). Clicking any route **starts a Journey from its upstream caller (`L0`) straight into that exact handler (`L1 → L2`)** — zero guessing!
  3. **Start from Any Node (`L0` Clients & Services):** Ranked entrypoints (`Users / Browser`, `Mobile`, `Edge Worker`, `CLI`).
- **In-Place Route Switcher Inside `L1`:**
  - When paused at a service with `> 4` routes, render a compact **inline search input + scrollable grouped pills** (`HTTP (18)` · `Queue (3)` · `Cron (2)`) instead of hard-cutting at `.slice(0, 8)`.

### Pillar 3 — Dedicated Journey Window (`open_journey_window`) + Viewport Safe-Area Layout
Give Request Journeys room to breathe with **one reusable engine (`journeyEngine.ts`)** powering both:
- **Dedicated Journey Studio Window (`open_journey_window` — recommended primary experience):** Mirrors dCosmos's existing detached window pattern (`open_system_window`, `open_doc_window`, `open_canvas_window`) with a spacious **3-pane + bottom rail** layout and zero overlap:
  - *Left:* Searchable Route / Scenario Launcher (`HTTP`, `Email`, `Queue`, `Cron`, `IPC`, plus saved `.dcosmos/journeys/*.md`).
  - *Center:* Dedicated Journey flow canvas with auto-framing, directional signal highlighting, and hover ghost branch previews.
  - *Right:* Structured Hop Narration Card, execution zone pill, `TechBadge` explanations, `file:line` peek, numbered Fork Choices (`[1]–[9]`), and optional Sample Inputs.
  - *Bottom:* Full-width `L0 → L1 → L2 → resume L0` stepper rail and playback controls.
- **Inline Dock Safe-Area Rules (`app.css`):**
  - Define CSS custom properties on `.canvas-wrapper`:
    - `--right-drawer-offset: 0px` (becomes `356px` whenever `.wip-impact-drawer` or `.screen-memory-drawer` is open!).
    - `--bottom-dock-offset: 54px` (becomes `196px` when `.sys-journey-dock` is open).
  - Position `.sys-legend` and `.node-floating-card` using `right: calc(12px + var(--right-drawer-offset))` so opening **WIP** or **Memory & AI** slides floating cards cleanly to the left of the drawer instead of colliding!
  - Auto-collapse `.node-floating-card` into a slim summary or dock its details directly inside the **Journey Story Dock** while Journey is actively playing so the user isn't reading two competing inspector boxes at once.
- **Redesigned 3-Zone `JourneyStoryDock` Component (`JourneyStoryDock.tsx`):**
  - **Row 1 — Context & Transport Header:**
    - Left: Current scenario title + live scope pill (`L0 System` → `L1 backend` → `L2 POST /v1/auth/login`) + **`Change Route / Scenario ▾`** button.
    - Right: Speed toggle (`1x` / `1.5x` / `Manual`), `L0↔L2 Auto-Drill` pill, `⏮ Prev`, **`▶ Play / ⏸ Pause / ↻ Replay`**, `⏭ Next`, step badge (`4 / 8`), `× Close`.
  - **Row 2 — Visual Stepper Rail:**
    - Connected horizontal progress track with layer-colored nodes (`L0` Emerald, `L1` Indigo, `L2` Amber), edge protocol micro-labels (`HTTPS`, `IPC`, `SQL`) between dots, and a fork icon (`⑂`) on steps where alternative branches exist. Auto-scrolls the active chip into center view (`scrollIntoView({ inline: "center", behavior: "smooth" })`).
  - **Row 3 — Structured Hop Narration Card + Interactive Fork Choices:**
    - **Structured 3-part narration** (never a wall of text):
      - **Where:** Node title + `ExecutionZone` badge (`Local`, `Edge`, `Cloud`, `External`) + `file:line` quick-peek link.
      - **What happens:** Concise action verb + protocol/binding delta (e.g., *"Validates JWT guard; queries `users` table"*).
      - **Next / Fork Prompt:** When paused at a fork, renders prominent, keyboard-numbered **Fork Cards** (`[1] → Web App`, `[2] → Mobile App`, `[3] → Backend API`) with route/condition previews.

### Pillar 4 — 2D/3D Camera Choreography & Canvas Spatial Highlighting
Make the canvas feel like an **interactive guided movie** (`SystemArchitectureView.tsx`):

- **Auto-Framing Camera Director (`Focus Follow` — on by default, pauses for 4s if user manually pans):**
  - **2D Mode:** Whenever the active Journey hop changes, compute a target `Camera2D` that centers the active node (and biases slightly toward the next hop so both source, active conduit, and destination are visible inside the safe viewport above `--bottom-dock-offset`), smoothly interpolated by the existing `dampValue` spring loop.
  - **3D Mode:** Gently adjust target yaw/zoom toward the active node's projected plane while keeping user orbit responsive.
- **3-Tier Visual Hierarchy on Canvas:**
  1. **Active Hop & Incoming Edge:** Full luminance, animated directional signal pulse along the edge, subtle spotlight halo around the active node, and an on-canvas step badge (`#4`).
  2. **Visited & Upcoming Journey Trajectory:** Medium contrast (`0.75` alpha) solid path so the full request corridor stands out clearly.
  3. **Unrelated Nodes & Branches:** Dimmed to `0.18` alpha to remove visual noise.
- **Hover Branch Preview ("Ghost Trajectory"):**
  - Hovering any **`[1] → ...`** fork choice in the dock sets `previewBranchEdgeId`, drawing a dashed glowing preview pulse along that candidate edge and illuminating the target node on the canvas **before** the user clicks!
- **Parent Context Mini-Pill at `L1` / `L2`:**
  - While drilled inside `L1`/`L2` during a Journey, render a subtle top-left pill (`Inside: Users → backend · [↑ Back to L0 Map]`) so users never lose track of where this function lives in the larger system.

### Pillar 5 — Keyboard-First Navigation & Speed / Accessibility Polish
Add a scoped keyboard controller active whenever Journey is open (ignoring `INPUT` / `TEXTAREA` / `SELECT` focus):

| Key | Action |
| --- | --- |
| `J` | Toggle Journey Launcher / open Journey from selected node |
| `Space` | Play / Pause (or Replay when at final step) |
| `→` or `L` | Next hop (crosses `L0 → L1 → L2 → L0` boundaries seamlessly) |
| `←` or `H` | Previous hop (rewinds across layer boundaries) |
| `1` – `9` | Select branch / route option `1..9` when at a fork |
| `Enter` | Drill deeper into current service/handler (`L0 → L1 → L2`) |
| `Backspace` | Pop up one layer (`L2 → L1 → L0`) while keeping Journey open |
| `F` | Re-center camera on active Journey hop |
| `Esc` | Close Journey dock (if no popover/modal is open above it) |

Respect `prefers-reduced-motion: reduce` by snapping camera focus cleanly and disabling continuous pulse loops when OS reduced-motion is enabled.

### Pillar 6 — Git-Native Saved Journeys (`.dcosmos/journeys/*.md`) & macOS Parity
Allow teams and AI CLIs (`codex`, `claude`, `gemini`, `agy`) to save reusable architectural walkthroughs as plain Markdown files under `.dcosmos/journeys/<slug>.md`:

```markdown
---
id: user-login-flow
title: User Login & Session Creation
entryRepo: backend
entryHandler: POST /v1/auth/login
sampleInputs:
  dto.email: "alice@example.com"
steps:
  - depth: L0
    node: web
    note: "User submits credentials from the web login form."
  - depth: L0
    node: backend
    via: "POST /v1/auth/login"
    note: "HTTPS JSON request hits the NestJS AuthController."
  - depth: L2
    handler: "POST /v1/auth/login"
    note: "Validates DTO, checks password hash, and issues signed session token."
---
Optional long-form onboarding notes in standard Markdown.
```

- **Zero Lock-In:** Pure human-readable Markdown + YAML frontmatter; diffs cleanly in pull requests and works identically on Windows (`windows/`) and macOS (`macos/`).
- **1-Click "Save Current Journey":** Button in the Journey Dock serializes the user's current `timeline` + chosen branches + custom step notes into `.dcosmos/journeys/<slug>.md` via a lightweight Tauri command (`list_saved_journeys`, `save_journey_file`).

---

## 4. Multi-Agent Implementation Breakdown (Parallelizable Workstreams)

Each workstream owns distinct files/modules so multiple agents can execute with minimal merge friction.

### Workstream A — Call-Stack Journey Engine (`journeyEngine.ts` + Unit Tests)
- **Goal:** Pure state-machine & graph logic for multi-layer `L0 ↔ L1 ↔ L2` journeys, return-stack continuation back to `L0`, branch choices, hover preview resolution, and optional `traceSimulator` input evaluation.
- **Files:**
  - Create `windows/apps/desktop/src/features/system/journeyEngine.ts`
  - Update `windows/apps/desktop/src/features/system/journeyBuilder.ts` (re-export or migrate helpers cleanly without breaking imports)
  - Create `windows/apps/desktop/src/features/system/journeyEngine.test.ts`
- **Acceptance Criteria:**
  - Unit tests verify: (a) `L0 → L1 → L2 → pop back to next L0 hop` full lifecycle, (b) `prevStep()` rewinds smoothly across `L2 → L1 → L0`, (c) total step counter remains monotonic and accurate, (d) fork pause & explicit branch override, (e) sample inputs auto-select matching `L2` decision branch.

### Workstream B — Route Discovery & Saved Journeys Backend (`Rust` + IPC Bridge)
- **Goal:** Workspace-wide fast endpoint listing (for the Journey Launcher) and `.dcosmos/journeys/*.md` load/save commands.
- **Files:**
  - `windows/crates/dcosmos-core/src/models.rs`: Add `WorkspaceEndpointSummary` and `SavedJourneyDoc` structs (`#[serde(rename_all = "camelCase")]`).
  - `windows/crates/dcosmos-extract/src/logic_flow.rs`: Add `list_workspace_endpoints(repo_roots)` reusing cached internals/handlers, grouping by `trigger_kind` (`http`, `ipc`, `queue`, `cron`, `email`), and returning touched bindings.
  - `windows/apps/desktop/src-tauri/src/lib.rs`: Expose `list_workspace_endpoints`, `list_saved_journeys`, and `save_journey_doc` Tauri commands.
  - `windows/apps/desktop/src/bridge/types.ts` & `windows/apps/desktop/src/bridge/dcosmosBridge.ts`: Add typed bridge wrappers + browser-mode mock fallbacks.
- **Acceptance Criteria:**
  - Rust unit tests verify NestJS/Express/Worker/Tauri endpoints list in `< 30 ms` warm and `.dcosmos/journeys/*.md` round-trips YAML frontmatter + step list cleanly.

### Workstream C — `JourneyStoryDock` & `JourneyLauncher` UI Components + Safe-Area CSS
- **Goal:** Extract Journey UI out of the monolithic `SystemArchitectureView.tsx` into clean, focused components and eliminate all viewport panel overlaps.
- **Files:**
  - Create `windows/apps/desktop/src/features/system/JourneyStoryDock.tsx`
  - Create `windows/apps/desktop/src/features/system/JourneyLauncherPopover.tsx`
  - Modify `windows/apps/desktop/src/styles/app.css` (Safe-Area CSS custom properties `--right-drawer-offset`, `--bottom-dock-offset`, stepper rail, fork cards, keyboard shortcut badges, responsive wrapping, light & dark theme support).
- **Acceptance Criteria:**
  - Zero overlap in all combinations: Journey open + WIP drawer open; Journey open + Memory drawer open; Journey open + node selected on narrow (`1100px`) and wide (`1920px`) viewports.
  - Route picker supports instant text filtering across `100+` endpoints with `[1]`–`[9]` keyboard selection badges on forks.

### Workstream D — Canvas Camera Director, Ghost Branch Previews & Keyboard Integration
- **Goal:** Wire `journeyEngine`, `JourneyStoryDock`, and `JourneyLauncherPopover` into `SystemArchitectureView.tsx` with 2D/3D auto-framing, hover ghost trajectories, and keyboard shortcuts.
- **Files:**
  - Modify `windows/apps/desktop/src/features/system/SystemArchitectureView.tsx` (net **reduction** of ~180 lines by delegating dock JSX & state machine to Workstreams A & C).
- **Acceptance Criteria:**
  - Advancing steps smoothly pans/frames the active hop in 2D (and biases toward the next hop) while pausing auto-follow for 4s if the user drags manually.
  - Hovering a fork card illuminates the candidate edge/node with a dashed preview pulse on the canvas before clicking.
  - `Space`, `←`, `→`, `1–9`, `Enter`, `Backspace`, `F`, and `Esc` all work reliably without hijacking text inputs.

### Workstream E — macOS Native SwiftUI Parity (`macos/`)
- **Goal:** Bring the same Call-Stack Journey Dock, Fork Picker, Camera Auto-Frame, and `.dcosmos/journeys/*.md` reader to the pure-Swift macOS edition.
- **Files:**
  - `macos/Sources/dCosmosCore/Engine/JourneyEngine.swift`
  - `macos/Sources/dCosmos/Views/JourneyStoryDockView.swift`
  - `macos/Sources/dCosmos/Views/SystemArchitectureView.swift`
- **Acceptance Criteria:**
  - Zero external SPM dependencies; reads the exact same `.dcosmos/journeys/*.md` files created on Windows.

---

## 5. Recommended Execution Order

1. **Wave 1 (Parallel):** Run **Workstream A** (`journeyEngine.ts`) and **Workstream B** (Rust endpoint index + `.dcosmos/journeys/*.md` IPC) in parallel — zero overlapping files.
2. **Wave 2:** Run **Workstream C** (`JourneyStoryDock.tsx`, `JourneyLauncherPopover.tsx`, Safe-Area `app.css`) against Workstream A & B types.
3. **Wave 3:** Run **Workstream D** (`SystemArchitectureView.tsx` camera director, ghost branch preview, keyboard controller, end-to-end wiring).
4. **Wave 4 (Optional / macOS Host):** Run **Workstream E** (`macos/` SwiftUI parity).

---

## 6. Mandatory Verification Checklist

Every agent modifying `windows/` MUST run and pass all four checks before reporting completion:

1. **Rust workspace tests:**
   ```powershell
   cd windows; cargo test --workspace --exclude dcosmos-desktop
   ```
2. **Desktop frontend typecheck, tests & production bundle:**
   ```powershell
   cd windows/apps/desktop; npm run typecheck; npm test; npm run build
   ```
3. **Tauri binary check:**
   ```powershell
   cd windows; cargo check -p dcosmos-desktop
   ```
4. **Desktop release rebuild** *(check `Get-Process -Name dcosmos-desktop` first; if running, ask the user to close it rather than force-killing it)*:
   ```powershell
   cd windows/apps/desktop; npm run tauri build
   ```

*(On macOS hosts modifying `macos/`: `cd macos && swift test && swift build && sh ./scripts/build_app.sh`.)*
