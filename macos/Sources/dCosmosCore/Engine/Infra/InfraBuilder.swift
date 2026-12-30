import Foundation

enum InfraOp {
    case use, publish, consume
}

enum InfraEnd: Hashable {
    case unit(Int)
    case component(String)
}

/// A file being read, with the project it is reported under.
struct InfraSource {
    let text: Substring
    let rel: String
    let dir: String
    let root: Int
    let unit: Int?
    let repoPath: String

    func evidence(_ line: Int, _ note: String) -> InfraEvidence {
        InfraEvidence(repoPath: repoPath, file: rel, line: line, note: note)
    }
}

/// Code uses a technology, but which instance is only known after every file was read.
struct InfraUsage {
    let unit: Int
    let tech: String
    let name: String?
    let op: InfraOp
    let evidence: InfraEvidence
}

/// Collects what the readers find and works out which instance each use in code belongs to.
final class InfraBuilder {
    private static let maxEvidence = 14
    private static let maxItems = 200
    private static let sqlFamilies: Set<String> = ["postgres", "mysql", "mssql", "sqlite", "sql", "d1"]

    private struct Component {
        let tech: InfraTech
        /// Narrows `tech.family` once the engine is known, e.g. RDS running PostgreSQL.
        var family: String
        let name: String
        let matchName: String
        var declared: Bool
        /// Repository whose Compose or Kubernetes file runs it. Such instances are private to that repository.
        var composeRoot: Int?
        var facts: [String] = []
        var items = Set<String>()
        var evidence: [InfraEvidence] = []

        mutating func add(_ e: InfraEvidence) {
            guard evidence.count < maxEvidence else { return }
            let isKnown = evidence.contains {
                $0.repoPath == e.repoPath && $0.file == e.file && ($0.line == e.line || $0.note == e.note)
            }
            if !isKnown { evidence.append(e) }
        }
    }

    private struct LinkKey: Hashable {
        let from: InfraEnd
        let to: InfraEnd
        var reversed: LinkKey { LinkKey(from: to, to: from) }
    }

    private struct LinkInfo {
        var labels = Set<String>()
        var isAsync = false
    }

    private struct TableRef: Hashable {
        let unit: Int?
        let root: Int
        let family: String?
        let name: String
    }

    let units: [InfraScanUnit]
    private var components: [String: Component] = [:]
    /// Keys of `components`, sorted, so that results do not depend on hashing.
    private var order: [String] = []
    private var links: [LinkKey: LinkInfo] = [:]
    private var usages: [InfraUsage] = []
    private var tables = Set<TableRef>()
    /// Unit that declares a component, used when nothing else connects it.
    private var declaredBy: [String: Int] = [:]

    init(units: [InfraScanUnit]) { self.units = units }

    // MARK: - Collecting

    /// Adds a component that a config or infrastructure file declares. Same tech and name means same component.
    /// Pass `id` for names that only mean something inside one file or repository.
    @discardableResult
    func declare(_ src: InfraSource, _ tech: String, id: String? = nil, _ name: String, _ evidence: InfraEvidence) -> String {
        let key = component(tech, id ?? InfraText.matchName(name), name, declared: true, evidence)
        if let unit = src.unit, declaredBy[key] == nil { declaredBy[key] = unit }
        return key
    }

    private func component(_ techId: String, _ id: String, _ name: String, declared: Bool, _ evidence: InfraEvidence) -> String {
        let key = "\(techId)|\(id)"
        if components[key] == nil {
            let tech = InfraTechTables.tech(techId)
            components[key] = Component(
                tech: tech, family: tech.family, name: name, matchName: InfraText.matchName(name), declared: declared
            )
            order.insert(key, at: order.firstIndex { $0 > key } ?? order.count)
        }
        if declared { components[key]?.declared = true }
        components[key]?.add(evidence)
        return key
    }

    func markCompose(_ key: String, root: Int) { components[key]?.composeRoot = root }

    func item(_ key: String, _ item: String) {
        if let c = components[key], c.items.count < Self.maxItems { components[key]?.items.insert(item) }
    }

    func fact(_ key: String, _ fact: String) {
        if let c = components[key], !c.facts.contains(fact), c.facts.count < 10 { components[key]?.facts.append(fact) }
    }

