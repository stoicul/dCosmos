import Foundation

public struct AgentIntentRecord: Codable, Equatable {
    public var agentId: String
    public var agentName: String
    public var taskSummary: String
    public var targetPaths: [String]
    public var timestampMs: Int64

    public init(
        agentId: String,
        agentName: String,
        taskSummary: String,
        targetPaths: [String],
        timestampMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)
    ) {
        self.agentId = agentId
        self.agentName = agentName
        self.taskSummary = taskSummary
        self.targetPaths = targetPaths
        self.timestampMs = timestampMs
    }
}

public struct WorktreeEntry: Equatable {
    public var path: String
    public var branch: String?

    public init(path: String, branch: String? = nil) {
        self.path = path
        self.branch = branch
    }
}

/// Safe arg-array `/usr/bin/git` runner + zero-spawn `.git/HEAD` OID reader.
public enum GitWorktreeReader {
    public static func runGit(at repoURL: URL, args: [String]) -> String? {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        process.arguments = ["-C", repoURL.path] + args
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = FileHandle.nullDevice
        do {
            try process.run()
            // Read before waiting: Git stops at a full pipe, so waiting first never ends for long output.
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()
            guard process.terminationStatus == 0 else { return nil }
            return String(decoding: data, as: UTF8.self)
        } catch {
            return nil
        }
    }

    /// The Git checkout a folder is in: the folder itself or one above it.
    public static func checkoutRoot(of folder: URL) -> URL? {
        var root = folder.standardizedFileURL
        while !FileManager.default.fileExists(atPath: root.appendingPathComponent(".git").path) {
            guard root.path != "/" else { return nil }
            root.deleteLastPathComponent()
        }
        return root
    }

    /// The checkout that holds every one of these folders, when they are parts of one repository.
    public static func sharedCheckoutRoot(of paths: [String]) -> String? {
        guard paths.count > 1 else { return nil }
        let roots = Set(paths.map { checkoutRoot(of: URL(fileURLWithPath: $0))?.path })
        return roots.count == 1 ? roots.first ?? nil : nil
    }

    public static func currentBranch(at repoURL: URL) -> String? {
        if let fast = currentBranchFast(at: repoURL) { return fast }
        return runGit(at: repoURL, args: ["rev-parse", "--abbrev-ref", "HEAD"])?
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Reads the current Git branch directly from `.git/HEAD` without spawning `/usr/bin/git`.
    public static func currentBranchFast(at repoURL: URL) -> String? {
        let dotGit = repoURL.appendingPathComponent(".git")
        var gitDir = dotGit
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: dotGit.path, isDirectory: &isDir) {
            if !isDir.boolValue,
               let pointer = try? String(contentsOf: dotGit, encoding: .utf8),
               pointer.hasPrefix("gitdir:") {
                let raw = pointer.dropFirst("gitdir:".count).trimmingCharacters(in: .whitespacesAndNewlines)
                gitDir = raw.hasPrefix("/") ? URL(fileURLWithPath: raw) : repoURL.appendingPathComponent(raw)
            }
        } else {
            return nil
        }
        guard let head = try? String(contentsOf: gitDir.appendingPathComponent("HEAD"), encoding: .utf8) else {
            return nil
        }
        let trimmed = head.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("ref:") {
            let ref = trimmed.dropFirst(4).trimmingCharacters(in: .whitespacesAndNewlines)
            return ref.hasPrefix("refs/heads/") ? String(ref.dropFirst("refs/heads/".count)) : ref
        }
        return isHexOid(trimmed) ? String(trimmed.prefix(7)) : nil
    }

    private static func isDcosmosMetadataPath(_ normPath: String) -> Bool {
        let low = normPath.trimmingCharacters(in: CharacterSet(charactersIn: "/")).lowercased()
        return low == ".dcosmos"
            || low.hasPrefix(".dcosmos/")
            || low.contains("/.dcosmos/")
            || low.hasSuffix("/.dcosmos")
    }

