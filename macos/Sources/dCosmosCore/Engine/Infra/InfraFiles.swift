import Foundation

/// Absolute `/`-separated paths as plain strings.
enum InfraPath {
    static func name(_ path: String) -> String {
        path.utf8.lastIndex(of: 47).map { String(path[path.utf8.index(after: $0)...]) } ?? path
    }

    static func parent(_ path: String) -> String {
        guard let cut = path.utf8.lastIndex(of: 47) else { return "" }
        return cut == path.startIndex ? "/" : String(path[..<cut])
    }

    /// True for `dir` itself and everything below it.
    static func contains(_ dir: String, _ path: String) -> Bool {
        guard path.utf8.starts(with: dir.utf8) else { return false }
        return path.utf8.count == dir.utf8.count || dir == "/" || path[...].from(dir.utf8.count).utf8.first == 47
    }

    static func relative(_ path: String, to dir: String) -> String {
        guard contains(dir, path) else { return path }
        return String(path[...].from(dir.utf8.count).trimmed(["/"]))
    }

    /// Folder by folder, so that `a/z` comes before `a-b/c`.
    static func precedes(_ a: String, _ b: String) -> Bool {
        a.utf8.lazy.map { $0 == 47 ? 0 : $0 }.lexicographicallyPrecedes(b.utf8.lazy.map { $0 == 47 ? 0 : $0 })
    }

    static func read(_ path: String) -> String {
        FileManager.default.contents(atPath: path).map { String(decoding: $0, as: UTF8.self) } ?? ""
    }

    static func normalized(_ path: String) -> String {
        path.count > 1 && path.hasSuffix("/") ? normalized(String(path.dropLast())) : path
    }
}

/// Finds the text files that can say something about the system.
enum InfraFiles {
    static let maxFiles = 8000
    private static let maxBytes = 512 * 1024

    private static let skippedDirs: Set<String> = [
        ".git", "node_modules", "target", "dist", "build", ".astro", ".next", ".turbo", ".build",
        "test", "tests", "Tests", "__tests__", "__mocks__", "spec", "e2e", "fixtures", "test-fixtures", "examples", "venv", ".venv",
        "vendor", "coverage", "__pycache__", ".terraform", "cdk.out", ".wrangler", ".next-dev", "Pods",
    ]

    /// Nearest folder above `path` that holds a Git repository, so a Compose file next to the projects is read too.
    static func repoRoot(of path: String) -> String {
        var dir = path
        for _ in 0..<6 {
            if FileManager.default.fileExists(atPath: "\(dir)/.git") { return dir }
            let up = InfraPath.parent(dir)
            if up == dir || up.isEmpty { break }
            dir = up
        }
        return path
    }

    /// The existing project folders, and the repositories they are in.
    static func workspace(of projectPaths: [String]) -> (projects: [String], roots: [String]) {
        var projects: [String] = []
        for path in projectPaths.map(InfraPath.normalized) where isDirectory(path) && !projects.contains(path) {
            projects.append(path)
        }
        var roots: [String] = []
        for root in projects.map(repoRoot) where !roots.contains(root) { roots.append(root) }
        // A repository inside another one is already covered by the outer walk.
        return (projects, roots.filter { root in !roots.contains { $0 != root && InfraPath.contains($0, root) } })
    }

    private static func isDirectory(_ path: String) -> Bool {
        var isDir: ObjCBool = false
        return FileManager.default.fileExists(atPath: path, isDirectory: &isDir) && isDir.boolValue
    }

    /// Relevant files below `root` in a stable order, and whether the limit was reached.
    static func relevant(in root: String) -> (files: [String], truncated: Bool) {
        var out: [String] = []
        collect(root, into: &out)
        out.sort(by: InfraPath.precedes)
        return (Array(out.prefix(maxFiles)), out.count > maxFiles)
    }

    private static func collect(_ dir: String, into out: inout [String]) {
        if let listed = gitFiles(in: dir) {
            for rel in listed {
                let parts = rel.split(separator: "/", omittingEmptySubsequences: true)
                let isDir = rel.hasSuffix("/")
                if (isDir ? parts[...] : parts.dropLast()).contains(where: { skippedDirs.contains(String($0)) }) { continue }
                add("\(dir)/\(parts.joined(separator: "/"))", into: &out)
            }
        } else {
            for name in (try? FileManager.default.contentsOfDirectory(atPath: dir)) ?? [] {
                add("\(dir)/\(name)", into: &out)
            }
        }
    }

    private static func add(_ path: String, into out: inout [String]) {
        var info = stat()
        guard lstat(path, &info) == 0 else { return }
        let type = info.st_mode & S_IFMT
        let name = InfraPath.name(path)
        if type == S_IFDIR {
            // Also a repository inside this one, which Git lists as a single entry.
            if !skippedDirs.contains(name) { collect(path, into: &out) }
        } else if type == S_IFREG, Int(info.st_size) <= maxBytes,
                  InfraConfigReader.isConfig(name, path: path) || InfraCodeReader.isCode(name) {
            out.append(path)
        }
    }

    /// Tracked and new files that Git does not ignore, or nil outside a repository.
    private static func gitFiles(in dir: String) -> [String]? {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        process.arguments = ["-C", dir, "ls-files", "-z", "--cached", "--others", "--exclude-standard"]
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = FileHandle.nullDevice
        do { try process.run() } catch { return nil }
        // Read before waiting: a long list fills the pipe and Git would never finish.
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { return nil }
        return Array(Set(data.split(separator: 0).map { String(decoding: $0, as: UTF8.self) }))
    }
}
