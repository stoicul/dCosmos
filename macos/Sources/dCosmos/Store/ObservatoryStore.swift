import Foundation
import dCosmosCore
import SwiftUI

@MainActor
final class ObservatoryStore: ObservableObject {
    @Published var themeId: String = "dcosmos-observatory"
    @Published var activeRepoURL: URL?
    @Published var graph: BlueprintGraph = BlueprintGraph(repoRoot: "", lens: .c4Container)
    @Published var docs: [DocTargetSummary] = []
    @Published var agents: [AgentStreamOverlay] = []
    @Published var lens: DiagramLens = .c4Container
    @Published var selectedNodeId: String?
    @Published var sidebarOpen: Bool = true
    @Published var inspectorOpen: Bool = true
    @Published var zenZoom: Bool = false
    @Published var settingsOpen: Bool = false

    private var anchors: [String: AnchorCoordinate] = [:]
    private var watcher: WorkspaceWatcher?

    var theme: CosmosTheme {
        CosmosTheme.resolve(themeId)
    }

    func openRepo(_ url: URL) {
        activeRepoURL = url
        watcher?.stop()
        watcher = WorkspaceWatcher(repoURL: url) { [weak self] in
            Task { @MainActor in
                self?.refresh()
            }
        }
        watcher?.start()
        refresh()
    }

    func refresh() {
        guard let url = activeRepoURL else { return }
        var (scannedGraph, scannedDocs) = PolyglotExtractor.scanWorkspace(at: url, lens: lens)
        BlueprintLayoutEngine.layout(graph: &scannedGraph, anchors: anchors)

        let dirty = GitWorktreeReader.dirtyFiles(at: url)
        let branch = GitWorktreeReader.currentBranch(at: url) ?? "main"
        var streamList: [AgentStreamOverlay] = []
        if !dirty.isEmpty {
            let aid = "wt:\(slugIdentifier(branch))"
            var touched: [String] = []
            for i in scannedGraph.nodes.indices {
                if scannedGraph.nodes[i].boundPaths.contains(where: { bp in dirty.contains(where: { $0.hasPrefix(bp) || bp.hasPrefix($0) }) }) {
                    scannedGraph.nodes[i].activeAgentIds.append(aid)
                    scannedGraph.nodes[i].diffState = .modified
                    touched.append(scannedGraph.nodes[i].id)
                }
            }
            streamList.append(AgentStreamOverlay(
                agentId: aid,
                label: "Branch \(branch)",
                source: "worktree",
                worktreePath: url.path,
                branchName: branch,
                declaredIntent: "\(dirty.count) modified file(s)",
                touchedNodeIds: touched,
                dirtyFileCount: dirty.count
            ))
        }

        self.graph = scannedGraph
        self.docs = scannedDocs
        self.agents = streamList
    }

    func pinNode(id: String, x: Double, y: Double) {
        anchors[id] = AnchorCoordinate(x: x, y: y, pinned: true)
        if let idx = graph.nodes.firstIndex(where: { $0.id == id }) {
            graph.nodes[idx].x = x
            graph.nodes[idx].y = y
            graph.nodes[idx].pinned = true
        }
    }
}
