export type TechCategory =
  | "concept"
  | "language"
  | "runtime"
  | "framework"
  | "data"
  | "cloud"
  | "protocol"
  | "auth"
  | "tooling";

export interface TechEntry {
  id: string;
  label: string;
  category: TechCategory;
  summary: string;
  whyUsed: string;
  watchOut?: string;
  patterns: RegExp[];
}

export const TECH_CATEGORY_COLORS: Record<TechCategory, string> = {
  concept: "#a78bfa",
  language: "#38bdf8",
  runtime: "#22d3ee",
  framework: "#818cf8",
  data: "#34d399",
  cloud: "#fb923c",
  protocol: "#f472b6",
  auth: "#fbbf24",
  tooling: "#94a3b8",
};

export const TECH_CATEGORY_LABELS: Record<TechCategory, string> = {
  concept: "Concept",
  language: "Language",
  runtime: "Runtime",
  framework: "Framework",
  data: "Data & Storage",
  cloud: "Cloud & Edge",
  protocol: "Protocol / API",
  auth: "Auth & Security",
  tooling: "Tooling",
};

export const TECH_GLOSSARY: TechEntry[] = [
  // ---- Architecture & Diff Concepts ----
  {
    id: "sym",
    label: "sym",
    category: "concept",
    summary: "Short for symbols — named code definitions like functions, structs, classes, traits, routes, or tables.",
    whyUsed: "Tracks structural API size and shows whether a change added (+N sym) or removed (-N sym) code definitions.",
    watchOut: "Renaming a symbol counts as both -1 removed and +1 added.",
    patterns: [/\bsym\b/i, /\bsymbols?\b/i],
  },
  {
    id: "imports",
    label: "~imports",
    category: "concept",
    summary: "Indicates that this file's dependency imports changed compared to the base Git commit.",
    whyUsed: "Highlights new or removed coupling between modules, packages, or external services.",
    patterns: [/~imports\b/i, /\bimports?\b/i],
  },
  {
    id: "crate",
    label: "Crate",
    category: "concept",
    summary: "A Rust compilation unit — either a reusable library package or an executable binary.",
    whyUsed: "Splits large Rust codebases into focused, independently testable modules with explicit dependencies.",
    patterns: [/\bcrate\b/i, /crateOrPackage/i, /cargo\.toml/i],
  },
  {
    id: "container",
    label: "Container",
    category: "concept",
    summary: "In C4 architecture, a separately runnable application, API service, worker, or database.",
    whyUsed: "Shows high-level system boundaries before zooming down into individual code files.",
    patterns: [/\bc4Container\b/i, /\bcontainer\b/i],
  },
  {
    id: "wip",
    label: "WIP",
    category: "concept",
    summary: "Work in Progress — uncommitted edits currently sitting in your local Git working tree.",
    whyUsed: "Lets you preview architectural and logic impacts before committing code or updating canonical docs.",
    patterns: [/\bwip\b/i],
  },
  {
    id: "ipc",
    label: "IPC",
    category: "protocol",
    summary: "Inter-Process Communication — structured messages passed between separate processes (e.g., UI ↔ native backend).",
    whyUsed: "Connects sandboxed webviews or frontends safely to OS-level file, Git, and process capabilities.",
    watchOut: "Keep IPC payloads small and strictly typed; they form your app's internal API contract.",
    patterns: [/\bipc\b/i, /ipcCommand/i],
  },
  {
    id: "route",
    label: "Route / API",
    category: "protocol",
    summary: "An exposed HTTP/REST endpoint path that accepts requests and returns responses.",
    whyUsed: "Defines the public boundary between clients, frontends, and backend services.",
    patterns: [/\broute\b/i, /routeOrEndpoint/i, /\bendpoint\b/i],
  },
  {
    id: "table",
    label: "DB Table",
    category: "data",
    summary: "A structured relational database table holding rows and typed columns.",
    whyUsed: "Models persistent entities and relationships that outlive individual requests or restarts.",
    watchOut: "Renaming or dropping columns can break live clients — prefer additive migrations.",
    patterns: [/~\d*\s*table\b/i, /\bdbTable\b/i, /\btable\b/i],
  },
  {
    id: "state-machine",
    label: "State Machine",
    category: "concept",
    summary: "A finite set of states and explicit transitions governing valid lifecycle changes.",
    whyUsed: "Prevents impossible states (like 'paid' before 'created') in orders, jobs, or UI flows.",
    patterns: [/\bstateNode\b/i, /state[\s_-]?machine/i],
  },
  {
    id: "subgraph",
    label: "Zone",
    category: "concept",
    summary: "A logical boundary grouping services by where they run (Edge, Cloud, Local, CI, or External).",
    whyUsed: "Makes trust boundaries, latency hops, and deployment ownership obvious at a glance.",
    patterns: [/\bzone\b/i, /\bsubgraph\b/i],
  },

  // ---- Languages ----
  {
    id: "rust",
    label: "Rust",
    category: "language",
    summary: "Compiled systems language focused on memory safety without a garbage collector.",
    whyUsed: "Ideal for fast parsers, CLIs, native desktop cores, and predictable low-memory services.",
    watchOut: "Longer initial compile times, traded for strong compile-time safety guarantees.",
    patterns: [/\brust\b/i, /\.rs\b/i, /\bcargo\b/i],
  },
  {
    id: "typescript",
    label: "TypeScript",
    category: "language",
    summary: "JavaScript with static type checking that compiles away to plain JS.",
    whyUsed: "Catches contract mismatches and refactoring errors before code runs in production.",
    patterns: [/\btypescript\b/i, /\.tsx?\b/i],
  },
  {
    id: "javascript",
    label: "JavaScript",
    category: "language",
    summary: "Dynamic scripting language native to web browsers and server runtimes like Node.js.",
    whyUsed: "Powers interactive UIs, serverless edge handlers, and rapid prototyping.",
    patterns: [/\bjavascript\b/i, /\.jsx?\b/i, /\.mjs\b/i],
  },
  {
    id: "python",
    label: "Python",
    category: "language",
    summary: "Readable, high-level language dominant in APIs, scripting, data engineering, and AI/ML.",
    whyUsed: "Huge ecosystem for fast iteration, automation, and scientific/LLM workloads.",
    patterns: [/\bpython\b/i, /\.py\b/i, /pyproject\.toml/i, /requirements\.txt/i],
  },
  {
    id: "go",
    label: "Go",
    category: "language",
    summary: "Compiled, statically typed language built for simple concurrency and fast cloud services.",
    whyUsed: "Common for backend APIs, CLIs, containers, and high-throughput networking tools.",
    patterns: [/\bgolang\b/i, /\bgo\.mod\b/i, /\.go\b/i],
  },
  {
    id: "swift",
    label: "Swift",
    category: "language",
    summary: "Apple's modern compiled language for native macOS, iOS, iPadOS, and watchOS apps.",
    whyUsed: "Delivers native OS integration, smooth SwiftUI interfaces, and low memory overhead.",
    patterns: [/\bswift\b/i, /swiftui/i, /\.swift\b/i, /package\.swift/i],
  },
  {
    id: "sql",
    label: "SQL",
    category: "language",
    summary: "Declarative query language for reading, filtering, joining, and modifying relational data.",
    whyUsed: "Standard interface for Postgres, SQLite, MySQL, D1, and analytics warehouses.",
    patterns: [/\bsql\b/i, /\.sql\b/i],
  },

  // ---- Frameworks & Runtimes ----
  {
    id: "tauri",
    label: "Tauri",
    category: "framework",
    summary: "Desktop app framework pairing a lightweight OS webview frontend with a Rust backend.",
    whyUsed: "Much smaller installers and lower RAM usage than bundling a full Chromium browser.",
    patterns: [/\btauri\b/i, /src-tauri/i],
  },
  {
    id: "electron",
    label: "Electron",
    category: "framework",
    summary: "Cross-platform desktop framework bundling Chromium and Node.js together.",
    whyUsed: "Consistent browser rendering and full Node ecosystem access on every OS.",
    watchOut: "Larger binary size and baseline memory footprint than native/webview apps.",
    patterns: [/\belectron\b/i],
  },
  {
    id: "react",
    label: "React",
    category: "framework",
    summary: "Component-based UI library that renders views declaratively from application state.",
    whyUsed: "Scales well for complex dashboards, interactive apps, and shared component ecosystems.",
    patterns: [/\breact\b/i, /\.tsx\b/i, /\.jsx\b/i],
  },
  {
    id: "nextjs",
    label: "Next.js",
    category: "framework",
    summary: "Full-stack React framework supporting server rendering, static sites, and API routes.",
    whyUsed: "Combines SEO-friendly rendering, routing, and backend endpoints in one project.",
    patterns: [/\bnext\.?js\b/i, /next\.config/i],
  },
  {
    id: "astro",
    label: "Astro",
    category: "framework",
    summary: "Content-first web framework that ships minimal JavaScript by default.",
    whyUsed: "Popular for blazing-fast documentation sites (Starlight), blogs, and marketing pages.",
    patterns: [/\bastro\b/i, /starlight/i, /\.mdx\b/i],
  },
  {
    id: "vite",
    label: "Vite",
    category: "tooling",
    summary: "Fast frontend dev server and bundler built on native ES modules and Rollup.",
    whyUsed: "Near-instant hot module reload during development and lean production bundles.",
    patterns: [/\bvite\b/i, /vite\.config/i],
  },
  {
    id: "vue",
    label: "Vue",
    category: "framework",
    summary: "Progressive frontend framework for building reactive web interfaces.",
    whyUsed: "Gentle learning curve with single-file components and clean reactivity.",
    patterns: [/\bvue\b/i, /\.vue\b/i, /\bnuxt\b/i],
  },
  {
    id: "svelte",
    label: "Svelte",
    category: "framework",
    summary: "Compiler-based UI framework that turns components into tight vanilla DOM updates.",
    whyUsed: "Small bundles and minimal runtime overhead with concise syntax.",
    patterns: [/\bsvelte\b/i, /\.svelte\b/i],
  },
  {
    id: "nodejs",
    label: "Node.js",
    category: "runtime",
    summary: "Server-side JavaScript runtime built on Chrome's V8 engine and non-blocking I/O.",
    whyUsed: "Runs APIs, build tools, CLIs, and full-stack JS apps with the npm ecosystem.",
    patterns: [/\bnode\.?js\b/i, /\bexpress\b/i, /\bfastify\b/i],
  },
  {
    id: "hono",
    label: "Hono",
    category: "framework",
    summary: "Ultrafast, tiny web router built for Web Standards (Workers, Bun, Deno, and Node).",
    whyUsed: "Runs the same typed route code across edge workers and traditional servers.",
    patterns: [/\bhono\b/i],
  },
  {
    id: "axum",
    label: "Axum",
    category: "framework",
    summary: "Ergonomic async HTTP web framework for Rust built on Tokio and Tower.",
    whyUsed: "Combines strong compile-time type safety with high-throughput async routing.",
    patterns: [/\baxum\b/i],
  },
  {
    id: "fastapi",
    label: "FastAPI",
    category: "framework",
    summary: "Modern async Python API framework with automatic validation and OpenAPI docs.",
    whyUsed: "Fast to build typed backend APIs and AI inference microservices.",
    patterns: [/\bfastapi\b/i],
  },
  {
    id: "wasm",
    label: "WebAssembly",
    category: "runtime",
    summary: "Compact binary instruction format that runs near-native code inside browsers and sandboxes.",
    whyUsed: "Brings Rust/C++/Go performance to web UIs, plugins, and edge runtimes.",
    patterns: [/\bwasm\b/i, /webassembly/i],
  },

  // ---- Data & Storage ----
  {
    id: "postgres",
    label: "PostgreSQL",
    category: "data",
    summary: "Battle-tested open-source relational database with rich indexing, JSON, and transactions.",
    whyUsed: "Default production choice for reliable structured data and complex queries.",
    patterns: [/\bpostgres(?:ql)?\b/i, /\bpgvector\b/i],
  },
  {
    id: "mysql",
    label: "MySQL",
    category: "data",
    summary: "Widely used relational database known for predictable reads and broad hosting support.",
    whyUsed: "Common backbone for web apps, CMS platforms, and transactional systems.",
    patterns: [/\bmysql\b/i, /\bmariadb\b/i],
  },
  {
    id: "sqlite",
    label: "SQLite",
    category: "data",
    summary: "Embedded single-file SQL database with zero separate server process.",
    whyUsed: "Fast, reliable local storage for desktop apps, mobile apps, CLIs, and edge DBs.",
    patterns: [/\bsqlite\b/i, /\.sqlite3?\b/i],
  },
  {
    id: "mongodb",
    label: "MongoDB",
    category: "data",
    summary: "Document database storing flexible JSON-like records instead of rigid tables.",
    whyUsed: "Fits nested, fast-evolving schemas and content catalogs.",
    patterns: [/\bmongodb\b/i, /\bmongo\b/i],
  },
  {
    id: "redis",
    label: "Redis",
    category: "data",
    summary: "In-memory key-value data store used for caching, rate limiting, sessions, and pub/sub.",
    whyUsed: "Sub-millisecond reads take pressure off slower primary databases.",
    patterns: [/\bredis\b/i, /\bupstash\b/i],
  },
  {
    id: "prisma",
    label: "Prisma",
    category: "data",
    summary: "Type-safe ORM for TypeScript/Node generated from a declarative schema file.",
    whyUsed: "Keeps database migrations and TypeScript query types automatically in sync.",
    patterns: [/\bprisma\b/i, /\.prisma\b/i],
  },
  {
    id: "drizzle",
    label: "Drizzle",
    category: "data",
    summary: "Lightweight SQL-first TypeScript ORM with zero code generation step.",
    whyUsed: "Fast cold starts on edge workers while keeping strict query typing.",
    patterns: [/\bdrizzle\b/i],
  },
  {
    id: "supabase",
    label: "Supabase",
    category: "cloud",
    summary: "Managed backend platform wrapping PostgreSQL, Auth, Realtime, Storage, and Edge Functions.",
    whyUsed: "Ships full backend infrastructure quickly without managing servers directly.",
    patterns: [/\bsupabase\b/i],
  },
  {
    id: "firebase",
    label: "Firebase",
    category: "cloud",
    summary: "Google's managed app backend offering Firestore, Auth, Functions, and push messaging.",
    whyUsed: "Popular for mobile and web apps needing real-time sync and quick auth.",
    patterns: [/\bfirebase\b/i, /\bfirestore\b/i],
  },
  {
    id: "d1",
    label: "D1",
    category: "data",
    summary: "Cloudflare's serverless SQLite database accessible directly from Workers.",
    whyUsed: "Zero-ops relational SQL with low latency for edge applications.",
    patterns: [/\bd1\b/i],
  },
  {
    id: "kv",
    label: "KV",
    category: "data",
    summary: "Key-Value store optimized for ultra-fast global reads of small configuration or cache records.",
    whyUsed: "Great for feature flags, session lookups, routing maps, and cached API responses.",
    watchOut: "Usually eventually consistent — avoid using KV for strict counters or transactions.",
    patterns: [/\bkv\b/i, /key[\s_-]?value/i],
  },
  {
    id: "r2",
    label: "R2 / Object Storage",
    category: "data",
    summary: "Cloud object storage for files, images, backups, and attachments (S3-compatible API).",
    whyUsed: "Stores large blobs cheaply outside your relational database.",
    patterns: [/\br2\b/i, /\bbucket\b/i, /object[\s_-]?storage/i],
  },
  {
    id: "s3",
    label: "AWS S3",
    category: "cloud",
    summary: "Amazon's durable object storage service for files, static assets, backups, and data lakes.",
    whyUsed: "Industry-standard API for storing large unstructured binary files.",
    patterns: [/\bs3\b/i],
  },

  // ---- Cloud, Edge & Messaging ----
  {
    id: "cloudflare-workers",
    label: "Cloudflare Workers",
    category: "cloud",
    summary: "Serverless JavaScript/Wasm functions running on Cloudflare's global edge network.",
    whyUsed: "Very low cold-start latency close to users, with built-in KV, D1, R2, and Queues.",
    watchOut: "Strict CPU-time and memory limits per request compared to long-lived servers.",
    patterns: [/\bcloudflare\b/i, /\bworkers?\b/i, /wrangler/i],
  },
  {
    id: "lambda",
    label: "Serverless Function",
    category: "cloud",
    summary: "Event-driven cloud function that scales automatically and bills only when running.",
    whyUsed: "Handles bursty webhooks, scheduled tasks, and APIs without managing VMs.",
    patterns: [/\blambda\b/i, /cloud[\s_-]?functions?/i],
  },
  {
    id: "docker",
    label: "Docker",
    category: "tooling",
    summary: "Packages an app and its runtime dependencies into a portable, reproducible container image.",
    whyUsed: "Eliminates 'works on my machine' drift across dev, CI, and production.",
    patterns: [/\bdocker\b/i, /dockerfile/i, /compose\.ya?ml/i],
  },
  {
    id: "kubernetes",
    label: "Kubernetes",
    category: "cloud",
    summary: "Container orchestrator automating deployment, scaling, health checks, and networking.",
    whyUsed: "Runs large multi-service production workloads with automated recovery.",
    patterns: [/\bkubernetes\b/i, /\bk8s\b/i, /\bhelm\b/i],
  },
  {
    id: "queue",
    label: "Cloud Queue / Broker",
    category: "cloud",
    summary: "Remote message queue or broker separating producers from background workers across cloud services.",
    whyUsed: "Smooths traffic spikes, enables durable retries, and keeps user-facing requests fast.",
    patterns: [/\b(?:queues?|queueOrTopic|pubsub|pub\/sub|rabbitmq|kafka|sqs|nats|bullmq|broker)\b/i],
  },
  {
    id: "local-bus",
    label: "Local Event Bus / Channel",
    category: "concept",
    summary: "In-process or local IPC channel passing events/messages between components on the same machine — no cloud broker involved.",
    whyUsed: "Decouples local UI, watcher, CLI, and background tasks without running external queue infrastructure.",
    patterns: [/\b(?:event|message)[\s_-]?bus\b/i, /\blocal[\s_-]?(?:bus|queue|channel)\b/i],
  },
  {
    id: "cron",
    label: "Cron / Scheduler",
    category: "tooling",
    summary: "Time-based trigger that runs a job automatically on a recurring schedule (locally or in the cloud).",
    whyUsed: "Handles cleanups, digests, syncs, billing renewals, and health checks.",
    patterns: [/\bcron\b/i, /\bschedul(?:e|er|ed)\b/i],
  },
  {
    id: "email",
    label: "Email / SMTP",
    category: "protocol",
    summary: "Inbound/outbound mail delivery pipeline for notifications, receipts, or parsing messages.",
    whyUsed: "Connects app workflows to user inboxes with retries and verification.",
    patterns: [/\bemail\b/i, /\bsmtp\b/i, /\bresend\b/i, /\bsendgrid\b/i, /\bmail\b/i],
  },

  // ---- Protocols & Integrations ----
  {
    id: "http",
    label: "HTTP / REST",
    category: "protocol",
    summary: "Standard request/response web protocol using URLs, methods (GET/POST), and JSON payloads.",
    whyUsed: "Universal, cacheable, debuggable contract supported by every language and platform.",
    patterns: [/\bhttp\b/i, /\brest\b/i, /\bfetch\b/i, /\bgateway\b/i],
  },
  {
    id: "graphql",
    label: "GraphQL",
    category: "protocol",
    summary: "Typed API query language letting clients ask for the exact fields they need.",
    whyUsed: "Reduces over-fetching and joins multiple backend resources behind one schema.",
    patterns: [/\bgraphql\b/i],
  },
  {
    id: "grpc",
    label: "gRPC",
    category: "protocol",
    summary: "High-performance binary RPC framework built on HTTP/2 and Protocol Buffers.",
    whyUsed: "Fast, strongly typed service-to-service communication inside microservices.",
    patterns: [/\bgrpc\b/i, /\bprotobuf\b/i],
  },
  {
    id: "websocket",
    label: "WebSocket",
    category: "protocol",
    summary: "Persistent two-way connection between client and server for real-time updates.",
    whyUsed: "Powers live chat, streaming status, collaborative editing, and dashboards.",
    patterns: [/\bwebsocket\b/i, /\bwss?\b/i],
  },
  {
    id: "webhook",
    label: "Webhook",
    category: "protocol",
    summary: "HTTP callback pushed by an external service whenever an event happens.",
    whyUsed: "Replaces constant polling for payments, Git pushes, emails, and deploys.",
    watchOut: "Always verify the webhook signature and handle duplicate deliveries idempotently.",
    patterns: [/\bwebhook\b/i],
  },

  // ---- Auth, Payments, AI & Tooling ----
  {
    id: "oauth",
    label: "OAuth / OIDC",
    category: "auth",
    summary: "Standard delegated login protocol letting users sign in securely via an identity provider.",
    whyUsed: "Avoids storing raw user passwords and supports scoped, revocable tokens.",
    patterns: [/\boauth\b/i, /\boidc\b/i, /\bsso\b/i, /\bauth\b/i],
  },
  {
    id: "jwt",
    label: "JWT",
    category: "auth",
    summary: "JSON Web Token — a signed, compact token carrying claims like user ID and expiration.",
    whyUsed: "Lets services verify requests without hitting a session database on every call.",
    watchOut: "Never store sensitive secrets inside the payload — JWTs are signed, not encrypted.",
    patterns: [/\bjwt\b/i],
  },
  {
    id: "stripe",
    label: "Stripe",
    category: "cloud",
    summary: "Payment and subscription billing platform with APIs, Checkout, and webhooks.",
    whyUsed: "Offloads PCI compliance, invoicing, refunds, and recurring billing logic.",
    patterns: [/\bstripe\b/i, /\bbilling\b/i, /\binvoice\b/i],
  },
  {
    id: "ai-llm",
    label: "LLM / AI",
    category: "cloud",
    summary: "Large Language Model service used for summarization, extraction, chat, or code generation.",
    whyUsed: "Handles unstructured language tasks that rigid rule-based code cannot easily express.",
    watchOut: "Outputs are non-deterministic — validate structured results and guard rate/cost limits.",
    patterns: [/\bllm\b/i, /\bopenai\b/i, /\banthropic\b/i, /\bclaude\b/i, /\bgemini\b/i, /\bcodex\b/i],
  },
  {
    id: "stdio",
    label: "stdio",
    category: "protocol",
    summary: "Standard Input / Output streams used by local CLI tools and MCP servers to exchange messages with a parent process.",
    whyUsed: "Requires zero network ports, firewall setup, or hosted servers — ideal for local tools and coding agents.",
    patterns: [/\bstdio\b/i],
  },
  {
    id: "cli",
    label: "CLI / Executable",
    category: "tooling",
    summary: "A local command-line program or binary run directly on your machine (no web server required).",
    whyUsed: "Fast scripting, automation, CI checks, and local MCP server hosting.",
    patterns: [/\bcli\b/i, /\bexecutable\b/i],
  },
  {
    id: "swiftui",
    label: "SwiftUI / AppKit",
    category: "framework",
    summary: "Apple's native UI frameworks for building macOS and iOS desktop/mobile interfaces.",
    whyUsed: "Native look, smooth performance, low RAM usage, and deep macOS system integration.",
    patterns: [/\bswiftui\b/i, /\bappkit\b/i],
  },
  {
    id: "toml",
    label: "TOML",
    category: "tooling",
    summary: "Human-readable configuration file format commonly used in Rust, Python, and repository contracts.",
    whyUsed: "Simpler and less error-prone than JSON or YAML for small declarative config files.",
    patterns: [/\.toml\b/i, /\btoml\b/i],
  },
  {
    id: "local-cache",
    label: "Local Cache",
    category: "data",
    summary: "On-disk cache file stored locally so repeated scans and lookups finish instantly.",
    whyUsed: "Avoids re-parsing unchanged files while keeping everything local to the machine.",
    patterns: [/symbol-cache/i, /\blocal[\s_-]?json\b/i],
  },
  {
    id: "mcp",
    label: "MCP",
    category: "protocol",
    summary: "Model Context Protocol — standard interface letting AI tools inspect resources and invoke actions.",
    whyUsed: "Connects coding agents to live repo structure, docs, and tools cleanly.",
    patterns: [/\bmcp\b/i],
  },
  {
    id: "git",
    label: "Git",
    category: "tooling",
    summary: "Distributed version control tracking commits, branches, diffs, and history locally.",
    whyUsed: "Single source of truth for code changes, rollback safety, and anchored doc drift checks.",
    patterns: [/\bgit\b/i, /\.git\b/i],
  },
  {
    id: "worktree",
    label: "Git Worktree",
    category: "tooling",
    summary: "An extra working folder linked to the same Git repo on a separate branch.",
    whyUsed: "Lets developers or AI agents work on parallel branches without stashing or re-cloning.",
    patterns: [/\bworktree\b/i],
  },
  {
    id: "github-actions",
    label: "GitHub Actions",
    category: "tooling",
    summary: "Automated CI/CD workflows triggered by Git pushes, pull requests, or schedules.",
    whyUsed: "Runs tests, builds, security checks, and doc syncs automatically on every change.",
    patterns: [/github[\s_-]?actions/i, /\.github\/workflows/i, /\bci\/cd\b/i],
  },
  {
    id: "blake3",
    label: "blake3",
    category: "tooling",
    summary: "Ultra-fast cryptographic hash function using SIMD parallelism.",
    whyUsed: "Detects changed files and stale notes in milliseconds without re-parsing unchanged code.",
    patterns: [/\bblake3\b/i],
  },
  {
    id: "mermaid",
    label: "Mermaid",
    category: "tooling",
    summary: "Plain-text diagram syntax rendered natively in GitHub, Astro, Notion, and Markdown docs.",
    whyUsed: "Keeps architecture diagrams version-controlled and reviewable right inside Git diffs.",
    patterns: [/\bmermaid\b/i],
  },
  {
    id: "markdown",
    label: "Markdown / MDX",
    category: "tooling",
    summary: "Lightweight text format for docs; MDX lets you embed interactive UI components inside Markdown.",
    whyUsed: "Easy to write, diff, and host in Git-native documentation sites.",
    patterns: [/\bmarkdown\b/i, /\bmdx\b/i, /\.md\b/i],
  },
  {
    id: "env",
    label: "Env / Config",
    category: "auth",
    summary: "Environment variable or secret binding injected at runtime rather than hard-coded.",
    whyUsed: "Separates code from per-environment settings like API URLs, keys, and feature flags.",
    patterns: [/\benv\b/i, /\bsecret\b/i],
  },
];

