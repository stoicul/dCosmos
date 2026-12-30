import Foundation

/// How a kind of app or infrastructure is drawn: stores are cylinders, messaging is a hexagon.
public struct InventoryStyle: Equatable {
    public let role: SysRole
    public let icon: ServiceIconKind
    public let tag: String
    public let group: String

    init(_ role: SysRole, _ icon: ServiceIconKind, _ tag: String, _ group: String) {
        self.role = role
        self.icon = icon
        self.tag = tag
        self.group = group
    }
}

/// One card of the detected system.
public struct InventoryNode: Identifiable, Equatable {
    public let id: String
    public let label: String
    public let subtitle: String
    public let style: InventoryStyle
    public let zone: ExecutionZone
    public var repoPath: String?
    public var scopePath: String?
    public var component: InfraComponent?
}

/// Turns a detected system into cards and links.
public enum InventoryTopology {
    public static let usersId = "inventory_users"

    private static let componentStyles: [String: InventoryStyle] = [
        "database": InventoryStyle(.database, .database, "DATABASE", "Data"),
        "cache": InventoryStyle(.database, .kv, "CACHE", "Data"),
        "storage": InventoryStyle(.database, .storage, "STORAGE", "Data"),
        "search": InventoryStyle(.database, .database, "SEARCH", "Data"),
        "queue": InventoryStyle(.queue, .queue, "QUEUE", "Messaging"),
        "topic": InventoryStyle(.queue, .queue, "TOPIC", "Messaging"),
        "stream": InventoryStyle(.queue, .queue, "STREAM", "Messaging"),
        "cron": InventoryStyle(.service, .cron, "SCHEDULE", "Triggers"),
        "compute": InventoryStyle(.service, .worker, "COMPUTE", "Compute"),
        "gateway": InventoryStyle(.service, .api, "GATEWAY", "Gateways"),
        "cdn": InventoryStyle(.service, .web, "CDN", "Gateways"),
        "email": InventoryStyle(.cloud, .mail, "EMAIL", "External services"),
        "auth": InventoryStyle(.cloud, .auth, "AUTH", "External services"),
        "ai": InventoryStyle(.cloud, .ai, "AI", "External services"),
        "payment": InventoryStyle(.cloud, .billing, "PAYMENTS", "External services"),
        "monitoring": InventoryStyle(.cloud, .cloud, "MONITORING", "External services"),
        "secrets": InventoryStyle(.cloud, .auth, "SECRETS", "External services"),
        "external": external,
        "ci": InventoryStyle(.cli, .git, "CI / CD", "Delivery"),
    ]
    private static let external = InventoryStyle(.cloud, .cloud, "EXTERNAL API", "External services")

    private static let unitStyles: [String: InventoryStyle] = [
        "web": InventoryStyle(.client, .web, "WEB APP", "Apps"),
        "mobile": InventoryStyle(.client, .mobile, "MOBILE APP", "Apps"),
        "desktop": InventoryStyle(.client, .desktop, "DESKTOP APP", "Apps"),
        "api": InventoryStyle(.service, .api, "API", "Services"),
        "worker": InventoryStyle(.service, .worker, "WORKER", "Services"),
        "service": service,
        "cli": InventoryStyle(.cli, .cli, "CLI", "Services"),
        "library": InventoryStyle(.service, .service, "LIBRARY", "Shared code"),
    ]
    private static let service = InventoryStyle(.service, .service, "SERVICE", "Services")

    /// Drawing style for a runtime binding, or nil for plain values such as environment variables.
    public static func bindingStyle(_ kind: String) -> InventoryStyle? {
        // Kinds that only wrangler bindings use.
        let aliases = ["d1": "database", "db": "database", "kv": "cache", "r2": "storage"]
        return componentStyles[aliases[kind] ?? kind]
    }

