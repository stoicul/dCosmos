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
}