    func engine(_ key: String, _ engine: String) {
        let low = engine.lowercased()[...]
        let family: String
        if low.has("postgres") {
            family = "postgres"
        } else if low.has("mysql") || low.has("mariadb") {
            family = "mysql"
        } else if low.has("sqlserver") {
            family = "mssql"
        } else {
            return
        }
        components[key]?.family = family
        fact(key, "Engine \(engine)")
    }

    func use(_ usage: InfraUsage) { usages.append(usage) }

    func table(_ src: InfraSource, family: String?, _ name: String) {
        if !name.isEmpty && name.utf8.count < 80 {
            tables.insert(TableRef(unit: src.unit, root: src.root, family: family, name: name))
        }
    }

    func link(_ from: InfraEnd, _ to: InfraEnd, _ label: String, isAsync: Bool) {
        guard from != to else { return }
        var info = links[LinkKey(from: from, to: to)] ?? LinkInfo()
        info.labels.insert(label)
        info.isAsync = info.isAsync || isAsync
        links[LinkKey(from: from, to: to)] = info
    }

    /// Connects a user of a component in the direction the data or the trigger moves.
    func linkOp(_ user: InfraEnd, _ key: String, _ op: InfraOp) {
        guard let c = components[key] else { return }
        let kind = c.tech.kind
        let end = InfraEnd.component(key)
        switch op {
        case .consume:
            let labels = ["cron": "schedule", "email": "incoming mail", "gateway": "HTTP", "storage": "object event"]
            link(end, user, labels[kind] ?? "consume", isAsync: kind != "gateway")
        case .publish:
            link(user, end, "publish", isAsync: true)
        case .use:
            switch kind {
            case "database":
                let isSql = Self.sqlFamilies.contains(c.family) || c.family == "clickhouse" || c.family == "hyperdrive"
                link(user, end, isSql ? "SQL" : "read / write", isAsync: false)
            case "cache", "storage", "secrets": link(user, end, "read / write", isAsync: false)
            case "search": link(user, end, "query", isAsync: false)
            case "queue", "topic", "stream": link(user, end, "messages", isAsync: true)
            case "email": link(user, end, "send mail", isAsync: false)
            case "monitoring": link(user, end, "telemetry", isAsync: true)
            default: link(user, end, "HTTPS", isAsync: false)
            }
        }
    }

    // MARK: - Resolving

    /// Finds the instance a use in code talks to, or adds one that is only known from code.
    private func resolve(_ u: InfraUsage) -> String {
        let t = InfraTechTables.tech(u.tech)
        func isSameFamily(_ c: Component) -> Bool {
            c.tech.id == t.id || c.family == t.family || (c.family == "sql" && ["postgres", "mysql", "mssql"].contains(t.family))
        }
        func matching(_ test: (Component) -> Bool) -> [String] {
            order.filter { key in components[key].map { isSameFamily($0) && test($0) } ?? false }
        }
        if let name = u.name {
            let wanted = InfraText.matchName(name)
            guard let key = matching({ $0.matchName == wanted }).first else {
                return component(u.tech, wanted, name, declared: false, u.evidence)
            }
            components[key]?.add(u.evidence)
            return key
        }
        let root = units[u.unit].root
        // A cloud instance wins over the Compose one, which usually stands in for it during development.
        var hits = matching { $0.composeRoot == nil && ($0.declared || t.provider == "saas") }
        if hits.isEmpty { hits = matching { $0.composeRoot == root && ($0.declared || t.provider == "saas") } }
        if hits.count == 1 {
            components[hits[0]]?.add(u.evidence)
            return hits[0]
        }
        // Separate repositories do not share a self-hosted instance just because both use the technology.
        return component(u.tech, t.provider == "saas" ? "" : "r\(root)", t.name, declared: false, u.evidence)
    }

    func resolveAll() {
        var named = Set<String>()
        // Named uses first: a plain import adds nothing once the project's queue is known by name.
        for u in usages.filter({ $0.name != nil }) + usages.filter({ $0.name == nil }) {
            let id = "\(u.unit)|\(u.tech)"
            if u.name != nil {
                named.insert(id)
            } else if named.contains(id) {
                continue
            }
            let key = resolve(u)
            let user = InfraEnd.unit(u.unit)
            let isMessaging = ["queue", "topic", "stream"].contains(components[key]?.tech.kind ?? "")
            let direct = LinkKey(from: user, to: .component(key))
            if isMessaging && u.op == .use && (links[direct] != nil || links[direct.reversed] != nil) { continue }
            linkOp(user, key, u.op)
        }
        usages = []
        dropVagueMessageLinks()
        placeTables()

        var linked = Set<String>()
        for key in links.keys {
            for case .component(let k) in [key.from, key.to] { linked.insert(k) }
        }
        for (key, unit) in declaredBy where !linked.contains(key) {
            link(.unit(unit), .component(key), "declares", isAsync: true)
        }
        reducePackageLinks()
    }

