import Foundation

public struct ZoneStyleSpec {
    public let label: String
    public let colorHex: String
    public let plane: Int
}

public enum SysRole: String, CaseIterable {
    case client
    case service
    case cli
    case database
    case queue
    case cloud
    case docs
    case trigger
    case decision
    case step
    case io
    case error
    case output
}

public enum ServiceIconKind: String, CaseIterable {
    case mail, worker, cloud, database, kv, storage, queue, cron, auth, api, web, desktop, mobile, ai, billing, docs, git, cli, service
}

public struct SliceableEdge {
    public let id: String
    public let from: String
    public let to: String

    public init(id: String, from: String, to: String) {
        self.id = id
        self.from = from
        self.to = to
    }
}

public struct SystemSliceResult {
    public let nodeIds: Set<String>
    public let edgeIds: Set<String>
}

public enum SystemTopology {
    /// "web" is a word of "Next.js web app", but not of "webhook delivery".
    public static func hasWord(_ text: String, _ word: String) -> Bool {
        func words(_ s: String) -> [String] {
            s.lowercased().split { !($0.isLetter || $0.isNumber) }.map(String.init)
        }
        let needle = words(word)
        return !needle.isEmpty && " \(words(text).joined(separator: " ")) ".contains(" \(needle.joined(separator: " ")) ")
    }

