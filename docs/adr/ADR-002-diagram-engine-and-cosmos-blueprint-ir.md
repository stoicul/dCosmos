# ADR-002: Diagram Engine — "Cosmos Blueprint IR" (100% Mermaid on Disk, Native Rust Incremental Layout & GPU Canvas Live)

- **Status:** Accepted
- **Date:** 2026-12-25
- **Related Plan:** [sCosmos Product & Architecture Plan](../dcosmos-product-and-architecture-plan.md)

---

## Context

sCosmos must satisfy two seemingly contradictory requirements:
1. **Universal Git & Existing Docs Compatibility:** Diagrams saved into the user's repository (`docs/*.md`, ADRs, **Astro Starlight** `.mdx`, VitePress, Docusaurus) must render natively in GitHub PRs, IDE previews, and static doc builds without proprietary plugins or vendor lock-in.
2. **Real-Time, Multi-Scenario, Zero-Jank Visual System Design:** While coding agents modify dozens of files per minute, sCosmos must update complex system diagrams (`100–2,000+` nodes across C4 layers, Sequence flows, ER schemas, and Statecharts) in **`< 35 ms` at 60/120fps**, support semantic zoom, animate structural *Before → After* diffs, and **never scramble existing node positions** on incremental edits.

### Why Pure Mermaid.js (`mermaid` npm package in WebView) Fails Requirement #2
- **DOM/SVG Reflow Cost:** Mermaid.js builds large SVG trees with `<foreignObject>` HTML labels and queries synchronous browser text layout (`getBoundingClientRect`), taking `300–1,500+ ms` per render on medium-to-large graphs and spiking WebView CPU/memory.
- **Catastrophic Layout Instability:** Standard Dagre/ELK batch runs recompute global rank/crossing minimization from scratch when a single edge changes—causing nodes to jump unpredictably across the screen during live coding.
- **Flat Single-Layer Static Output:** Cannot pinch-zoom semantically from a 6-box C4 Container view into a 35-box Component view, nor smoothly animate ghost deleted edges or live agent activity halos.

### Why a Proprietary On-Disk Format (`.dcosmos` binary/JSON) Fails Requirement #1
- Breaks GitHub/GitLab Markdown rendering and forces Astro Starlight / VitePress users to install custom build toolchains just to view their own committed docs.

---

## Decision

We separate **Persistence Syntax** from **Live Runtime Representation & Rendering** by inventing the **Cosmos Blueprint IR** paired with a **Bidirectional Native Rust Mermaid Codec**:

### 1. On Disk: 100% Standard, Valid Mermaid (+ Non-Breaking `%% @dcosmos` Metadata)
- Diagrams committed to `.md`, `.mdx` (Astro Starlight, Docusaurus, VitePress), and `.mmd` files are emitted as **clean, human-readable, standard Mermaid** (`flowchart`, `C4Context/Container/Component`, `sequenceDiagram`, `erDiagram`, `stateDiagram-v2`, `classDiagram`).
- Optional code-symbol bindings and spatial layout anchors are persisted either:
  - Inline via standard Mermaid comments that every Mermaid renderer ignores:
    ```mermaid
    flowchart LR
        %% @dcosmos lens=c4-container scope=crates/
        ui["Desktop UI (React)"] --> ipc["Tauri IPC Bridge"]
        ipc --> auth["Auth Engine (crates/auth)"]
        %% @dcosmos-bind auth path=crates/auth/src/lib.rs anchor=420,160
    ```
  - Or in `.dcosmos/anchors.json` when a team prefers zero metadata comments inside Markdown diffs.
- **Additional Input Codecs:** One-way/round-trip importers in Rust also ingest **D2 (`.d2`)**, **SQL / Prisma / Drizzle schemas**, **OpenAPI 3.x**, and **Protobuf** directly into the exact same Blueprint IR.

### 2. In Memory: The Cosmos Blueprint IR (`dcosmos-core`)
- A compact, arena-allocated Rust property graph (`petgraph` / flat contiguous `Vec` arenas with typed `NodeId` / `EdgeId` indices for CPU cache locality) modeling:
  - **Hierarchical Parentage:** Every symbol/file belongs to a `Component` → `Container` → `System` (enabling instant C4 semantic zoom aggregation).
  - **Scenario Projections:** The same underlying code index projects cleanly into **7 lenses** (C4 Topology, Sequence Call/IPC Flow, Schema ER, State Machine, Async Dataflow, Blast-Radius Dependency, Runtime Ports).
  - **First-Class Diff & Overlay Slots:** Every node and edge carries `DiffState` (`Unchanged | Added | Modified | Removed`), `ContractDelta`, and `ActiveAgentStreamId` in `O(1)` lookup arrays.

### 3. Incremental Anchored Layout in Rust (`dcosmos-layout`)
- Implemented natively in Rust off the UI thread (`< 5–15 ms` for 1,000 nodes):
  - **Barycentric Anchored Sugiyama & Orthogonal Router:** Preserves previous `(x, y)` rank/order coordinates as soft stability constraints (`anchor_weight`). When an agent adds a new module or route, existing nodes shift minimally to make local room rather than reshuffling the entire diagram.
  - **Manual Pin Support:** Users can drag any subsystem box to pin its position; auto-added children route cleanly around pinned nodes.
  - **Deterministic Text Measurement without DOM:** Uses pre-computed font glyph advance tables (`JetBrains Mono` & `Inter`) in Rust—eliminating browser `getBBox()` layout thrashing completely.

### 4. Virtualized 60/120fps Hardware Canvas Rendering
- Both frontends (`HTML5 2D Canvas / WebGL2` on Windows, `CoreGraphics / Metal` on macOS) receive flat typed coordinate buffers from Rust and draw **only nodes/edges intersecting the current camera viewport**, switching Level-of-Detail (LOD) automatically as the user zooms across C4 orbits.

---

## Consequences

- **Positive:**
  - `20x–100x` faster live updates (`< 15 ms` vs `500–1500 ms` in Mermaid.js) with zero DOM bloat and zero node-jumping chaos.
  - 100% zero-lock-in compatibility with GitHub, GitLab, Astro Starlight, VitePress, Docusaurus, and MkDocs.
  - Headless `dcosmos-cli` can render crisp deterministic SVGs and Mermaid blocks in CI without spawning a headless Chromium/Puppeteer instance!
- **Negative / Mitigations:**
  - Building a native Rust Mermaid parser/emitter requires supporting Mermaid syntax quirks. *Mitigation:* Scope Phase 1–3 parser coverage to the core system-design subset (`flowchart`, `C4*`, `erDiagram`, `sequenceDiagram`, `stateDiagram-v2`, `classDiagram`), preserving unrecognized raw Mermaid blocks verbatim as pass-through blocks so user files are never corrupted.
