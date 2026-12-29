import Foundation

public enum TechCategory: String, CaseIterable, Codable, Hashable {
    case concept
    case language
    case runtime
    case framework
    case data
    case cloud
    case protocolAPI = "protocol"
    case auth
    case tooling

    public var displayName: String {
        switch self {
        case .concept: return "Concept"
        case .language: return "Language"
        case .runtime: return "Runtime"
        case .framework: return "Framework"
        case .data: return "Data & Storage"
        case .cloud: return "Cloud & Edge"
        case .protocolAPI: return "Protocol / API"
        case .auth: return "Auth & Security"
        case .tooling: return "Tooling"
        }
    }

    public var colorHex: String {
        switch self {
        case .concept: return "#A78BFA"
        case .language: return "#38BDF8"
        case .runtime: return "#22D3EE"
        case .framework: return "#818CF8"
        case .data: return "#34D399"
        case .cloud: return "#FB923C"
        case .protocolAPI: return "#F472B6"
        case .auth: return "#FBBF24"
        case .tooling: return "#94A3B8"
        }
    }
}

public struct TechGlossaryEntry: Identifiable, Equatable, Hashable {
    public let id: String
    public let label: String
    public let category: String
    public let colorHex: String
    public let summary: String
    public let whyUsed: String
    public let goodToKnow: String?
    fileprivate let patterns: [String]

    public init(
        id: String,
        label: String,
        category: TechCategory,
        summary: String,
        whyUsed: String,
        goodToKnow: String? = nil,
        patterns: [String] = []
    ) {
        self.id = id
        self.label = label
        self.category = category.displayName
        self.colorHex = category.colorHex
        self.summary = summary
        self.whyUsed = whyUsed
        self.goodToKnow = goodToKnow
        self.patterns = patterns
    }

    public init(
        id: String,
        label: String,
        category: String,
        colorHex: String,
        summary: String,
        whyUsed: String,
        goodToKnow: String? = nil,
        patterns: [String] = []
    ) {
        self.id = id
        self.label = label
        self.category = category
        self.colorHex = colorHex
        self.summary = summary
        self.whyUsed = whyUsed
        self.goodToKnow = goodToKnow
        self.patterns = patterns
    }
}

