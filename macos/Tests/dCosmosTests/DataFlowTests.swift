@testable import dCosmosCore
import XCTest

final class DataFlowTests: XCTestCase {
    /// Runs `body` in a temporary folder that holds `files`.
    private func withRepo<T>(_ files: [String: String], _ body: (URL) throws -> T) throws -> T {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("dcosmos_flow_\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        try write(files, to: root)
        return try body(root)
    }

    private func write(_ files: [String: String], to root: URL) throws {
        for (rel, text) in files {
            let url = root.appendingPathComponent(rel)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try text.write(to: url, atomically: true, encoding: .utf8)
        }
    }

    private func scan(_ files: [String: String], projects: [String]) throws -> DataFlow {
        try withRepo(files.merging([".git/HEAD": ""]) { a, _ in a }) { root in
            DataFlowScanner.scan(projectPaths: projects.map { root.appendingPathComponent($0).path })
        }
    }

    private func area(_ f: DataFlow, _ file: Int) -> String {
        let a = f.areas[f.files[file].area]
        return "\(f.projects[a.project].name):\(a.name)"
    }

    private func calls(_ f: DataFlow) -> [String] {
        Set(f.calls.map { c in
            let e = f.endpoints[c.endpoint]
            return "\(area(f, c.file)) > \(e.method) \(e.path) @ \(area(f, e.file))"
        }).sorted()
    }

    // MARK: - Reading code

    func testLinksScreensToHandlersOfAnotherProject() throws {
        let f = try scan([
            "web/package.json": #"{"name":"web","dependencies":{"next":"1"}}"#,
            "web/src/app/assets/page.tsx": """
            import { apiClient } from '@/lib/api-client';
            const ASSETS = '/v1/assets';
            const t = <p>don't</p>;
            apiClient.get<Asset[]>(`${ASSETS}/household/${encodeURIComponent(id)}`);
            apiClient.post(ASSETS, values);
            const base = `${ASSETS}/${asset.id}`;
            apiClient.patch(base, v);
            router.push('/v1/assets');
            // apiClient.delete('/v1/assets/1')

            """,
            "web/src/lib/api-client.ts": "export const apiClient = {};\nfetch('/api/auth/session', {\n  method: 'DELETE',\n});",
            "web/src/app/api/auth/session/route.ts":
                "export async function DELETE() {\n  await fetch(`${backend()}/v1/auth/logout`, { method: 'POST' });\n}",
            "web/src/app/api/proxy/[...path]/route.ts": "export async function GET() {}",
            "api/package.json": #"{"name":"api","dependencies":{"@nestjs/core":"1"}}"#,
            "api/src/modules/assets/assets.controller.ts": """
            import { AssetsService } from './assets.service.js';
            @Controller('v1/assets')
            export class A {
              @Get('household/:id')
              list(
              ) {}
              @Post()
              async create() {}
              @Patch(':id')
              edit() {}
              @Delete(':id')
              drop() {}
            }
            """,
            "api/src/modules/assets/assets.service.ts": """
            import { assets } from '../../db/schema.js';
            import { Money } from '@acme/domain';
            db.insert(assets).values(x);
            db.execute(`SELECT * FROM owners`);
            """,
            "api/src/modules/auth/auth.controller.ts": """
            @Controller({ path: 'auth', version: '1' })
            class B {}
            @Controller('v1/auth')
            class C {
             @Post('logout')
             logout() {}
            }
            """,
            "api/src/db/schema.ts": "export const assets = pgTable('family_assets', {});\nexport const owners = pgTable('owners', {});",
            "packages/domain/package.json": #"{"name":"@acme/domain"}"#,
            "packages/domain/src/index.ts": "export * from './money.js';",
            "packages/domain/src/money.ts": "export type Money = number;",
        ], projects: ["web", "api"])
        XCTAssertEqual(calls(f), [
            "web:api-client > DELETE /api/auth/session @ web:api/auth",
            "web:api/auth > POST /v1/auth/logout @ api:auth",
            "web:assets > GET /v1/assets/household/:id @ api:assets",
            "web:assets > PATCH /v1/assets/:id @ api:assets",
            "web:assets > POST /v1/assets @ api:assets",
        ])
        XCTAssertEqual(f.endpoints.first { $0.path == "/v1/assets/household/:id" }?.handler, "list")
        XCTAssertEqual(f.endpoints.first { $0.path == "/v1/assets" }?.handler, "create")
        XCTAssertEqual(f.tableUses.map { "\(area(f, $0.file)) \(f.tables[$0.table]) \($0.writes)" }, [
            "api:assets family_assets true", "api:assets owners false",
        ])
        let imports = f.imports.map { "\(area(f, $0.from)) \(area(f, $0.to))" }
        XCTAssertTrue(imports.contains("web:assets web:api-client"), "\(imports)")
        XCTAssertTrue(imports.contains("api:assets domain:domain"), "a shared package is part of the flow")
    }

    func testReadsOtherFrameworks() throws {
        let f = try scan([
            "desk/package.json": #"{"name":"desk","dependencies":{"react-dom":"1"}}"#,
            // Windows line ends must not hide anything.
            "desk/src/App.tsx": "await invoke<string>(\"open_repo\", { a });\r\nfetch('http://localhost:8000/orders/' + id);\r\n"
                + "fetch('https://api.example.com/orders/1');\r\naxios.post('/items/');",
            "desk/src-tauri/src/lib.rs": "#[tauri::command]\npub async fn open_repo(a: String) {}\n",
            "py/requirements.txt": "fastapi",
            "py/orders.py": "router = APIRouter(prefix=\"/orders\")\n@router.get(\"/{order_id}\")\nasync def read_order(order_id): ...\n",
            "rs/Cargo.toml": "[package]\nname=\"rs\"\n[dependencies]\naxum=\"1\"",
            "rs/src/main.rs": "Router::new().route(\"/items\", get(list).post(items::create)).route(\"/x\", get(x));",
            "go/go.mod": "module shop",
            "go/api.go": "mux.HandleFunc(\"GET /stock/{id}\", stock)",
            "phone/Package.swift": ".executableTarget(name: \"phone\")",
            "phone/Stock.swift": "let url = URL(string: \"\\(base)/stock/\\(item.id)\")",
        ], projects: ["desk", "py", "rs", "go", "phone"])
        XCTAssertEqual(calls(f), [
            "desk:App > GET /orders/{order_id} @ py:orders",
            "desk:App > IPC open_repo @ desk:src-tauri",
            "desk:App > POST /items @ rs:main",
            "phone:Stock > GET /stock/{id} @ go:api",
        ])
    }

    func testListsChangedFilesFromTheFolderOfAProject() throws {
        try withRepo(["web/a.ts": "1", "web/gone.ts": "1", "api/b.ts": "1"]) { root in
            func git(_ args: String...) {
                let user = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"]
                XCTAssertNotNil(GitWorktreeReader.runGit(at: root, args: user + args), args.joined(separator: " "))
            }
            let web = root.appendingPathComponent("web")
            XCTAssertNil(GitWorktreeReader.changedFiles(in: web, scope: "wip"))
            git("init", "-q", "-b", "main")
            git("add", ".")
            git("commit", "-q", "-m", "one")
            XCTAssertEqual(GitWorktreeReader.changedFiles(in: web, scope: "head")?.sorted(), ["a.ts", "gone.ts"])
            git("checkout", "-q", "-b", "work")
            try write(["web/a.ts": "2", "api/b.ts": "2"], to: root)
            git("commit", "-q", "-a", "-m", "two")
            try write(["web/new file.ts": "1", "web/.dcosmos/x.toml": "1"], to: root)
            try FileManager.default.removeItem(at: root.appendingPathComponent("web/gone.ts"))
            XCTAssertEqual(GitWorktreeReader.changedFiles(in: web, scope: "head"), ["a.ts"])
            XCTAssertEqual(GitWorktreeReader.changedFiles(in: web, scope: "branch"), ["a.ts"])
            XCTAssertEqual(GitWorktreeReader.changedFiles(in: web, scope: "wip"), ["new file.ts"])
        }
    }

    // MARK: - Flow and impact

    /// web page -> api orders -> table; mobile uses the same endpoint; `math` is a package both sides share.
    private let flow: DataFlow = {
        var f = DataFlow()
        f.projects = [("web", "web"), ("api", "api"), ("mobile", "mobile"), ("math", "library")].map {
            FlowProject(name: $0.0, path: "/r/\($0.0)", kind: $0.1, runtime: "")
        }
        f.areas = [(0, "checkout"), (1, "orders"), (2, "cart"), (3, "math"), (1, "unused"), (0, "about")].map {
            FlowArea(project: $0.0, name: $0.1)
        }
        f.files = [
            ("web/checkout.tsx", 0), ("api/orders.controller.ts", 1), ("api/orders.service.ts", 1), ("mobile/cart.ts", 2),
            ("math/index.ts", 3), ("api/unused.ts", 4), ("web/about.tsx", 5),
        ].map { FlowFile(path: "/r/\($0.0)", area: $0.1) }
        f.imports = [FlowImport(from: 1, to: 2), FlowImport(from: 2, to: 4)]
        f.endpoints = [
            FlowEndpoint(file: 1, line: 10, method: "GET", path: "/orders", handler: "list"),
            FlowEndpoint(file: 5, line: 3, method: "GET", path: "/unused", handler: ""),
        ]
        f.calls = [FlowCall(file: 0, line: 5, endpoint: 0), FlowCall(file: 3, line: 7, endpoint: 0)]
        f.tables = ["orders"]
        f.tableUses = [FlowTableUse(file: 2, line: 4, table: 0, writes: true)]
        return f
    }()

    private func id(_ g: FlowGraph, _ name: String) -> String { g.nodes.first { $0.name == name }!.id }

    func testOrdersTheSystemFromScreensToData() {
        let g = FlowGraph(flow: flow, inventory: nil)
        XCTAssertEqual(g.nodes.map { "\($0.name) \($0.column)" }, [
            "checkout 0", "orders 2", "cart 0", "math 1", "unused 2", "Database tables 3",
        ])
        XCTAssertEqual(g.uncalled, 1)
    }

    func testFollowsDataBothWays() {
        let g = FlowGraph(flow: flow, inventory: nil)
        let t = FlowHighlight.trace(g.links, from: id(g, "orders"))
        XCTAssertEqual(t.nodes, [id(g, "orders"): 0, id(g, "checkout"): -1, id(g, "cart"): -1, "s:tables": 1])
        // Another screen of the same endpoint is not on the way of this one.
        XCTAssertNil(FlowHighlight.trace(g.links, from: id(g, "cart")).nodes[id(g, "checkout")])
    }

    func testCarriesAChangeInAPackageToEveryProject() {
        let found = FlowImpact.locate(flow, changedPaths: ["/r/math/index.ts", "/r/math/README.md"])
        XCTAssertEqual(found.files, [4])
        XCTAssertEqual(found.unknown, 1)
        let ripple = FlowImpact.ripple(flow, from: found.files)
        XCTAssertEqual(ripple.map(\.file), [4, 2, 1, 0, 3])
        XCTAssertEqual(ripple.map(\.impact.distance), [0, 1, 2, 3, 3])
        XCTAssertEqual(ripple.map(\.impact.how), [.changed, .imports, .imports, .calls(0), .calls(1)])
        let impact = FlowImpact(FlowGraph(flow: flow, inventory: nil), changed: found.files)
        XCTAssertEqual(impact.areas.map { "\(flow.areas[$0.area].name) \($0.impact.distance)" }, ["math 0", "orders 1", "checkout 3", "cart 3"])
        XCTAssertEqual(impact.calls, [0, 1])
        XCTAssertEqual(impact.links.count, 3)
        XCTAssertEqual(FlowImpact.reach(flow, of: [0, 4]).map { [$0.area, $0.reach] }, [[3, 3], [0, 0]])
        XCTAssertEqual(FlowImpact.ripple(flow, from: [0]).map(\.file), [0], "what the code depends on is not affected")
    }

    func testReachesReadersOfAChangedTableInOtherProjects() {
        var f = flow
        f.tableUses.append(FlowTableUse(file: 6, line: 1, table: 0, writes: false))
        XCTAssertEqual(FlowImpact.ripple(f, from: [2]).first { $0.file == 6 }?.impact.how, .reads(1))
    }

    private func wideGraph() -> FlowGraph {
        var f = DataFlow()
        f.projects = Array(flow.projects.prefix(2))
        f.areas = [FlowArea(project: 1, name: "orders")] + (0..<30).map { FlowArea(project: 0, name: "p\($0)") }
        f.files = f.areas.indices.map { FlowFile(path: "/r/\($0).ts", area: $0) }
        f.endpoints = [FlowEndpoint(file: 0, line: 1, method: "GET", path: "/orders", handler: "")]
        f.calls = (1...30).map { FlowCall(file: $0, line: 1, endpoint: 0) }
        return FlowGraph(flow: f, inventory: nil)
    }

    func testMergesTheLeastConnectedNodesAndKeepsEveryLink() {
        let g = wideGraph()
        let kept = id(g, "p29")
        let p = FlowPicture(g, keep: [kept], expanded: [])
        XCTAssertLessThan(p.nodes.count, 15)
        XCTAssertEqual(p.shownAs[kept], kept)
        XCTAssertEqual(p.links.reduce(0) { $0 + $1.count }, 30)
        let all = FlowHighlight(kind: .trace, nodes: Dictionary(uniqueKeysWithValues: g.nodes.map { ($0.id, $0.column) }), links: Set(g.links.map(\.id)))
        let lit = all.shown(g.links, as: p.shownAs)
        XCTAssertEqual(Set(lit.nodes.keys), Set(p.nodes.map(\.id)))
        XCTAssertEqual(lit.links, Set(p.links.map(\.id)))
        XCTAssertEqual(FlowPicture(g, keep: [], expanded: ["more:0:0"]).nodes.count, 31)
    }

    func testGivesEveryNodeItsOwnPlace() {
        for g in [FlowGraph(flow: flow, inventory: nil), wideGraph()] {
            let p = FlowPicture(g, keep: [], expanded: ["more:0:0"])
            for boxes in [RiverLayout(g, p.nodes, p.links).boxes, CityLayout(g, p.nodes, p.links).boxes] {
                XCTAssertEqual(boxes.count, p.nodes.count)
                let all = Array(boxes.values)
                for (i, a) in all.enumerated() {
                    for b in all[(i + 1)...] {
                        XCTAssertTrue(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)
                    }
                }
            }
        }
        let g = wideGraph()
        XCTAssertTrue(RiverLayout(g, [], []).boxes.isEmpty)
        XCTAssertTrue(CityLayout(g, [], []).boxes.isEmpty)
    }

    func testFindsTheBlockUnderThePointer() throws {
        let g = FlowGraph(flow: flow, inventory: nil)
        let p = FlowPicture(g, keep: [], expanded: [])
        let city = CityLayout(g, p.nodes, p.links)
        for yaw in [-0.24, 1.2, 3.0] {
            let view = SystemMapProjection(
                w: city.w, h: city.h, home: (-0.24, 0.9), yaw: yaw, pitch: 0.9, zoom: 1, panX: 0, panY: 0, viewW: 900, viewH: 600
            )
            let blocks = CityBlock.project(city.boxes, heights: CityLayout.heights(p.nodes, nil), by: view)
            XCTAssertEqual(blocks.count, p.nodes.count)
            let nearest = try XCTUnwrap(blocks.last)
            let middle = CGPoint(x: nearest.top.map(\.x).reduce(0, +) / 4, y: nearest.top.map(\.y).reduce(0, +) / 4)
            XCTAssertEqual(blocks.last { $0.contains(middle) }?.id, nearest.id)
            XCTAssertTrue(blocks.allSatisfy { (1...2).contains($0.sides.count) }, "a box shows one or two sides besides its top")
            XCTAssertNil(blocks.last { $0.contains(CGPoint(x: 2, y: 2)) })
        }
    }
}
