import Foundation

/// Reads how data moves through the code: which file calls which endpoint, which files import each
/// other and which tables they read or write. Calls are matched to endpoints by method and path, so a
/// screen in one project is linked to the exact handler in another.
public enum DataFlowScanner {
    static let verbs = ["get", "post", "put", "patch", "delete"]

    struct Source {
        let file: Int
        let path: String
        let dir: String
        let text: FlowText
        let literals: [FlowLiteral]

        var name: String { InfraPath.name(path) }
        /// Path inside its project.
        var rel: String { InfraPath.relative(path, to: dir) }
    }

    public static func scan(projectPaths: [String]) -> DataFlow {
        let (projects, roots) = InfraFiles.workspace(of: projectPaths)
        var flow = DataFlow()
        let listed = roots.map(InfraFiles.relevant)
        flow.truncated = listed.contains(where: \.truncated)
        for unit in InfraScanUnit.find(projects: projects, roots: roots, files: listed.flatMap(\.files)) {
            flow.projects.append(FlowProject(name: unit.info.name, path: unit.dir, kind: unit.info.kind, runtime: unit.info.runtime))
        }

        var areas: [FlowArea: Int] = [:]
        var sources: [Source] = []
        var tables = Set<String>()
        for (root, files) in zip(roots, listed.map(\.files)) {
            for path in files {
                let name = InfraPath.name(path)
                guard InfraCodeReader.isCode(name), let project = owner(of: path, root: root, &flow.projects),
                      let data = FileManager.default.contents(atPath: path) else { continue }
                var text = FlowText([UInt8](data))
                if name.hasSuffix(".rs"), let tests = text.find("#[cfg(test)]") { text = FlowText(Array(text.bytes[..<tests])) }
                if name.hasSuffix(".sql") {
                    tables.formUnion(InfraCodeReader.createdTables(String(decoding: text.bytes, as: UTF8.self)[...]))
                }
                let owner = flow.projects[project]
                let areaName = owner.kind == "library" ? owner.name : self.areaName(InfraPath.relative(path, to: owner.path))
                let key = FlowArea(project: project, name: areaName)
                let area = areas[key] ?? flow.areas.count
                if areas[key] == nil {
                    areas[key] = area
                    flow.areas.append(key)
                }
                sources.append(Source(file: flow.files.count, path: path, dir: owner.path, text: text, literals: text.literals(fileName: name)))
                flow.files.append(FlowFile(path: path, area: area))
            }
        }

        flow.imports = imports(sources, projects: flow.projects)
        for source in sources {
            flow.endpoints += FlowEndpointReader.read(source).filter { e in
                !e.path.isEmpty && (e.method == "IPC" || e.path.hasPrefix("/")) && !e.path.contains { $0 == "," || $0 == " " }
            }
        }
        flow.calls = FlowCallReader.read(sources, flow: flow)
        readTables(sources, names: tables, into: &flow)
        return flow
    }

    /// The project a file belongs to. Packages beside the projects are added when a file of them is seen.
    private static func owner(of path: String, root: String, _ projects: inout [FlowProject]) -> Int? {
        let known = projects.indices.filter { InfraPath.contains(projects[$0].path, path) }
        if let inner = known.max(by: { projects[$0].path.utf8.count < projects[$1].path.utf8.count }) { return inner }
        var dir = InfraPath.parent(path)
        while dir != root, InfraPath.contains(root, dir) {
            if ["package.json", "Cargo.toml"].contains(where: { FileManager.default.fileExists(atPath: "\(dir)/\($0)") }) {
                let info = InfraScanUnit(project: dir, dir: dir, root: 0).info
                // Anything else is an app that is not part of the workspace.
                guard info.kind == "library" else { return nil }
                projects.append(FlowProject(name: info.name, path: dir, kind: info.kind, runtime: info.runtime))
                return projects.count - 1
            }
            dir = InfraPath.parent(dir)
        }
        return nil
    }

    private static let holders: Set<String> = [
        "src", "app", "apps", "lib", "libs", "modules", "features", "packages", "crates", "internal", "pkg", "cmd", "source", "sources",
        "services", "components", "hooks", "utils", "screens", "pages", "views", "routes", "routers", "controllers", "handlers", "stores",
        "server", "client", "main", "route",
    ]

    /// `src/app/assets/utilities/page.tsx` is part of `assets`, `src/modules/billing/x.ts` of `billing`.
    static func areaName(_ rel: String) -> String {
        let parts = rel.split(separator: "/").map(String.init)
        let named = parts.dropLast().filter { p in
            !holders.contains(p.lowercased()) && !["(", "[", "@", "_"].contains { p.hasPrefix($0) }
        }
        if let first = named.first {
            return first == "api" && named.count > 1 ? "api/\(named[1])" : first
        }
        let stem = parts.last?.split(separator: ".", omittingEmptySubsequences: false).first.map(String.init) ?? rel
        return ["page", "index", "layout"].contains(stem) ? "home" : stem
    }

    // MARK: - Imports

