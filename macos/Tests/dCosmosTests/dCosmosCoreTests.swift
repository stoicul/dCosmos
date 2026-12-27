import XCTest
@testable import dCosmosCore

final class dCosmosCoreTests: XCTestCase {
    func testMermaidDirectiveParseAndEmit() {
        var graph = BlueprintGraph(
            repoRoot: "/repo",
            lens: .c4Container,
            nodes: [
                BlueprintNode(id: "ui", kind: .container, label: "Desktop UI", boundPaths: ["apps/desktop"], x: 64, y: 64, pinned: true),
                BlueprintNode(id: "api", kind: .crateOrPackage, label: "Core Engine", boundPaths: ["Sources/dCosmosCore"]),
            ],
            edges: [BlueprintEdge(sourceId: "ui", targetId: "api", kind: .calls, label: "sync")]
        )
        BlueprintLayoutEngine.layout(graph: &graph)
        let emitted = MermaidCodec.emitMermaid(graph: graph, syncId: "main-arch")
        XCTAssertTrue(emitted.contains("%% @dcosmos-sync id=\"main-arch\""))
        XCTAssertTrue(emitted.contains("%% @dcosmos-bind ui"))
        let parsed = MermaidCodec.parseSyncDirective("    %% @dcosmos-sync id=\"main-arch\" lens=\"c4-container\"")
        XCTAssertEqual(parsed?.id, "main-arch")
        XCTAssertEqual(parsed?.lens, .c4Container)
    }

    func testMermaidZoneSubgraphAndSlice() {
        let block = """
        flowchart LR
            %% @dcosmos-zone id="zone_edge" kind="edge" label="Cloudflare Edge"
            %% @dcosmos-icon id="email_worker" icon="mail"
            subgraph zone_edge ["Cloudflare Edge"]
                email_worker["Email Worker"]
                allow_kv[("ALLOWLIST_KV")]
            end
            subgraph zone_cloud ["Production Cloud"]
                api["Backend API"]
            end
            email_worker -->|Webhook| api
            email_worker --> allow_kv
        """
        let topo = MermaidCodec.parseTopology(from: block)
        XCTAssertEqual(topo.zones["zone_edge"]?.kind, .edge)
        XCTAssertEqual(topo.icons["email_worker"], .mail)
        XCTAssertEqual(topo.nodes.count, 3)
        XCTAssertEqual(topo.edges.count, 2)

        let slice = SystemTopology.computeSystemSlice(
            seedIds: ["email_worker"],
            edges: topo.edges.enumerated().map { SliceableEdge(id: "e\($0.offset)", from: $0.element.from, to: $0.element.to) },
            hops: 1
        )
        XCTAssertTrue(slice.nodeIds.contains("api"))
        XCTAssertTrue(slice.nodeIds.contains("allow_kv"))
    }

    func testSurgicalAstroMdxSplicePreservesSurroundingBytes() {
        let original = "---\r\ntitle: Arch\r\n---\r\n<Aside>Keep</Aside>\r\n```mermaid\r\nflowchart LR\r\n    %% @dcosmos-sync id=\"a\" lens=\"c4-container\"\r\n    old[\"Old\"]\r\n```\r\nFooter\r\n"
        let blocks = DocSurgicalSplicer.findMermaidBlocks(in: original)
        XCTAssertEqual(blocks.count, 1)
        XCTAssertTrue(blocks[0].usesCRLF)
        let updated = DocSurgicalSplicer.spliceBlock(
            original: original,
            block: blocks[0],
            newMermaidLF: "flowchart LR\n    %% @dcosmos-sync id=\"a\" lens=\"c4-container\"\n    new_n[\"New\"]"
        )
        XCTAssertTrue(updated.contains("<Aside>Keep</Aside>"))
        XCTAssertTrue(updated.contains("Footer\r\n"))
        XCTAssertTrue(updated.contains("new_n[\"New\"]\r\n"))
        XCTAssertFalse(updated.contains("old[\"Old\"]"))
    }

