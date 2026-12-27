import AppKit
import dCosmosCore
import SwiftUI

@main
struct dCosmosApp: App {
    @StateObject private var store = ObservatoryStore()

    init() {
        let args = CommandLine.arguments
        let cwd = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)

        if args.contains("--mcp-stdio") {
            McpStdioServer.run(repoURL: cwd)
            exit(0)
        }
        if args.contains("--doctor") || args.contains("--check") {
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: cwd)
            var graph = PolyglotExtractor.buildBlueprintGraph(repoRoot: cwd.path, facts: scan.facts, lens: .c4Container)
            let rules = DocsEngine.loadRules(at: cwd)
            let violations = DocsEngine.evaluateRules(graph: &graph, rules: rules)
            let docs = DocsEngine.scanDocs(at: cwd, facts: scan.facts)
            let report = DocsEngine.buildDoctorReport(repoURL: cwd, scan: scan, docs: docs, ruleViolations: violations)
            print("dCosmos macOS Check: health=\(report.healthScore)% nodes=\(graph.nodes.count) docs=\(docs.count) drifted=\(report.driftedBlocks) brokenRefs=\(report.brokenRefCount) ruleViolations=\(violations)")
            exit(violations > 0 ? 1 : 0)
        }
        if args.contains("--sync") {
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: cwd)
            let docs = DocsEngine.scanDocs(at: cwd, facts: scan.facts)
            var updated = 0
            for d in docs where d.managedBlockCount > 0 {
                updated += DocsEngine.applyDocSync(at: cwd, docRelPath: d.relPath, facts: scan.facts)
            }
            let report = SystemDigestAndNotes.syncImpactedArtifacts(projectPaths: [cwd.path], archRepoURL: cwd)
            print("dCosmos macOS Sync: updatedBlocks=\(updated) digest=\(report.digestPath ?? "none")")
            exit(0)
        }
        if args.contains("--diff") {
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: cwd)
            let diff = DocsEngine.computeBlueprintDiff(at: cwd, baseRef: "HEAD", currentFacts: scan.facts)
            print("dCosmos Diff (HEAD): +\(diff.addedNodeIds.count) added, ~\(diff.modifiedNodeIds.count) modified")
            exit(0)
        }
        if args.contains("--export") {
            let (graph, _) = PolyglotExtractor.scanWorkspace(at: cwd)
            if args.contains("--svg") {
                print(MermaidCodec.renderSVG(graph: graph, darkMode: !args.contains("--light")))
            } else {
                print(MermaidCodec.emitMermaid(graph: graph, syncId: "macos-export"))
            }
            exit(0)
        }
        if args.contains("--hooks") {
            let mode = args.contains("post-commit") ? "post-commit" : "pre-push"
            if let rel = try? DocsEngine.installRepoHook(at: cwd, mode: mode) {
                print("Installed Git hook: \(rel)")
                exit(0)
            }
            exit(1)
        }
        if let idx = args.firstIndex(of: "--search"), idx + 1 < args.count {
            let q = args[idx + 1]
            let hits = SystemSearchEngine.searchRepo(at: cwd, query: q, limit: 20)
            for h in hits {
                print("[\(h.zone.uppercased())] (\(h.kind)) \(h.title) — \(h.subtitle)")
            }
            exit(0)
        }
    }

    var body: some Scene {
        WindowGroup("dCosmos") {
            ObservatoryView()
                .environmentObject(store)
                .frame(minWidth: 980, minHeight: 640)
        }
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("New Docs Project…") {
                    store.addProjectInitialTab = .create
                    store.addProjectOpen = true
                }
                .keyboardShortcut("n", modifiers: .command)

                Button("Open Project Folder…") {
                    store.addProjectInitialTab = .open
                    store.addProjectOpen = true
                }
                .keyboardShortcut("o", modifiers: .command)
            }
            CommandMenu("Observatory") {
                Button("Command Palette & Omni-Search…") { store.commandPaletteOpen = true }
                    .keyboardShortcut("k", modifiers: .command)
                Button("Toggle Workspaces Sidebar") { store.sidebarOpen.toggle() }
                    .keyboardShortcut("b", modifiers: .command)
                Button("Toggle Zen Blueprint Zoom") { store.zenZoom.toggle() }
                    .keyboardShortcut("z", modifiers: [.command, .shift])
                Button("Back") { store.goBack() }
                    .keyboardShortcut(.leftArrow, modifiers: .option)
                Divider()
                Button("System Architecture Overview") { store.resetSystemToTop() }
                Button("Docs Doctor") { store.doctorOpen = true }
                Button("Git Hooks & CI/CD") { store.ciHooksOpen = true }
                Button("Debug & Agent Console") { store.debugConsoleOpen.toggle() }
                Divider()
                Button("Check for Updates…") { Task { await store.checkForUpdates(manual: true) } }
                if let rel = store.updateStatus.availableRelease {
                    Button("Install Update v\(rel.version) & Restart") {
                        Task { await store.installAvailableUpdate() }
                    }
                }
                Divider()
                Button("Settings & Themes…") { store.settingsOpen = true }
                    .keyboardShortcut(",", modifiers: .command)
            }
        }

        WindowGroup("dCosmos Canvas", for: DetachedCanvasPayload.self) { $payload in
            if let payload {
                DetachedCanvasWindowView(payload: payload)
                    .environmentObject(store)
                    .frame(minWidth: 760, minHeight: 540)
            }
        }

        WindowGroup("dCosmos System View", for: DetachedSystemPayload.self) { $payload in
            if let payload {
                DetachedSystemWindowView(payload: payload)
                    .environmentObject(store)
                    .frame(minWidth: 840, minHeight: 580)
            }
        }

        WindowGroup("dCosmos Doc Reader", for: DetachedDocPayload.self) { $payload in
            if let payload {
                DetachedDocWindowView(payload: payload)
                    .environmentObject(store)
                    .frame(minWidth: 720, minHeight: 580)
            }
        }

        MenuBarExtra("dCosmos", systemImage: "point.3.connected.trianglepath.dotted") {
            Text("dCosmos Observatory")
                .font(.headline)
            Text("Active Agents: \(store.agents.count)")
            Text("Docs Indexed: \(store.docs.count)")
            if let score = store.doctor?.healthScore {
                Text("Health Score: \(score)%")
            }
            Divider()
            Button("Refresh Active Workspace") { store.refreshActiveRepo() }
            Button("Sync Impacted & System Digest") { store.syncImpactedArtifacts() }
            if let rel = store.updateStatus.availableRelease {
                Button("Update to v\(rel.version) & Restart") {
                    Task { await store.installAvailableUpdate() }
                }
            } else {
                Button("Check for Updates…") {
                    Task { await store.checkForUpdates(manual: true) }
                }
            }
            Divider()
            Button("Quit") { NSApplication.shared.terminate(nil) }
        }
    }
}