    private static let scriptExtensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]

    static func isScript(_ name: String) -> Bool { scriptExtensions.contains { name.hasSuffix($0) } }

    private static func imports(_ sources: [Source], projects: [FlowProject]) -> [FlowImport] {
        let byPath = Dictionary(sources.map { ($0.path, $0.file) }, uniquingKeysWith: { first, _ in first })
        var packages: [(name: String, entry: Int)] = []
        for project in projects {
            guard let name = InfraTree.json(InfraPath.read("\(project.path)/package.json"))["name"].string else { continue }
            let entries = ["src/index.ts", "src/index.tsx", "index.ts", "src/index.js", "index.js"]
            if let entry = entries.lazy.compactMap({ byPath["\(project.path)/\($0)"] }).first { packages.append((name, entry)) }
        }
        func find(_ path: String) -> Int? {
            let base = tidy(path)
            // TypeScript sources are imported with the name of the compiled file.
            let stem = [".js", ".jsx", ".mjs"].first { base.hasSuffix($0) }.map { String(base.dropLast($0.count)) } ?? base
            let names = [base] + [".ts", ".tsx", ".js", ".jsx", ".mjs"].map { stem + $0 }
                + ["index.ts", "index.tsx", "index.js"].map { "\(base)/\($0)" }
            return names.lazy.compactMap { byPath[$0] }.first
        }
        var out = Set<FlowImport>()
        for source in sources where isScript(source.name) {
            for literal in source.literals {
                let before = source.text.trimEnd(literal.start)
                let keywords = [" from", "}from", "\nfrom", "import", "import(", "require("]
                guard keywords.contains(where: { source.text.ends(before, with: $0) }) else { continue }
                let target: Int?
                if literal.text.hasPrefix(".") {
                    target = find("\(InfraPath.parent(source.path))/\(literal.text)")
                } else if literal.text.hasPrefix("@/") || literal.text.hasPrefix("~/") {
                    let rest = literal.text.dropFirst(2)
                    target = find("\(source.dir)/src/\(rest)") ?? find("\(source.dir)/\(rest)")
                } else {
                    target = packages.first { literal.text == $0.name || literal.text.hasPrefix("\($0.name)/") }?.entry
                }
                if let target, target != source.file { out.insert(FlowImport(from: source.file, to: target)) }
            }
        }
        return out.sorted { ($0.from, $0.to) < ($1.from, $1.to) }
    }

    /// Resolves `.` and `..` without asking the file system.
    private static func tidy(_ path: String) -> String {
        var out: [Substring] = []
        for part in path.split(separator: "/") where part != "." {
            if part == ".." { _ = out.popLast() } else { out.append(part) }
        }
        return "/" + out.joined(separator: "/")
    }

    // MARK: - Tables

    private static let tableCalls: [(token: String, writes: Bool)] = [
        (".insert(", true), (".update(", true), (".delete(", true), (".from(", false), ("Join(", false), (".query.", false),
    ]
    private static let sqlWords: [(token: String, writes: Bool)] = [
        ("FROM ", false), ("JOIN ", false), ("INSERT INTO ", true), ("UPDATE ", true), ("DELETE FROM ", true),
    ]

    private static func readTables(_ sources: [Source], names: Set<String>, into flow: inout DataFlow) {
        var names = names
        // Drizzle: `export const orders = pgTable('orders', ...)`.
        var byConstant: [String: String] = [:]
        for source in sources {
            for token in ["pgTable(", "mysqlTable(", "sqliteTable("] {
                for at in source.text.all(token) {
                    guard let name = source.text.pathArgument(at + token.utf8.count - 1), !name.isEmpty else { continue }
                    var target = source.text.trimEnd(at)
                    while source.text.ends(target, with: "=") { target -= 1 }
                    byConstant[source.text.word(before: source.text.trimEnd(target))] = name
                    names.insert(name)
                }
            }
        }
        flow.tables = names.sorted()
        let index = Dictionary(flow.tables.enumerated().map { ($1.lowercased(), $0) }, uniquingKeysWith: { $1 })
        if index.isEmpty { return }

        var uses = Set<FlowTableUse>()
        for source in sources where !source.name.hasSuffix(".sql") {
            let text = source.text
            for (token, writes) in tableCalls {
                for at in text.all(token) {
                    var argument = text.skipSpace(at + token.utf8.count)
                    while text.isNext("schema.", at: argument) { argument += 7 }
                    var table = byConstant[text.word(at: argument)]
                    // Supabase and Knex name the table itself.
                    if table == nil, token != ".query.", text.isNext("'", at: argument) || text.isNext("\"", at: argument) {
                        table = text.word(at: argument + 1)
                    }
                    if let i = table.flatMap({ index[$0.lowercased()] }) {
                        uses.insert(FlowTableUse(file: source.file, line: text.line(at: at), table: i, writes: writes))
                    }
                }
            }
            for literal in source.literals {
                let sql = FlowText(Array(literal.text.utf8))
                for (token, writes) in sqlWords {
                    for at in sql.all(token) {
                        if token == "FROM ", sql.ends(at, with: "DELETE ") { continue }
                        var name = sql.skipSpace(at + token.utf8.count)
                        while sql.isNext("public.", at: name) { name += 7 }
                        while sql.isNext("\"", at: name) || sql.isNext("`", at: name) { name += 1 }
                        if let i = index[sql.word(at: name).lowercased()] {
                            uses.insert(FlowTableUse(file: source.file, line: text.line(at: literal.start), table: i, writes: writes))
                        }
                    }
                }
            }
        }
        // The first place in each file is enough.
        var seen = Set<FlowTableUse>()
        flow.tableUses = uses
            .sorted { ($0.file, $0.table, $0.writes ? 1 : 0, $0.line) < ($1.file, $1.table, $1.writes ? 1 : 0, $1.line) }
            .filter { seen.insert(FlowTableUse(file: $0.file, line: 0, table: $0.table, writes: $0.writes)).inserted }
    }
}
