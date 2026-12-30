import dCosmosCore
import SwiftUI

private func plural(_ n: Int, _ one: String, _ many: String? = nil) -> String { "\(n) \(n == 1 ? one : many ?? one + "s")" }

private func shortFile(_ path: String) -> String { path.split(separator: "/").suffix(2).joined(separator: "/") }

/// One line of a list: a color, a name, an explanation and a number.
private struct FlowRow: View {
    let color: String
    let name: String
    var isCode = false
    var detail: String?
    var tag: String?
    var hint: String?
    var isActive = false
    var action: (() -> Void)?
    let theme: CosmosTheme

    var body: some View {
        if let action {
            Button(action: action) { content }.buttonStyle(.plain).help(hint ?? name)
        } else {
            content.help(hint ?? name)
        }
    }

    private var content: some View {
        HStack(alignment: .top, spacing: 8) {
            RoundedRectangle(cornerRadius: 2).fill(Color(hex: color)).frame(width: 8, height: 8).padding(.top, 4)
            VStack(alignment: .leading, spacing: 1) {
                Text(name)
                    .font(.system(size: 11.5, weight: .semibold, design: isCode ? .monospaced : .default))
                    .foregroundColor(Color(hex: theme.textPrimaryHex))
                if let detail {
                    Text(detail).font(.system(size: 10)).foregroundColor(Color(hex: theme.textSecondaryHex))
                }
            }
            .lineLimit(2)
            Spacer(minLength: 4)
            if let tag {
                Text(tag).font(.system(size: 10.5)).foregroundColor(Color(hex: theme.textSecondaryHex)).lineLimit(1).fixedSize()
            }
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
        .background(isActive ? Color(hex: theme.elevatedHex) : Color.clear)
        .cornerRadius(6)
        .contentShape(Rectangle())
    }
}

/// Lists what the picture shows: search, the impact of changes, and the details of a selected part.
struct DataFlowPanel: View {
    @ObservedObject var state: DataFlowState
    let theme: CosmosTheme
    let accent: String

