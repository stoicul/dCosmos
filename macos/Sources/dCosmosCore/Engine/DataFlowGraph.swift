import Foundation

/// An area of the code, a database or service, or several small areas drawn as one.
public struct FlowNode: Identifiable, Equatable {
    public enum Kind { case area, store, more }

    public var id: String
    public var kind: Kind
    public var name: String
    /// Index in `DataFlow.projects`; -1 for stores.
    public var project: Int
    /// Index in `FlowGraph.columnTitles`.
    public var column: Int
    public var files: [Int] = []
    public var endpoints = 0
    /// Calls that go in or out.
    public var weight = 0.0
    /// Tables of a store, or the names inside a `more` node.
    public var items: [String] = []
}

public struct FlowLink: Identifiable, Equatable {
    public enum Kind {
        case call, data, uses
        /// Uses a package that projects share. It matters for a change, but no data moves over it.
        case package
    }

    public var from: String
    public var to: String
    public var kind: Kind
    public var count: Int

    public var id: String { "\(from)>\(to)" }
}

/// Links in the order they were first seen; a repeated link adds to the count.
private struct LinkSet {
    private(set) var list: [FlowLink] = []
    private var index: [String: Int] = [:]

    mutating func add(_ link: FlowLink) {
        guard link.from != link.to else { return }
        if let i = index[link.id] {
            list[i].count += link.count
        } else {
            index[link.id] = list.count
            list.append(link)
        }
    }
}

/// How data moves between the parts of a workspace, from screens to databases.
public struct FlowGraph {
    public static let columnTitles = ["Screens", "Shared code", "API", "Data & services"]

    public let flow: DataFlow
    public private(set) var nodes: [FlowNode] = []
    public private(set) var links: [FlowLink] = []
    public private(set) var nodeOfFile: [Int: String] = [:]
    /// Endpoints that nothing in the workspace calls.
    public let uncalled: Int