    public static func dirtyFiles(at repoURL: URL) -> [String] {
        guard let out = runGit(at: repoURL, args: ["status", "--porcelain=v1", "-unormal"]) else {
            return []
        }
        return out.split(separator: "\n").compactMap { line in
            guard line.count > 3 else { return nil }
            let raw = String(line.dropFirst(3)).trimmingCharacters(in: .whitespaces)
            let path = raw.components(separatedBy: " -> ").last?.trimmingCharacters(in: CharacterSet(charactersIn: "\"")) ?? raw
            let norm = normalizeRelPath(path)
            if isDcosmosMetadataPath(norm) { return nil }
            return norm
        }
    }

    /// Returns dirty files prefixed with `"M <path>"` or `"?? <path>"`, excluding `.dcosmos/` metadata.
    public static func dirtyFilesWithStatus(at repoURL: URL) -> [String] {
        guard let out = runGit(at: repoURL, args: ["status", "--porcelain=v1", "-unormal"]) else {
            return []
        }
        return out.split(separator: "\n").compactMap { line in
            guard line.count > 3 else { return nil }
            let status = String(line.prefix(2))
            let raw = String(line.dropFirst(3)).trimmingCharacters(in: .whitespaces)
            let path = raw.components(separatedBy: " -> ").last?.trimmingCharacters(in: CharacterSet(charactersIn: "\"")) ?? raw
            let norm = normalizeRelPath(path)
            if norm.isEmpty || isDcosmosMetadataPath(norm) { return nil }
            return status == "??" ? "?? \(norm)" : "M \(norm)"
        }
    }

    /// Resolves `HEAD` commit OID in `< 0.2ms` by reading `.git/HEAD` directly without spawning `git`.
    /// Falls back to `git rev-parse HEAD` for exotic ref formats.
    public static func resolveHeadOidFast(at repoURL: URL) -> String? {
        let dotGit = repoURL.appendingPathComponent(".git")
        var gitDir = dotGit
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: dotGit.path, isDirectory: &isDir) {
            if !isDir.boolValue,
               let pointer = try? String(contentsOf: dotGit, encoding: .utf8),
               pointer.hasPrefix("gitdir:") {
                let rawTarget = pointer.dropFirst("gitdir:".count).trimmingCharacters(in: .whitespacesAndNewlines)
                let targetURL = rawTarget.hasPrefix("/")
                    ? URL(fileURLWithPath: rawTarget)
                    : repoURL.appendingPathComponent(rawTarget)
                gitDir = targetURL
            }
        } else {
            return nil
        }

        let headFile = gitDir.appendingPathComponent("HEAD")
        if let headRaw = try? String(contentsOf: headFile, encoding: .utf8) {
            let trimmed = headRaw.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.hasPrefix("ref:") {
                let refRel = trimmed.dropFirst(4).trimmingCharacters(in: .whitespacesAndNewlines)
                let refURL = gitDir.appendingPathComponent(refRel)
                if let oid = try? String(contentsOf: refURL, encoding: .utf8) {
                    let clean = oid.trimmingCharacters(in: .whitespacesAndNewlines)
                    if isHexOid(clean) { return clean }
                }
                // Check commondir for linked worktrees pointing to shared refs / packed-refs
                let commonDir: URL = {
                    let commonFile = gitDir.appendingPathComponent("commondir")
                    guard let rawCommon = try? String(contentsOf: commonFile, encoding: .utf8) else {
                        return gitDir
                    }
                    let c = rawCommon.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !c.isEmpty else { return gitDir }
                    return c.hasPrefix("/") ? URL(fileURLWithPath: c) : gitDir.appendingPathComponent(c)
                }()
                if commonDir.path != gitDir.path,
                   let oid = try? String(contentsOf: commonDir.appendingPathComponent(refRel), encoding: .utf8) {
                    let clean = oid.trimmingCharacters(in: .whitespacesAndNewlines)
                    if isHexOid(clean) { return clean }
                }
                let packedRefs = commonDir.appendingPathComponent("packed-refs")
                if let packed = try? String(contentsOf: packedRefs, encoding: .utf8) {
                    for line in packed.split(separator: "\n") {
                        let s = line.trimmingCharacters(in: .whitespaces)
                        if s.isEmpty || s.hasPrefix("#") || s.hasPrefix("^") { continue }
                        let parts = s.split(separator: " ", maxSplits: 1)
                        if parts.count == 2 && String(parts[1]) == refRel {
                            let oid = String(parts[0])
                            if isHexOid(oid) { return oid }
                        }
                    }
                }
            } else if isHexOid(trimmed) {
                return trimmed
            }
        }