    private static let maxListed = 40
    @State private var query = ""

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                if let graph = state.graph {
                    if let node = state.node {
                        header(graph, node)
                        if state.whatIf {
                            onlyLitToggle
                            if let impact = state.impact { impactList(graph, impact) }
                        } else {
                            details(graph, node)
                            onlyLitToggle
                        }
                    } else {
                        start(graph)
                    }
                }
            }
            .padding(12)
        }
        .background(Color(hex: theme.panelHex).opacity(0.92))
    }

    // MARK: - Pieces

    private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.system(size: 11, weight: .bold)).foregroundColor(Color(hex: theme.textSecondaryHex)).padding(.bottom, 2)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func paragraph(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 11.5))
            .foregroundColor(Color(hex: theme.textSecondaryHex))
            .fixedSize(horizontal: false, vertical: true)
    }

    private var onlyLitToggle: some View {
        Toggle("Hide everything else", isOn: Binding(get: { state.onlyLit }, set: { state.setOnlyLit($0) }))
            .toggleStyle(.checkbox)
            .font(.system(size: 11.5))
    }

    // MARK: - Whole system

    @ViewBuilder
    private func start(_ graph: FlowGraph) -> some View {
        TextField("Find a screen, endpoint or table", text: $query)
            .textFieldStyle(.roundedBorder)
            .font(.system(size: 11.5))
        if !query.trimmingCharacters(in: .whitespaces).isEmpty {
            results(graph)
        } else {
            section("Impact of changes") {
                Picker("", selection: Binding(get: { state.scope }, set: { state.setScope($0) })) {
                    ForEach(DataFlowState.Scope.allCases, id: \.self) { Text($0.label).tag($0) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .controlSize(.small)
                if let text = changesNote { paragraph(text) }
            }
            if let impact = state.impact {
                changeList(graph)
                onlyLitToggle
                impactList(graph, impact)
            } else {
                overview(graph)
            }
        }
    }

    private var changesNote: String? {
        if state.scope == .off { return nil }
        if state.isReadingChanges { return "Reading changes…" }
        if let error = state.changesError { return error }
        guard let changed = state.changed else { return nil }
        if changed.files.isEmpty {
            return changed.unknown == 0 ? "No changes here." : "\(plural(changed.unknown, "changed file")), none of them code that data flows through."
        }
        return changed.unknown == 0 ? nil : "\(plural(changed.unknown, "more changed file is", "more changed files are")) not code, or a test."
    }

    @ViewBuilder
    private func results(_ graph: FlowGraph) -> some View {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        let nodes = graph.nodes.filter { "\(graph.title($0)) \($0.items.joined(separator: " "))".lowercased().contains(q) }.prefix(12)
        let endpoints = graph.flow.endpoints.filter { "\($0.method) \($0.path) \($0.handler)".lowercased().contains(q) }.prefix(30)
        if nodes.isEmpty && endpoints.isEmpty { paragraph("Nothing found.") }
        VStack(alignment: .leading, spacing: 3) {
            ForEach(Array(nodes)) { n in
                FlowRow(color: FlowPalette.project(n.project), name: graph.title(n), action: { state.select(n.id) }, theme: theme)
            }
            ForEach(Array(endpoints.enumerated()), id: \.offset) { _, e in
                FlowRow(
                    color: FlowPalette.project(graph.flow.areas[graph.flow.files[e.file].area].project),
                    name: "\(e.method) \(e.path)",
                    isCode: true,
                    detail: "\(shortFile(graph.flow.files[e.file].path)):\(e.line)",
                    action: { state.select(graph.nodeOfFile[e.file]) },
                    theme: theme
                )
            }
        }
    }

    private struct ProjectPair: Identifiable {
        let from: Int
        let to: Int
        let count: Int
        var id: String { "\(from)>\(to)" }
    }

    private func projectPairs(_ flow: DataFlow) -> [ProjectPair] {
        func project(_ file: Int) -> Int { flow.areas[flow.files[file].area].project }
        return Dictionary(grouping: flow.calls) { [project($0.file), project(flow.endpoints[$0.endpoint].file)] }
            .filter { $0.key[0] != $0.key[1] }
            .map { ProjectPair(from: $0.key[0], to: $0.key[1], count: $0.value.count) }
            .sorted { ($1.count, $0.id) < ($0.count, $1.id) }
    }

    @ViewBuilder
    private func overview(_ graph: FlowGraph) -> some View {
        let flow = graph.flow
        let busiest = graph.nodes.filter { $0.column == 2 && $0.kind == .area }.sorted { ($1.weight, $0.id) < ($0.weight, $1.id) }.prefix(6)
        section("At a glance") {
            paragraph(
                "\(plural(flow.calls.count, "call")) in the code reach \(plural(flow.endpoints.count - graph.uncalled, "endpoint"))."
                    + (graph.uncalled == 0 ? "" : " \(plural(graph.uncalled, "endpoint has", "endpoints have")) no caller in this workspace.")
            )
            ForEach(projectPairs(flow)) { p in
                FlowRow(
                    color: FlowPalette.project(p.from),
                    name: "\(flow.projects[p.from].name) → \(flow.projects[p.to].name)",
                    tag: plural(p.count, "call"),
                    theme: theme
                )
            }
            if flow.truncated { paragraph("This workspace is very large, so not every file was read.") }
        }
        if !busiest.isEmpty {
            section("Most used parts of the API") {
                ForEach(Array(busiest)) { n in
                    FlowRow(
                        color: FlowPalette.project(n.project),
                        name: graph.title(n),
                        tag: plural(Int(n.weight.rounded()), "call"),
                        action: { state.select(n.id) },
                        theme: theme
                    )
                }
            }
        }
    }

    // MARK: - A selected part

    private func header(_ graph: FlowGraph, _ node: FlowNode) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Button(action: { state.select(nil) }) {
                Label("Whole system", systemImage: "arrow.left").font(.system(size: 11, weight: .semibold))
            }
            .buttonStyle(.plain)
            .foregroundColor(Color(hex: accent))
            Text(node.name).font(.system(size: 16, weight: .bold)).foregroundColor(Color(hex: theme.textPrimaryHex))
            paragraph(node.project < 0 ? "Database or service" : "\(graph.flow.projects[node.project].name) · \(plural(node.files.count, "file"))")
            if !node.files.isEmpty {
                Button(state.whatIf ? "Back to its data flow" : "What if I change this?") { state.setWhatIf(!state.whatIf) }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
            }
        }
    }

    @ViewBuilder
    private func details(_ graph: FlowGraph, _ node: FlowNode) -> some View {
        let flow = graph.flow
        let callsOut = flow.calls.filter { graph.nodeOfFile[$0.file] == node.id }
        let endpoints = flow.endpoints.indices.filter { graph.nodeOfFile[flow.endpoints[$0].file] == node.id }
        others(graph, node, "Data comes from", arriving: true, [.call], showsCalls: true)
        others(graph, node, "Used by", arriving: true, [.data, .uses, .package])
        others(graph, node, "Data goes to", arriving: false, [.call, .data, .uses])
        others(graph, node, "Shared packages it uses", arriving: false, [.package])
        if !node.items.isEmpty {
            section("Tables") {
                ForEach(node.items, id: \.self) { FlowRow(color: FlowPalette.project(-1), name: $0, isCode: true, theme: theme) }
            }
        }
        if !callsOut.isEmpty {
            section("Calls it makes") {
                ForEach(callsOut, id: \.self) { c in callRow(graph, c) }
            }
        }
        if !endpoints.isEmpty { endpointList(graph, node, endpoints) }
    }

    private func others(
        _ graph: FlowGraph, _ node: FlowNode, _ title: String, arriving: Bool, _ kinds: Set<FlowLink.Kind>, showsCalls: Bool = false
    ) -> some View {
        let links = graph.links.filter { (arriving ? $0.to : $0.from) == node.id && kinds.contains($0.kind) }
            .sorted { ($1.count, $0.id) < ($0.count, $1.id) }
        let list = links.compactMap { l in
            graph.nodes.first { $0.id == (arriving ? l.from : l.to) }.map { (node: $0, count: l.count) }
        }
        return Group {
            if !list.isEmpty {
                section(title) {
                    ForEach(list, id: \.node.id) { other, count in
                        FlowRow(
                            color: FlowPalette.project(other.project),
                            name: graph.title(other),
                            tag: showsCalls ? plural(count, "call") : nil,
                            action: { state.select(other.id) },
                            theme: theme
                        )
                    }
                }
            }
        }
    }

    private func callRow(_ graph: FlowGraph, _ c: FlowCall) -> some View {
        let flow = graph.flow
        let e = flow.endpoints[c.endpoint]
        return FlowRow(
            color: FlowPalette.project(flow.areas[flow.files[e.file].area].project),
            name: "\(e.method) \(e.path)",
            isCode: true,
            detail: "from \(shortFile(flow.files[c.file].path)):\(c.line)",
            hint: "Handled by \(flow.files[e.file].path):\(e.line)",
            action: { state.select(graph.nodeOfFile[e.file]) },
            theme: theme
        )
    }

    private func endpointList(_ graph: FlowGraph, _ node: FlowNode, _ endpoints: [Int]) -> some View {
        let flow = graph.flow
        let callers = Dictionary(grouping: flow.calls.filter { graph.nodeOfFile[$0.file] != node.id }, by: \.endpoint)
        let ordered = endpoints.sorted { (callers[$1]?.count ?? 0, $0) < (callers[$0]?.count ?? 0, $1) }
        return section("Its endpoints") {
            ForEach(ordered, id: \.self) { i in
                let e = flow.endpoints[i]
                let places = (callers[i] ?? []).map { "\(shortFile(flow.files[$0.file].path)):\($0.line)" }
                FlowRow(
                    color: FlowPalette.project(node.project),
                    name: "\(e.method) \(e.path)",
                    isCode: true,
                    detail: places.isEmpty ? "no caller found" : places.joined(separator: ", "),
                    hint: "\(flow.files[e.file].path):\(e.line)",
                    theme: theme
                )
            }
        }
    }

    // MARK: - Impact

    /// Every change with how far it reaches; choosing one shows only that impact.
    private func changeList(_ graph: FlowGraph) -> some View {
        section(state.reach.count > 1 ? "Changes, widest reach first. Choose one to see only its impact." : "Change") {
            ForEach(state.reach) { c in
                let files = c.files.map { graph.flow.files[$0].path }
                FlowRow(
                    color: FlowPalette.impact(0),
                    name: graph.areaTitle(c.area),
                    detail: shortFile(files[0]) + (files.count > 1 ? " and \(files.count - 1) more" : ""),
                    tag: c.reach == 0 ? "nothing else" : "reaches \(c.reach)",
                    hint: files.joined(separator: "\n"),
                    isActive: state.onlyChange == c.area,
                    action: { state.setOnlyChange(state.onlyChange == c.area ? nil : c.area) },
                    theme: theme
                )
            }
        }
    }

    private func verdict(_ graph: FlowGraph, _ impact: FlowImpact, _ reached: [AffectedArea]) -> String {
        if reached.isEmpty { return "Nothing else in this workspace depends on it." }
        let projects = Set(reached.map { graph.flow.areas[$0.area].project }).count
        let endpoints = Set(impact.calls.map { graph.flow.calls[$0].endpoint }).count
        return "\(plural(reached.count, "part")) of \(plural(projects, "project")) can be affected"
            + (endpoints == 0 ? "." : ", through \(plural(endpoints, "endpoint")).")
    }

    private func reason(_ flow: DataFlow, _ a: AffectedArea) -> String {
        let place = shortFile(flow.files[a.file].path)
        switch a.impact.how {
        case .calls(let i):
            let e = flow.endpoints[flow.calls[i].endpoint]
            return "\(place):\(flow.calls[i].line) calls \(e.method) \(e.path)"
        case .reads(let i):
            return "\(place) reads the table \(flow.tables[flow.tableUses[i].table])"
        case .imports, .changed:
            return a.impact.via.map { "\(place) uses \(shortFile(flow.files[$0].path))" } ?? place
        }
    }

    @ViewBuilder
    private func impactList(_ graph: FlowGraph, _ impact: FlowImpact) -> some View {
        let reached = impact.areas.filter { $0.impact.distance > 0 }
        Text(verdict(graph, impact, reached))
            .font(.system(size: 12, weight: .semibold))
            .foregroundColor(Color(hex: theme.textPrimaryHex))
            .fixedSize(horizontal: false, vertical: true)
        if !reached.isEmpty {
            section("Can be affected, closest first") {
                ForEach(Array(reached.prefix(Self.maxListed))) { a in
                    FlowRow(
                        color: FlowPalette.impact(a.impact.distance),
                        name: graph.areaTitle(a.area),
                        detail: reason(graph.flow, a),
                        tag: plural(a.impact.distance, "step"),
                        hint: graph.flow.files[a.file].path,
                        action: a.nodeId.map { id in { state.select(id) } },
                        theme: theme
                    )
                }
                if reached.count > Self.maxListed { paragraph("and \(reached.count - Self.maxListed) more") }
            }
        }
    }
}
