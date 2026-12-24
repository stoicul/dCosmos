import AppKit
import dCosmosCore
import SwiftUI

@main
struct dCosmosApp: App {
    @StateObject private var store = ObservatoryStore()

    init() {
        let args = CommandLine.arguments
        let cwd = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
        if args.contains("--doctor") || args.contains("--check") {
            let (graph, docs) = PolyglotExtractor.scanWorkspace(at: cwd)
            print("dCosmos macOS Check: nodes=\(graph.nodes.count) docs=\(docs.count)")
            exit(0)
        }
        if args.contains("--sync") {
            let (graph, _) = PolyglotExtractor.scanWorkspace(at: cwd)
            print(MermaidCodec.emitMermaid(graph: graph, syncId: "macos-sync"))
            exit(0)
        }
        if args.contains("--mcp-stdio") {
            McpStdioServer.run(repoURL: cwd)
            exit(0)
        }
    }

    var body: some Scene {
        WindowGroup("dCosmos") {
            ObservatoryView()
                .environmentObject(store)
                .frame(minWidth: 960, minHeight: 620)
        }
        MenuBarExtra("dCosmos", systemImage: "point.3.connected.trianglepath.dotted") {
            Text("dCosmos Observatory")
                .font(.headline)
            Text("Active Agents: \(store.agents.count)")
            Text("Docs Indexed: \(store.docs.count)")
            Divider()
            Button("Quit") { NSApplication.shared.terminate(nil) }
        }
    }
}
