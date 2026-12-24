import Foundation

/// Zero-dependency pure-Swift polyglot extractor supporting Swift, Rust, TS/JS, Python, Go, SQL.
public enum PolyglotExtractor {
    private static let ignoredDirs: Set<String> = [
        ".git", "node_modules", "target", "dist", "build", ".astro", ".next", ".build"
    ]

    public static func scanWorkspace(at root: URL, lens: DiagramLens = .c4Container) -> (BlueprintGraph, [DocTargetSummary]) {
        let fm = FileManager.default
        var moduleNodes: [String: BlueprintNode] = [:]
        var docs: [DocTargetSummary] = []

        if let enumerator = fm.enumerator(at: root, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) {
            for case let url as URL in enumerator {
                let name = url.lastPathComponent
                let isDir = (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
                if isDir && ignoredDirs.contains(name) {
                    enumerator.skipDescendants()
                    continue
                }
                if isDir { continue }

                let rel = url.path.replacingOccurrences(of: root.path + "/", with: "")
                let ext = url.pathExtension.lowercased()
                if ext == "md" || ext == "mdx" {
                    let raw = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
                    let blocks = DocSurgicalSplicer.findMermaidBlocks(in: raw)
                    let managed = blocks.filter { $0.sync != nil }.count
                    let fw = rel.contains("src/content/docs/") ? "astroStarlight" : (ext == "mdx" ? "mdx" : "markdown")
                    docs.append(DocTargetSummary(
                        relPath: rel,
                        framework: fw,
                        title: name,
                        managedBlockCount: managed,
                        driftedBlockCount: 0,
                        brokenRefCount: 0
                    ))
                    continue
                }

                if ["swift", "rs", "ts", "tsx", "js", "jsx", "py", "go", "sql", "prisma"].contains(ext) {
                    let segs = rel.split(separator: "/")
                    let groupKey = segs.prefix(min(segs.count, 2)).joined(separator: "/")
                    let id = slugIdentifier("grp_\(groupKey)")
                    var node = moduleNodes[id] ?? BlueprintNode(
                        id: id,
                        kind: ext == "sql" || ext == "prisma" ? .dbTable : .crateOrPackage,
                        label: groupKey,
                        subtitle: ext,
                        boundPaths: [groupKey]
                    )
                    if !node.boundPaths.contains(rel) && node.boundPaths.count < 16 {
                        node.boundPaths.append(rel)
                    }
                    moduleNodes[id] = node
                }
            }
        }

        var graph = BlueprintGraph(repoRoot: root.path, lens: lens, nodes: Array(moduleNodes.values).sorted { $0.id < $1.id })
        BlueprintLayoutEngine.layout(graph: &graph)
        return (graph, docs.sorted { $0.relPath < $1.relPath })
    }
}
