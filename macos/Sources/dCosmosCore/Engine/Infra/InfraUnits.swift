import Foundation

/// A deployable or buildable part of the workspace, with what the scanner needs to match it.
struct InfraScanUnit {
    static let imports = "imports"
    private static let maxUnits = 18

    let info: InfraUnit
    let dir: String
    let root: Int
    let packages: [String]
    let deps: Set<String>
    let nameWords: [String]

    var isServer: Bool { ["api", "service", "worker"].contains(info.kind) }

    /// `backend` matches `familyrails-backend`, `orders-api` matches `orders-api`.
    func isCalled(_ name: String) -> Bool {
        !nameWords.isEmpty && InfraText.words(name).suffix(nameWords.count) == nameWords[...] || packages.contains(name)
    }

    init(project: String, dir: String, root: Int) {
        let m = Manifests(dir: dir)
        let scope = InfraPath.relative(dir, to: project)
        let slug = slugIdentifier("\(InfraPath.name(InfraPath.parent(project)))_\(InfraPath.name(project))_\(scope)")
        info = InfraUnit(
            id: "unit_\(slug)",
            name: InfraPath.name(dir),
            repoPath: project,
            scopePath: scope.isEmpty ? nil : scope,
            kind: m.kind,
            runtime: m.runtime,
            zone: m.zone
        )
        self.dir = dir
        self.root = root
        packages = m.packages
        deps = m.deps
        nameWords = InfraText.words(info.name)
    }

    private static let manifestNames: Set<String> = [
        "package.json", "Cargo.toml", "pyproject.toml", "requirements.txt", "go.mod", "Package.swift", "wrangler.toml",
        "wrangler.json", "wrangler.jsonc", "serverless.yml",
    ]

    /// Every project is a unit. A workspace with a single project is split into the packages inside it.
    static func find(projects: [String], roots: [String], files: [String]) -> [InfraScanUnit] {
        func rootOf(_ p: String) -> Int { roots.firstIndex { InfraPath.contains($0, p) } ?? 0 }
        if projects.count == 1 {
            let project = projects[0]
            var dirs = Set<String>()
            for file in files where InfraPath.contains(project, file) {
                let name = InfraPath.name(file)
                let dir = InfraPath.parent(file)
                // A workspace root only lists its members, and a Tauri shell belongs to its app.
                guard manifestNames.contains(name), InfraPath.name(dir) != "src-tauri" else { continue }
                if name == "package.json" && InfraPath.read(file).contains("\"workspaces\"") { continue }
                if name == "Cargo.toml" && !InfraPath.read(file).contains("[package]") { continue }
                dirs.insert(dir)
            }
            if dirs.count > 1 {
                let units = dirs.sorted(by: InfraPath.precedes).map { InfraScanUnit(project: project, dir: $0, root: rootOf($0)) }
                let ordered = units.filter { $0.info.kind != "library" } + units.filter { $0.info.kind == "library" }
                return Array(ordered.prefix(maxUnits))
            }
        }
        return projects.map { InfraScanUnit(project: $0, dir: $0, root: rootOf($0)) }
    }
}

private struct Manifests {
    var packages: [String] = []
    var deps = Set<String>()
    var kind = "library"
    var runtime = "Project"
    var zone = ExecutionZone.local