    public init(flow: DataFlow, inventory: SystemInventory?) {
        self.flow = flow
        uncalled = flow.endpoints.count - Set(flow.calls.map(\.endpoint)).count
        func areaOf(_ file: Int) -> Int { flow.files[file].area }
        func projectOf(_ area: Int) -> Int { flow.areas[area].project }
        func isClient(_ project: Int) -> Bool { ["web", "mobile", "desktop", "cli"].contains(flow.projects[project].kind) }
        func id(_ area: Int) -> String { "a\(area)" }
        var found = LinkSet()

        var endpoints: [Int: Int] = [:]
        for e in flow.endpoints { endpoints[areaOf(e.file), default: 0] += 1 }
        var callers = Set<Int>()
        for c in flow.calls {
            let (from, to) = (areaOf(c.file), areaOf(flow.endpoints[c.endpoint].file))
            if from == to { continue }
            callers.insert(from)
            found.add(FlowLink(from: id(from), to: id(to), kind: .call, count: 1))
        }

        // Screens that only reach the API through code they share.
        var importers: [Int: Set<Int>] = [:]
        var packages = Set<Int>()
        for i in flow.imports {
            let (from, to) = (areaOf(i.from), areaOf(i.to))
            if from != to, projectOf(from) == projectOf(to), isClient(projectOf(from)), callers.contains(to) || endpoints[to] != nil {
                importers[to, default: []].insert(from)
            }
        }
        var shared = Set<Int>()
        for (to, from) in importers.sorted(by: { $0.key < $1.key }) {
            if endpoints[to] != nil || from.count >= 3 { shared.insert(to) }
            for f in from.sorted() where !callers.contains(f) && endpoints[f] == nil {
                found.add(FlowLink(from: id(f), to: id(to), kind: .uses, count: 1))
            }
        }
        for i in flow.imports {
            let (from, to) = (areaOf(i.from), areaOf(i.to))
            guard projectOf(from) != projectOf(to), flow.projects[projectOf(to)].kind == "library" else { continue }
            packages.insert(to)
            found.add(FlowLink(from: id(from), to: id(to), kind: .package, count: 1))
        }

        var stores: [FlowNode] = []
        func store(_ id: String, _ name: String) -> Int {
            if let i = stores.firstIndex(where: { $0.id == id }) { return i }
            stores.append(FlowNode(id: id, kind: .store, name: name, project: -1, column: 3))
            return stores.count - 1
        }
        let components = (inventory?.components ?? []).filter { $0.kind != "ci" && $0.kind != "secrets" }
        let fileByPath = Dictionary(flow.files.enumerated().map { ($1.path, $0) }, uniquingKeysWith: { first, _ in first })
        for c in components {
            let areas = Set(c.evidence.compactMap { fileByPath["\($0.repoPath)/\($0.file)"].map(areaOf) })
            for a in areas.sorted() {
                let s = store("s:\(c.id)", c.name)
                found.add(FlowLink(from: id(a), to: stores[s].id, kind: .data, count: 1))
            }
        }
        for u in flow.tableUses {
            let table = flow.tables[u.table]
            let owner = components.first { $0.items.contains(table) }
            let s = owner.map { store("s:\($0.id)", $0.name) } ?? store("s:tables", "Database tables")
            if !stores[s].items.contains(table) { stores[s].items.append(table) }
            found.add(FlowLink(from: id(areaOf(u.file)), to: stores[s].id, kind: .data, count: 1))
        }

        var weight: [String: Double] = [:]
        for l in found.list where l.kind != .package {
            let w = l.kind == .uses ? 0.25 : Double(l.count)
            weight[l.from, default: 0] += w
            weight[l.to, default: 0] += w
        }
        let filesOf = Dictionary(grouping: flow.files.indices, by: areaOf)
        for (i, a) in flow.areas.enumerated() {
            let answers = endpoints[i] != nil
            guard weight[id(i)] != nil || answers || packages.contains(i) else { continue }
            // The shell of a desktop app answers its window like a server.
            let isShell = answers && !callers.contains(i) && flow.projects[a.project].kind == "desktop"
            let column = packages.contains(i) && !answers ? 1 : !isClient(a.project) || isShell ? 2 : answers || shared.contains(i) ? 1 : 0
            nodes.append(FlowNode(
                id: id(i), kind: .area, name: a.name, project: a.project, column: column,
                files: filesOf[i] ?? [], endpoints: endpoints[i] ?? 0, weight: weight[id(i)] ?? 0
            ))
        }
        for var s in stores {
            s.weight = weight[s.id] ?? 0
            nodes.append(s)
        }
        for n in nodes { for f in n.files { nodeOfFile[f] = n.id } }
        let shown = Set(nodes.map(\.id))
        links = found.list.filter { shown.contains($0.from) && shown.contains($0.to) }
    }

    /// `web · checkout`, or the name of a store.
    public func title(_ n: FlowNode) -> String {
        n.project < 0 ? n.name : "\(flow.projects[n.project].name) · \(n.name)"
    }

    public func areaTitle(_ area: Int) -> String {
        "\(flow.projects[flow.areas[area].project].name) · \(flow.areas[area].name)"
    }
}

/// The parts of the picture that stand out.
public struct FlowHighlight: Equatable {
    public enum Kind { case trace, impact }

    public var kind: Kind
    /// Steps from the selected node (negative towards the start of the data), or from the change.
    public var nodes: [String: Int]
    public var links: Set<String>

    /// Everything that data passes on its way to a node and from it.
    public static func trace(_ links: [FlowLink], from id: String) -> FlowHighlight {
        var nodes = [id: 0]
        var used = Set<String>()
        for direction in [-1, 1] {
            var front: Set<String> = [id]
            var step = 1
            while !front.isEmpty {
                var next = Set<String>()
                for l in links where l.kind != .package {
                    let (near, far) = direction < 0 ? (l.to, l.from) : (l.from, l.to)
                    guard front.contains(near) else { continue }
                    used.insert(l.id)
                    if nodes[far] == nil {
                        nodes[far] = direction * step
                        next.insert(far)
                    }
                }
                front = next
                step += 1
            }
        }
        return FlowHighlight(kind: .trace, nodes: nodes, links: used)
    }

    /// Moves a highlight to the nodes that stand for merged ones.
    public func shown(_ links: [FlowLink], as shownAs: [String: String]) -> FlowHighlight {
        var out = FlowHighlight(kind: kind, nodes: [:], links: [])
        for (id, step) in nodes {
            guard let to = shownAs[id] else { continue }
            if out.nodes[to].map({ abs(step) < abs($0) }) ?? true { out.nodes[to] = step }
        }
        for l in links where self.links.contains(l.id) {
            if let from = shownAs[l.from], let to = shownAs[l.to] { out.links.insert("\(from)>\(to)") }
        }
        return out
    }
}