const BY_ID = new Map<string, TechEntry>(TECH_GLOSSARY.map((e) => [e.id, e]));

export function lookupTech(idOrTerm: string): TechEntry | null {
  const direct = BY_ID.get(idOrTerm.toLowerCase());
  if (direct) return direct;
  const trimmed = idOrTerm.trim();
  if (!trimmed) return null;
  for (const entry of TECH_GLOSSARY) {
    if (entry.patterns.some((re) => re.test(trimmed))) return entry;
  }
  return null;
}

export function lookupBindingTech(kind: string, name?: string): TechEntry | null {
  const k = kind.trim().toLowerCase();
  const explicit: Record<string, string> = {
    kv: "kv",
    d1: "d1",
    r2: "r2",
    s3: "s3",
    queue: "queue",
    cron: "cron",
    http: "http",
    fetch: "http",
    env: "env",
    secret: "env",
    db: "sql",
    sql: "sql",
    postgres: "postgres",
    redis: "redis",
    email: "email",
    mail: "email",
    auth: "oauth",
    ai: "ai-llm",
    mcp: "mcp",
    ipc: "ipc",
    webhook: "webhook",
  };
  if (explicit[k]) return BY_ID.get(explicit[k]) ?? null;
  return lookupTech(`${kind} ${name ?? ""}`);
}