    init(dir: String) {
        func read(_ name: String) -> String { InfraPath.read("\(dir)/\(name)") }
        func names(_ tree: InfraTree) -> [String] { tree.object.map { Array($0.keys) } ?? [] }

        let pkg = InfraTree.json(read("package.json"))
        if let n = pkg["name"].string { packages.append(n) }
        deps.formUnion(names(pkg["dependencies"]))

        var hasCargo = false
        for file in ["Cargo.toml", "src-tauri/Cargo.toml"] {
            let cargo = InfraTree.toml(read(file))
            hasCargo = hasCargo || cargo["package"].object != nil
            if let n = cargo["package"]["name"].string { packages.append(n) }
            deps.formUnion(names(cargo["dependencies"]))
        }
        let py = "\(read("pyproject.toml"))\n\(read("requirements.txt"))".lowercased()[...]
        let go = read("go.mod")[...]
        if let module = InfraText.lines(of: go).lazy.compactMap({ $0.removing(prefix: "module ") }).first {
            packages.append(String(module.trimmed()))
        }
        let swift = read("Package.swift")[...]
        let wrangler = ["wrangler.toml", "wrangler.json", "wrangler.jsonc"].map(read).joined()[...]
        for line in InfraText.lines(of: wrangler) {
            let key = line.trimmedStart()
            guard key.begins(with: "name") || key.begins(with: "\"name") else { continue }
            if let at = line.utf8.firstIndex(where: { $0 == UInt8(ascii: "=") || $0 == UInt8(ascii: ":") }),
               let n = InfraText.quoted(after: line.utf8.distance(from: line.startIndex, to: at), in: line) {
                packages.append(n)
            }
            break
        }

        func has(_ names: String...) -> Bool { names.contains { deps.contains($0) } }
        func exists(_ name: String) -> Bool { FileManager.default.fileExists(atPath: "\(dir)/\(name)") }

        if !wrangler.trimmed().isEmpty {
            (kind, runtime, zone) = ("worker", "Cloudflare Worker", .edge)
        } else if exists("src-tauri") || has("tauri") {
            (kind, runtime, zone) = ("desktop", "Tauri desktop app", .local)
        } else if has("electron") {
            (kind, runtime, zone) = ("desktop", "Electron desktop app", .local)
        } else if has("expo") {
            (kind, runtime, zone) = ("mobile", "Expo / React Native app", .local)
        } else if has("react-native") {
            (kind, runtime, zone) = ("mobile", "React Native app", .local)
        } else if has("@nestjs/core") {
            (kind, runtime, zone) = ("api", "NestJS API", .cloud)
        } else if has("next") {
            (kind, runtime, zone) = ("web", "Next.js app", .cloud)
        } else if has("nuxt", "@sveltejs/kit", "astro", "@remix-run/react", "@angular/core", "vue", "svelte", "react-dom") {
            (kind, runtime, zone) = ("web", "Web app", .cloud)
        } else if has("express", "fastify", "hono", "koa", "@hapi/hapi", "elysia", "@trpc/server") {
            (kind, runtime, zone) = ("api", "Node API", .cloud)
        } else if ["fastapi", "django", "flask", "litestar"].contains(where: { py.has($0) }) {
            (kind, runtime, zone) = ("api", "Python API", .cloud)
        } else if ["gin-gonic/gin", "labstack/echo", "go-chi/chi", "gofiber/fiber", "grpc"].contains(where: { go.has($0) }) {
            (kind, runtime, zone) = ("api", "Go API", .cloud)
        } else if has("axum", "actix-web", "rocket", "warp", "poem", "tonic") {
            (kind, runtime, zone) = ("api", "Rust API", .cloud)
        } else if swift.has(".executableTarget") {
            (kind, runtime, zone) = ("desktop", "Swift app", .local)
        } else if hasCargo && exists("src/main.rs") {
            (kind, runtime, zone) = ("cli", "Rust binary", .local)
        } else if hasCargo {
            (kind, runtime, zone) = ("library", "Rust library", .local)
        } else if exists("Dockerfile") || exists("serverless.yml") || exists("host.json") {
            (kind, runtime, zone) = ("service", "Service", .cloud)
        } else if !pkg.isNull {
            (kind, runtime, zone) = ("library", "TypeScript package", .local)
        } else if !swift.isEmpty {
            (kind, runtime, zone) = ("library", "Swift package", .local)
        } else if !go.isEmpty {
            (kind, runtime, zone) = ("service", "Go service", .cloud)
        } else if !py.trimmed().isEmpty {
            (kind, runtime, zone) = ("service", "Python service", .cloud)
        }
    }
}