        return runGit(at: repoURL, args: ["rev-parse", "HEAD"])?
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    public static func commitsAheadCount(at repoURL: URL, sinceCommit: String) -> Int {
        guard !sinceCommit.isEmpty,
              let out = runGit(at: repoURL, args: ["rev-list", "--count", "\(sinceCommit)..HEAD"]) else {
            return 0
        }
        return Int(out.trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0
    }

    public static func listCommittedChangedFilesBetween(at repoURL: URL, baseRef: String, targetRef: String = "HEAD") -> [String] {
        guard !baseRef.isEmpty,
              let out = runGit(at: repoURL, args: ["diff", "--name-only", "\(baseRef)..\(targetRef)"]) else {
            return []
        }
        return out.split(separator: "\n")
            .map { normalizeRelPath(String($0).trimmingCharacters(in: .whitespacesAndNewlines)) }
            .filter { !$0.isEmpty }
    }

    public static func listChangedFilesSince(at repoURL: URL, sinceCommit: String) -> [String] {
        var set = Set<String>()
        if !sinceCommit.isEmpty,
           let out = runGit(at: repoURL, args: ["diff", "--name-only", "\(sinceCommit)..HEAD"]) {
            for line in out.split(separator: "\n") {
                let norm = normalizeRelPath(String(line).trimmingCharacters(in: .whitespacesAndNewlines))
                if !norm.isEmpty { set.insert(norm) }
            }
        }
        for d in dirtyFiles(at: repoURL) {
            set.insert(d)
        }
        return set.sorted()
    }

    public static func readFileAtRef(at repoURL: URL, ref: String, relPath: String) -> String? {
        runGit(at: repoURL, args: ["show", "\(ref):\(normalizeRelPath(relPath))"])
    }

    public static func listWorktrees(at repoURL: URL) -> [WorktreeEntry] {
        guard let out = runGit(at: repoURL, args: ["worktree", "list", "--porcelain"]) else {
            return []
        }
        var entries: [WorktreeEntry] = []
        var curPath: String?
        var curBranch: String?
        for line in out.split(separator: "\n", omittingEmptySubsequences: false) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty {
                if let p = curPath {
                    entries.append(WorktreeEntry(path: p, branch: curBranch))
                }
                curPath = nil
                curBranch = nil
            } else if trimmed.hasPrefix("worktree ") {
                curPath = String(trimmed.dropFirst("worktree ".count))
            } else if trimmed.hasPrefix("branch ") {
                let raw = String(trimmed.dropFirst("branch ".count))
                curBranch = raw.replacingOccurrences(of: "refs/heads/", with: "")
            }
        }
        if let p = curPath {
            entries.append(WorktreeEntry(path: p, branch: curBranch))
        }
        return entries
    }

    public static func readAgentIntents(at repoURL: URL) -> [AgentIntentRecord] {
        let logURL = repoURL.appendingPathComponent(".git/dcosmos/agent-intents.jsonl")
        guard let raw = try? String(contentsOf: logURL, encoding: .utf8) else { return [] }
        let decoder = JSONDecoder()
        var latestById: [String: AgentIntentRecord] = [:]
        for line in raw.split(separator: "\n") {
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty, let data = trimmed.data(using: .utf8),
                  let rec = try? decoder.decode(AgentIntentRecord.self, from: data) else {
                continue
            }
            latestById[rec.agentId] = rec
        }
        return latestById.values.sorted { $0.timestampMs > $1.timestampMs }
    }