// MARK: - Impact of a change

public struct FileImpact: Equatable {
    public enum How: Equatable {
        case changed
        case imports
        /// Index in `DataFlow.calls`.
        case calls(Int)
        /// Index in `DataFlow.tableUses`.
        case reads(Int)
    }

    /// 0 for a changed file.
    public let distance: Int
    /// The affected file this one depends on.
    public let via: Int?
    public let how: How
}

public struct AffectedArea: Identifiable {
    public let area: Int
    public let nodeId: String?
    /// The nearest affected file, which shows why the area is listed.
    public fileprivate(set) var file: Int
    public fileprivate(set) var impact: FileImpact
    public fileprivate(set) var changed: Int

    public var id: Int { area }
}

/// The changed files of one area, with how many other areas they can reach.
public struct ChangeReach: Identifiable, Equatable {
    public let area: Int
    public let files: [Int]
    public let reach: Int

    public var id: Int { area }
}

public struct FlowImpact {
    /// Smallest distance per node.
    public let nodes: [String: Int]
    public let links: Set<String>
    /// Affected areas, nearest first.
    public let areas: [AffectedArea]
    /// Calls between affected files, as indexes in `DataFlow.calls`.
    public let calls: [Int]

    public init(_ graph: FlowGraph, changed: [Int]) {
        let flow = graph.flow
        let ripple = Self.ripple(flow, from: changed)
        var found: [AffectedArea] = []
        var index: [Int: Int] = [:]
        for (file, impact) in ripple {
            let area = flow.files[file].area
            let i = index[area] ?? found.count
            if i == found.count {
                index[area] = i
                found.append(AffectedArea(area: area, nodeId: graph.nodeOfFile[file], file: file, impact: impact, changed: 0))
            }
            if impact.distance == 0 { found[i].changed += 1 }
        }
        areas = found.stableSorted { ($0.impact.distance, -$0.changed) < ($1.impact.distance, -$1.changed) }
        let nodes = Dictionary(areas.compactMap { a in a.nodeId.map { ($0, a.impact.distance) } }, uniquingKeysWith: min)
        self.nodes = nodes
        let affected = Set(ripple.map(\.file))
        calls = flow.calls.indices.filter {
            affected.contains(flow.calls[$0].file) && affected.contains(flow.endpoints[flow.calls[$0].endpoint].file)
        }
        let pairs = Set(calls.map { i in
            "\(graph.nodeOfFile[flow.calls[i].file] ?? "")>\(graph.nodeOfFile[flow.endpoints[flow.calls[i].endpoint].file] ?? "")"
        })
        links = Set(graph.links.filter { l in
            pairs.contains(l.id) || (l.kind == .uses || l.kind == .package) && nodes[l.from] != nil && nodes[l.to] != nil
        }.map(\.id))
    }

    public var highlight: FlowHighlight { FlowHighlight(kind: .impact, nodes: nodes, links: links) }

    /// Follows a change to everything that depends on it: importing files, callers in any project,
    /// readers of a table. Nearest files first.
    public static func ripple(_ flow: DataFlow, from changed: [Int]) -> [(file: Int, impact: FileImpact)] {
        let importers = Dictionary(grouping: flow.imports, by: \.to)
        let callsTo = Dictionary(grouping: flow.calls.indices) { flow.endpoints[flow.calls[$0].endpoint].file }
        func projectOf(_ file: Int) -> Int { flow.areas[flow.files[file].area].project }

        var seen = Set<Int>()
        var out: [(file: Int, impact: FileImpact)] = []
        for f in changed where seen.insert(f).inserted { out.append((f, FileImpact(distance: 0, via: nil, how: .changed))) }
        var i = 0
        while i < out.count {
            let (file, impact) = out[i]
            i += 1
            func reach(_ to: Int, _ how: FileImpact.How) {
                if seen.insert(to).inserted { out.append((to, FileImpact(distance: impact.distance + 1, via: file, how: how))) }
            }
            for c in callsTo[file] ?? [] { reach(flow.calls[c].file, .calls(c)) }
            for f in importers[file] ?? [] { reach(f.from, .imports) }
            guard impact.distance == 0 else { continue }
            // Projects that share a table depend on each other without a call.
            let written = Set(flow.tableUses.filter { $0.file == file && $0.writes }.map(\.table))
            for (j, u) in flow.tableUses.enumerated() where written.contains(u.table) && !u.writes && projectOf(u.file) != projectOf(file) {
                reach(u.file, .reads(j))
            }
        }
        return out
    }

