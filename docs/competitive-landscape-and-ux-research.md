# Competitive Landscape & Living Systems Documentation Research

**Document:** `docs/competitive-landscape-and-ux-research.md`  
**Status:** Baseline Research · December 2026  
**Purpose:** Synthesize how existing architecture diagramming engines, code-coupled documentation platforms, static doc frameworks, and codebase visualizers work—and define what **dCosmos** adopts, reinvents, or rejects.

---

## 1. Executive Summary & The New Agent-Era Problem

Software engineering has entered an era where **multiple AI coding agents, background worktrees, and CI pipelines mutate dozens of files per minute**. Yet developer visibility remains trapped at two extremes:
1. **Microscopic Text Diffs (`git diff` / IDE review):** Easy to see *which lines* changed in 34 files, nearly impossible to see *how the system architecture, service boundaries, IPC contracts, state machines, or database schemas just shifted*.
2. **Static Dead Diagrams (Notion, Confluence, outdated `.md` Mermaid blocks, Figma/Excalidraw):** Helpful when drawn six months ago, dangerously misleading today because diagrams do not track live working-tree mutations, parallel agent worktrees, or CI deploys.

We evaluated **12 leading tools across 4 categories** along ten engineering dimensions:
1. **Live Code-to-Architecture Coupling** — Can it map real code symbols, routes, IPC calls, and schemas to visual nodes automatically?
2. **Real-Time Agent Activity Visibility** — Can you watch an AI agent's blast radius and structural mutations unfold live (`< 100 ms`)?
3. **Diagram Expressiveness (Multi-Scenario)** — Supports C4 layers, Sequence flows, ER schemas, State machines, Event pipelines, and Dependency graphs.
4. **Layout Stability (Zero Thrashing)** — When 1 node changes, do the other 80 nodes stay anchored, or does the entire diagram violently reshuffle?
5. **Visual Structural Diffing** — Can it render *Before vs. After* diagram deltas (`+Added`, `~Contract Changed`, `-Removed`, `!Doc Drift`)?
6. **CPU & Memory Efficiency** — Cold start, idle CPU (`0%`), low RAM (`< 150 MB`), zero interference with local compilers or LLMs.
7. **Git-Native & Existing Docs Compatibility** — Works seamlessly with Astro Starlight, MDX, VitePress, Docusaurus, MkDocs, and GitHub Markdown.
8. **CI / Push / Deploy Automation** — Can run headlessly in Git hooks or GitHub Actions without a desktop GUI.
9. **Local-First Privacy** — Works 100% offline on proprietary codebases with zero mandatory SaaS upload.
10. **Human Prose Safety** — Never overwrites handcrafted architectural explanations when auto-updating diagrams.

---

## 2. Master Comparison Matrix (12 Tools)

| Tool | Category | Core Tech | Format on Disk | Standout Strength | Primary Failure Mode for Our Goal |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Mermaid.js** | Text-to-Diagram | JS + Dagre/ELK + SVG DOM | `.md` / `.mmd` fenced blocks | Universal GitHub, Astro, VitePress, MDX rendering standard | **Slow DOM layout (`300–1500 ms`)**, severe layout jumping on tiny edits, no semantic zoom or live code binding |
| **D2 (Terrastruct)** | Text-to-Diagram | Go + TALA/Dagre/ELK | `.d2` files → SVG/PNG | Clean declarative syntax, nested containers, better layout engines | Not natively rendered by GitHub or Astro without build plugins; static compile cycle, no live AST tracking |
| **Structurizr (C4)** | Architecture-as-Code | Java / DSL | `workspace.dsl` / JSON | Gold-standard hierarchical **C4 Model** (Context → Container → Component → Code) | Manual DSL authoring; heavyweight JVM ecosystem; disconnected from live uncommitted code edits |
| **CodeSee** *(sunset/acquired)* | Codebase Maps | SaaS + AST / GitHub Action | Proprietary Cloud Maps | Pioneered PR visual blast-radius maps & live code-tour onboarding | Cloud-bound SaaS lock-in; no local real-time uncommitted/agent worktree tracking; product sunset left a huge vacuum |
| **Swimm** | Coupled Docs | SaaS + IDE Plugin | `.swm.md` with custom tokens | Detects when code snippets referenced in docs drift during CI | Focused on text/snippet walkthroughs rather than live multi-scenario system design canvases; cloud-centric |
| **Eraser.io / DiagramGPT** | AI Diagram SaaS | Web Canvas + Cloud LLM | Cloud DB / exported PNG/Code | Fast AI-generated sequence & cloud architecture diagrams | Cloud SaaS subscription; static one-shot generation; cannot watch local uncommitted files at `0%` idle CPU |
| **Excalidraw / TLDraw** | Infinite Whiteboard | React + Canvas | `.excalidraw.json` | Effortless spatial sketching, pinning, and smooth 60fps canvas panning | Zero automatic awareness of ASTs, Git diffs, schemas, or Astro/MDX doc synchronization |
| **Astro Starlight** | Git Docs Framework | Astro + MDX + Vite | `src/content/docs/**/*.{md,mdx}` | Blazing-fast static docs sites, rich MDX components, beloved by OSS & teams | Pure publishing framework—relies on humans or CI scripts to keep diagrams and system specs accurate |
| **VitePress / Docusaurus** | Git Docs Frameworks | Vue / React + Markdown | `docs/**/*.{md,mdx}` | Ubiquitous Git-committed engineering documentation portals | Same gap: zero built-in code-to-diagram synchronization or drift detection |
| **Mintlify** | Managed Docs + AI | SaaS + MDX + GitHub Bot | `docs/**/*.mdx` + `mint.json` | Polished UI + PR bot suggesting doc updates on merge | Hosted SaaS pricing; PR-time prose bot rather than a local real-time visual system architecture observatory |
| **Dependency Cruiser / Madge** | Static Graph CLI | Node.js + Graphviz (`dot`) | CLI → static `.svg` | Accurate JS/TS import dependency graphs & circular-import rules | Single-language, batch CLI only, unreadable "hairball" graphs on 500+ files, zero semantic grouping |
| **Sourcegraph SCIP / Tree-sitter** | Code Intelligence | Rust / C / Polyglot Parsers | Incremental CST / Index | Sub-millisecond incremental parsing across 25+ languages | Low-level compiler primitive—has no visual system design abstraction or documentation engine on top |