    /// Splits Mermaid node labels like `"Core API<br/><small>Bun · ECS</small>"` into clean title and subtitle.
    public static func splitRichLabel(_ raw: String) -> (title: String, subtitle: String?) {
        let normalized = raw
            .replacingOccurrences(of: #"(?i)<br\s*/?>"#, with: "\n", options: .regularExpression)
            .replacingOccurrences(of: #"<[^>]+>"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: "&amp;", with: "&")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&quot;", with: "\"")

        let parts = normalized
            .components(separatedBy: "\n")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        guard let first = parts.first else {
            return (raw.trimmingCharacters(in: .whitespacesAndNewlines), nil)
        }
        let cleanedTitle = first.replacingOccurrences(of: #"^[^\p{L}\p{N}_(/]+"#, with: "", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let title = cleanedTitle.isEmpty ? first : cleanedTitle
        let subtitle = parts.count > 1 ? parts.dropFirst().joined(separator: " · ") : nil
        return (title, subtitle)
    }

    private static let messagingPattern =
        #"\b(queues?|sqs|sns|eventbridge|event\s+bridge|kinesis|step\s+functions?|service\s+bus|kafka|rabbitmq|pubsub|pub/sub|nats|bullmq|dlq|topic|stream|broker)\b"#

    public static func classifyRole(label: String, shapeHint: String? = nil) -> SysRole {
        let hint = (shapeHint ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let text = label.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        // Explicit shape hints from Mermaid / logic flow
        if let explicit = SysRole(rawValue: hint) { return explicit }
        if hint == "cylinder" || hint == "db" || hint == "[(" { return .database }
        if hint == "hexagon" || hint == "{{" { return .queue }
        if hint == "stadium" || hint == "pill" || hint == "([" { return .client }
        if hint == "diamond" || hint == "{" {
            // Older generated maps drew queues as diamonds.
            let isQueue = !text.contains("?") && text.range(of: messagingPattern, options: .regularExpression) != nil
            return isQueue ? .queue : .decision
        }
        if hint == "doc" || hint == "document" { return .docs }
        if hint == "cloud" { return .cloud }

        // Label heuristics (ordered: messaging/queues -> data/storage -> docs -> cli/iac -> client -> external)
        if text.contains("queue") || text.contains("sqs") || text.contains("sns") ||
            text.contains("eventbridge") || text.contains("event bridge") || text.contains("kinesis") ||
            text.contains("step function") || text.contains("kafka") || text.contains("pubsub") ||
            text.contains("pub/sub") || text.contains("rabbit") || text.contains("nats") ||
            text.contains("bullmq") || text.contains("service bus") || text.contains("dlq") ||
            text.contains("topic") || text.contains("stream") || text.contains("broker") ||
            text.contains("event bus") || text.contains("message bus") ||
            text.contains("mcp contract") || text.contains("contract") {
            return .queue
        }
        if text.contains("postgres") || text.contains("rds") || text.contains("aurora") ||
            text.contains("mysql") || text.contains("sqlite") || text.contains("mongo") ||
            text.contains("dynamodb") || text.contains("cosmosdb") || text.contains("cosmos db") ||
            text.contains("clickhouse") || text.contains("olap") || text.contains("snowflake") ||
            text.contains("bigquery") || text.contains("redshift") || text.contains("athena") ||
            text.contains("trino") || text.contains("opensearch") || text.contains("elastic") ||
            text.contains("pinecone") || text.contains("qdrant") || text.contains("warehouse") ||
            text.contains("database") || text.contains(" d1") || text.hasSuffix("_db") ||
            text.contains("storage") || text.contains("redis") || text.contains("elasticache") ||
            text.contains("memcached") || text.contains(" kv") || text.contains("cache") ||
            text.contains("r2") || text.contains("s3") || text.contains("gcs") ||
            text.contains("blob") || text.contains("bucket") || text.contains("prisma") ||
            text.contains("schema") {
            return .database
        }
        if text.contains("doc") || text.contains("markdown") || text.contains("mdx") ||
            text.contains("mermaid") || text.contains("wiki") || text.contains("astro") ||
            text.contains("starlight") || text.contains(" ir") {
            return .docs
        }
        if text.contains("cli") || text.contains("terminal") || text.contains("shell") ||
            text.contains("script") || text.contains("hook") || text.contains("pulumi") ||
            text.contains("terraform") || text.contains("cdk") || text.contains("github action") ||
            text.contains("ci/cd") || text.contains("pipeline") {
            return .cli
        }
        if text.contains("user") || text.contains("developer") || text.contains("client") ||
            text.contains("browser") || text.contains("portal") || text.contains("web") ||
            text.contains("frontend") || text.contains("admin ui") || text.contains("cloudfront") ||
            text.contains("cdn") || text.contains("desktop") || text.contains("macos") ||
            text.contains("windows") || text.contains("swiftui") || text.contains("tauri") ||
            text.contains("mobile") || text.contains("ios") || text.contains("android") {
            return .client
        }
        if text.contains("stripe") || text.contains("resend") || text.contains("sendgrid") ||
            text.contains("openai") || text.contains("anthropic") || text.contains("twilio") ||
            text.contains("datadog") || text.contains("sentry") || text.contains("github api") ||
            text.contains("external") || text.contains("saas") || text.contains("3rd party") ||
            text.contains("third-party") {
            return .cloud
        }
        return .service
    }

    public static func layerIndex(for role: SysRole) -> Int {
        switch role {
        case .client, .trigger: return 0
        case .service, .cli, .decision, .step: return 1
        case .database, .queue, .cloud, .docs, .io, .error, .output: return 2
        }
    }

    /// Topological left-to-right BFS DAG layout for L2 Logic Flow 2D view.
    /// Places happy-path nodes horizontally left-to-right and error branches below the happy path.
    public static func computeLogicFlowLayout2D(
        nodes: [LogicFlowNode],
        edges: [LogicFlowEdge],
        nodeWidth: Double = 216,
        nodeHeight: Double = 68,
        colGap: Double = 84,
        rowGap: Double = 36
    ) -> [String: (x: Double, y: Double)] {
        guard !nodes.isEmpty else { return [:] }
        let nodeMap = Dictionary(nodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var outgoing: [String: [LogicFlowEdge]] = [:]
        var indegree: [String: Int] = [:]
        for n in nodes { indegree[n.id] = 0 }
        for e in edges where nodeMap[e.from] != nil && nodeMap[e.to] != nil {
            outgoing[e.from, default: []].append(e)
            indegree[e.to, default: 0] += 1
        }

        // Seed BFS from trigger nodes, then zero-indegree nodes, then fallback to first node
        var roots = nodes.filter { $0.role == .trigger }.map { $0.id }
        if roots.isEmpty {
            roots = nodes.filter { (indegree[$0.id] ?? 0) == 0 }.map { $0.id }
        }
        if roots.isEmpty, let first = nodes.first {
            roots = [first.id]
        }

        var depthById: [String: Int] = [:]
        var queue: [String] = []
        for r in roots {
            if depthById[r] == nil {
                depthById[r] = 0
                queue.append(r)
            }
        }

        var visitGuard = 0
        let maxVisits = max(64, nodes.count * 8)
        while !queue.isEmpty && visitGuard < maxVisits {
            visitGuard += 1
            let cur = queue.removeFirst()
            let d = depthById[cur] ?? 0
            let nextEdges = outgoing[cur] ?? []
            for e in nextEdges {
                let target = e.to
                guard let targetNode = nodeMap[target] else { continue }
                let candidateDepth = targetNode.role == .error ? max(1, d + 1) : d + 1
                if let prev = depthById[target] {
                    if targetNode.role != .error && candidateDepth > prev && prev < nodes.count {
                        depthById[target] = candidateDepth
                        queue.append(target)
                    }
                } else {
                    depthById[target] = candidateDepth
                    queue.append(target)
                }
            }
        }

        // Any disconnected nodes get placed after their layer hint
        for n in nodes where depthById[n.id] == nil {
            depthById[n.id] = max(0, n.layer)
        }

        // Group columns: happy-path vs error nodes
        var happyByCol: [Int: [LogicFlowNode]] = [:]
        var errorByCol: [Int: [LogicFlowNode]] = [:]
        var maxCol = 0
        for n in nodes {
            let col = depthById[n.id] ?? 0
            maxCol = max(maxCol, col)
            if n.role == .error {
                errorByCol[col, default: []].append(n)
            } else {
                happyByCol[col, default: []].append(n)
            }
        }

        var positions: [String: (x: Double, y: Double)] = [:]
        let baseX = 72.0
        let happyBaseY = 96.0
        var maxHappyBottom = happyBaseY + nodeHeight

        for col in 0...maxCol {
            let x = baseX + Double(col) * (nodeWidth + colGap)
            let happyNodes = happyByCol[col] ?? []
            for (rowIdx, n) in happyNodes.enumerated() {
                let y = happyBaseY + Double(rowIdx) * (nodeHeight + rowGap)
                positions[n.id] = (x, y)
                maxHappyBottom = max(maxHappyBottom, y + nodeHeight)
            }
        }

        // Place error branches in a clean horizontal band beneath the happy path
        let errorBandY = maxHappyBottom + 72.0
        for col in 0...maxCol {
            let x = baseX + Double(col) * (nodeWidth + colGap)
            let errNodes = errorByCol[col] ?? []
            for (rowIdx, n) in errNodes.enumerated() {
                let y = errorBandY + Double(rowIdx) * (nodeHeight + rowGap)
                positions[n.id] = (x, y)
            }
        }

        return positions
    }

    public static func zoneStyle(_ zone: ExecutionZone) -> ZoneStyleSpec {
        switch zone {
        case .local: return ZoneStyleSpec(label: "Local / Clients", colorHex: "#34D399", plane: 0)
        case .edge: return ZoneStyleSpec(label: "Edge", colorHex: "#38BDF8", plane: 1)
        case .cloud: return ZoneStyleSpec(label: "Cloud", colorHex: "#818CF8", plane: 1)
        case .ci: return ZoneStyleSpec(label: "CI / Actions", colorHex: "#C084FC", plane: 1)
        case .external: return ZoneStyleSpec(label: "External SaaS", colorHex: "#FACC15", plane: 2)
        }
    }

    public static func normalizeZoneKind(_ raw: String) -> ExecutionZone? {
        let low = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if low == "edge" || low.contains("cloudflare") || low.contains("worker") { return .edge }
        if low == "cloud" || low.contains("prod") || low.contains("server") || low.contains("backend") { return .cloud }
        if low == "local" || low.contains("desktop") || low.contains("dev") || low.contains("machine") { return .local }
        if low == "ci" || low.contains("action") || low.contains("pipeline") { return .ci }
        if low == "external" || low.contains("saas") || low.contains("3rd") || low.contains("third") { return .external }
        return nil
    }

    public static func inferExecutionZone(label: String, subtitle: String = "", role: String = "") -> ExecutionZone {
        let text = "\(label) \(subtitle)".lowercased()
        if text.contains("cloudflare") || text.contains("worker") || text.contains("edge") || text.contains("cdn") || text.contains("deno deploy") {
            return .edge
        }
        if text.contains("github action") || text.contains("ci") || text.contains("workflow") || text.contains("pipeline") {
            return .ci
        }
        if text.contains("stripe") || text.contains("resend") || text.contains("openai") || text.contains("github api") || text.contains("external") || text.contains("3rd") || text.contains("saas") || role == "cloud" {
            return .external
        }
        if text.contains("tauri") || text.contains("desktop") || text.contains("swiftui") || text.contains("macos") || text.contains("localhost") || text.contains("local") || text.contains("cli") || text.contains("mcp") || text.contains("git") || text.contains("worktree") || text.contains("docs") || text.contains("user") || text.contains("developer") || text.contains("browser") || role == "client" || role == "docs" {
            return .local
        }
        return .cloud
    }

    /// Parses `%% @dcosmos-zone id="z1" kind="edge" label="Cloudflare Edge"` directives.
    public static func parseZoneDirectives(in mermaidBlock: String) -> [String: (kind: ExecutionZone, label: String)] {
        var out: [String: (kind: ExecutionZone, label: String)] = [:]
        let pattern = #"%%\s*@dcosmos-zone\s+([^\n\r]+)"#
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return out }
        let ns = mermaidBlock as NSString
        for match in regex.matches(in: mermaidBlock, range: NSRange(location: 0, length: ns.length)) {
            let body = ns.substring(with: match.range(at: 1))
            let id = extractAttr("id", from: body)
            let kindRaw = extractAttr("kind", from: body) ?? ""
            let label = extractAttr("label", from: body)
            guard let id, !id.isEmpty else { continue }
            let kind = normalizeZoneKind(kindRaw) ?? normalizeZoneKind(label ?? "") ?? .cloud
            out[id] = (kind, (label?.isEmpty == false ? label! : zoneStyle(kind).label))
        }
        return out
    }

    /// Parses `%% @dcosmos-icon id="node_id" icon="mail"` directives.
    public static func parseIconDirectives(in mermaidBlock: String) -> [String: ServiceIconKind] {
        var out: [String: ServiceIconKind] = [:]
        let pattern = #"%%\s*@dcosmos-icon\s+id="([^"]+)"\s+icon="([^"]+)""#
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return out }
        let ns = mermaidBlock as NSString
        for match in regex.matches(in: mermaidBlock, range: NSRange(location: 0, length: ns.length)) {
            let id = ns.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespaces)
            let iconRaw = ns.substring(with: match.range(at: 2)).trimmingCharacters(in: .whitespaces).lowercased()
            if let icon = ServiceIconKind(rawValue: iconRaw), !id.isEmpty {
                out[id] = icon
            }
        }
        return out
    }

    public static func inferServiceIcon(label: String, subtitle: String = "", role: String = "") -> ServiceIconKind {
        let text = "\(label) \(subtitle)".lowercased()
        if text.contains("sqs") || text.contains("sns") || text.contains("eventbridge") || text.contains("event bridge") || text.contains("kinesis") || text.contains("service bus") || text.contains("queue") || text.contains("kafka") || text.contains("pubsub") || text.contains("pub/sub") || text.contains("rabbit") || text.contains("bullmq") || text.contains("nats") || text.contains("dlq") || text.contains("broker") || role == "queue" {
            return .queue
        }
        if text.contains("kv") || text.contains("redis") || text.contains("elasticache") || text.contains("memcached") || text.contains("cache") { return .kv }
        if text.contains("r2") || text.contains("s3") || text.contains("gcs") || text.contains("bucket") || text.contains("blob") || text.contains("storage") { return .storage }
        if role == "database" || text.contains("_db") || text.contains("database") || text.contains("postgres") || text.contains("rds") || text.contains("aurora") || text.contains("mysql") || text.contains("sqlite") || text.contains("dynamodb") || text.contains("cosmosdb") || text.contains("cosmos db") || text.contains("clickhouse") || text.contains("olap") || text.contains("snowflake") || text.contains("bigquery") || text.contains("opensearch") || text.contains("warehouse") || text.contains("d1") || text.contains("prisma") {
            return .database
        }
        if text.contains("email") || text.contains("mail") || text.contains("smtp") || text.contains("inbox") || text.contains("ses") || text.contains("resend") || text.contains("sendgrid") { return .mail }
        if text.contains("auth") || text.contains("cognito") || text.contains("auth0") || text.contains("clerk") || text.contains("login") || text.contains("oauth") || text.contains("oidc") || text.contains("jwt") || text.contains("iam") || text.contains("guard") { return .auth }
        if text.contains("stripe") || text.contains("billing") || text.contains("pay") || text.contains("invoice") { return .billing }
        if text.contains("cron") || text.contains("schedul") || text.contains("timer") { return .cron }
        if text.contains("db") { return .database }
        if text.contains("lambda") || text.contains("ecs") || text.contains("fargate") || text.contains("azure function") || text.contains("cloud run") || text.contains("worker") || text.contains("cloudflare") || text.contains("edge") || text.contains("serverless") { return .worker }
        if text.contains("ai") || text.contains("llm") || text.contains("agent") || text.contains("mcp") || text.contains("gemini") || text.contains("claude") || text.contains("openai") || text.contains("anthropic") { return .ai }
        if text.contains("tauri") || text.contains("desktop") || text.contains("electron") || text.contains("macos") || text.contains("swiftui") || text.contains("windows") { return .desktop }
        if text.contains("ios") || text.contains("android") || text.contains("mobile") { return .mobile }
        if text.contains("api gateway") || text.contains("alb") || text.contains("graphql") || text.contains("api") || text.contains("http") || text.contains("rest") || text.contains("fetch") || text.contains("gateway") || text.contains("backend") { return .api }
        if text.contains("web") || text.contains("portal") || text.contains("frontend") || text.contains("admin") || text.contains("cloudfront") || text.contains("astro") || text.contains("next") || text.contains("react") || role == "client" { return .web }
        if text.contains("doc") || text.contains("markdown") || text.contains("mdx") || text.contains("wiki") || role == "docs" { return .docs }
        if text.contains("pulumi") || text.contains("terraform") || text.contains("cdk") || text.contains("github action") || text.contains("ci/cd") { return .cloud }
        if text.contains("git") || text.contains("repo") { return .git }
        if text.contains("cli") || text.contains("terminal") || text.contains("shell") { return .cli }
        if text.contains("cloud") || text.contains("aws") || text.contains("gcp") || text.contains("azure") || role == "cloud" { return .cloud }
        return .service
    }

    public static func roleColorHex(role: SysRole, icon: ServiceIconKind) -> String {
        switch role {
        case .client, .trigger: return "#FACC15"
        case .queue: return "#FB923C"
        case .database:
            if icon == .kv { return "#22D3EE" }
            if icon == .storage { return "#2DD4BF" }
            return "#34D399"
        case .service, .step:
            if icon == .api || icon == .worker { return "#38BDF8" }
            if icon == .auth { return "#F472B6" }
            if icon == .ai { return "#A78BFA" }
            if icon == .mail { return "#FB923C" }
            return "#818CF8"
        case .cloud: return "#38BDF8"
        case .cli: return "#22D3EE"
        case .docs: return "#C084FC"
        case .decision: return "#C084FC"
        case .io: return "#34D399"
        case .error: return "#FB7185"
        case .output: return "#38BDF8"
        }
    }

    public static func displayTag(role: SysRole, icon: ServiceIconKind, zone: ExecutionZone? = nil) -> String {
        switch role {
        case .queue:
            return zone == .local ? "LOCAL BUS" : "QUEUE"
        case .database:
            if icon == .kv { return "CACHE" }
            if icon == .storage { return "STORAGE" }
            return "DATA"
        case .service:
            if icon == .worker { return "COMPUTE" }
            if icon == .api { return "API" }
            if icon == .auth { return "AUTH" }
            if icon == .mail { return "MAIL" }
            if icon == .ai { return "AI" }
            if icon == .cron { return "CRON" }
            return "SERVICE"
        case .cli: return "CI / IAC"
        case .client: return "CLIENT"
        case .cloud: return "CLOUD"
        case .docs: return "DOCS"
        case .trigger: return "TRIGGER"
        case .decision: return "DECISION"
        case .step: return "LOGIC"
        case .io: return "I/O"
        case .error: return "ERROR"
        case .output: return "OUTPUT"
        }
    }

    public static func systemSymbolName(for icon: ServiceIconKind) -> String {
        switch icon {
        case .mail: return "envelope"
        case .worker, .kv: return "bolt.fill"
        case .cloud: return "cloud"
        case .database: return "cylinder.split.1x2"
        case .storage: return "externaldrive"
        case .queue: return "arrow.right.arrow.left"
        case .cron: return "clock"
        case .auth: return "shield.lefthalf.filled"
        case .api: return "network"
        case .web: return "globe"
        case .desktop: return "desktopcomputer"
        case .mobile: return "iphone"
        case .ai: return "sparkles"
        case .billing: return "creditcard"
        case .docs: return "doc.text"
        case .git: return "arrow.triangle.branch"
        case .cli: return "terminal"
        case .service: return "cube"
        }
    }

    /// Multi-hop BFS system slicer isolating upstream & downstream dependencies around seed nodes.
    public static func computeSystemSlice(
        seedIds: [String],
        edges: [SliceableEdge],
        hops: Int // 1, 2, or 64 for full chain
    ) -> SystemSliceResult {
        var nodeIds = Set(seedIds)
        var edgeIds = Set<String>()
        let maxDepth = max(1, hops)

        var incoming: [String: [SliceableEdge]] = [:]
        var outgoing: [String: [SliceableEdge]] = [:]
        for e in edges {
            outgoing[e.from, default: []].append(e)
            incoming[e.to, default: []].append(e)
        }

        func walk(adj: [String: [SliceableEdge]], nextOf: (SliceableEdge) -> String) {
            var dist: [String: Int] = [:]
            var queue: [String] = []
            for s in seedIds {
                dist[s] = 0
                queue.append(s)
            }
            while !queue.isEmpty {
                let cur = queue.removeFirst()
                let d = dist[cur] ?? 0
                if d >= maxDepth { continue }
                for e in adj[cur] ?? [] {
                    let nxt = nextOf(e)
                    nodeIds.insert(nxt)
                    edgeIds.insert(e.id)
                    if dist[nxt] == nil {
                        dist[nxt] = d + 1
                        queue.append(nxt)
                    }
                }
            }
        }

        walk(adj: outgoing) { $0.to }
        walk(adj: incoming) { $0.from }

        for e in edges where nodeIds.contains(e.from) && nodeIds.contains(e.to) {
            edgeIds.insert(e.id)
        }
        return SystemSliceResult(nodeIds: nodeIds, edgeIds: edgeIds)
    }

    private static func extractAttr(_ key: String, from raw: String) -> String? {
        let pattern = #"\b"# + NSRegularExpression.escapedPattern(for: key) + #"\s*=\s*"([^"]*)""#
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return nil }
        let ns = raw as NSString
        guard let m = regex.firstMatch(in: raw, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return ns.substring(with: m.range(at: 1)).trimmingCharacters(in: .whitespaces)
    }
}
