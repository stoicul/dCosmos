import XCTest
@testable import dCosmosCore

final class SystemMapTests: XCTestCase {
    private let diagram = """
    flowchart LR
      user["Household member"]
      subgraph vps["Production VPS"]
        proxy["Caddy"]
        subgraph compose["Docker Compose"]
          api["API"]
          pg[("PostgreSQL")]
        end
        backup[("Dumps")]
      end
      subgraph external["External services"]
        mail["Email"]
        maps["Maps"]
      end
      user --> proxy
      proxy --> api
      api --> pg
      pg --> backup
      api -->|"Error reporting"| mail
      ci -.-> compose
    """

    private func makeMap(_ parsed: ParsedMermaidTopology) -> SystemMap {
        SystemMap(
            nodes: parsed.nodes.map(\.id),
            groupOf: Dictionary(uniqueKeysWithValues: parsed.nodes.compactMap { n in n.subgraphId.map { (n.id, $0) } }),
            groups: parsed.subgraphs.map { MapGroup(id: $0.id, label: $0.label, parentId: $0.parentId, colorHex: "#fff") },
            edges: parsed.edges.map { ($0.from, $0.to) }
        )
    }

    func testReadsNestedFrames() {
        let parsed = MermaidCodec.parseTopology(from: diagram)
        XCTAssertEqual(parsed.subgraphs.map(\.parentId), [nil, "vps", nil])
        XCTAssertEqual(parsed.nodes.first { $0.id == "backup" }?.subgraphId, "vps")
        XCTAssertNil(parsed.edges.first { $0.to == "mail" }?.kind, "an error reporting service is not a failure")
    }

    func testMatchesProjectNamesAsWholeWords() {
        XCTAssertTrue(SystemTopology.hasWord("Next.js web app", "web"))
        XCTAssertTrue(SystemTopology.hasWord("The my-api service", "my-api"))
        XCTAssertFalse(SystemTopology.hasWord("webhook delivery", "web"))
        XCTAssertFalse(SystemTopology.hasWord("anything", "--"))
    }

    func testKeepsCardsInTheirFrameAndApart() throws {
        let map = makeMap(MermaidCodec.parseTopology(from: diagram))
        XCTAssertEqual(map.frames.map(\.id).sorted(), ["compose", "external", "vps"])
        XCTAssertEqual(map.frames.last?.id, "compose", "inner frames are drawn on top")
        XCTAssertNil(map.cards["compose"], "an arrow at a frame makes no card")
        func frame(_ id: String) throws -> CGRect {
            let f = try XCTUnwrap(map.frames.first { $0.id == id })
            return CGRect(x: f.x, y: f.y, width: f.w, height: f.h)
        }
        let cards = map.cards.mapValues {
            CGRect(x: $0.x - SystemMap.cardW / 2, y: $0.y - SystemMap.cardH / 2, width: SystemMap.cardW, height: SystemMap.cardH)
        }
        XCTAssertTrue(try frame("vps").contains(frame("compose")))
        XCTAssertTrue(try frame("compose").contains(cards["pg"]!))
        XCTAssertTrue(try frame("vps").contains(cards["backup"]!))
        XCTAssertFalse(try frame("compose").intersects(cards["backup"]!))
        XCTAssertFalse(try frame("vps").intersects(frame("external")))
        XCTAssertFalse(try frame("vps").intersects(cards["user"]!))
        let all = Array(cards.values)
        for (i, a) in all.enumerated() {
            for b in all[(i + 1)...] { XCTAssertFalse(a.intersects(b)) }
        }
    }

    func testShowsTheWholeMapAndEndsArrowsAtFrames() throws {
        let map = makeMap(MermaidCodec.parseTopology(from: diagram))
        let view = SystemMapProjection(
            map: map, yaw: SystemMapProjection.defaultYaw, pitch: SystemMapProjection.defaultPitch,
            zoom: 1, panX: 0, panY: 0, viewW: 900, viewH: 600
        )
        for card in map.cards.values {
            let p = view.point(card)
            XCTAssertTrue((0...900).contains(p.x) && (0...600).contains(p.y))
        }
        let compose = try XCTUnwrap(map.frames.first { $0.id == "compose" })
        let end = try XCTUnwrap(map.anchor("compose", toward: "ci"))
        let onSide = [compose.x, compose.x + compose.w].contains(end.x) || [compose.y, compose.y + compose.h].contains(end.y)
        XCTAssertTrue(onSide)
        XCTAssertTrue(SystemMap(nodes: [], groupOf: [:], groups: [], edges: []).cards.isEmpty)
    }
}
