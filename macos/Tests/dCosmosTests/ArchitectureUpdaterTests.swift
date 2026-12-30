@testable import dCosmosCore
import XCTest

final class ArchitectureUpdaterTests: XCTestCase {
    private let document = "---\ntitle: Shop\n---\n\n```mermaid\nflowchart LR\n  a --> b\n```\n\n| A | B |\n| --- | --- |\n"
    private var base: URL!
    private var repo: URL { base.appendingPathComponent("api") }
    private var docs: URL { base.appendingPathComponent("store") }

    override func setUpWithError() throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("dcosmos_push_\(UUID().uuidString)")
        for dir in ["origin.git", "api", "store/docs"] {
            try FileManager.default.createDirectory(at: base.appendingPathComponent(dir), withIntermediateDirectories: true)
        }
        git(["init", "-q", "--bare", "-b", "main"], at: base.appendingPathComponent("origin.git"))
        git(["init", "-q", "-b", "main"])
        git(["config", "user.name", "t"])
        git(["config", "user.email", "t@example.com"])
        git(["config", "commit.gpgsign", "false"])
        git(["remote", "add", "origin", base.appendingPathComponent("origin.git").path])
    }

    override func tearDown() { try? FileManager.default.removeItem(at: base) }

    @discardableResult
    private func git(_ args: [String], at url: URL? = nil) -> String {
        let out = GitWorktreeReader.runGit(at: url ?? repo, args: args)
        XCTAssertNotNil(out, args.joined(separator: " "))
        return (out ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func commit(_ file: String, _ text: String) throws -> String {
        let url = repo.appendingPathComponent(file)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try text.write(to: url, atomically: true, encoding: .utf8)
        git(["add", "-A"])
        git(["commit", "-q", "-m", file])
        return git(["rev-parse", "HEAD"])
    }

    private func describe(_ commit: String) throws {
        try SystemDigestAndNotes.stampProjectCommits(in: document, commits: ["api": commit])
            .write(to: docs.appendingPathComponent("docs/architecture.md"), atomically: true, encoding: .utf8)
    }

    private func status() -> ArchitecturePushStatus { ArchitectureUpdater.pushStatus(projectPaths: [repo.path], docsRoot: docs) }

    func testFindsPushedCommitsTheDiagramDoesNotDescribe() throws {
        let first = try commit("src/a.ts", "1")
        git(["push", "-q", "origin", "main"])
        XCTAssertEqual(status(), ArchitecturePushStatus(), "no diagram")
        try describe(String(first.prefix(12)))
        XCTAssertEqual(status().key, "")

        let second = try commit("src/b.ts", "2")
        XCTAssertEqual(status().key, "", "committed but not pushed")
        git(["push", "-q", "origin", "main"])
        XCTAssertTrue(status().key.hasSuffix("@\(second)"))
        XCTAssertEqual(status().projects.map(\.newCommits), [1])
        XCTAssertEqual(status().projectNames, "api")
        git(["pack-refs", "--all"])
        XCTAssertEqual(status().projects.map(\.changedFiles), [1], "packed refs")

        try describe(second)
        _ = try commit("docs/architecture.md", "diagram")
        git(["push", "-q", "origin", "main"])
        XCTAssertEqual(status().key, "", "only the diagram changed")

        _ = try commit("src/c.ts", "3")
        git(["push", "-q", "origin", "main"])
        git(["reset", "-q", "--hard", "HEAD~1"])
        XCTAssertEqual(status().key, "")
        XCTAssertEqual(status().projects.map(\.notPulled), [1])
    }

    func testLeavesTheDiagramOfOneProjectAlone() throws {
        _ = try commit("src/a.ts", "1")
        git(["push", "-q", "origin", "main"])
        let paths = [repo.path, docs.path]
        XCTAssertTrue(ArchitectureUpdater.readProjects(paths, docsRoot: repo, raw: document, includeLocal: false).isEmpty)
    }

    func testChecksTheFoldersOfOneRepositoryTogether() throws {
        _ = try commit("web/a.ts", "1")
        let first = try commit("admin/a.ts", "1")
        try FileManager.default.createDirectory(at: repo.appendingPathComponent("docs"), withIntermediateDirectories: true)
        try SystemDigestAndNotes.stampProjectCommits(in: document, commits: ["api": first])
            .write(to: repo.appendingPathComponent("docs/architecture.md"), atomically: true, encoding: .utf8)
        _ = try commit("compose.yml", "services: {}")
        git(["push", "-q", "origin", "main"])
        let paths = ["web", "admin"].map { repo.appendingPathComponent($0).path }
        XCTAssertEqual(GitWorktreeReader.sharedCheckoutRoot(of: paths), repo.standardizedFileURL.path)
        let status = ArchitectureUpdater.pushStatus(projectPaths: paths, docsRoot: repo)
        XCTAssertEqual(status.projects.map(\.name), ["api"])
        XCTAssertEqual(status.projects.map(\.changedFiles), [1], "a file beside the projects")
        XCTAssertNil(GitWorktreeReader.sharedCheckoutRoot(of: paths + [docs.path]))
    }

    func testUpdatesTheDiagramWithTheAnswerOfTheTool() throws {
        let first = try commit("src/a.ts", "1")
        try describe(first)
        let second = try commit("src/queue.ts", "new Queue('emails')")
        git(["push", "-q", "origin", "main"])

        // A stand-in for the `claude` tool: it checks its input and returns a new document.
        let bin = base.appendingPathComponent("bin")
        try FileManager.default.createDirectory(at: bin, withIntermediateDirectories: true)
        let answer = document.replacingOccurrences(of: "a --> b", with: "a --> b\n  a -.-> emails")
        let tool = bin.appendingPathComponent("claude")
        try "#!/bin/sh\ngrep -q 'src/queue.ts' || exit 3\ncat <<'END'\nHere it is:\n\(answer)END\n".write(to: tool, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: tool.path)
        let path = ProcessInfo.processInfo.environment["PATH"] ?? ""
        setenv("PATH", "\(bin.path):\(path)", 1)
        defer { setenv("PATH", path, 1) }
        try XCTSkipUnless(SystemDigestAndNotes.locateCliExecutable("claude") == tool.path, "another claude is found first")

        let changed = try ArchitectureUpdater.update(
            projectPaths: [repo.path], docsRoot: docs, cliId: "claude", model: nil, includeLocal: false, onLogLine: { _ in }
        )
        XCTAssertTrue(changed)
        let written = try String(contentsOf: docs.appendingPathComponent("docs/architecture.md"), encoding: .utf8)
        XCTAssertTrue(written.contains("a -.-> emails"))
        XCTAssertEqual(SystemDigestAndNotes.parseProjectCommits(from: written), ["api": String(second.prefix(12))])
        XCTAssertTrue(FileManager.default.fileExists(atPath: docs.appendingPathComponent(".dcosmos/architecture.previous.md").path))
        XCTAssertEqual(status().key, "")
    }

    func testAcceptsOnlyACompleteDocument() {
        XCTAssertEqual(ArchitectureUpdater.readReply("Here it is:\n\n\(document)"), .document(document))
        XCTAssertEqual(ArchitectureUpdater.readReply("```markdown\n\(document)```\nDone."), .document(document))
        XCTAssertEqual(ArchitectureUpdater.readReply("Checked.\nNO_ARCHITECTURE_CHANGE\n"), .noChange)
        for bad in ["", "I updated the file.", "---\ntitle: x\n---\nNo diagram", "---\nt: x\n---\n```mermaid\nflowchart LR\n a --> b"] {
            XCTAssertEqual(ArchitectureUpdater.readReply(bad), .unusable, bad)
        }
    }

    func testDoesNotOverwriteAnEditedDiagram() throws {
        try describe("aaaaaaaaaaaa")
        XCTAssertThrowsError(try ArchitectureUpdater.write("new", before: "something else", docsRoot: docs, anchors: [:]))
    }

    func testReadsDatesFromBothApps() {
        let file = docs.appendingPathComponent("docs/architecture.md")
        for date in ["2026-01-02T03:04:05Z", "2026-01-02T03:04:05.123456789+00:00"] {
            XCTAssertEqual(ArchitectureUpdater.describedAt(file, raw: "---\nanchoredAt: \"\(date)\"\n---"), 1_767_323_045)
        }
    }

    func testGivesNoToolWriteAccess() throws {
        for cli in ["codex", "claude", "gemini", "agy"] {
            let call = try XCTUnwrap(ArchitectureUpdater.readOnlyArguments(cliId: cli, root: "/r", dirs: ["/api"], model: "m", prompt: "PROMPT"))
            let line = call.args.joined(separator: " ")
            for word in ["accept-edits", "approve", "dangerously"] { XCTAssertFalse(line.contains(word), line) }
            XCTAssertEqual(line.contains("PROMPT"), !call.usesStdin)
        }
    }
}
