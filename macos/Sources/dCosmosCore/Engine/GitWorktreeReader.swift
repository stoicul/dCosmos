import Foundation

/// Safe arg-array `/usr/bin/git` runner (zero shell interpolation).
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
        runGit(at: repoURL, args: ["rev-parse", "--abbrev-ref", "HEAD"])?
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    public static func dirtyFiles(at repoURL: URL) -> [String] {
        guard let out = runGit(at: repoURL, args: ["status", "--porcelain=v1", "-uall"]) else {
            return []
        }
        return out.split(separator: "\n").compactMap { line in
            guard line.count > 3 else { return nil }
            let raw = String(line.dropFirst(3)).trimmingCharacters(in: .whitespaces)
            return raw.components(separatedBy: " -> ").last?.trimmingCharacters(in: CharacterSet(charactersIn: "\""))
        }
    }
}