    /// Tables belong to the one database that the code around them talks to.
    private func placeTables() {
        func isStore(_ key: String, _ family: String?) -> Bool {
            guard let c = components[key], c.tech.kind == "database" else { return false }
            guard let family else { return Self.sqlFamilies.contains(c.family) }
            return c.family == family || (c.family == "sql" && (family == "postgres" || family == "mysql"))
        }
        let stores = links.keys.compactMap { key -> (unit: Int, component: String)? in
            guard case .unit(let u) = key.from, case .component(let c) = key.to else { return nil }
            return (u, c)
        }
        for t in tables.sorted(by: { $0.name < $1.name }) {
            let hits = Set(stores.filter { s in
                (t.unit.map { $0 == s.unit } ?? (units[s.unit].root == t.root)) && isStore(s.component, t.family)
            }.map(\.component))
            if hits.count == 1, let key = hits.first { item(key, t.name) }
        }
        tables = []
    }

    /// A direction (publish or consume) replaces a plain "messages" link found earlier.
    private func dropVagueMessageLinks() {
        let vague = links.filter { $0.value.labels == ["messages"] && links[$0.key.reversed] != nil }.map(\.key)
        for key in vague { links[key] = nil }
        for (key, info) in links where info.labels.count > 1 { links[key]?.labels.remove("messages") }
    }

    /// Packages of the workspace that import each other.
    func linkPackages() {
        for (i, unit) in units.enumerated() {
            for (j, other) in units.enumerated() where i != j && other.packages.contains(where: unit.deps.contains) {
                link(.unit(i), .unit(j), InfraScanUnit.imports, isAsync: false)
            }
        }
    }

    /// Drops `a imports c` when `a imports b imports c` already says it.
    private func reducePackageLinks() {
        var out: [Int: [Int]] = [:]
        for (key, info) in links where info.labels == [InfraScanUnit.imports] {
            if case .unit(let a) = key.from, case .unit(let b) = key.to { out[a, default: []].append(b) }
        }
        func reaches(_ from: Int, _ to: Int) -> Bool {
            var seen: Set<Int> = [from]
            var stack = (out[from] ?? []).filter { $0 != to }
            while let n = stack.popLast() {
                if n == to { return true }
                if seen.insert(n).inserted { stack += out[n] ?? [] }
            }
            return false
        }
        for (a, targets) in out {
            for b in targets where reaches(a, b) && !reaches(b, a) { links[LinkKey(from: .unit(a), to: .unit(b))] = nil }
        }
    }

    // MARK: - Result

    func inventory(truncated: Bool) -> SystemInventory {
        func id(_ end: InfraEnd) -> String {
            switch end {
            case .unit(let i): return units[i].info.id
            case .component(let key): return "infra_\(slugIdentifier(key))"
            }
        }
        let outLinks = links.map { key, info -> InfraLink in
            let (from, to) = (id(key.from), id(key.to))
            return InfraLink(
                id: "\(from)->\(to)", from: from, to: to, label: info.labels.sorted().joined(separator: ", "),
                kind: info.isAsync ? "async" : "flow"
            )
        }
        let outComponents = order.compactMap { key -> InfraComponent? in
            guard let c = components[key] else { return nil }
            return InfraComponent(
                id: id(.component(key)), name: c.name, tech: c.tech.name, kind: c.tech.kind, provider: c.tech.provider,
                zone: Self.zone(of: c.tech), declared: c.declared, facts: c.facts, items: c.items.sorted(), evidence: c.evidence
            )
        }
        return SystemInventory(
            units: units.map(\.info), components: outComponents, links: outLinks.sorted { $0.id < $1.id }, truncated: truncated
        )
    }

    private static func zone(of tech: InfraTech) -> ExecutionZone {
        if tech.kind == "ci" { return .ci }
        switch tech.provider {
        case "saas": return .external
        case "cloudflare": return .edge
        case "embedded": return .local
        default: return .cloud
        }
    }
}