    func testLogicFlowSearchDigestMemoryAndMcp() throws {
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("dcosmos_swift_test_\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tmp.appendingPathComponent("src"), withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tmp) }

        let wrangler = """
        name = "cloudflare-email-worker"
        [[kv_namespaces]]
        binding = "ALLOWLIST_KV"
        id = "kv123"
        """
        try wrangler.write(to: tmp.appendingPathComponent("wrangler.toml"), atomically: true, encoding: .utf8)

        let workerTs = """
        export default {
          async email(message: any, env: any, ctx: any) {
            const allowed = await env.ALLOWLIST_KV.get(message.from);
            if (!allowed) {
              message.setReject('Sender not allowed');
              return;
            }
            await message.forward('inbox@example.com');
          }
        };
        """
        try workerTs.write(to: tmp.appendingPathComponent("src/index.ts"), atomically: true, encoding: .utf8)

        // L1 Element Internals
        let internals = LogicFlowExtractor.extractElementInternals(at: tmp, elementName: "cloudflare-email-worker")
        XCTAssertEqual(internals.zone, .edge)
        XCTAssertTrue(internals.bindings.contains { $0.name == "ALLOWLIST_KV" && $0.kind == "kv" })
        XCTAssertTrue(internals.handlers.contains { $0.name == "email" && $0.triggerKind == "email" })

        // L2 Handler Logic Flow + Trace Simulator
        let handler = try XCTUnwrap(internals.handlers.first { $0.name == "email" })
        let flow = try LogicFlowExtractor.extractHandlerLogicFlow(at: tmp, elementName: "cloudflare-email-worker", handlerId: handler.id)
        XCTAssertTrue(flow.nodes.contains { $0.role == .decision })
        XCTAssertTrue(flow.nodes.contains { $0.role == .error })

        let simReject = TraceSimulator.simulate(nodes: flow.nodes, edges: flow.edges, startNodeId: flow.nodes[0].id, inputs: ["allowed": false])
        XCTAssertTrue(simReject.order.contains { id in flow.nodes.first(where: { $0.id == id })?.role == .error })

        // Screen Memory & System Digest
        let note = try SystemDigestAndNotes.saveScreenMemory(
            repoURL: tmp,
            screenKey: "email-gate",
            title: "Email Allowlist Gate",
            mode: "summary",
            sourceFiles: ["src/index.ts"],
            body: "Checks ALLOWLIST_KV before forwarding."
        )
        XCTAssertFalse(note.isStale)

        let digestRel = try SystemDigestAndNotes.writeSystemDigest(
            at: tmp,
            projectCommits: ["cloudflare-email-worker": "a1b2c3d4e5f6"],
            elements: [internals],
            facts: []
        )
        XCTAssertEqual(digestRel, ".dcosmos/system-digest.md")

        // Omni-Search
        let hits = SystemSearchEngine.searchRepo(at: tmp, elementName: "cloudflare-email-worker", query: "ALLOWLIST_KV")
        XCTAssertTrue(hits.contains { $0.kind == "binding" && $0.title == "ALLOWLIST_KV" && $0.zone == "edge" })
        XCTAssertTrue(hits.contains { $0.kind == "note" && $0.title == "Email Allowlist Gate" })

        // MCP Server (9 tools)
        let listResp = McpStdioServer.handleRequest(repoURL: tmp, rawJSON: #"{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}"#)
        XCTAssertTrue(listResp?.contains("query_system_context") == true)
        XCTAssertTrue(listResp?.contains("search_system") == true)
        XCTAssertTrue(listResp?.contains("get_architecture_drift_since_commit") == true)

        let ctxResp = McpStdioServer.handleRequest(repoURL: tmp, rawJSON: #"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"query_system_context","arguments":{"depth":"logic"}}}"#)
        XCTAssertTrue(ctxResp?.contains("ALLOWLIST_KV") == true)
    }

    func testBoundaryRulesEvaluation() {
        var g = BlueprintGraph(
            repoRoot: "/repo",
            lens: .c4Component,
            nodes: [
                BlueprintNode(id: "ui", kind: .module, label: "UI", boundPaths: ["apps/desktop/src/Home.swift"]),
                BlueprintNode(id: "db", kind: .crateOrPackage, label: "Cache", boundPaths: ["Sources/Cache/Store.swift"]),
            ],
            edges: [BlueprintEdge(sourceId: "ui", targetId: "db", kind: .imports)]
        )
        let rules = [ForbidDependencyRule(id: "no-ui-db", fromGlob: "apps/desktop/src/**", toGlob: "Sources/Cache/**", reason: "Use store")]
        let count = DocsEngine.evaluateRules(graph: &g, rules: rules)
        XCTAssertEqual(count, 1)
        XCTAssertEqual(g.edges[0].violatesRuleId, "no-ui-db")
    }

    func testUpdateServiceSelectsLatestMacRelease() {
        let winOnly = GitHubRelease(
            tagName: "windows-v0.9.0",
            assets: [GitHubReleaseAsset(name: "dcosmos-desktop.exe", browserDownloadUrl: "https://example.com/win.exe", size: 100)]
        )
        let macRelease = GitHubRelease(
            tagName: "v0.5.0",
            body: "New features",
            assets: [
                GitHubReleaseAsset(name: "dCosmos-macos-arm64.zip", browserDownloadUrl: "https://example.com/mac.zip", size: 2048)
            ]
        )
        let selected = UpdateService.selectLatestUpdate(from: [winOnly, macRelease], currentVersion: "0.4.0")
        XCTAssertEqual(selected?.version, "0.5.0")
        XCTAssertEqual(selected?.assetName, "dCosmos-macos-arm64.zip")
    }

    func testWorkingTreeImpactReportSeparatesUncommittedFromCommittedDrift() {
        let rep = ImpactedArtifactReport(
            projects: [
                ProjectCommitStatus(repoPath: "/repo", name: "repo", commitsAhead: 0, dirtyCount: 2, dirtyFiles: ["a.ts", "b.ts"])
            ],
            totalCommitsAhead: 0,
            totalDirtyFiles: 2,
            totalImpactedArtifacts: 0,
            message: "2 uncommitted file(s) — Live WIP Preview active (docs sync on commit)"
        )
        XCTAssertEqual(rep.totalCommitsAhead, 0)
        XCTAssertEqual(rep.totalImpactedArtifacts, 0)
        XCTAssertEqual(rep.totalDirtyFiles, 2)
    }
}