public enum TechGlossary {
    public static let entries: [TechGlossaryEntry] = [
        // MARK: Architecture & Diff Concepts
        TechGlossaryEntry(
            id: "sym",
            label: "sym",
            category: .concept,
            summary: "Short for symbols — named code definitions like functions, structs, classes, traits, routes, or tables.",
            whyUsed: "Tracks structural API size and shows whether a change added (+N sym) or removed (-N sym) code definitions.",
            goodToKnow: "Renaming a symbol counts as both -1 removed and +1 added.",
            patterns: [#"\bsym\b"#, #"\bsymbols?\b"#]
        ),
        TechGlossaryEntry(
            id: "imports",
            label: "~imports",
            category: .concept,
            summary: "Indicates that this file's dependency imports changed compared to the base Git commit.",
            whyUsed: "Highlights new or removed coupling between modules, packages, or external services.",
            patterns: [#"\~imports\b"#, #"\bimports?\b"#]
        ),
        TechGlossaryEntry(
            id: "crate",
            label: "Crate",
            category: .concept,
            summary: "A Rust compilation unit — either a reusable library package or an executable binary.",
            whyUsed: "Splits large Rust codebases into focused, independently testable modules with explicit dependencies.",
            patterns: [#"\bcrate\b"#, #"crateOrPackage"#, #"cargo\.toml"#]
        ),
        TechGlossaryEntry(
            id: "container",
            label: "Container",
            category: .concept,
            summary: "In C4 architecture, a separately runnable application, API service, worker, or database.",
            whyUsed: "Shows high-level system boundaries before zooming down into individual code files.",
            patterns: [#"\bc4Container\b"#, #"\bcontainer\b"#]
        ),
        TechGlossaryEntry(
            id: "wip",
            label: "WIP",
            category: .concept,
            summary: "Work in Progress — uncommitted edits currently sitting in your local Git working tree.",
            whyUsed: "Lets you preview architectural and logic impacts before committing code or updating canonical docs.",
            patterns: [#"\bwip\b"#]
        ),
        TechGlossaryEntry(
            id: "state-machine",
            label: "State Machine",
            category: .concept,
            summary: "A finite set of states and explicit transitions governing valid lifecycle changes.",
            whyUsed: "Prevents impossible states (like 'paid' before 'created') in orders, jobs, or UI flows.",
            patterns: [#"\bstateNode\b"#, #"state[\s_-]?machine"#]
        ),
        TechGlossaryEntry(
            id: "zone",
            label: "Zone",
            category: .concept,
            summary: "A logical boundary grouping services by where they run (Edge, Cloud, Local, CI, or External).",
            whyUsed: "Makes trust boundaries, latency hops, and deployment ownership obvious at a glance.",
            patterns: [#"\bzone\b"#, #"\bsubgraph\b"#]
        ),
        TechGlossaryEntry(
            id: "local-bus",
            label: "LOCAL BUS",
            category: .concept,
            summary: "In-process or local IPC channel passing events/messages between components on the same machine — no cloud broker involved.",
            whyUsed: "Decouples local UI, watcher, CLI, and background tasks without running external queue infrastructure.",
            patterns: [#"\b(?:event|message)[\s_-]?bus\b"#, #"\blocal[\s_-]?(?:bus|queue|channel)\b"#]
        ),

        // MARK: Languages
        TechGlossaryEntry(
            id: "rust",
            label: "Rust",
            category: .language,
            summary: "Compiled systems language focused on memory safety without a garbage collector.",
            whyUsed: "Ideal for fast parsers, CLIs, native desktop cores, and predictable low-memory services.",
            goodToKnow: "Longer initial compile times, traded for strong compile-time safety guarantees.",
            patterns: [#"\brust\b"#, #"\.rs\b"#, #"\bcargo\b"#]
        ),
        TechGlossaryEntry(
            id: "typescript",
            label: "TypeScript",
            category: .language,
            summary: "JavaScript with static type checking that compiles away to plain JS.",
            whyUsed: "Catches contract mismatches and refactoring errors before code runs in production.",
            patterns: [#"\btypescript\b"#, #"\.tsx?\b"#]
        ),
        TechGlossaryEntry(
            id: "javascript",
            label: "JavaScript",
            category: .language,
            summary: "Dynamic scripting language native to web browsers and server runtimes like Node.js.",
            whyUsed: "Powers interactive UIs, serverless edge handlers, and rapid prototyping.",
            patterns: [#"\bjavascript\b"#, #"\.jsx?\b"#, #"\.mjs\b"#]
        ),
        TechGlossaryEntry(
            id: "python",
            label: "Python",
            category: .language,
            summary: "Readable, high-level language dominant in APIs, scripting, data engineering, and AI/ML.",
            whyUsed: "Huge ecosystem for fast iteration, automation, and scientific/LLM workloads.",
            patterns: [#"\bpython\b"#, #"\.py\b"#, #"pyproject\.toml"#, #"requirements\.txt"#]
        ),
        TechGlossaryEntry(
            id: "go",
            label: "Go",
            category: .language,
            summary: "Compiled, statically typed language built for simple concurrency and fast cloud services.",
            whyUsed: "Common for backend APIs, CLIs, containers, and high-throughput networking tools.",
            patterns: [#"\bgolang\b"#, #"\bgo\.mod\b"#, #"\.go\b"#]
        ),
        TechGlossaryEntry(
            id: "swift",
            label: "Swift",
            category: .language,
            summary: "Apple's modern compiled language for native macOS, iOS, iPadOS, and watchOS apps.",
            whyUsed: "Delivers native OS integration, smooth SwiftUI interfaces, and low memory overhead.",
            patterns: [#"\bswift\b"#, #"\.swift\b"#, #"package\.swift"#]
        ),
        TechGlossaryEntry(
            id: "sql",
            label: "SQL",
            category: .language,
            summary: "Declarative query language for reading, filtering, joining, and modifying relational data.",
            whyUsed: "Standard interface for Postgres, SQLite, MySQL, D1, and analytics warehouses.",
            patterns: [#"\bsql\b"#, #"\.sql\b"#]
        ),

        // MARK: Frameworks & Runtimes
        TechGlossaryEntry(
            id: "swiftui",
            label: "SwiftUI",
            category: .framework,
            summary: "Apple's declarative native UI framework for macOS and iOS apps (paired with AppKit when needed).",
            whyUsed: "Native look, smooth performance, low RAM usage, and deep macOS system integration.",
            patterns: [#"\bswiftui\b"#, #"\bappkit\b"#]
        ),
        TechGlossaryEntry(
            id: "tauri",
            label: "Tauri",
            category: .framework,
            summary: "Desktop app framework pairing a lightweight OS webview frontend with a Rust backend.",
            whyUsed: "Much smaller installers and lower RAM usage than bundling a full Chromium browser.",
            patterns: [#"\btauri\b"#, #"src-tauri"#]
        ),
        TechGlossaryEntry(
            id: "electron",
            label: "Electron",
            category: .framework,
            summary: "Cross-platform desktop framework bundling Chromium and Node.js together.",
            whyUsed: "Consistent browser rendering and full Node ecosystem access on every OS.",
            goodToKnow: "Larger binary size and baseline memory footprint than native/webview apps.",
            patterns: [#"\belectron\b"#]
        ),
        TechGlossaryEntry(
            id: "react",
            label: "React",
            category: .framework,
            summary: "Component-based UI library that renders views declaratively from application state.",
            whyUsed: "Scales well for complex dashboards, interactive apps, and shared component ecosystems.",
            patterns: [#"\breact\b"#, #"\.tsx\b"#, #"\.jsx\b"#]
        ),
        TechGlossaryEntry(
            id: "nextjs",
            label: "Next.js",
            category: .framework,
            summary: "Full-stack React framework supporting server rendering, static sites, and API routes.",
            whyUsed: "Combines SEO-friendly rendering, routing, and backend endpoints in one project.",
            patterns: [#"\bnext\.?js\b"#, #"next\.config"#]
        ),
        TechGlossaryEntry(
            id: "astro",
            label: "Astro Starlight",
            category: .framework,
            summary: "Content-first documentation framework built on Astro that ships minimal JavaScript by default.",
            whyUsed: "Popular for blazing-fast documentation sites, guides, and MDX architecture portals.",
            patterns: [#"\bastro\b"#, #"starlight"#, #"\.mdx\b"#]
        ),
        TechGlossaryEntry(
            id: "vite",
            label: "Vite",
            category: .tooling,
            summary: "Fast frontend dev server and bundler built on native ES modules and Rollup.",
            whyUsed: "Near-instant hot module reload during development and lean production bundles.",
            patterns: [#"\bvite\b"#, #"vite\.config"#]
        ),
        TechGlossaryEntry(
            id: "vue",
            label: "Vue",
            category: .framework,
            summary: "Progressive frontend framework for building reactive web interfaces.",
            whyUsed: "Gentle learning curve with single-file components and clean reactivity.",
            patterns: [#"\bvue\b"#, #"\.vue\b"#, #"\bnuxt\b"#]
        ),
        TechGlossaryEntry(
            id: "svelte",
            label: "Svelte",
            category: .framework,
            summary: "Compiler-based UI framework that turns components into tight vanilla DOM updates.",
            whyUsed: "Small bundles and minimal runtime overhead with concise syntax.",
            patterns: [#"\bsvelte\b"#, #"\.svelte\b"#]
        ),
        TechGlossaryEntry(
            id: "nodejs",
            label: "Node.js",
            category: .runtime,
            summary: "Server-side JavaScript runtime built on Chrome's V8 engine and non-blocking I/O.",
            whyUsed: "Runs APIs, build tools, CLIs, and full-stack JS apps with the npm ecosystem.",
            patterns: [#"\bnode\.?js\b"#, #"\bexpress\b"#, #"\bfastify\b"#]
        ),
        TechGlossaryEntry(
            id: "hono",
            label: "Hono",
            category: .framework,
            summary: "Ultrafast, tiny web router built for Web Standards (Workers, Bun, Deno, and Node).",
            whyUsed: "Runs the same typed route code across edge workers and traditional servers.",
            patterns: [#"\bhono\b"#]
        ),
        TechGlossaryEntry(
            id: "axum",
            label: "Axum",
            category: .framework,
            summary: "Ergonomic async HTTP web framework for Rust built on Tokio and Tower.",
            whyUsed: "Combines strong compile-time type safety with high-throughput async routing.",
            patterns: [#"\baxum\b"#]
        ),
        TechGlossaryEntry(
            id: "fastapi",
            label: "FastAPI",
            category: .framework,
            summary: "Modern async Python API framework with automatic validation and OpenAPI docs.",
            whyUsed: "Fast to build typed backend APIs and AI inference microservices.",
            patterns: [#"\bfastapi\b"#]
        ),
        TechGlossaryEntry(
            id: "wasm",
            label: "WebAssembly",
            category: .runtime,
            summary: "Compact binary instruction format that runs near-native code inside browsers and sandboxes.",
            whyUsed: "Brings Rust/C++/Go performance to web UIs, plugins, and edge runtimes.",
            patterns: [#"\bwasm\b"#, #"webassembly"#]
        ),

        // MARK: Data & Storage
        TechGlossaryEntry(
            id: "postgres",
            label: "PostgreSQL",
            category: .data,
            summary: "Battle-tested open-source relational database with rich indexing, JSON, and transactions.",
            whyUsed: "Default production choice for reliable structured data and complex queries.",
            patterns: [#"\bpostgres(?:ql)?\b"#, #"\bpgvector\b"#]
        ),
        TechGlossaryEntry(
            id: "mysql",
            label: "MySQL",
            category: .data,
            summary: "Widely used relational database known for predictable reads and broad hosting support.",
            whyUsed: "Common backbone for web apps, CMS platforms, and transactional systems.",
            patterns: [#"\bmysql\b"#, #"\bmariadb\b"#]
        ),
        TechGlossaryEntry(
            id: "sqlite",
            label: "SQLite",
            category: .data,
            summary: "Embedded single-file SQL database with zero separate server process.",
            whyUsed: "Fast, reliable local storage for desktop apps, mobile apps, CLIs, and edge DBs.",
            patterns: [#"\bsqlite\b"#, #"\.sqlite3?\b"#]
        ),
        TechGlossaryEntry(
            id: "mongodb",
            label: "MongoDB",
            category: .data,
            summary: "Document database storing flexible JSON-like records instead of rigid tables.",
            whyUsed: "Fits nested, fast-evolving schemas and content catalogs.",
            patterns: [#"\bmongodb\b"#, #"\bmongo\b"#]
        ),
        TechGlossaryEntry(
            id: "redis",
            label: "Redis",
            category: .data,
            summary: "In-memory key-value data store used for caching, rate limiting, sessions, and pub/sub.",
            whyUsed: "Sub-millisecond reads take pressure off slower primary databases.",
            patterns: [#"\bredis\b"#, #"\bupstash\b"#]
        ),
        TechGlossaryEntry(
            id: "prisma",
            label: "Prisma",
            category: .data,
            summary: "Type-safe ORM for TypeScript/Node generated from a declarative schema file.",
            whyUsed: "Keeps database migrations and TypeScript query types automatically in sync.",
            patterns: [#"\bprisma\b"#, #"\.prisma\b"#]
        ),
        TechGlossaryEntry(
            id: "drizzle",
            label: "Drizzle",
            category: .data,
            summary: "Lightweight SQL-first TypeScript ORM with zero code generation step.",
            whyUsed: "Fast cold starts on edge workers while keeping strict query typing.",
            patterns: [#"\bdrizzle\b"#]
        ),
        TechGlossaryEntry(
            id: "d1",
            label: "D1",
            category: .data,
            summary: "Cloudflare's serverless SQLite database accessible directly from Workers.",
            whyUsed: "Zero-ops relational SQL with low latency for edge applications.",
            patterns: [#"\bd1\b"#]
        ),
        TechGlossaryEntry(
            id: "kv",
            label: "KV",
            category: .data,
            summary: "Key-Value store optimized for ultra-fast global reads of small configuration or cache records.",
            whyUsed: "Great for feature flags, session lookups, routing maps, and cached API responses.",
            goodToKnow: "Usually eventually consistent — avoid using KV for strict counters or transactions.",
            patterns: [#"\bkv\b"#, #"key[\s_-]?value"#]
        ),
        TechGlossaryEntry(
            id: "r2",
            label: "R2 / Object Storage",
            category: .data,
            summary: "Cloud object storage for files, images, backups, and attachments (S3-compatible API).",
            whyUsed: "Stores large blobs cheaply outside your relational database.",
            patterns: [#"\br2\b"#, #"\bbucket\b"#, #"object[\s_-]?storage"#]
        ),
        TechGlossaryEntry(
            id: "table",
            label: "DB Table",
            category: .data,
            summary: "A structured relational database table holding rows and typed columns.",
            whyUsed: "Models persistent entities and relationships that outlive individual requests or restarts.",
            goodToKnow: "Renaming or dropping columns can break live clients — prefer additive migrations.",
            patterns: [#"~\d*\s*table\b"#, #"\bdbTable\b"#, #"\btable\b"#]
        ),
        TechGlossaryEntry(
            id: "local-cache",
            label: "Local Cache",
            category: .data,
            summary: "On-disk cache file stored locally so repeated scans and lookups finish instantly.",
            whyUsed: "Avoids re-parsing unchanged files while keeping everything local to the machine.",
            patterns: [#"symbol-cache"#, #"\blocal[\s_-]?json\b"#]
        ),

        // MARK: Cloud, Edge & Messaging
        TechGlossaryEntry(
            id: "cloudflare-workers",
            label: "Cloudflare Workers",
            category: .cloud,
            summary: "Serverless JavaScript/Wasm functions running on Cloudflare's global edge network.",
            whyUsed: "Very low cold-start latency close to users, with built-in KV, D1, R2, and Queues.",
            goodToKnow: "Strict CPU-time and memory limits per request compared to long-lived servers.",
            patterns: [#"\bcloudflare\b"#, #"\bworkers?\b"#, #"wrangler"#]
        ),
        TechGlossaryEntry(
            id: "queue",
            label: "Queue",
            category: .cloud,
            summary: "Remote message queue or broker separating producers from background workers across cloud services.",
            whyUsed: "Smooths traffic spikes, enables durable retries, and keeps user-facing requests fast.",
            patterns: [#"\b(?:queues?|queueOrTopic|pubsub|pub/sub|rabbitmq|kafka|sqs|nats|bullmq|broker)\b"#]
        ),
        TechGlossaryEntry(
            id: "supabase",
            label: "Supabase",
            category: .cloud,
            summary: "Managed backend platform wrapping PostgreSQL, Auth, Realtime, Storage, and Edge Functions.",
            whyUsed: "Ships full backend infrastructure quickly without managing servers directly.",
            patterns: [#"\bsupabase\b"#]
        ),
        TechGlossaryEntry(
            id: "firebase",
            label: "Firebase",
            category: .cloud,
            summary: "Google's managed app backend offering Firestore, Auth, Functions, and push messaging.",
            whyUsed: "Popular for mobile and web apps needing real-time sync and quick auth.",
            patterns: [#"\bfirebase\b"#, #"\bfirestore\b"#]
        ),
        TechGlossaryEntry(
            id: "s3",
            label: "AWS S3",
            category: .cloud,
            summary: "Amazon's durable object storage service for files, static assets, backups, and data lakes.",
            whyUsed: "Industry-standard API for storing large unstructured binary files.",
            patterns: [#"\bs3\b"#]
        ),
        TechGlossaryEntry(
            id: "lambda",
            label: "Serverless Function",
            category: .cloud,
            summary: "Event-driven cloud function that scales automatically and bills only when running.",
            whyUsed: "Handles bursty webhooks, scheduled tasks, and APIs without managing VMs.",
            patterns: [#"\blambda\b"#, #"cloud[\s_-]?functions?"#]
        ),
        TechGlossaryEntry(
            id: "kubernetes",
            label: "Kubernetes",
            category: .cloud,
            summary: "Container orchestrator automating deployment, scaling, health checks, and networking.",
            whyUsed: "Runs large multi-service production workloads with automated recovery.",
            patterns: [#"\bkubernetes\b"#, #"\bk8s\b"#, #"\bhelm\b"#]
        ),
        TechGlossaryEntry(
            id: "stripe",
            label: "Stripe",
            category: .cloud,
            summary: "Payment and subscription billing platform with APIs, Checkout, and webhooks.",
            whyUsed: "Offloads PCI compliance, invoicing, refunds, and recurring billing logic.",
            patterns: [#"\bstripe\b"#, #"\bbilling\b"#, #"\binvoice\b"#]
        ),
        TechGlossaryEntry(
            id: "ai-llm",
            label: "LLM / AI",
            category: .cloud,
            summary: "Large Language Model service used for summarization, extraction, chat, or code generation.",
            whyUsed: "Handles unstructured language tasks that rigid rule-based code cannot easily express.",
            goodToKnow: "Outputs are non-deterministic — validate structured results and guard rate/cost limits.",
            patterns: [#"\bllm\b"#, #"\bopenai\b"#, #"\banthropic\b"#, #"\bclaude\b"#, #"\bgemini\b"#, #"\bcodex\b"#]
        ),

        // MARK: Protocols & APIs
        TechGlossaryEntry(
            id: "ipc",
            label: "IPC",
            category: .protocolAPI,
            summary: "Inter-Process Communication — structured messages passed between separate processes (e.g., UI ↔ native backend).",
            whyUsed: "Connects sandboxed webviews or frontends safely to OS-level file, Git, and process capabilities.",
            goodToKnow: "Keep IPC payloads small and strictly typed; they form your app's internal API contract.",
            patterns: [#"\bipc\b"#, #"ipcCommand"#]
        ),
        TechGlossaryEntry(
            id: "route",
            label: "Route / API",
            category: .protocolAPI,
            summary: "An exposed HTTP/REST endpoint path that accepts requests and returns responses.",
            whyUsed: "Defines the public boundary between clients, frontends, and backend services.",
            patterns: [#"\broute\b"#, #"routeOrEndpoint"#, #"\bendpoint\b"#]
        ),
        TechGlossaryEntry(
            id: "rest",
            label: "REST",
            category: .protocolAPI,
            summary: "Standard request/response web protocol using URLs, HTTP methods (GET/POST/PUT/DELETE), and JSON payloads.",
            whyUsed: "Universal, cacheable, debuggable contract supported by every language and platform.",
            patterns: [#"\brest\b"#, #"\bhttp\b"#, #"\bfetch\b"#, #"\bgateway\b"#]
        ),
        TechGlossaryEntry(
            id: "graphql",
            label: "GraphQL",
            category: .protocolAPI,
            summary: "Typed API query language letting clients ask for the exact fields they need.",
            whyUsed: "Reduces over-fetching and joins multiple backend resources behind one schema.",
            patterns: [#"\bgraphql\b"#]
        ),
        TechGlossaryEntry(
            id: "grpc",
            label: "gRPC",
            category: .protocolAPI,
            summary: "High-performance binary RPC framework built on HTTP/2 and Protocol Buffers.",
            whyUsed: "Fast, strongly typed service-to-service communication inside microservices.",
            patterns: [#"\bgrpc\b"#, #"\bprotobuf\b"#]
        ),
        TechGlossaryEntry(
            id: "websocket",
            label: "WebSocket",
            category: .protocolAPI,
            summary: "Persistent two-way connection between client and server for real-time updates.",
            whyUsed: "Powers live chat, streaming status, collaborative editing, and dashboards.",
            patterns: [#"\bwebsocket\b"#, #"\bwss?\b"#]
        ),
        TechGlossaryEntry(
            id: "webhook",
            label: "Webhook",
            category: .protocolAPI,
            summary: "HTTP callback pushed by an external service whenever an event happens.",
            whyUsed: "Replaces constant polling for payments, Git pushes, emails, and deploys.",
            goodToKnow: "Always verify the webhook signature and handle duplicate deliveries idempotently.",
            patterns: [#"\bwebhook\b"#]
        ),
        TechGlossaryEntry(
            id: "email",
            label: "Email / SMTP",
            category: .protocolAPI,
            summary: "Inbound/outbound mail delivery pipeline for notifications, receipts, or parsing messages.",
            whyUsed: "Connects app workflows to user inboxes with retries and verification.",
            patterns: [#"\bemail\b"#, #"\bsmtp\b"#, #"\bresend\b"#, #"\bsendgrid\b"#, #"\bmail\b"#]
        ),
        TechGlossaryEntry(
            id: "mcp",
            label: "MCP",
            category: .protocolAPI,
            summary: "Model Context Protocol — standard interface letting AI tools inspect resources and invoke actions.",
            whyUsed: "Connects coding agents to live repo structure, docs, and tools cleanly.",
            patterns: [#"\bmcp\b"#]
        ),
        TechGlossaryEntry(
            id: "stdio",
            label: "stdio",
            category: .protocolAPI,
            summary: "Standard Input / Output streams used by local CLI tools and MCP servers to exchange messages.",
            whyUsed: "Requires zero network ports, firewall setup, or hosted servers — ideal for local tools and agents.",
            patterns: [#"\bstdio\b"#]
        ),

        // MARK: Auth & Security
        TechGlossaryEntry(
            id: "oauth",
            label: "OAuth / OIDC",
            category: .auth,
            summary: "Standard delegated login protocol letting users sign in securely via an identity provider.",
            whyUsed: "Avoids storing raw user passwords and supports scoped, revocable tokens.",
            patterns: [#"\boauth\b"#, #"\boidc\b"#, #"\bsso\b"#, #"\bauth\b"#]
        ),
        TechGlossaryEntry(
            id: "jwt",
            label: "JWT",
            category: .auth,
            summary: "JSON Web Token — a signed, compact token carrying claims like user ID and expiration.",
            whyUsed: "Lets services verify requests without hitting a session database on every call.",
            goodToKnow: "Never store sensitive secrets inside the payload — JWTs are signed, not encrypted.",
            patterns: [#"\bjwt\b"#]
        ),
        TechGlossaryEntry(
            id: "env",
            label: "Env / Config",
            category: .auth,
            summary: "Environment variable or secret binding injected at runtime rather than hard-coded.",
            whyUsed: "Separates code from per-environment settings like API URLs, keys, and feature flags.",
            patterns: [#"\benv\b"#, #"\bsecret\b"#]
        ),

        // MARK: Tooling
        TechGlossaryEntry(
            id: "docker",
            label: "Docker",
            category: .tooling,
            summary: "Packages an app and its runtime dependencies into a portable, reproducible container image.",
            whyUsed: "Eliminates 'works on my machine' drift across dev, CI, and production.",
            patterns: [#"\bdocker\b"#, #"dockerfile"#, #"compose\.ya?ml"#]
        ),
        TechGlossaryEntry(
            id: "cron",
            label: "Cron",
            category: .tooling,
            summary: "Time-based trigger that runs a job automatically on a recurring schedule (locally or in the cloud).",
            whyUsed: "Handles cleanups, digests, syncs, billing renewals, and health checks.",
            patterns: [#"\bcron\b"#, #"\bschedul(?:e|er|ed)\b"#]
        ),
        TechGlossaryEntry(
            id: "git",
            label: "Git",
            category: .tooling,
            summary: "Distributed version control tracking commits, branches, diffs, and history locally.",
            whyUsed: "Single source of truth for code changes, rollback safety, and anchored doc drift checks.",
            patterns: [#"\bgit\b"#, #"\.git\b"#]
        ),
        TechGlossaryEntry(
            id: "worktree",
            label: "Git Worktree",
            category: .tooling,
            summary: "An extra working folder linked to the same Git repo on a separate branch.",
            whyUsed: "Lets developers or AI agents work on parallel branches without stashing or re-cloning.",
            patterns: [#"\bworktree\b"#]
        ),
        TechGlossaryEntry(
            id: "github-actions",
            label: "GitHub Actions",
            category: .tooling,
            summary: "Automated CI/CD workflows triggered by Git pushes, pull requests, or schedules.",
            whyUsed: "Runs tests, builds, security checks, and doc syncs automatically on every change.",
            patterns: [#"github[\s_-]?actions"#, #"\.github/workflows"#, #"\bci/cd\b"#]
        ),
        TechGlossaryEntry(
            id: "mermaid",
            label: "Mermaid",
            category: .tooling,
            summary: "Plain-text diagram syntax rendered natively in GitHub, Astro, Notion, and Markdown docs.",
            whyUsed: "Keeps architecture diagrams version-controlled and reviewable right inside Git diffs.",
            patterns: [#"\bmermaid\b"#]
        ),
        TechGlossaryEntry(
            id: "markdown",
            label: "Markdown / MDX",
            category: .tooling,
            summary: "Lightweight text format for docs; MDX lets you embed interactive UI components inside Markdown.",
            whyUsed: "Easy to write, diff, and host in Git-native documentation sites.",
            patterns: [#"\bmarkdown\b"#, #"\bmdx\b"#, #"\.md\b"#]
        ),
        TechGlossaryEntry(
            id: "cli",
            label: "CLI / Executable",
            category: .tooling,
            summary: "A local command-line program or binary run directly on your machine (no web server required).",
            whyUsed: "Fast scripting, automation, CI checks, and local MCP server hosting.",
            patterns: [#"\bcli\b"#, #"\bexecutable\b"#]
        ),
        TechGlossaryEntry(
            id: "toml",
            label: "TOML",
            category: .tooling,
            summary: "Human-readable configuration file format commonly used in Rust, Python, and repository contracts.",
            whyUsed: "Simpler and less error-prone than JSON or YAML for small declarative config files.",
            patterns: [#"\.toml\b"#, #"\btoml\b"#]
        ),
    ]

    private static let byId: [String: TechGlossaryEntry] = Dictionary(
        uniqueKeysWithValues: entries.map { ($0.id, $0) }
    )

    private static let compiledPatterns: [(id: String, regexes: [NSRegularExpression])] = entries.map { entry in
        let compiled = entry.patterns.compactMap { pattern in
            try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive])
        }
        return (entry.id, compiled)
    }

    private static let cloudBrokerRegex = try? NSRegularExpression(
        pattern: #"\b(?:kafka|rabbitmq|sqs|pubsub|pub/sub|nats|bullmq|cloudflare\s+queue)\b"#,
        options: [.caseInsensitive]
    )

    private static let cloudEdgeRegex = try? NSRegularExpression(
        pattern: #"\b(?:cloudflare|wrangler|deno\s+deploy|edge\s+worker|lambda|vercel|netlify)\b"#,
        options: [.caseInsensitive]
    )

    private static let queueOrBusRegex = try? NSRegularExpression(
        pattern: #"\b(?:queue|bus|channel)\b"#,
        options: [.caseInsensitive]
    )

    private static let envBindingRegex = try? NSRegularExpression(
        pattern: #"\b(?:env|secret)\b"#,
        options: [.caseInsensitive]
    )

    private static func matches(_ regex: NSRegularExpression?, in text: String) -> Bool {
        guard let regex, !text.isEmpty else { return false }
        let range = NSRange(text.startIndex..<text.endIndex, in: text)
        return regex.firstMatch(in: text, options: [], range: range) != nil
    }

    public static func lookup(_ idOrTerm: String) -> TechGlossaryEntry? {
        if let direct = byId[idOrTerm.lowercased()] {
            return direct
        }
        let trimmed = idOrTerm.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        for (id, regexes) in compiledPatterns {
            if regexes.contains(where: { matches($0, in: trimmed) }) {
                return byId[id]
            }
        }
        return nil
    }

    public static func lookupBinding(kind: String, name: String? = nil) -> TechGlossaryEntry? {
        let explicit: [String: String] = [
            "kv": "kv",
            "d1": "d1",
            "r2": "r2",
            "s3": "s3",
            "queue": "queue",
            "cron": "cron",
            "http": "rest",
            "fetch": "rest",
            "env": "env",
            "secret": "env",
            "db": "sql",
            "sql": "sql",
            "postgres": "postgres",
            "redis": "redis",
            "email": "email",
            "mail": "email",
            "auth": "oauth",
            "ai": "ai-llm",
            "mcp": "mcp",
            "ipc": "ipc",
            "webhook": "webhook",
        ]
        if let id = explicit[kind.trimmingCharacters(in: .whitespaces).lowercased()], let entry = byId[id] {
            return entry
        }
        return lookup("\(kind) \(name ?? "")")
    }

    /// Deterministically detects relevant technologies and architecture concepts
    /// from freeform text (labels, paths, bindings, subtitles) with local-zone guard.
    public static func detectTechnologies(
        text: String,
        zone: ExecutionZone? = nil,
        limit: Int = 5
    ) -> [TechGlossaryEntry] {
        guard limit > 0, !text.isEmpty else { return [] }
        let isLocal = (zone == .local)
        let hasCloudBroker = matches(cloudBrokerRegex, in: text)
        let hasCloudEdge = matches(cloudEdgeRegex, in: text)

        var found: [TechGlossaryEntry] = []
        var seen: Set<String> = []

        func push(_ id: String) {
            guard !seen.contains(id), found.count < limit, let entry = byId[id] else { return }
            seen.insert(id)
            found.append(entry)
        }

        // High-signal structural tokens embedded in kind/label text
        if text.contains("ipcCommand") { push("ipc") }
        if text.contains("routeOrEndpoint") { push("route") }
        if text.contains("dbTable") { push("table") }
        if text.contains("stateNode") { push("state-machine") }
        if text.contains("queueOrTopic") {
            push(isLocal && !hasCloudBroker ? "local-bus" : "queue")
        }
        if text.contains("crateOrPackage") { push("crate") }
        if text.contains("c4Container") { push("container") }

        for (id, regexes) in compiledPatterns {
            guard found.count < limit else { break }
            if seen.contains(id) { continue }

            // Local-zone guard: never tag purely local components with cloud Queue
            // or Cloudflare Workers unless they explicitly name a cloud broker/edge host.
            if id == "queue" && isLocal && !hasCloudBroker {
                if matches(queueOrBusRegex, in: text) {
                    push("local-bus")
                }
                continue
            }
            if id == "cloudflare-workers" && isLocal && !hasCloudEdge {
                continue
            }
            // Avoid noisy generic matches when not strongly indicated
            if id == "env" && !matches(envBindingRegex, in: text) {
                continue
            }
            if id == "zone" && !text.localizedCaseInsensitiveContains("subgraph") {
                continue
            }
            if id == "wip" && !text.localizedCaseInsensitiveContains("wip") {
                continue
            }

            if regexes.contains(where: { matches($0, in: text) }) {
                push(id)
            }
        }

        return found
    }

    /// Convenience structured overload for canvas nodes and system elements.
    public static func detectTechnologies(
        label: String,
        subtitle: String? = nil,
        paths: [String] = [],
        bindings: [String] = [],
        zone: ExecutionZone? = nil,
        kind: String? = nil,
        delta: String? = nil,
        limit: Int = 5
    ) -> [TechGlossaryEntry] {
        let parts = [delta, subtitle, label, kind].compactMap { $0 }.filter { !$0.isEmpty }
            + bindings
            + Array(paths.prefix(6))
        return detectTechnologies(text: parts.joined(separator: " · "), zone: zone, limit: limit)
    }
}
