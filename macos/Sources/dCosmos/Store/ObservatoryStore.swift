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
    @Published var newProjectOpen: Bool = false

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

    func createProject(parentURL: URL, name: String, template: String, initGit: Bool) throws {
        let fm = FileManager.default
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanName.isEmpty, !cleanName.contains("/"), !cleanName.contains("..") else {
            throw NSError(domain: "dCosmos", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid project name"])
        }
        let target = parentURL.appendingPathComponent(cleanName, isDirectory: true)
        try fm.createDirectory(at: target, withIntermediateDirectories: true)

        let config = """
        version = 1
        anchor_storage = "inline"
        docs_roots = ["docs", "src/content/docs", "README.md", "ARCHITECTURE.md"]
        """
        let dcosmosDir = target.appendingPathComponent(".dcosmos", isDirectory: true)
        try fm.createDirectory(at: dcosmosDir, withIntermediateDirectories: true)
        try config.write(to: dcosmosDir.appendingPathComponent("config.toml"), atomically: true, encoding: .utf8)

        if template == "astro-starlight" {
            let docsDir = target.appendingPathComponent("src/content/docs", isDirectory: true)
            try fm.createDirectory(at: docsDir, withIntermediateDirectories: true)
            let archMdx = """
            ---
            title: System Architecture
            description: Live architecture blueprint synced by dCosmos.
            ---

            ```mermaid
            flowchart LR
                %% @dcosmos-sync id="overview" lens="c4-container"
                client("Client App") --> core["Core Engine"]
            ```
            """
            try archMdx.write(to: docsDir.appendingPathComponent("architecture.mdx"), atomically: true, encoding: .utf8)
        } else {
            let docsDir = target.appendingPathComponent("docs", isDirectory: true)
            try fm.createDirectory(at: docsDir, withIntermediateDirectories: true)
            let archMd = """
            # \(cleanName) — System Architecture

            ```mermaid
            flowchart LR
                %% @dcosmos-sync id="overview" lens="c4-container"
                client("Client App") --> core["Core Engine"]
            ```
            """
            try archMd.write(to: docsDir.appendingPathComponent("architecture.md"), atomically: true, encoding: .utf8)
        }

        if initGit && !fm.fileExists(atPath: target.appendingPathComponent(".git").path) {
            _ = GitWorktreeReader.runGit(at: target, args: ["init", "-b", "main"])
        }
        openRepo(target)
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
