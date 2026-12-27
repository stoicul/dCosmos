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
}

/// Safe arg-array `/usr/bin/git` runner + zero-spawn `.git/HEAD` OID reader.
public enum GitWorktreeReader {
    public static func runGit(at repoURL: URL, args: [String]) -> String? {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        process.arguments = ["-C", repoURL.path] + args
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = Pipe()
        do {
            try process.run()
            process.waitUntilExit()
            guard process.terminationStatus == 0 else { return nil }
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            return String(decoding: data, as: UTF8.self)
        } catch {
            return nil
        }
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

    public static func dirtyFiles(at repoURL: URL) -> [String] {
        guard let out = runGit(at: repoURL, args: ["status", "--porcelain=v1", "-unormal"]) else {
            return []
        }
        return out.split(separator: "\n").compactMap { line in
            guard line.count > 3 else { return nil }
            let raw = String(line.dropFirst(3)).trimmingCharacters(in: .whitespaces)
            let path = raw.components(separatedBy: " -> ").last?.trimmingCharacters(in: CharacterSet(charactersIn: "\"")) ?? raw
            return normalizeRelPath(path)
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
                let packedRefs = gitDir.appendingPathComponent("packed-refs")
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

    private static func isHexOid(_ s: String) -> Bool {
        s.count >= 7 && s.count <= 64 && s.allSatisfy { $0.isHexDigit }
    }
}
