import Foundation

/// The commit ids that decide whether there is anything new. Reading them starts no process.
struct PushRefs: Hashable {
    var branch: String
    var head: String
    var pushed: String
}

/// Commits that reached `origin` after a document was last updated.
///
/// Git moves `refs/remotes/origin/<branch>` on every push and fetch, so reading that ref is enough:
/// nothing is fetched, and no hook or workflow is added to the project.
struct PushedChanges: Equatable {
    /// The newest pushed commit that is also checked out here.
    var commit = ""
    /// The commit the document describes.
    var base = ""
    var commits = 0
    /// Changed files, without the document itself and dCosmos metadata.
    var files: [String] = []
    /// Commits on `origin` that still have to be pulled.
    var notPulled = 0

    /// `nil` when no branch is checked out or the branch was never pushed.
    static func refs(at repo: URL) -> PushRefs? {
        guard let (gitDir, commonDir) = gitDirs(repo),
              let headFile = try? String(contentsOf: gitDir.appendingPathComponent("HEAD"), encoding: .utf8) else { return nil }
        let prefix = "ref: refs/heads/"
        guard headFile.hasPrefix(prefix) else { return nil }
        let branch = headFile.dropFirst(prefix.count).trimmingCharacters(in: .whitespacesAndNewlines)
        guard let head = readRef("refs/heads/\(branch)", in: commonDir),
              let pushed = readRef("refs/remotes/origin/\(branch)", in: commonDir) else { return nil }
        return PushRefs(branch: branch, head: head, pushed: pushed)
    }

    /// Compares the pushed commits with the commit a document describes. When that commit is unknown
    /// here (never recorded, or rewritten by a rebase), the last commit before `describedAt` is used.
    static func find(at repo: URL, refs: PushRefs, anchor: String?, describedAt: Int, docPath: String) -> PushedChanges {
        var out = PushedChanges()
        if refs.head == refs.pushed {
            out.commit = refs.pushed
        } else {
            out.notPulled = count(at: repo, from: refs.head, to: refs.pushed)
            guard let common = git(repo, ["merge-base", refs.head, refs.pushed]) else { return out }
            out.commit = common
        }
        let recorded = anchor.flatMap { git(repo, ["rev-parse", "--verify", "--quiet", "\($0)^{commit}"]) }
        guard let base = recorded ?? git(repo, ["rev-list", "-1", "--before=\(describedAt)", out.commit]) else { return out }
        out.base = base
        let commits = count(at: repo, from: base, to: out.commit)
        guard commits > 0 else { return out }
        let listed = GitWorktreeReader.runGit(
            at: repo, args: ["diff", "--name-only", "--relative", "-z", base, out.commit, "--", "."]
        ) ?? ""
        out.files = listed.split(separator: "\0").map(String.init).filter { file in
            file != docPath && !file.split(separator: "/").contains(".dcosmos")
        }
        out.files = out.files.filter(describesInfrastructure) + out.files.filter { !describesInfrastructure($0) }
        // A push that only holds the updated document must not start another update.
        if !out.files.isEmpty { out.commits = commits }
        return out
    }

    /// Long file lists are cut, so the files that say the most about the system come first.
    private static func describesInfrastructure(_ path: String) -> Bool {
        let name = (path.split(separator: "/").last.map(String.init) ?? path).lowercased()
        return name.contains("dockerfile") || name.contains("compose")
            || ["package.json", "cargo.toml", "pyproject.toml", "go.mod", "schema.prisma", "package.swift"].contains(name)
            || [".tf", ".yml", ".yaml", ".toml", ".bicep"].contains(where: name.hasSuffix)
    }

    /// The changes, cut to `maxChars`. Files that usually hold secrets are left out.
    func diff(at repo: URL, maxChars: Int) -> String {
        let shown = files.filter { file in
            let name = (file.split(separator: "/").last.map(String.init) ?? file).lowercased()
            return !name.hasPrefix(".env") && ![".pem", ".key", ".lock"].contains(where: name.hasSuffix) && name != "package-lock.json"
        }.prefix(40)
        guard !shown.isEmpty else { return "" }
        let args = ["--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", "--unified=1", "--relative", base, commit, "--"]
        let diff = GitWorktreeReader.runGit(at: repo, args: args + shown) ?? ""
        return diff.count > maxChars ? "\(diff.prefix(maxChars))\n(cut)" : diff
    }

    private static func git(_ repo: URL, _ args: [String]) -> String? {
        let out = GitWorktreeReader.runGit(at: repo, args: args)?.trimmingCharacters(in: .whitespacesAndNewlines)
        return out?.isEmpty == false ? out : nil
    }

    private static func count(at repo: URL, from: String, to: String) -> Int {
        git(repo, ["rev-list", "--count", "\(from)..\(to)"]).flatMap { Int($0) } ?? 0
    }

    /// The Git folder of a checkout and the folder that holds its shared refs.
    private static func gitDirs(_ repo: URL) -> (URL, URL)? {
        guard let root = GitWorktreeReader.checkoutRoot(of: repo) else { return nil }
        func resolve(_ path: String, from base: URL) -> URL {
            let clean = path.trimmingCharacters(in: .whitespacesAndNewlines)
            return clean.hasPrefix("/") ? URL(fileURLWithPath: clean) : base.appendingPathComponent(clean)
        }
        var gitDir = root.appendingPathComponent(".git")
        // In a linked worktree `.git` is a file that points to the real folder.
        if let pointer = try? String(contentsOf: gitDir, encoding: .utf8) {
            guard pointer.hasPrefix("gitdir:") else { return nil }
            gitDir = resolve(String(pointer.dropFirst("gitdir:".count)), from: root)
        }
        let common = try? String(contentsOf: gitDir.appendingPathComponent("commondir"), encoding: .utf8)
        return (gitDir, common.map { resolve($0, from: gitDir) } ?? gitDir)
    }

    private static func readRef(_ name: String, in commonDir: URL) -> String? {
        func isOid(_ s: some StringProtocol) -> Bool { s.count >= 40 && s.allSatisfy(\.isHexDigit) }
        if let raw = try? String(contentsOf: commonDir.appendingPathComponent(name), encoding: .utf8) {
            let oid = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if isOid(oid) { return oid }
        }
        guard let packed = try? String(contentsOf: commonDir.appendingPathComponent("packed-refs"), encoding: .utf8) else { return nil }
        for line in packed.split(separator: "\n") {
            let parts = line.split(separator: " ", maxSplits: 1)
            if parts.count == 2, parts[1] == name, isOid(parts[0]) { return String(parts[0]) }
        }
        return nil
    }
}
