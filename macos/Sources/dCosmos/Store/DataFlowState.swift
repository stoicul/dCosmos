import dCosmosCore
import SwiftUI

/// What the Data flow view shows: the code that was read, the selection, and the impact of changes.
@MainActor
final class DataFlowState: ObservableObject {
    enum Scope: String, CaseIterable {
        case off, wip, head, branch

        var label: String {
            switch self {
            case .off: return "Off"
            case .wip: return "Uncommitted"
            case .head: return "Last commit"
            case .branch: return "Branch"
            }
        }
    }

    /// When most of the system is affected, only the start of it stays apart.
    private static let maxKept = 26

    private(set) var graph: FlowGraph?
    private(set) var scope = Scope.off
    private(set) var isReadingChanges = false
    private(set) var changesError: String?
    /// Changed files that are in the flow, and the number of other changed files.
    private(set) var changed: (files: [Int], unknown: Int)?
    private(set) var reach: [ChangeReach] = []
    /// One changed area whose impact is shown alone.
    private(set) var onlyChange: Int?
    private(set) var selected: String?
    private(set) var whatIf = false
    private(set) var onlyLit = false
    private(set) var is3D = false

    private(set) var impact: FlowImpact?
    /// For the whole graph, also when nodes are merged in the picture.
    private(set) var highlight: FlowHighlight?
    private(set) var picture: FlowPicture?
    private(set) var shownHighlight: FlowHighlight?
    private(set) var river: RiverLayout?
    private(set) var city: CityLayout?
    private(set) var heights: [String: Double] = [:]
    /// Grows whenever the picture changes.
    private(set) var version = 0

    private var expanded: Set<String> = []
    private var paths: [String] = []
    private var inventory: SystemInventory?
    private var scanTask: Task<Void, Never>?
    private var changesTask: Task<Void, Never>?

    var node: FlowNode? { selected.flatMap { id in graph?.nodes.first { $0.id == id } } }

    // MARK: - Reading

    /// Reads the code again. The picture only changes when the flow did.
    func load(paths: [String], inventory: SystemInventory?) {
        let isNew = paths != self.paths
        if isNew {
            self.paths = paths
            graph = nil
            changed = nil
            reach = []
            (selected, onlyChange, whatIf, onlyLit, expanded) = (nil, nil, false, false, [])
        }
        if isNew || inventory != self.inventory {
            self.inventory = inventory
            if let flow = graph?.flow { graph = FlowGraph(flow: flow, inventory: inventory) }
            refresh()
        }
        scanTask?.cancel()
        scanTask = Task {
            // Several files often change together.
            if !isNew && graph != nil { try? await Task.sleep(nanoseconds: 800_000_000) }
            guard !Task.isCancelled else { return }
            let flow = await Task.detached(priority: .userInitiated) { DataFlowScanner.scan(projectPaths: paths) }.value
            guard !Task.isCancelled else { return }
            if flow != graph?.flow {
                graph = FlowGraph(flow: flow, inventory: self.inventory)
                if node == nil { (selected, whatIf) = (nil, false) }
                // The numbers of files and areas can have moved.
                changed = nil
                reach = []
                onlyChange = nil
                refresh()
            }
            readChanges()
        }
    }

    private func readChanges() {
        changesTask?.cancel()
        guard scope != .off, let flow = graph?.flow else { return }
        let scope = scope.rawValue
        isReadingChanges = changed == nil
        objectWillChange.send()
        changesTask = Task {
            let lists = await Task.detached(priority: .userInitiated) {
                flow.projects.map { p in
                    GitWorktreeReader.changedFiles(in: URL(fileURLWithPath: p.path), scope: scope)?.map { "\(p.path)/\($0)" }
                }
            }.value
            guard !Task.isCancelled else { return }
            isReadingChanges = false
            changesError = lists.contains { $0 != nil } ? nil : "Git could not read the changes of this workspace."
            changed = FlowImpact.locate(flow, changedPaths: lists.flatMap { $0 ?? [] })
            reach = FlowImpact.reach(flow, of: changed?.files ?? [])
            if !reach.contains(where: { $0.area == onlyChange }) { onlyChange = nil }
            refresh()
        }
    }

    // MARK: - Choices

    func select(_ id: String?) {
        if let id, id.hasPrefix("more:") {
            expanded.insert(id)
        } else {
            selected = id
            whatIf = false
            if id == nil { onlyLit = false }
        }
        refresh()
    }

    func setScope(_ next: Scope) {
        guard next != scope else { return }
        scope = next
        (changed, reach, onlyChange, changesError, isReadingChanges) = (nil, [], nil, nil, false)
        refresh()
        readChanges()
    }

    func setOnlyChange(_ area: Int?) {
        onlyChange = area
        refresh()
    }

    func setWhatIf(_ on: Bool) {
        whatIf = on
        refresh()
    }

    func setOnlyLit(_ on: Bool) {
        onlyLit = on
        refresh()
    }

    func set3D(_ on: Bool) {
        guard on != is3D else { return }
        is3D = on
        refresh()
    }

    // MARK: - Picture

    private func refresh() {
        objectWillChange.send()
        version += 1
        guard let graph else {
            (impact, highlight, picture, shownHighlight, river, city, heights) = (nil, nil, nil, nil, nil, nil, [:])
            return
        }
        // The impact of the files in Git, or of the selected node when asked for.
        let fromGit = reach.first { $0.area == onlyChange }?.files ?? changed?.files ?? []
        let start = node.map { whatIf ? $0.files : [] } ?? fromGit
        impact = start.isEmpty ? nil : FlowImpact(graph, changed: start)
        highlight = impact?.highlight ?? selected.map { FlowHighlight.trace(graph.links, from: $0) }

        let picture: FlowPicture
        if onlyLit, let highlight {
            picture = FlowPicture(graph, only: highlight)
        } else {
            let lit = highlight?.nodes ?? [:]
            let keep = lit.count > Self.maxKept ? lit.filter { $0.value == 0 } : lit
            picture = FlowPicture(graph, keep: Set(keep.keys), expanded: expanded, maxPerGroup: is3D ? 15 : 10)
        }
        self.picture = picture
        shownHighlight = highlight?.shown(graph.links, as: picture.shownAs)
        river = is3D ? nil : RiverLayout(graph, picture.nodes, picture.links)
        city = is3D ? CityLayout(graph, picture.nodes, picture.links) : nil
        heights = CityLayout.heights(picture.nodes, shownHighlight)
    }
}