export interface DetectTechInput {
  label?: string;
  subtitle?: string | null;
  paths?: string[];
  bindings?: string[];
  icon?: string;
  role?: string;
  zone?: string;
  kind?: string;
  delta?: string | null;
  limit?: number;
}

const CLOUD_BROKER_RE = /\b(?:kafka|rabbitmq|sqs|pubsub|pub\/sub|nats|bullmq|cloudflare\s+queue)\b/i;
const CLOUD_EDGE_RE = /\b(?:cloudflare|wrangler|deno\s+deploy|edge\s+worker|lambda|vercel|netlify)\b/i;

/**
 * Deterministically detects relevant technologies and architecture concepts
 * for any node, service, crate, or file — zero AI, zero network, instant.
 */
export function detectTechnologies(input: DetectTechInput): TechEntry[] {
  const found: TechEntry[] = [];
  const seen = new Set<string>();
  const limit = input.limit ?? 6;
  const isLocal = input.zone === "local";

  const haystack = [
    input.delta ?? "",
    input.subtitle ?? "",
    input.label ?? "",
    ...(input.bindings ?? []),
    ...(input.paths ?? []).slice(0, 6),
  ]
    .filter(Boolean)
    .join(" · ");

  const hasCloudBroker = CLOUD_BROKER_RE.test(haystack);
  const hasCloudEdge = CLOUD_EDGE_RE.test(haystack);

  const push = (id: string) => {
    if (seen.has(id) || found.length >= limit) return;
    const entry = BY_ID.get(id);
    if (entry) {
      seen.add(id);
      found.push(entry);
    }
  };

  // 1. High-signal structural hints (node kind, icon, role)
  if (input.kind === "ipcCommand") push("ipc");
  if (input.kind === "routeOrEndpoint") push("route");
  if (input.kind === "dbTable") push("table");
  if (input.kind === "stateNode") push("state-machine");
  if (input.kind === "queueOrTopic") {
    push(isLocal && !hasCloudBroker ? "local-bus" : "queue");
  }
  if (input.kind === "crateOrPackage") push("crate");
  if (input.kind === "container") push("container");

  if (input.icon === "kv") push("kv");
  if (input.icon === "queue") {
    push(isLocal && !hasCloudBroker ? "local-bus" : "queue");
  }
  if (input.icon === "cron") push("cron");
  if (input.icon === "mail") push("email");
  if (input.icon === "auth") push("oauth");
  if (input.icon === "billing") push("stripe");
  if (input.icon === "git") push("git");
  if (input.icon === "worker" && (!isLocal || hasCloudEdge)) push("cloudflare-workers");
  if (input.icon === "database") push("sql");
  if (input.icon === "docs") push("markdown");
  if (input.icon === "cli") push("cli");

  // 2. Explicit text matches across label, subtitle, bindings, delta, paths
  for (const entry of TECH_GLOSSARY) {
    if (found.length >= limit) break;
    if (seen.has(entry.id)) continue;
    // Never tag purely local components with cloud queue or edge worker badges
    // unless they explicitly name a cloud broker/edge technology.
    if (entry.id === "queue" && isLocal && !hasCloudBroker) {
      if (/\b(?:queue|bus|channel)\b/i.test(haystack)) {
        push("local-bus");
      }
      continue;
    }
    if (entry.id === "cloudflare-workers" && isLocal && !hasCloudEdge) {
      continue;
    }
    // Avoid noisy generic matches when nothing specific hints at them
    if (entry.id === "env" && !(input.bindings ?? []).some((b) => /\benv\b|\bsecret\b/i.test(b))) {
      continue;
    }
    if (entry.id === "wip" && !(input.delta && /\bwip\b/i.test(input.delta))) {
      continue;
    }
    if (entry.id === "subgraph" && input.role !== "zone") {
      continue;
    }
    if (entry.id === "imports" && !input.delta?.includes("import")) {
      continue;
    }
    if (entry.patterns.some((re) => re.test(haystack))) {
      seen.add(entry.id);
      found.push(entry);
    }
  }

  return found;
}
