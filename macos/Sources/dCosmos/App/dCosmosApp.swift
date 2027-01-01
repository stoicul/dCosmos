import AppKit
import dCosmosCore
import SwiftUI

@main
struct dCosmosApp: App {
    @StateObject private var store = ObservatoryStore()

    init() {
        let args = CommandLine.arguments
        let repoURL: URL
        if let repoIdx = args.firstIndex(of: "--repo"), repoIdx + 1 < args.count {
            repoURL = URL(fileURLWithPath: args[repoIdx + 1])
        } else {
            repoURL = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
        }

        if args.contains("--mcp-stdio") {
            McpStdioServer.run(repoURL: repoURL)
            exit(0)
        }
        if args.contains("probe") || args.contains("--probe") {
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: repoURL)
            let docs = DocsEngine.scanDocs(at: repoURL, facts: scan.facts)
            let branch = GitWorktreeReader.currentBranch(at: repoURL) ?? "detached"
            print("sCosmos probe: repo=\(repoURL.path) branch=\(branch) files=\(scan.facts.count) docs=\(docs.count) cacheHits=\(scan.cacheHits)")
            exit(0)
        }
        if args.contains("--doctor") || args.contains("--check") || args.contains("check") {
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: repoURL)
            var graph = PolyglotExtractor.buildBlueprintGraph(repoRoot: repoURL.path, facts: scan.facts, lens: .c4Container)
            let rules = DocsEngine.loadRules(at: repoURL)
            let violations = DocsEngine.evaluateRules(graph: &graph, rules: rules)
            let docs = DocsEngine.scanDocs(at: repoURL, facts: scan.facts)
            let report = DocsEngine.buildDoctorReport(repoURL: repoURL, scan: scan, docs: docs, ruleViolations: violations)
            print("sCosmos macOS Check: health=\(report.healthScore)% nodes=\(graph.nodes.count) docs=\(docs.count) drifted=\(report.driftedBlocks) brokenRefs=\(report.brokenRefCount) ruleViolations=\(violations)")
            let failOnDrift = args.contains("--ci")
            exit((violations > 0 || (failOnDrift && report.driftedBlocks > 0)) ? 1 : 0)
        }
        if args.contains("--sync") || args.contains("sync") {
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: repoURL)
            let docs = DocsEngine.scanDocs(at: repoURL, facts: scan.facts)
            let writeChanges = args.contains("--write")
            if writeChanges {
                var updated = 0
                for d in docs where d.managedBlockCount > 0 {
                    updated += DocsEngine.applyDocSync(at: repoURL, docRelPath: d.relPath, facts: scan.facts)
                }
                let report = SystemDigestAndNotes.syncImpactedArtifacts(projectPaths: [repoURL.path], archRepoURL: repoURL)
                print("sCosmos macOS Sync (write): updatedBlocks=\(updated) digest=\(report.digestPath ?? "none")")
            } else {
                var pending = 0
                for d in docs where d.managedBlockCount > 0 {
                    pending += DocsEngine.previewDocSync(at: repoURL, docRelPath: d.relPath, facts: scan.facts).filter { $0.changed }.count
                }
                print("sCosmos macOS Sync (dry-run): pendingBlocks=\(pending) (pass --write to apply)")
            }
            exit(0)
        }
        if args.contains("--diff") || args.contains("diff") {
            let baseRef: String
            if let bIdx = args.firstIndex(of: "--base"), bIdx + 1 < args.count {
                baseRef = args[bIdx + 1]
            } else {
                baseRef = "HEAD"
            }
            let format: String
            if let fIdx = args.firstIndex(of: "--format"), fIdx + 1 < args.count {
                format = args[fIdx + 1].lowercased()
            } else {
                format = "text"
            }
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: repoURL)
            let diff = DocsEngine.computeBlueprintDiff(at: repoURL, baseRef: baseRef, currentFacts: scan.facts)
            var graph = PolyglotExtractor.buildBlueprintGraph(repoRoot: repoURL.path, facts: scan.facts, lens: .c4Container)
            DocsEngine.mergeDiff(diff, into: &graph)
            BlueprintLayoutEngine.layout(graph: &graph)

            switch format {
            case "json":
                if let data = try? JSONEncoder().encode(diff), let str = String(data: data, encoding: .utf8) {
                    print(str)
                }
            case "mermaid":
                print(MermaidCodec.emitMermaid(graph: graph, syncId: "diff-\(baseRef)"))
            case "svg":
                print(MermaidCodec.renderSVG(graph: graph, darkMode: !args.contains("--light")))
            case "markdown":
                var md = "### sCosmos Architecture Diff (`\(baseRef)`)\n\n"
                md += "- **Added:** \(diff.addedNodeIds.count)\n"
                md += "- **Modified:** \(diff.modifiedNodeIds.count)\n"
                md += "- **Removed:** \(diff.removedNodes.count)\n"
                if !diff.contractDeltas.isEmpty {
                    md += "\n| Node | Delta |\n| :--- | :--- |\n"
                    for (k, v) in diff.contractDeltas.sorted(by: { $0.key < $1.key }) {
                        md += "| `\(k)` | \(v) |\n"
                    }
                }
                print(md)
            default:
                print("sCosmos Diff (\(baseRef)): +\(diff.addedNodeIds.count) added, ~\(diff.modifiedNodeIds.count) modified, -\(diff.removedNodes.count) removed")
            }
            exit(0)
        }
        if args.contains("--digest") || args.contains("digest") {
            let report = SystemDigestAndNotes.syncImpactedArtifacts(projectPaths: [repoURL.path], archRepoURL: repoURL)
            print("sCosmos Digest: \(report.digestPath ?? "none") — \(report.message)")
            exit(0)
        }
        if args.contains("--export") || args.contains("export") {
            let lens: DiagramLens
            if let lIdx = args.firstIndex(of: "--lens"), lIdx + 1 < args.count {
                lens = DiagramLens.fromDirective(args[lIdx + 1]) ?? .c4Container
            } else {
                lens = .c4Container
            }
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: repoURL)
            var graph = PolyglotExtractor.buildBlueprintGraph(repoRoot: repoURL.path, facts: scan.facts, lens: lens)
            BlueprintLayoutEngine.layout(graph: &graph)
            if args.contains("--svg") {
                print(MermaidCodec.renderSVG(graph: graph, darkMode: !args.contains("--light")))
            } else {
                print(MermaidCodec.emitMermaid(graph: graph, syncId: "macos-export"))
            }
            exit(0)
        }
        if args.contains("--hooks") {
            let mode = args.contains("post-commit") ? "post-commit" : "pre-push"
            if let rel = try? DocsEngine.installRepoHook(at: repoURL, mode: mode) {
                print("Installed Git hook: \(rel)")
                exit(0)
            }
            exit(1)
        }
        if let idx = args.firstIndex(of: "--search"), idx + 1 < args.count {
            let q = args[idx + 1]
            let hits = SystemSearchEngine.searchRepo(at: repoURL, query: q, limit: 20)
            for h in hits {
                print("[\(h.zone.uppercased())] (\(h.kind)) \(h.title) — \(h.subtitle)")
            }
            exit(0)
        }
    }

    var body: some Scene {
        WindowGroup("sCosmos") {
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

        WindowGroup("sCosmos Canvas", for: DetachedCanvasPayload.self) { $payload in
            if let payload {
                DetachedCanvasWindowView(payload: payload)
                    .environmentObject(store)
                    .preferredColorScheme(store.theme.isLight ? .light : .dark)
                    .frame(minWidth: 760, minHeight: 540)
            }
        }

        WindowGroup("sCosmos System View", for: DetachedSystemPayload.self) { $payload in
            if let payload {
                DetachedSystemWindowView(payload: payload)
                    .environmentObject(store)
                    .preferredColorScheme(store.theme.isLight ? .light : .dark)
                    .frame(minWidth: 840, minHeight: 580)
            }
        }

        WindowGroup("sCosmos Doc Reader", for: DetachedDocPayload.self) { $payload in
            if let payload {
                DetachedDocWindowView(payload: payload)
                    .environmentObject(store)
                    .preferredColorScheme(store.theme.isLight ? .light : .dark)
                    .frame(minWidth: 720, minHeight: 580)
            }
        }

        WindowGroup("sCosmos Journey Studio", for: DetachedJourneyPayload.self) { $payload in
            if let payload {
                JourneyStudioView(payload: payload)
                    .environmentObject(store)
                    .preferredColorScheme(store.theme.isLight ? .light : .dark)
                    .frame(minWidth: 1020, minHeight: 680)
            }
        }

        MenuBarExtra("sCosmos", systemImage: "point.3.connected.trianglepath.dotted") {
            Text("sCosmos Observatory")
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