    /// The changed files by area, widest reach first.
    public static func reach(_ flow: DataFlow, of changed: [Int]) -> [ChangeReach] {
        Dictionary(grouping: changed) { flow.files[$0].area }
            .map { area, files in
                ChangeReach(area: area, files: files, reach: Set(ripple(flow, from: files).map { flow.files[$0.file].area }).count - 1)
            }
            .sorted { ($1.reach, $0.area) < ($0.reach, $1.area) }
    }

    /// Finds changed files in the flow. `unknown` counts the ones that are not code, or a test.
    public static func locate(_ flow: DataFlow, changedPaths: [String]) -> (files: [Int], unknown: Int) {
        let byPath = Dictionary(flow.files.enumerated().map { ($1.path, $0) }, uniquingKeysWith: { first, _ in first })
        let paths = Set(changedPaths)
        let files = paths.compactMap { byPath[$0] }.sorted()
        return (files, paths.count - files.count)
    }
}

// MARK: - Merging small nodes

public struct FlowPicture {
    public private(set) var nodes: [FlowNode] = []
    public private(set) var links: [FlowLink] = []
    /// Shown node of every node, also of the merged ones.
    public private(set) var shownAs: [String: String] = [:]

    /// Merges the least connected nodes of each project, except the ones in `keep` and in expanded groups.
    public init(_ graph: FlowGraph, keep: Set<String>, expanded: Set<String>, maxPerGroup: Int = 10) {
        var keys: [String] = []
        let groups = Dictionary(grouping: graph.nodes) { "\($0.column):\($0.project)" }
        for n in graph.nodes where !keys.contains("\(n.column):\(n.project)") { keys.append("\(n.column):\(n.project)") }
        for key in keys {
            let all = groups[key]!.stableSorted { a, b in
                a.weight != b.weight ? a.weight > b.weight : a.name.lowercased() < b.name.lowercased()
            }
            let id = "more:\(key)"
            let linked = all.filter { $0.weight > 0 }.count
            let limit = linked > maxPerGroup + 1 ? maxPerGroup : linked
            let small = expanded.contains(id) ? [] : all.enumerated().filter { i, n in
                (n.weight == 0 || i >= limit) && !keep.contains(n.id)
            }.map(\.element)
            let merged = small.count > 1 ? small : []
            let mergedIds = Set(merged.map(\.id))
            for n in all {
                shownAs[n.id] = mergedIds.contains(n.id) ? id : n.id
                if !mergedIds.contains(n.id) { nodes.append(n) }
            }
            if let first = merged.first {
                nodes.append(FlowNode(
                    id: id, kind: .more, name: "\(merged.count) more", project: first.project, column: first.column,
                    files: merged.flatMap(\.files),
                    endpoints: merged.reduce(0) { $0 + $1.endpoints },
                    weight: merged.reduce(0) { $0 + $1.weight },
                    items: merged.map(\.name)
                ))
            }
        }
        var found = LinkSet()
        for var l in graph.links {
            l.from = shownAs[l.from]!
            l.to = shownAs[l.to]!
            found.add(l)
        }
        links = found.list
    }

    /// Only what is highlighted.
    public init(_ graph: FlowGraph, only highlight: FlowHighlight) {
        nodes = graph.nodes.filter { highlight.nodes[$0.id] != nil }
        links = graph.links.filter { highlight.links.contains($0.id) }
        shownAs = Dictionary(uniqueKeysWithValues: nodes.map { ($0.id, $0.id) })
    }
}

extension Array {
    /// Keeps the order of equal elements, which `sort` does not promise.
    func stableSorted(by precedes: (Element, Element) -> Bool) -> [Element] {
        enumerated().sorted { a, b in
            if precedes(a.element, b.element) { return true }
            return !precedes(b.element, a.element) && a.offset < b.offset
        }.map(\.element)
    }
}