    /// The detected system: people, apps, services, and everything they store, send and call.
    public static func build(_ inventory: SystemInventory) -> (nodes: [InventoryNode], links: [InfraLink]) {
        var nodes = inventory.units.map { u in
            InventoryNode(
                id: u.id, label: u.name, subtitle: u.runtime, style: unitStyles[u.kind] ?? service, zone: u.zone,
                repoPath: u.repoPath, scopePath: u.scopePath
            )
        }
        let apps = nodes.filter { $0.style.role == .client }
        nodes += inventory.components.map { c in
            InventoryNode(
                id: c.id, label: c.name, subtitle: subtitle(c), style: componentStyles[c.kind] ?? external, zone: c.zone, component: c
            )
        }
        guard !apps.isEmpty else { return (nodes, inventory.links) }
        let users = InventoryNode(
            id: usersId, label: "Users", subtitle: "people using the apps",
            style: InventoryStyle(.client, .web, "PEOPLE", "People"), zone: .local
        )
        let entries = apps.map { InfraLink(id: "\(usersId)->\($0.id)", from: usersId, to: $0.id, label: "", kind: "flow") }
        return ([users] + nodes, entries + inventory.links)
    }

    static func subtitle(_ c: InfraComponent) -> String {
        func fact(_ name: String) -> String? {
            c.facts.first { $0.hasPrefix(name) }.map { String($0.dropFirst(name.count)) }
        }
        let version = (fact("Version ") ?? fact("Engine version ")).map { "v\($0)" }
        let engine = c.facts.first { $0.hasPrefix("Engine ") && !$0.hasPrefix("Engine version ") }.map { String($0.dropFirst(7)) }
        let build = [engine, version].compactMap { $0 }.joined(separator: " ")
        let noun = c.kind == "ci" ? "workflow" : "table"
        let parts = [
            c.tech == c.name ? "" : c.tech,
            build,
            c.items.isEmpty ? "" : "\(c.items.count) \(noun)\(c.items.count == 1 ? "" : "s")",
        ].filter { !$0.isEmpty }
        if parts.isEmpty { return c.declared ? "declared in config" : "used in code" }
        return parts.joined(separator: " · ")
    }

    private static let genericWords: Set<String> = [
        "amazon", "aws", "azure", "google", "cloudflare", "cloud", "server", "service", "api", "apis", "for", "the",
        "storage", "queue", "queues", "db", "database", "dev", "sql", "push", "broker",
    ]

    private static func words(_ s: String) -> [String] {
        s.lowercased().split { !($0.isASCII && ($0.isLetter || $0.isNumber)) }.map(String.init)
    }

    /// Detected components that no card of a written diagram mentions by name or technology.
    public static func missingFromDiagram(_ inventory: SystemInventory, labels: [String]) -> [InfraComponent] {
        let cards = labels.map { label -> (words: Set<String>, joined: String) in
            let all = words(label)
            return (Set(all), all.joined())
        }
        func isMentioned(_ name: String) -> Bool {
            let all = words(name)
            guard let key = all.first(where: { !genericWords.contains($0) }) else {
                let joined = all.joined()
                return cards.contains { $0.joined.contains(joined) }
            }
            // "Postgres" and "PostgreSQL" are the same store.
            let stem = key.hasSuffix("ql") ? String(key.dropLast(2)) : key
            return cards.contains { $0.words.contains(key) || (key.count >= 5 && $0.joined.contains(stem)) }
        }
        return inventory.components.filter { !isMentioned($0.name) && !isMentioned($0.tech) }
    }

    /// The detected system as plain lines for an AI prompt, cut at a line end to stay within `maxLength`.
    public static func describe(_ inventory: SystemInventory, maxLength: Int) -> String {
        let named = inventory.units.map { ($0.id, $0.name) } + inventory.components.map { ($0.id, $0.name) }
        let names = Dictionary(named, uniquingKeysWith: { first, _ in first })
        var lines = inventory.components.map { c in
            let place = c.evidence.first.map { "\($0.file):\($0.line)" } ?? ""
            return "- \(c.kind) \(c.name): \(c.tech) [\(c.facts.joined(separator: "; "))] \(place)"
        }
        lines += inventory.units.map { "- service \($0.name): \($0.runtime) (\($0.kind))" }
        lines += inventory.links.map { l in
            "- \(names[l.from] ?? "") \(l.kind == "async" ? "-.->" : "-->") \(names[l.to] ?? "") (\(l.label))"
        }
        var out = ""
        for line in lines {
            if out.utf8.count + line.utf8.count + 1 > maxLength { break }
            out += line + "\n"
        }
        return out
    }
}
