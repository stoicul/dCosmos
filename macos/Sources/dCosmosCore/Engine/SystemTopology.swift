import Foundation

public struct ZoneStyleSpec {
    public let label: String
    public let colorHex: String
    public let plane: Int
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
        if role == "database" || text.contains("_db") || text.contains("database") || text.contains("postgres") || text.contains("mysql") || text.contains("sqlite") || text.contains("d1") || text.contains("prisma") {
            return .database
        }
        if text.contains("kv") || text.contains("redis") || text.contains("cache") { return .kv }
        if text.contains("queue") || text.contains("kafka") || text.contains("pubsub") || text.contains("rabbit") || text.contains("bus") { return .queue }
        if text.contains("r2") || text.contains("s3") || text.contains("bucket") || text.contains("blob") || text.contains("storage") { return .storage }
        if text.contains("email") || text.contains("mail") || text.contains("smtp") || text.contains("inbox") { return .mail }
        if text.contains("auth") || text.contains("login") || text.contains("oauth") || text.contains("jwt") || text.contains("iam") || text.contains("guard") { return .auth }
        if text.contains("stripe") || text.contains("billing") || text.contains("pay") || text.contains("invoice") { return .billing }
        if text.contains("cron") || text.contains("schedul") || text.contains("timer") { return .cron }
        if text.contains("db") { return .database }
        if text.contains("worker") || text.contains("cloudflare") || text.contains("edge") || text.contains("lambda") { return .worker }
        if text.contains("ai") || text.contains("llm") || text.contains("agent") || text.contains("mcp") || text.contains("gemini") || text.contains("claude") { return .ai }
        if text.contains("tauri") || text.contains("desktop") || text.contains("electron") || text.contains("macos") || text.contains("swiftui") || text.contains("windows") { return .desktop }
        if text.contains("ios") || text.contains("android") || text.contains("mobile") { return .mobile }
        if text.contains("web") || text.contains("frontend") || text.contains("admin") || text.contains("astro") || text.contains("next") || text.contains("react") || role == "client" { return .web }
        if text.contains("doc") || text.contains("markdown") || text.contains("mdx") || text.contains("wiki") || role == "docs" { return .docs }
        if text.contains("git") || text.contains("repo") { return .git }
        if text.contains("cli") || text.contains("terminal") || text.contains("shell") { return .cli }
        if text.contains("api") || text.contains("http") || text.contains("fetch") || text.contains("gateway") || text.contains("backend") { return .api }
        if text.contains("cloud") || text.contains("aws") || text.contains("gcp") || text.contains("azure") || role == "cloud" { return .cloud }
        return .service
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