---

## 3. Deep Technical Diagnosis: Should We Use Mermaid or Invent Something?

This is the central architectural question for **dCosmos**. Examining Mermaid carefully reveals a critical split between **Mermaid-the-File-Format** and **Mermaid.js-the-Browser-Renderer**:

### 3.1 Why Mermaid-the-Format Wins on Disk
- **Universal Ecosystem Portability:** GitHub, GitLab, Astro Starlight (`rehype-mermaid` / `astro-mermaid`), Docusaurus, VitePress, MkDocs Material, Obsidian, Notion, and IDE Markdown previews all render ` ```mermaid ` blocks out of the box.
- **Zero Lock-In:** If a team adopts dCosmos and commits changes to `docs/architecture.mdx`, teammates without dCosmos still see crisp diagrams in PRs and on their deployed Astro site.
- **Hidden Extensibility:** Mermaid supports `%%` comment directives (`%% @dcosmos ...`) that standard Mermaid renderers completely ignore—allowing dCosmos to attach code-symbol bindings, C4 hierarchy links, and pinned coordinates invisibly inside 100% valid Mermaid syntax!

### 3.2 Why Mermaid.js-the-Renderer Fails for a Real-Time Desktop Observatory
1. **Main-Thread DOM Reflow Bottleneck:** Mermaid.js constructs offscreen `<svg>` + `<foreignObject>` nodes and measures text via browser layout reflows (`getBBox()`). Re-rendering a 120-node architecture diagram on every file save takes `300–1,500 ms` and spikes WebView CPU/memory.
2. **Chaotic Layout Thrashing:** Standard Sugiyama/Dagre layout recalculates global rank assignment from scratch when a single edge is added. Watching an AI agent code in real time via raw Mermaid.js causes nodes to teleport wildly across the screen every 3 seconds—destroying spatial memory.
3. **No Semantic Zoom or Multi-Orbit Drilldown:** Mermaid flattens everything into one static 2D plane. You cannot pinch-zoom from a 6-node **System Context** diagram smoothly into a 40-node **Module Component** view and down into an **IPC Sequence / Schema** view.
4. **No Structural Visual Diffing:** Mermaid has no native concept of animating *Before (`HEAD`) → Live (`Working Tree / Agent Worktree`)* with ghost deleted edges, pulsing modified services, and live agent badges.

### 3.3 The dCosmos Synthesis: **Cosmos Blueprint IR** (Standard Mermaid on Disk, Native Rust + GPU Canvas Live)
- **On Disk (Git & Astro Native):** Store diagrams as **100% standard Mermaid** (`flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `erDiagram`, `classDiagram`, `C4Context/Container/Component`) inside existing `.md`, `.mdx`, and Astro Starlight files—augmented only by optional, invisible `%% @dcosmos` anchor comments (or a clean `.dcosmos/anchors.json` sidecar when zero-comment diffs are preferred). Also support importing **D2**, **OpenAPI**, **Protobuf**, **GraphQL**, and **SQL/Prisma**.
- **In Memory & On Screen (Invented Engine):** Parse Mermaid & live Tree-sitter AST graphs in **native Rust (`< 2 ms`)** into the **Cosmos Blueprint IR**—a multi-layer semantic architecture graph laid out incrementally in Rust (`< 10 ms`) with **spatial anchor pinning** (zero layout jumping!) and rendered on a **60/120fps GPU/2D Virtualized Canvas** with semantic zoom orbits and live agent activity overlays.