    public static func appendAgentIntent(at repoURL: URL, record: AgentIntentRecord) {
        let dir = repoURL.appendingPathComponent(".git/dcosmos", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let logURL = dir.appendingPathComponent("agent-intents.jsonl")
        guard let data = try? JSONEncoder().encode(record),
              var line = String(data: data, encoding: .utf8) else { return }
        line += "\n"
        if FileManager.default.fileExists(atPath: logURL.path),
           let handle = try? FileHandle(forWritingTo: logURL) {
            defer { try? handle.close() }
            _ = try? handle.seekToEnd()
            if let d = line.data(using: .utf8) {
                try? handle.write(contentsOf: d)
            }
        } else {
            try? line.write(to: logURL, atomically: true, encoding: .utf8)
        }
    }

    private static func parseHunkRange(_ token: String) -> (Int, Int) {
        let trimmed = token.trimmingCharacters(in: CharacterSet(charactersIn: "-+"))
        let parts = trimmed.split(separator: ",", maxSplits: 1)
        if parts.count == 2 {
            return (Int(parts[0]) ?? 1, Int(parts[1]) ?? 1)
        }
        return (Int(trimmed) ?? 1, 1)
    }

    /// Parses standard unified diff output (`git diff --unified=1`) into per-file line hunks.
    public static func parseUnifiedDiffHunks(_ diffText: String) -> [String: [ModifiedLineHunk]] {
        var map: [String: [ModifiedLineHunk]] = [:]
        var curFile: String?
        var curHunk: ModifiedLineHunk?
        var patchLines: [String] = []

        func flushHunk() {
            if let file = curFile, var h = curHunk {
                h.previewPatch = patchLines.joined(separator: "\n")
                map[file, default: []].append(h)
            }
            curHunk = nil
            patchLines.removeAll()
        }

        for rawLine in diffText.split(separator: "\n", omittingEmptySubsequences: false) {
            let line = String(rawLine)
            if line.hasPrefix("diff --git ") {
                flushHunk()
                let rest = String(line.dropFirst("diff --git ".count))
                if let last = rest.split(separator: " ").last {
                    var p = String(last).trimmingCharacters(in: CharacterSet(charactersIn: "\""))
                    if p.hasPrefix("b/") { p = String(p.dropFirst(2)) }
                    curFile = normalizeRelPath(p)
                }
                continue
            }
            if line.hasPrefix("+++ ") {
                var trimmed = String(line.dropFirst(4)).trimmingCharacters(in: CharacterSet(charactersIn: " \""))
                if trimmed != "/dev/null" {
                    if trimmed.hasPrefix("b/") { trimmed = String(trimmed.dropFirst(2)) }
                    curFile = normalizeRelPath(trimmed)
                }
                continue
            }
            if line.hasPrefix("@@ ") {
                flushHunk()
                let rest = String(line.dropFirst(3))
                if let endRange = rest.range(of: " @@") {
                    let header = String(rest[..<endRange.lowerBound])
                    let parts = header.split(separator: " ").map(String.init)
                    let (oldStart, oldLines) = parts.count > 0 ? parseHunkRange(parts[0]) : (1, 0)
                    let (newStart, newLines) = parts.count > 1 ? parseHunkRange(parts[1]) : (1, 0)
                    curHunk = ModifiedLineHunk(
                        oldStart: oldStart,
                        oldLines: oldLines,
                        newStart: newStart,
                        newLines: newLines,
                        added: 0,
                        removed: 0,
                        previewPatch: ""
                    )
                    patchLines.append(line)
                }
                continue
            }
            if var h = curHunk {
                if line.hasPrefix("+") && !line.hasPrefix("+++") {
                    h.added += 1
                } else if line.hasPrefix("-") && !line.hasPrefix("---") {
                    h.removed += 1
                }
                curHunk = h
                if patchLines.count < 42 {
                    patchLines.append(line)
                }
            }
        }
        flushHunk()
        return map
    }

    /// Files inside `folder` that a scope (as in `diffFileLineHunks`) added or changed, named from that
    /// folder, also when it is only a part of a repository. Nil when Git could not be read.
    public static func changedFiles(in folder: URL, scope: String) -> [String]? {
        func diff(_ range: String) -> String? {
            runGit(at: folder, args: ["diff", "--name-only", "--relative", "--diff-filter=d", "-z", range, "--", "."])
        }
        var listed: String?
        switch scope {
        case "head":
            listed = diff("HEAD~1..HEAD")
                ?? runGit(at: folder, args: ["show", "--name-only", "--relative", "--diff-filter=d", "--format=", "-z", "HEAD"])
        case "branch":
            let base = ["main", "master", "origin/main", "origin/master"].lazy.compactMap {
                runGit(at: folder, args: ["merge-base", "HEAD", $0])?.trimmingCharacters(in: .whitespacesAndNewlines)
            }.first { !$0.isEmpty }
            // Without a main branch there is nothing to compare with.
            listed = base.map { diff("\($0)..HEAD") } ?? runGit(at: folder, args: ["rev-parse", "--git-dir"]).map { _ in "" }
        default:
            // A repository without a commit has only new files.
            guard let new = runGit(at: folder, args: ["ls-files", "--others", "--exclude-standard", "-z"]) else { return nil }
            listed = (diff("HEAD") ?? "") + new
        }
        return listed.map { $0.split(separator: "\0").map(String.init).filter { !isDcosmosMetadataPath($0) } }
    }

    /// Computes per-file modified line hunks for `"wip"` (uncommitted vs HEAD),
    /// `"head"` (`HEAD~1..HEAD`), or `"branch"` (`merge-base(HEAD, main/master)..HEAD`).
    public static func diffFileLineHunks(at repoURL: URL, scope: String) -> [String: [ModifiedLineHunk]] {
        let diffOut: String
        switch scope {
        case "head":
            diffOut = runGit(at: repoURL, args: ["diff", "--unified=1", "HEAD~1..HEAD"])
                ?? runGit(at: repoURL, args: ["show", "--unified=1", "--format=", "HEAD"])
                ?? ""
        case "branch":
            let baseCandidates = ["main", "master", "origin/main", "origin/master"]
            let mergeBase = baseCandidates.lazy.compactMap { b -> String? in
                guard let s = runGit(at: repoURL, args: ["merge-base", "HEAD", b])?
                    .trimmingCharacters(in: .whitespacesAndNewlines),
                      s.count >= 7 else { return nil }
                return s
            }.first
            if let mb = mergeBase {
                diffOut = runGit(at: repoURL, args: ["diff", "--unified=1", "\(mb)..HEAD"]) ?? ""
            } else {
                diffOut = ""
            }
        default:
            diffOut = runGit(at: repoURL, args: ["diff", "--unified=1", "HEAD"]) ?? ""
        }

        var map = parseUnifiedDiffHunks(diffOut)

        if scope != "head" && scope != "branch",
           let status = runGit(at: repoURL, args: ["status", "--porcelain=v1", "-unormal"]) {
            for rawLine in status.split(separator: "\n") {
                let line = String(rawLine)
                guard line.hasPrefix("?? ") else { continue }
                let raw = String(line.dropFirst(3)).trimmingCharacters(in: CharacterSet(charactersIn: " \""))
                let rel = normalizeRelPath(raw)
                if rel.isEmpty || isDcosmosMetadataPath(rel) || map[rel] != nil { continue }
                let abs = repoURL.appendingPathComponent(rel)
                guard let text = try? String(contentsOf: abs, encoding: .utf8) else { continue }
                let lines = text.split(separator: "\n", omittingEmptySubsequences: false)
                let count = max(1, lines.count)
                let preview = lines.prefix(24).map { "+\($0)" }.joined(separator: "\n")
                map[rel, default: []].append(ModifiedLineHunk(
                    oldStart: 0,
                    oldLines: 0,
                    newStart: 1,
                    newLines: count,
                    added: count,
                    removed: 0,
                    previewPatch: "@@ -0,0 +1,\(count) @@ (new file)\n\(preview)"
                ))
            }
        }

        return map
    }

    private static func isHexOid(_ s: String) -> Bool {
        s.count >= 7 && s.count <= 64 && s.allSatisfy { $0.isHexDigit }
    }
}