---

## 4. Six Cross-Cutting Pain Points dCosmos Solves Together

1. **"Blind Agent Syndrome":** Four terminal panes in `tCosmos` or background agents are editing 40 files across worktrees. Developers have no live "Mission Control Map" showing *which subsystems each agent is touching right now* and whether an agent accidentally introduced a forbidden cross-layer dependency.
2. **Hairball Auto-Diagrams:** Naive code-to-diagram tools dump 800 files onto one canvas, creating unreadable spaghetti. System design requires **hierarchical C4 abstraction** (System → Subsystem/Crate → Module/Service → Symbol/Schema) and **scenario-specific views** (Topology vs. Sequence vs. State vs. Data ER).
3. **Documentation Drift & Overwrite Fear:** Teams stop using auto-doc generators the first time a script reformats or deletes their carefully written Markdown explanations. Updates must be **surgical (AST-spliced managed blocks)** and **previewable**.
4. **Heavy Background Resource Drain:** File watchers and Node/Electron AST indexers routinely chew 1–3 GB RAM and 40% CPU on large monorepos. A companion desktop observatory must run at **`0.0%` idle CPU** and **`< 150 MB` RAM**, yielding priority whenever compilers run.
5. **Local vs. CI Disconnect:** Some changes need instant visual feedback while coding locally (zero LLM cost, pure deterministic AST); polished narrative doc updates belong on `git push`, PR open, or CI deploy via GitHub Actions. Both must share the *exact same Rust CLI/engine*.
6. **Fragmented Doc Frameworks:** Engineering orgs already maintain docs in **Astro Starlight**, **Docusaurus**, **VitePress**, **MkDocs**, or repo `docs/adr/` folders. They want an app that *supercharges* their existing Git docs—not another siloed wiki.

---

## 5. UX Synthesis Matrix: What dCosmos Steals, Reinvents & Rejects

| Capability Area | Best-in-Class Inspiration | How dCosmos Reinvents It | Explicitly Rejected |
| :--- | :--- | :--- | :--- |
| **Diagram Persistence** | Mermaid in GitHub / Astro Starlight | **100% Valid Mermaid in `.md`/`.mdx`** with invisible `%% @dcosmos` symbol bindings + round-trip AST surgical splicing | Proprietary binary diagram files that cannot render in GitHub PRs or Astro |
| **Live Rendering & Layout** | Excalidraw smoothness + Structurizr C4 | **Cosmos Blueprint IR** in Rust + **Incremental Anchored Layout** (`< 10 ms`, zero node jumping) + 60/120fps Canvas | Browser Mermaid.js SVG DOM reflows (`> 500 ms`) & chaotic node reshuffling |
| **System Design Depth** | C4 Model + Sequence + ER + Statecharts | **7 Scenario Lenses** auto-derived from code + manual architectural annotations & boundary rules | One-size-fits-all import-graph hairballs |
| **Real-Time Agent Visibility** | CodeSee blast radius + `gCosmos` Worktrees | **Live Agent Radar:** pulses active modules per worktree/agent PID (`LocalCosmos`/`gCosmos` bridge + optional MCP push) | Polling `git diff` via heavy shell scripts every second |
| **Existing Docs Support** | Astro Starlight, VitePress, Docusaurus, MDX | **Native Framework Adapters** (frontmatter-aware, Starlight component-aware, live side-by-side doc + diagram preview) | Forcing teams to migrate off Astro/Markdown into a hosted SaaS portal |
| **CI & Deploy Sync** | Mintlify / Swimm CI drift checks | **`dcosmos-cli` Single Static Binary** for local Git hooks & GitHub Actions (`verify-drift` or `auto-sync` PR commits) | Mandatory SaaS cloud runners reading private source code |
| **Performance & Footprint** | `LocalCosmos`, `tCosmos`, `gCosmos` | **Shared Rust Core + Incremental Tree-sitter + SQLite `blake3` Cache** (`0%` idle CPU, `< 95–150 MB` RAM, Below-Normal worker QoS) | Electron + Node TSServer holding gigabytes of ASTs in memory |
