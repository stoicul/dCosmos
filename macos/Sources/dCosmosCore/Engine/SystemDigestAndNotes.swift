import CryptoKit
import Foundation

/// Handles `.dcosmos/system-digest.md`, `.dcosmos/notes/*.md` Screen Memories,
/// commit-anchored incremental drift detection, and local AI CLI orchestration (`codex`, `claude`, `gemini`, `agy`).
public enum SystemDigestAndNotes {
    // MARK: - System Digest (`.dcosmos/system-digest.md`)

    public static func renderSystemDigest(
        at repoURL: URL,
        projectCommits: [String: String],
        elements: [ElementInternals],
        facts: [ExtractedFileFacts],
        generatedAtIso: String
    ) -> String {
        var lines: [String] = []
        lines.append("---")
        lines.append("schemaVersion: 1")
        lines.append("generatedAt: \"\(generatedAtIso)\"")
        lines.append("projectCommits:")
        if projectCommits.isEmpty {
            lines.append("  {}")
        } else {
            for key in projectCommits.keys.sorted() {
                let oid = projectCommits[key] ?? ""
                let short = oid.count > 12 ? String(oid.prefix(12)) : oid
                lines.append("  \"\(key.replacingOccurrences(of: "\"", with: "\\\""))\": \"\(short)\"")
            }
        }
        lines.append("---")
        lines.append("")
        lines.append("# sCosmos System Digest")
        lines.append("")
        lines.append("> Read this file or call `dcosmos-mcp` `query_system_context` / `search_system` before scanning raw source directories.")
        lines.append("")
        lines.append("## Zones & Services")
        lines.append("")
        lines.append("| Element | Zone | Runtime | Handlers | Bindings |")
        lines.append("| :--- | :--- | :--- | :--- | :--- |")
        for el in elements {
            let zone = el.zone?.rawValue ?? "local"
            let hList = el.handlers.isEmpty ? "—" : el.handlers.prefix(5).map { "`\($0.name)()`" }.joined(separator: ", ")
            let bList = el.bindings.isEmpty ? "—" : el.bindings.prefix(6).map { "`\($0.name)` (\($0.kind))" }.joined(separator: ", ")
            lines.append("| `\(el.elementName)` | `\(zone)` | \(el.runtimeKind) | \(hList) | \(bList) |")
        }

        let entryLines = elements.flatMap { el in
            el.handlers.prefix(10).map { h in
                "- **`\(el.elementName)` · `\(h.name)()`** (`\(h.triggerKind)`) — `\(h.filePath):\(h.lineStart)` — \(h.summary)"
            }
        }
        if !entryLines.isEmpty {
            lines.append("")
            lines.append("## Key Entrypoints")
            lines.append("")
            lines.append(contentsOf: entryLines.prefix(24))
        }

        let tableLines = facts.flatMap { f in
            f.tables.map { t in "- **`\(t.name)`** (\(t.columns.count) cols) — `\(f.relPath)`" }
        }
        if !tableLines.isEmpty {
            lines.append("")
            lines.append("## Data Tables")
            lines.append("")
            lines.append(contentsOf: tableLines.prefix(20))
        }

        let notesDir = repoURL.appendingPathComponent(".dcosmos/notes")
        if let items = try? FileManager.default.contentsOfDirectory(at: notesDir, includingPropertiesForKeys: nil) {
            var noteLines: [String] = []
            for url in items where url.pathExtension.lowercased() == "md" {
                guard let raw = try? String(contentsOf: url, encoding: .utf8) else { continue }
                let fname = url.lastPathComponent
                var title = fname.replacingOccurrences(of: ".md", with: "")
                var mode = "summary"
                var commit = ""
                for line in raw.components(separatedBy: "\n").prefix(12) {
                    if let sep = line.firstIndex(of: ":") {
                        let k = line[..<sep].trimmingCharacters(in: .whitespaces)
                        let v = line[line.index(after: sep)...].trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r"))
                        if k == "title" && !v.isEmpty { title = v }
                        if k == "mode" && !v.isEmpty { mode = v }
                        if k == "anchoredCommit" && !v.isEmpty { commit = String(v.prefix(7)) }
                    }
                }
                let badge = commit.isEmpty ? "" : " @ `\(commit)`"
                noteLines.append("- `.dcosmos/notes/\(fname)` — **\(title)** (`\(mode)`\(badge))")
            }
            if !noteLines.isEmpty {
                lines.append("")
                lines.append("## Saved Screen Memories")
                lines.append("")
                lines.append(contentsOf: noteLines.sorted().prefix(24))
            }
        }
        lines.append("")
        return lines.joined(separator: "\n")
    }

    @discardableResult
    public static func writeSystemDigest(
        at repoURL: URL,
        projectCommits: [String: String],
        elements: [ElementInternals],
        facts: [ExtractedFileFacts]
    ) throws -> String {
        let dir = repoURL.appendingPathComponent(".dcosmos", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let iso = ISO8601DateFormatter().string(from: Date())
        let md = renderSystemDigest(at: repoURL, projectCommits: projectCommits, elements: elements, facts: facts, generatedAtIso: iso)
        try md.write(to: dir.appendingPathComponent("system-digest.md"), atomically: true, encoding: .utf8)
        return ".dcosmos/system-digest.md"
    }

    // MARK: - Screen Memories (`.dcosmos/notes/*.md`)

    public static func computeSourceFilesHash(at repoURL: URL, sourceFiles: [String]) -> String? {
        guard !sourceFiles.isEmpty else { return nil }
        var hasher = SHA256()
        var foundAny = false
        for rel in sourceFiles.sorted() {
            let url = repoURL.appendingPathComponent(rel)
            if let data = try? Data(contentsOf: url) {
                hasher.update(data: Data(rel.utf8))
                hasher.update(data: data)
                foundAny = true
            }
        }
        guard foundAny else { return nil }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    public static func loadScreenMemory(
        repoURL: URL,
        screenKey: String,
        sourceFiles: [String],
        docsRepoURL: URL? = nil
    ) -> ScreenMemoryNote? {
        let storageRoot = docsRepoURL ?? repoURL
        let slug = slugIdentifier(screenKey)
        let relPath = ".dcosmos/notes/\(slug).md"
        let url = storageRoot.appendingPathComponent(relPath)
        guard let raw = try? String(contentsOf: url, encoding: .utf8) else { return nil }

        var title = screenKey
        var mode = "summary"
        var sourceHash: String?
        var anchoredCommit: String?
        var updatedAt = ""
        var parsedFiles: [String] = []
        var body = raw

        let norm = raw.replacingOccurrences(of: "\r\n", with: "\n")
        if norm.hasPrefix("---\n"), let endRange = norm.range(of: "\n---\n", range: norm.index(norm.startIndex, offsetBy: 4)..<norm.endIndex) {
            let header = String(norm[norm.index(norm.startIndex, offsetBy: 4)..<endRange.lowerBound])
            body = String(norm[endRange.upperBound...]).trimmingCharacters(in: .newlines)
            for line in header.components(separatedBy: "\n") {
                if let sep = line.firstIndex(of: ":") {
                    let k = line[..<sep].trimmingCharacters(in: .whitespaces)
                    let v = line[line.index(after: sep)...].trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r"))
                    switch k {
                    case "title": if !v.isEmpty { title = v }
                    case "mode": if !v.isEmpty { mode = v }
                    case "sourceHash": if !v.isEmpty { sourceHash = v }
                    case "anchoredCommit": if !v.isEmpty { anchoredCommit = v }
                    case "updatedAt": updatedAt = v
                    case "sourceFiles":
                        parsedFiles = v.trimmingCharacters(in: CharacterSet(charactersIn: "[]")).split(separator: ",").map {
                            $0.trimmingCharacters(in: CharacterSet(charactersIn: " \"'"))
                        }.filter { !$0.isEmpty }
                    default: break
                    }
                }
            }
        }

        let effectiveFiles = parsedFiles.isEmpty ? sourceFiles : parsedFiles
        let currentHash = computeSourceFilesHash(at: repoURL, sourceFiles: effectiveFiles)
        let isStale = (sourceHash != nil && currentHash != nil && sourceHash != currentHash)

        return ScreenMemoryNote(
            screenKey: screenKey,
            title: title,
            mode: mode,
            relPath: relPath,
            sourceFiles: effectiveFiles,
            sourceHash: sourceHash,
            currentHash: currentHash,
            anchoredCommit: anchoredCommit,
            isStale: isStale,
            updatedAt: updatedAt,
            body: body
        )
    }

    @discardableResult
    public static func saveScreenMemory(
        repoURL: URL,
        screenKey: String,
        title: String,
        mode: String,
        sourceFiles: [String],
        body: String,
        docsRepoURL: URL? = nil
    ) throws -> ScreenMemoryNote {
        let storageRoot = docsRepoURL ?? repoURL
        let notesDir = storageRoot.appendingPathComponent(".dcosmos/notes", isDirectory: true)
        try FileManager.default.createDirectory(at: notesDir, withIntermediateDirectories: true)

        let slug = slugIdentifier(screenKey)
        let relPath = ".dcosmos/notes/\(slug).md"
        let currentHash = computeSourceFilesHash(at: repoURL, sourceFiles: sourceFiles)
        let headOid = GitWorktreeReader.resolveHeadOidFast(at: repoURL).map { String($0.prefix(12)) }
        let updatedAt = ISO8601DateFormatter().string(from: Date())

        let note = ScreenMemoryNote(
            screenKey: screenKey,
            title: title,
            mode: mode,
            relPath: relPath,
            sourceFiles: sourceFiles,
            sourceHash: currentHash,
            currentHash: currentHash,
            anchoredCommit: headOid,
            isStale: false,
            updatedAt: updatedAt,
            body: body
        )

        let filesList = sourceFiles.map { "\"\($0)\"" }.joined(separator: ", ")
        var md = "---\n"
        md += "screenKey: \"\(screenKey)\"\n"
        md += "title: \"\(title.replacingOccurrences(of: "\"", with: "\\\""))\"\n"
        md += "mode: \"\(mode)\"\n"
        if let currentHash { md += "sourceHash: \"\(currentHash)\"\n" }
        if let headOid { md += "anchoredCommit: \"\(headOid)\"\n" }
        md += "sourceFiles: [\(filesList)]\n"
        md += "updatedAt: \"\(updatedAt)\"\n"
        md += "---\n\n"
        md += body
        if !body.hasSuffix("\n") { md += "\n" }

        try md.write(to: storageRoot.appendingPathComponent(relPath), atomically: true, encoding: .utf8)
        return note
    }

    // MARK: - Local AI CLI Detection & Prompt Execution

    public static func detectLocalAiClis() -> [LocalAiCli] {
        let specs: [(id: String, label: String, bin: String)] = [
            ("codex", "Codex CLI (ChatGPT sub)", "codex"),
            ("claude", "Claude Code (Claude sub)", "claude"),
            ("gemini", "Gemini CLI (Google sub)", "gemini"),
            ("agy", "Antigravity CLI (agy)", "agy"),
        ]
        return specs.map { spec in
            LocalAiCli(id: spec.id, label: spec.label, executable: spec.bin, available: locateCliExecutable(spec.bin) != nil)
        }
    }

    public static func locateCliExecutable(_ bin: String) -> String? {
        let searchPaths = (ProcessInfo.processInfo.environment["PATH"] ?? "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin")
            .split(separator: ":")
            .map(String.init)
            + [
                "\(NSHomeDirectory())/.local/bin",
                "\(NSHomeDirectory())/.npm-global/bin",
                "/opt/homebrew/bin",
                "/usr/local/bin",
            ]
        let fm = FileManager.default
        for dir in searchPaths {
            let candidate = URL(fileURLWithPath: dir).appendingPathComponent(bin).path
            if fm.isExecutableFile(atPath: candidate) {
                return candidate
            }
        }
        return nil
    }

    public static func explainScreenWithCli(
        repoURL: URL,
        screenKey: String,
        elementName: String,
        scopePath: String?,
        mode: ExplainMode,
        sourceFiles: [String],
        cliId: String,
        model: String? = nil,
        docsRepoURL: URL? = nil,
        onLogLine: ((String, Bool) -> Void)? = nil
    ) throws -> ScreenMemoryNote {
        let internals = LogicFlowExtractor.extractElementInternals(at: repoURL, elementName: elementName, scopePath: scopePath)
        let contextSummary = """
        Element: \(elementName) (\(internals.runtimeKind), zone: \(internals.zone?.rawValue ?? "local"))
        Bindings: \(internals.bindings.map { "\($0.name) (\($0.kind))" }.joined(separator: ", "))
        Handlers: \(internals.handlers.map { "\($0.name) [\($0.filePath):\($0.lineStart)] - \($0.summary)" }.joined(separator: "; "))
        Source files: \(sourceFiles.joined(separator: ", "))
        """
        let modeInstructions: String
        switch mode {
        case .summary:
            modeInstructions = """
            Write a crisp executive summary in Markdown covering:
            1. Responsibility & execution zone
            2. Core triggers, entrypoints & runtime bindings
            3. Key outputs & dependencies.
            """
        case .walkthrough:
            modeInstructions = """
            Write a step-by-step developer walkthrough in Markdown tracing a typical request/event:
            1. Where execution enters (file + symbol)
            2. Ordered steps and state transitions
            3. Where side effects, persistence, or responses occur.
            """
        case .logicFlow:
            modeInstructions = """
            Write a control-flow & branching breakdown in Markdown:
            1. Main decision branches and guards
            2. Data transformations between steps
            3. Error handling, retries, and fallback paths
            4. Include a compact ```mermaid flowchart TD block summarizing the flow.
            """
        case .contracts:
            modeInstructions = """
            Write a contracts & boundaries reference in Markdown:
            1. Public APIs, routes, IPC commands, and event signatures
            2. Input/output shapes, schemas, and storage bindings
            3. Upstream callers and downstream service contracts.
            """
        case .audit:
            modeInstructions = """
            Write a technical risk & architecture audit in Markdown:
            1. Potential failure modes, unhandled edge cases, and bottlenecks
            2. Security, permission, or trust-boundary concerns
            3. Concrete, prioritized recommendations.
            """
        }
        let prompt = """
        You are documenting '\(elementName)' in sCosmos (mode: \(mode.rawValue)).
        Return only clean Markdown (no preamble or conversational filler).
        \(modeInstructions)
        Context:
        \(contextSummary)
        """
        let aiOutput = try runCliPrompt(cliId: cliId, model: model, prompt: prompt, cwd: repoURL, onLogLine: onLogLine)
        let cleanBody = extractCleanMarkdown(from: aiOutput)
        return try saveScreenMemory(
            repoURL: repoURL,
            screenKey: screenKey,
            title: "\(elementName) — \(mode.label)",
            mode: mode.rawValue,
            sourceFiles: sourceFiles,
            body: cleanBody,
            docsRepoURL: docsRepoURL
        )
    }

    public static func explainWipWithCli(
        projectPaths: [String],
        cliId: String,
        model: String? = nil,
        cwd: URL,
        onLogLine: ((String, Bool) -> Void)? = nil
    ) throws -> String {
        let report = previewWorkingTreeImpact(projectPaths: projectPaths)
        let deltasSummary = report.nodeDeltas.prefix(24).map { "- [\($0.state)] \($0.elementName) · \($0.label) (\($0.detail))" }.joined(separator: "\n")
        let logicSummary = report.logicDeltas.prefix(24).map { "- \($0.elementName) · \($0.label): \($0.detail)" }.joined(separator: "\n")
        let filesSummary = report.dirtyFiles.prefix(40).joined(separator: "\n")
        let prompt = """
        You are summarizing uncommitted working-tree changes in sCosmos.
        Return only clean Markdown (no preamble or conversational filler) covering:
        1. High-level summary of what changed
        2. Impacted services, contracts & logic shifts
        3. Risk areas and suggested verification checks before committing.

        Dirty files (\(report.totalDirtyFiles)):
        \(filesSummary.isEmpty ? "(none)" : filesSummary)

        Contract deltas:
        \(deltasSummary.isEmpty ? "(none)" : deltasSummary)

        Logic shifts:
        \(logicSummary.isEmpty ? "(none)" : logicSummary)
        """
        let raw = try runCliPrompt(cliId: cliId, model: model, prompt: prompt, cwd: cwd, extraDirs: projectPaths, onLogLine: onLogLine)
        let clean = extractCleanMarkdown(from: raw)
        let dcosmosDir = cwd.appendingPathComponent(".git/dcosmos", isDirectory: true)
        try FileManager.default.createDirectory(at: dcosmosDir, withIntermediateDirectories: true)
        let target = dcosmosDir.appendingPathComponent("wip-preview.md")
        try clean.write(to: target, atomically: true, encoding: .utf8)
        return ".git/dcosmos/wip-preview.md"
    }

    public static func generateElementLogicWithCli(
        repoURL: URL,
        elementName: String,
        scopePath: String?,
        cliId: String,
        model: String? = nil,
        docsRepoURL: URL? = nil,
        onLogLine: ((String, Bool) -> Void)? = nil
    ) throws -> String {
        let internals = LogicFlowExtractor.extractElementInternals(at: repoURL, elementName: elementName, scopePath: scopePath)
        let prompt = """
        Generate concise Markdown logic documentation for '\(elementName)' (\(internals.runtimeKind)).
        Include a ```mermaid flowchart block showing triggers, handlers, decisions, and bindings:
        Handlers: \(internals.handlers.map { "\($0.name) (\($0.filePath):\($0.lineStart))" }.joined(separator: ", "))
        Bindings: \(internals.bindings.map { "\($0.name) [\($0.kind)]" }.joined(separator: ", "))
        """
        let output = try runCliPrompt(cliId: cliId, model: model, prompt: prompt, cwd: repoURL, onLogLine: onLogLine)
        let clean = extractCleanMarkdown(from: output)
        let storageRoot = docsRepoURL ?? repoURL
        let dir = storageRoot.appendingPathComponent("docs/flows", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let rel = "docs/flows/\(slugIdentifier(elementName)).md"
        try clean.write(to: storageRoot.appendingPathComponent(rel), atomically: true, encoding: .utf8)
        return rel
    }

    private static func collectWorkspaceInfraDossier(workspacePaths: [String]) -> String {
        let fm = FileManager.default
        let skipDirs: Set<String> = [
            "node_modules", ".git", "dist", "build", "target", ".build", ".next", ".turbo", ".astro", "coverage", "tmp", "__pycache__", ".venv", "venv"
        ]
        let techDeps: [(token: String, label: String)] = [
            ("@aws-sdk/client-sqs", "AWS SQS"),
            ("@aws-sdk/client-sns", "AWS SNS"),
            ("@aws-sdk/client-s3", "AWS S3"),
            ("@aws-sdk/client-dynamodb", "DynamoDB"),
            ("@aws-sdk/client-eventbridge", "EventBridge"),
            ("@aws-sdk/client-lambda", "AWS Lambda"),
            ("@aws-sdk/client-ses", "AWS SES"),
            ("@aws-sdk/client-kinesis", "Kinesis"),
            ("@aws-sdk/client-ecs", "AWS ECS"),
            ("@aws-sdk/client-rds", "AWS RDS"),
            ("@aws-sdk/client-secrets-manager", "Secrets Manager"),
            ("@aws-sdk/client-ssm", "SSM"),
            ("@aws-sdk/client-step-functions", "Step Functions"),
            ("@aws-sdk/client-sfn", "Step Functions"),
            ("@aws-sdk/client-cloudfront", "CloudFront"),
            ("@aws-sdk/client-cognito", "Cognito"),
            ("@pulumi/aws", "Pulumi AWS"),
            ("@pulumi/azure", "Pulumi Azure"),
            ("@pulumi/cloudflare", "Pulumi Cloudflare"),
            ("@azure/service-bus", "Azure Service Bus"),
            ("@azure/storage-blob", "Azure Blob Storage"),
            ("@azure/storage-queue", "Azure Queue Storage"),
            ("@azure/cosmos", "Azure Cosmos DB"),
            ("@azure/functions", "Azure Functions"),
            ("@clickhouse", "ClickHouse"),
            ("clickhouse", "ClickHouse"),
            ("ioredis", "Redis"),
            ("redis", "Redis"),
            ("kafkajs", "Kafka"),
            ("amqplib", "RabbitMQ"),
            ("bullmq", "BullMQ"),
            ("drizzle-orm", "Drizzle ORM"),
            ("prisma", "Prisma"),
            ("typeorm", "TypeORM"),
            ("sequelize", "Sequelize"),
            ("mongoose", "MongoDB"),
            ("mongodb", "MongoDB"),
            ("pg", "PostgreSQL"),
            ("postgres", "PostgreSQL"),
            ("psycopg", "PostgreSQL"),
            ("sqlalchemy", "SQLAlchemy"),
            ("mysql2", "MySQL"),
            ("better-sqlite3", "SQLite"),
            ("sqlite", "SQLite"),
            ("serverless", "Serverless Framework"),
            ("hono", "Hono"),
            ("express", "Express"),
            ("fastify", "Fastify"),
            ("@nestjs/core", "NestJS"),
            ("react", "React"),
            ("next", "Next.js"),
            ("vite", "Vite"),
            ("astro", "Astro"),
            ("tailwindcss", "Tailwind"),
            ("stripe", "Stripe"),
            ("resend", "Resend"),
            ("nodemailer", "SMTP/Email"),
            ("openai", "OpenAI"),
            ("@anthropic-ai", "Anthropic"),
            ("boto3", "AWS Boto3"),
            ("azure-functions", "Azure Functions"),
            ("fastapi", "FastAPI"),
            ("graphql", "GraphQL"),
            ("apollo", "GraphQL"),
            ("zod", "Zod"),
            ("opensearch", "OpenSearch"),
            ("elasticsearch", "Elasticsearch"),
        ]
        let composeServices: [(token: String, label: String)] = [
            ("postgres", "PostgreSQL"),
            ("clickhouse", "ClickHouse"),
            ("redis", "Redis"),
            ("rabbitmq", "RabbitMQ"),
            ("kafka", "Kafka"),
            ("localstack", "LocalStack/AWS"),
            ("minio", "MinIO/S3"),
            ("azurite", "Azurite/Azure"),
            ("mongo", "MongoDB"),
            ("mysql", "MySQL"),
            ("opensearch", "OpenSearch"),
            ("elastic", "Elasticsearch"),
            ("mailhog", "MailHog"),
            ("mailpit", "Mailpit"),
        ]

        func readCapped(_ url: URL, limit: Int = 24_000) -> String? {
            guard let data = try? Data(contentsOf: url, options: .mappedIfSafe) else { return nil }
            let slice = data.count > limit ? data.prefix(limit) : data
            return String(decoding: slice, as: UTF8.self)
        }

        func collectInterestingFiles(in root: URL) -> [String] {
            var found: [String] = []
            func walk(_ dir: URL, depth: Int) {
                guard depth <= 2, found.count < 28 else { return }
                guard let items = try? fm.contentsOfDirectory(
                    at: dir,
                    includingPropertiesForKeys: [.isDirectoryKey],
                    options: [.skipsPackageDescendants]
                ) else { return }
                for item in items {
                    let name = item.lastPathComponent
                    let low = name.lowercased()
                    let isDir = (try? item.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
                    if isDir {
                        if skipDirs.contains(name) { continue }
                        if name == ".github" || depth < 2 {
                            walk(item, depth: depth + 1)
                        }
                        continue
                    }
                    let isMatch =
                        low.hasPrefix("serverless") && (low.hasSuffix(".yml") || low.hasSuffix(".yaml"))
                        || low.hasPrefix("pulumi") && (low.hasSuffix(".yaml") || low.hasSuffix(".yml"))
                        || low.hasPrefix("ecs-") && low.hasSuffix(".json")
                        || low == "container.template.json"
                        || low.hasPrefix("docker-compose") && (low.hasSuffix(".yml") || low.hasSuffix(".yaml"))
                        || low == "dockerfile"
                        || low == "wrangler.toml" || low == "wrangler.json" || low == "wrangler.jsonc"
                        || low == "host.json" || low == "local.settings.json"
                        || low.hasSuffix(".tf") || low == "cdk.json" || low == "sam.yaml" || low == "template.yaml"
                        || low == "vercel.json" || low == "fly.toml"
                        || low == "package.json" || low == "pyproject.toml" || low == "requirements.txt"
                        || low == "cargo.toml" || low == "go.mod" || low == "bun.lock" || low == "bunfig.toml"
                        || (dir.lastPathComponent == "workflows" && (low.hasSuffix(".yml") || low.hasSuffix(".yaml")))
                    if isMatch {
                        let rel = item.path.hasPrefix(root.path + "/")
                            ? String(item.path.dropFirst(root.path.count + 1))
                            : name
                        found.append(rel)
                    }
                }
            }
            walk(root, depth: 0)
            return found.sorted()
        }

        func extractRegexMatches(_ text: String, pattern: String, group: Int = 1, max: Int = 10) -> [String] {
            guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return [] }
            let ns = text as NSString
            var out: [String] = []
            var seen = Set<String>()
            for m in regex.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
                guard m.numberOfRanges > group, m.range(at: group).location != NSNotFound else { continue }
                let val = ns.substring(with: m.range(at: group)).trimmingCharacters(in: CharacterSet(charactersIn: " \"',:"))
                if !val.isEmpty && seen.insert(val).inserted {
                    out.append(val)
                    if out.count >= max { break }
                }
            }
            return out
        }

        var lines: [String] = []
        for path in workspacePaths {
            let url = URL(fileURLWithPath: path)
            let name = url.lastPathComponent
            let internals = LogicFlowExtractor.extractElementInternals(at: url, elementName: name)
            let files = collectInterestingFiles(in: url)

            var tech = Set<String>()
            var resources = Set<String>()
            var infraFiles: [String] = []

            for rel in files {
                let low = rel.lowercased()
                let fileURL = url.appendingPathComponent(rel)
                let isManifest = low.hasSuffix("package.json") || low.hasSuffix("pyproject.toml") || low.hasSuffix("requirements.txt") || low.hasSuffix("cargo.toml") || low.hasSuffix("go.mod")
                if !isManifest { infraFiles.append(rel) }

                guard let raw = readCapped(fileURL) else { continue }
                let rawLow = raw.lowercased()

                if low.hasSuffix("bun.lock") || low.hasSuffix("bunfig.toml") { tech.insert("Bun") }
                if low == "dockerfile" || low.hasPrefix("dockerfile") { tech.insert("Docker") }
                if low.contains("ecs-") || low.contains("container.template.json") {
                    tech.insert("AWS ECS")
                    if rawLow.contains("fargate") { tech.insert("Fargate") }
                    for port in extractRegexMatches(raw, pattern: #""containerPort"\s*:\s*(\d+)"#, max: 4) {
                        resources.insert("port:\(port)")
                    }
                    for img in extractRegexMatches(raw, pattern: #""image"\s*:\s*"([^"]+)""#, max: 3) {
                        let shortImg = img.split(separator: "/").last.map(String.init) ?? img
                        resources.insert("img:\(shortImg)")
                    }
                }
                if low.contains("serverless") {
                    tech.insert("Serverless Framework")
                    if rawLow.contains("name: aws") || rawLow.contains("aws:") { tech.insert("AWS") }
                    if rawLow.contains("name: azure") || rawLow.contains("azure") { tech.insert("Azure") }
                    if rawLow.contains("sqs:") { tech.insert("AWS SQS") }
                    if rawLow.contains("sns:") { tech.insert("AWS SNS") }
                    if rawLow.contains("eventbridge:") { tech.insert("EventBridge") }
                    if rawLow.contains("s3:") { tech.insert("AWS S3") }
                    if rawLow.contains("schedule:") { tech.insert("Cron/Schedule") }
                    if rawLow.contains("httpapi:") || rawLow.contains("http:") { tech.insert("API Gateway") }
                    if rawLow.contains("servicebus") { tech.insert("Azure Service Bus") }
                    if rawLow.contains("timer") { tech.insert("Timer Trigger") }
                    if rawLow.contains("python") { tech.insert("Python") }
                    for q in extractRegexMatches(raw, pattern: #"arn:aws:sqs:[^\n"']*:([A-Za-z0-9._-]+)"#, max: 6) {
                        resources.insert("sqs:\(q)")
                    }
                    for q in extractRegexMatches(raw, pattern: #"queueName:\s*([^\n]+)"#, max: 6) {
                        resources.insert("queue:\(q)")
                    }
                    for t in extractRegexMatches(raw, pattern: #"topicName:\s*([^\n]+)"#, max: 6) {
                        resources.insert("topic:\(t)")
                    }
                    for fn in extractRegexMatches(raw, pattern: #"^  ([A-Za-z0-9_-]+):\s*$"#, max: 8) {
                        if !["provider", "custom", "plugins", "package", "resources", "environment", "iam", "functions", "layers", "conditions", "outputs"].contains(fn.lowercased()) {
                            resources.insert("fn:\(fn)")
                        }
                    }
                }
                if low.contains("pulumi") {
                    tech.insert("Pulumi IaC")
                    if rawLow.contains("aws") { tech.insert("AWS") }
                    if rawLow.contains("azure") { tech.insert("Azure") }
                    if rawLow.contains("cloudflare") { tech.insert("Cloudflare") }
                }
                if low.contains("docker-compose") {
                    tech.insert("Docker Compose")
                    for svc in composeServices where rawLow.contains(svc.token) {
                        tech.insert(svc.label)
                        resources.insert("svc:\(svc.label)")
                    }
                }
                if low.contains("wrangler.") {
                    tech.insert("Cloudflare Workers")
                    if rawLow.contains("kv_namespaces") { tech.insert("Cloudflare KV") }
                    if rawLow.contains("d1_databases") { tech.insert("Cloudflare D1") }
                    if rawLow.contains("r2_buckets") { tech.insert("Cloudflare R2") }
                    if rawLow.contains("queues") { tech.insert("Cloudflare Queues") }
                    if rawLow.contains("crons") { tech.insert("Cron Triggers") }
                }
                if low == "host.json" || low == "local.settings.json" {
                    tech.insert("Azure Functions")
                }
                if low.hasSuffix(".tf") { tech.insert("Terraform") }
                if low == "cdk.json" { tech.insert("AWS CDK") }
                if low.contains("workflows/") { tech.insert("GitHub Actions") }
                if low.hasSuffix("package.json") || low.hasSuffix("pyproject.toml") || low.hasSuffix("requirements.txt") || low.hasSuffix("cargo.toml") || low.hasSuffix("go.mod") {
                    for dep in techDeps where rawLow.contains(dep.token) {
                        tech.insert(dep.label)
                    }
                }
            }

            // Include detected runtime bindings (queues, KV, D1, R2, etc.)
            for b in internals.bindings.prefix(12) {
                if !b.name.isEmpty {
                    resources.insert("\(b.kind):\(b.name)")
                }
            }

            // Peek at infra/src filenames quickly if present (for Pulumi modules)
            let infraSrc = url.appendingPathComponent("src")
            if name.lowercased().contains("infra"),
               let srcItems = try? fm.contentsOfDirectory(atPath: infraSrc.path) {
                let sample = srcItems.filter { !$0.hasPrefix(".") }.sorted().prefix(12).joined(separator: ", ")
                if !sample.isEmpty { resources.insert("modules:[\(sample)]") }
            }

            let infraList = infraFiles.prefix(10).joined(separator: ", ")
            let techList = tech.sorted().prefix(14).joined(separator: ", ")
            let resList = resources.sorted().prefix(12).joined(separator: ", ")
            lines.append("- \(name) (\(path)) | runtime: \(internals.runtimeKind) | infra: [\(infraList)] | tech: [\(techList)] | resources: [\(resList)]")
        }
        return lines.joined(separator: "\n")
    }

    public static func generateSystemMapWithCli(
        repoURL: URL,
        cliId: String,
        model: String? = nil,
        workspacePaths: [String],
        onLogLine: ((String, Bool) -> Void)? = nil
    ) throws -> String {
        var commitsMap: [String: String] = [:]
        for path in workspacePaths {
            let url = URL(fileURLWithPath: path)
            let name = url.lastPathComponent
            if let oid = GitWorktreeReader.resolveHeadOidFast(at: url) {
                commitsMap[name] = String(oid.prefix(12))
            }
        }
        let inventory = SystemInventoryScanner.scan(projectPaths: workspacePaths)
        let dossier = """
        \(collectWorkspaceInfraDossier(workspacePaths: workspacePaths))

        Components and connections found in config files and code (with where they were found). Every one of them must appear in the diagram unless the files show that it is unused:
        \(InventoryTopology.describe(inventory, maxLength: 24_000))
        """

        let dir = repoURL.appendingPathComponent("docs", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let target = dir.appendingPathComponent("architecture.md")
        let beforeContent = try? String(contentsOf: target, encoding: .utf8)

        let prompt = """
        You are a principal cloud & systems architect producing a detailed, publication-grade system architecture diagram for sCosmos.

        IMPORTANT: First inspect the actual infrastructure and config files across the workspace repositories listed below (for example: `serverless*.yml`, `Pulumi*.yaml`, `infra/src/*`, `ecs-*.json`, `docker-compose*.yml`, `Dockerfile`, `wrangler.*`, `host.json`, `*.tf`, `package.json`, `pyproject.toml`, `README.md`). Use ONLY technologies, queues, databases, caches, buckets, cloud providers, and integrations confirmed by the workspace files — do NOT invent services.

        I want to see the **ACTUAL TECHNOLOGY & CLOUD ARCHITECTURE** and how everything fits together — NOT code flow, NOT function names, NOT a flat list of repository folder names, and NOT env-var dumps.

        Workspace repositories & pre-scanned infra signals:
        \(dossier)

        Write the architecture document to `docs/architecture.md` (and also return the full clean Markdown starting with YAML frontmatter `---`).

        Requirements for `docs/architecture.md`:
        1. YAML frontmatter with `title`, `type: system-map`, and `updated`.
        2. A single ` ```mermaid ` `flowchart LR` block with **12–28 well-chosen architectural nodes** showing the real system topology:
           - Clients, portals & edge/CDN (use stadium shape `(["Name<br/>Actual Tech"])`)
           - API gateways, containers, microservices & serverless compute (use rectangle shape `["Name<br/>Actual Tech"]`)
           - Queues, topics, streams & event buses — AWS SQS, SNS, EventBridge, Azure Service Bus, Kafka, RabbitMQ, BullMQ, DLQs, etc. (use hexagon shape `{{"Name<br/>Actual Tech"}}`)
           - Databases, analytics/OLAP warehouses, caches & object storage — PostgreSQL/RDS, ClickHouse, DynamoDB, CosmosDB, Redis, S3, R2, Blob Storage, etc. (use cylinder shape `[("Name<br/>Actual Tech")]`)
           - IaC, CI/CD pipelines & external SaaS integrations (use rectangle `["Name<br/>Actual Tech"]`)
        3. Node labels MUST be two lines separated by `<br/>` ONLY: `"Clear System Name<br/>Actual Tech Stack"`. Do NOT use `<small>`, `<b>`, `<i>`, emoji, or other HTML tags inside node labels.
        4. Group nodes into clean architectural `subgraph` blocks (for example: Clients & Edge, Compute & APIs, Messaging & Queues, Data & Analytics, External SaaS, IaC & CI/CD). Do NOT use `classDef`, `class`, or `style` statements inside the Mermaid block.
        5. Add sCosmos metadata directives inside the Mermaid block:
           - `%% @dcosmos-zone id="<subgraphId>" kind="local|edge|cloud|ci|external" label="<Clean Zone Label>"`
           - `%% @dcosmos-icon id="<nodeId>" icon="web|api|worker|queue|database|kv|storage|cloud|auth|mail|cron|ai|billing|docs|git|cli|desktop|mobile|service"`
           - `%% @dcosmos-bind <nodeId> path="<repoFolderName>"` for compute/portal nodes backed by a workspace repo so drill-down stays linked.
        6. Label EVERY edge with the real protocol or transport (e.g. `HTTPS / REST`, `SQS Publish`, `SQS Trigger`, `EventBridge`, `SQL`, `OLAP / HTTP`, `Redis`, `S3 Read/Write`, `Webhook`, `Pulumi Deploy`). Use solid `-->` for synchronous calls/reads/writes and dotted `-.->` for async queues, events, webhooks, and CI/CD deployments.
        7. After the Mermaid block, add concise Markdown tables:
           - **Architecture Layers & Tech Stack**
           - **Data, Storage & Messaging Infrastructure**
           - **Key End-to-End Flows** (short bulleted summary of how requests and async events traverse the tech stack)
        """
        let output = try runCliPrompt(cliId: cliId, model: model, prompt: prompt, cwd: repoURL, extraDirs: workspacePaths, onLogLine: onLogLine)
        let afterDisk = try? String(contentsOf: target, encoding: .utf8)
        let chosen: String
        if let afterDisk, afterDisk != beforeContent, !afterDisk.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            chosen = afterDisk
        } else {
            chosen = extractCleanMarkdown(from: output)
        }
        let stamped = stampProjectCommits(in: chosen, commits: commitsMap)
        try stamped.write(to: target, atomically: true, encoding: .utf8)
        return "docs/architecture.md"
    }

    public static func createSystemMapTemplate(at repoURL: URL, projectPaths: [String]) throws -> String {
        let docsDir = repoURL.appendingPathComponent("docs", isDirectory: true)
        try FileManager.default.createDirectory(at: docsDir, withIntermediateDirectories: true)
        let target = docsDir.appendingPathComponent("architecture.md")
        var commitsYaml = ""
        var nodesLines: [String] = []
        for p in projectPaths.prefix(12) {
            let u = URL(fileURLWithPath: p)
            let name = u.lastPathComponent
            let id = slugIdentifier(name)
            if let oid = GitWorktreeReader.resolveHeadOidFast(at: u) {
                commitsYaml += "  \"\(name)\": \"\(String(oid.prefix(12)))\"\n"
            }
            nodesLines.append("        \(id)[\"\(name)\"]")
        }
        if commitsYaml.isEmpty { commitsYaml = "  {}\n" }
        let content = """
        ---
        title: System Architecture
        type: system-map
        anchoredAt: "\(ISO8601DateFormatter().string(from: Date()))"
        projectCommits:
        \(commitsYaml)---

        # System Architecture

        ```mermaid
        flowchart LR
            %% @dcosmos-sync id="system-map" lens="c4-context"
            %% @dcosmos-zone id="zone_local" kind="local" label="Local Workspace"
            subgraph zone_local ["Local Workspace"]
        \(nodesLines.joined(separator: "\n"))
            end
        ```
        """
        try content.write(to: target, atomically: true, encoding: .utf8)
        return "docs/architecture.md"
    }

    static func enrichedEnvironment() -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        let home = NSHomeDirectory()
        let extras = [
            "\(home)/.local/bin",
            "\(home)/.npm-global/bin",
            "\(home)/.bun/bin",
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/usr/bin",
            "/bin",
            "/usr/sbin",
            "/sbin",
        ]
        let existing = (env["PATH"] ?? "").split(separator: ":").map(String.init)
        var seen = Set<String>()
        var combined: [String] = []
        for p in existing + extras where !p.isEmpty && !seen.contains(p) {
            seen.insert(p)
            combined.append(p)
        }
        env["PATH"] = combined.joined(separator: ":")
        return env
    }

    /// Extracts clean Markdown from CLI stdout by stripping conversational preambles/banners.
    public static func extractCleanMarkdown(from raw: String) -> String {
        let norm = raw
            .replacingOccurrences(of: "\u{200B}", with: "")
            .replacingOccurrences(of: "\u{FEFF}", with: "")
            .replacingOccurrences(of: "\r\n", with: "\n")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !norm.isEmpty else { return norm }

        // Unwrap outer ```markdown ... ``` fence if the whole response is wrapped
        if norm.hasPrefix("```markdown\n") || norm.hasPrefix("```md\n") {
            let lines = norm.components(separatedBy: "\n")
            if lines.count >= 3, lines.last?.trimmingCharacters(in: .whitespaces) == "```" {
                return lines[1..<(lines.count - 1)].joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }

        // Prefer YAML frontmatter block if present
        if let fmStart = norm.range(of: "(?m)^---\\s*$", options: .regularExpression) {
            let afterStart = norm[fmStart.upperBound...]
            if afterStart.range(of: "(?m)^---\\s*$", options: .regularExpression) != nil {
                return String(norm[fmStart.lowerBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }

        // Otherwise start from first Markdown heading (`# ...`) or ```mermaid fence
        let headingRange = norm.range(of: "(?m)^#{1,3}\\s+\\S", options: .regularExpression)
        let mermaidRange = norm.range(of: "(?m)^```mermaid", options: .regularExpression)
        switch (headingRange, mermaidRange) {
        case (let h?, let m?):
            let start = min(h.lowerBound, m.lowerBound)
            return String(norm[start...]).trimmingCharacters(in: .whitespacesAndNewlines)
        case (let h?, nil):
            return String(norm[h.lowerBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
        case (nil, let m?):
            return String(norm[m.lowerBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
        case (nil, nil):
            return norm
        }
    }

    private static func runCliPrompt(
        cliId: String,
        model: String? = nil,
        prompt: String,
        cwd: URL,
        extraDirs: [String] = [],
        onLogLine: ((String, Bool) -> Void)? = nil
    ) throws -> String {
        guard let exe = locateCliExecutable(cliId) else {
            throw NSError(domain: "dCosmos", code: 404, userInfo: [NSLocalizedDescriptionKey: "CLI '\(cliId)' was not found in PATH."])
        }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: exe)
        process.currentDirectoryURL = cwd
        process.environment = enrichedEnvironment()
        process.standardInput = FileHandle.nullDevice

        let normCwd = cwd.standardizedFileURL.path
        var uniqueExtras: [String] = []
        var seen = Set<String>([normCwd])
        for p in extraDirs {
            let clean = URL(fileURLWithPath: p).standardizedFileURL.path
            if !clean.isEmpty && seen.insert(clean).inserted {
                uniqueExtras.append(clean)
            }
        }

        let cleanModel = model?.trimmingCharacters(in: .whitespacesAndNewlines)
        let modelArgs: [String] = (cleanModel?.isEmpty == false) ? ["--model", cleanModel!] : []

        switch cliId {
        case "codex":
            var args = ["exec", "--approve-for-me", "--skip-git-repo-check", "-C", normCwd]
            args.append(contentsOf: modelArgs)
            for dir in uniqueExtras {
                args.append(contentsOf: ["--add-dir", dir])
            }
            args.append(prompt)
            process.arguments = args
        case "claude":
            var args = ["-p", prompt, "--allowedTools", "Read,Glob,Grep"]
            args.append(contentsOf: modelArgs)
            args.append(contentsOf: ["--add-dir", normCwd])
            for dir in uniqueExtras {
                args.append(contentsOf: ["--add-dir", dir])
            }
            process.arguments = args
        case "gemini":
            var args = ["-p", prompt]
            args.append(contentsOf: modelArgs)
            process.arguments = args
        case "agy":
            var args = ["--add-dir", normCwd]
            for dir in uniqueExtras {
                args.append(contentsOf: ["--add-dir", dir])
            }
            args.append(contentsOf: modelArgs)
            args.append(contentsOf: ["--mode", "accept-edits", "--print-timeout", "180s", "-p", prompt])
            process.arguments = args
        default:
            process.arguments = modelArgs + [prompt]
        }

        let modelSuffix = (cleanModel?.isEmpty == false) ? " [model=\(cleanModel!)]" : ""
        onLogLine?("Starting \(cliId)\(modelSuffix) (\(exe)) in \(normCwd)", false)

        let outPipe = Pipe()
        let errPipe = Pipe()
        process.standardOutput = outPipe
        process.standardError = errPipe
        try process.run()

        // Stream & drain stdout and stderr concurrently to avoid pipe-buffer deadlocks.
        final class StreamCollector: @unchecked Sendable {
            private let lock = NSLock()
            var data = Data()
            var lineBuffer = ""
            let isStderr: Bool
            let onLogLine: ((String, Bool) -> Void)?

            init(isStderr: Bool, onLogLine: ((String, Bool) -> Void)?) {
                self.isStderr = isStderr
                self.onLogLine = onLogLine
            }

            func append(_ chunk: Data) {
                lock.lock()
                data.append(chunk)
                let text = String(decoding: chunk, as: UTF8.self)
                lineBuffer.append(text)
                var completed: [String] = []
                while let nl = lineBuffer.firstIndex(of: "\n") {
                    let line = String(lineBuffer[..<nl]).trimmingCharacters(in: CharacterSet(charactersIn: "\r"))
                    lineBuffer.removeSubrange(...nl)
                    if !line.trimmingCharacters(in: .whitespaces).isEmpty {
                        completed.append(line)
                    }
                }
                lock.unlock()
                if let onLogLine {
                    for line in completed { onLogLine(line, isStderr) }
                }
            }

            func flush() -> Data {
                lock.lock()
                let tail = lineBuffer.trimmingCharacters(in: .whitespacesAndNewlines)
                lineBuffer.removeAll()
                let result = data
                lock.unlock()
                if !tail.isEmpty { onLogLine?(tail, isStderr) }
                return result
            }
        }

        let outCollector = StreamCollector(isStderr: false, onLogLine: onLogLine)
        let errCollector = StreamCollector(isStderr: true, onLogLine: onLogLine)
        let group = DispatchGroup()

        group.enter()
        DispatchQueue.global(qos: .userInitiated).async {
            let handle = outPipe.fileHandleForReading
            while true {
                let chunk = handle.availableData
                if chunk.isEmpty { break }
                outCollector.append(chunk)
            }
            group.leave()
        }

        group.enter()
        DispatchQueue.global(qos: .userInitiated).async {
            let handle = errPipe.fileHandleForReading
            while true {
                let chunk = handle.availableData
                if chunk.isEmpty { break }
                errCollector.append(chunk)
            }
            group.leave()
        }

        process.waitUntilExit()
        group.wait()

        let outData = outCollector.flush()
        let errData = errCollector.flush()
        let outText = String(decoding: outData, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        if process.terminationStatus != 0 || outText.isEmpty {
            let errText = String(decoding: errData, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            throw NSError(domain: "dCosmos", code: Int(process.terminationStatus), userInfo: [NSLocalizedDescriptionKey: errText.isEmpty ? "CLI \(cliId) failed (exit \(process.terminationStatus))" : errText])
        }
        return outText
    }

    // MARK: - Commit-Anchored Drift & Incremental Sync

    public static func getWorkspaceCommitDrift(
        projectPaths: [String],
        archRepoURL: URL?
    ) -> ImpactedArtifactReport {
        var anchoredMap: [String: String] = [:]
        if let archRepoURL,
           let archMd = try? String(contentsOf: archRepoURL.appendingPathComponent("docs/architecture.md"), encoding: .utf8) {
            anchoredMap = parseProjectCommits(from: archMd)
        }

        var statuses: [ProjectCommitStatus] = []
        var totalAhead = 0
        var totalDirty = 0
        var totalImpacted = 0

        for path in projectPaths {
            let url = URL(fileURLWithPath: path)
            let name = url.lastPathComponent
            let headOid = GitWorktreeReader.resolveHeadOidFast(at: url)
            let dirty = GitWorktreeReader.dirtyFiles(at: url)
            let anchored = anchoredMap[name] ?? anchoredMap.first(where: { $0.key.hasSuffix("/\(name)") })?.value

            let commitsAhead: Int
            let committedChanged: [String]
            if let base = anchored {
                if let h = headOid, (h.hasPrefix(base) || base.hasPrefix(h)) {
                    commitsAhead = 0
                    committedChanged = []
                } else {
                    commitsAhead = GitWorktreeReader.commitsAheadCount(at: url, sinceCommit: base)
                    committedChanged = GitWorktreeReader.listCommittedChangedFilesBetween(at: url, baseRef: base, targetRef: "HEAD")
                }
            } else {
                commitsAhead = 0
                committedChanged = []
            }

            let topologyImpacted = commitsAhead > 0 && committedChanged.contains { isTopologyManifest($0) }
            var staleNotes: [String] = []
            if commitsAhead > 0 {
                let notesDir = url.appendingPathComponent(".dcosmos/notes")
                if let items = try? FileManager.default.contentsOfDirectory(at: notesDir, includingPropertiesForKeys: nil) {
                    for noteURL in items where noteURL.pathExtension.lowercased() == "md" {
                        if let raw = try? String(contentsOf: noteURL, encoding: .utf8),
                           committedChanged.contains(where: { raw.contains($0) }) {
                            staleNotes.append(".dcosmos/notes/\(noteURL.lastPathComponent)")
                        }
                    }
                }
            }

            totalAhead += commitsAhead
            totalDirty += dirty.count
            totalImpacted += staleNotes.count + (topologyImpacted ? 1 : 0)
            statuses.append(ProjectCommitStatus(
                repoPath: path,
                name: name,
                headOid: headOid,
                anchoredCommit: anchored,
                commitsAhead: commitsAhead,
                dirtyCount: dirty.count,
                dirtyFiles: dirty,
                changedFiles: committedChanged,
                committedChangedFiles: committedChanged,
                topologyImpacted: topologyImpacted,
                staleNotes: staleNotes
            ))
        }

        let msg: String
        if totalImpacted > 0 {
            msg = "\(totalImpacted) committed doc(s) impacted across \(totalAhead) commit(s) ahead"
        } else if totalAhead > 0 {
            msg = "\(totalAhead) commit(s) ahead — no topology manifests impacted"
        } else if totalDirty > 0 {
            msg = "\(totalDirty) uncommitted file(s) — Live WIP Preview active (docs sync on commit)"
        } else {
            msg = "All anchored architecture docs are up to date"
        }
        return ImpactedArtifactReport(
            projects: statuses,
            totalCommitsAhead: totalAhead,
            totalDirtyFiles: totalDirty,
            totalImpactedArtifacts: totalImpacted,
            message: msg
        )
    }

    public static func previewWorkingTreeImpact(projectPaths: [String]) -> WorkingTreeImpactReport {
        var allDirty: [String] = []
        var nodeDeltas: [WorkingTreeNodeDelta] = []
        var logicDeltas: [WorkingTreeNodeDelta] = []
        var staleNotes: [String] = []
        var draftDocs: [DraftDocPreview] = []
        var violations = 0

        for path in projectPaths.prefix(16) {
            let root = URL(fileURLWithPath: path)
            let name = root.lastPathComponent
            let dirty = GitWorktreeReader.dirtyFiles(at: root)
            if dirty.isEmpty { continue }

            for rel in dirty {
                allDirty.append("\(name)/\(rel)")
                let oldText = GitWorktreeReader.readFileAtRef(at: root, ref: "HEAD", relPath: rel) ?? ""
                let newText = (try? String(contentsOf: root.appendingPathComponent(rel), encoding: .utf8)) ?? ""
                if isTopologyManifest(rel) {
                    nodeDeltas.append(WorkingTreeNodeDelta(
                        id: slugIdentifier("wip_manifest_\(name)_\(rel)"),
                        kind: "binding",
                        label: rel,
                        state: oldText.isEmpty ? "added" : "modified",
                        detail: "Manifest / runtime bindings modified (previewing live)",
                        repoPath: path,
                        elementName: name,
                        filePath: rel,
                        line: 1
                    ))
                    continue
                }
                guard PolyglotExtractor.isSupportedSourceFile(rel) else { continue }
                let oldFacts = PolyglotExtractor.extractFileContent(relPath: rel, content: oldText)
                let newFacts = PolyglotExtractor.extractFileContent(relPath: rel, content: newText)
                let oldSyms = Set(oldFacts?.symbols.map { $0.name } ?? [])
                let newSyms = Dictionary((newFacts?.symbols ?? []).map { ($0.name, $0) }, uniquingKeysWith: { first, _ in first })

                for (symName, sym) in newSyms where !oldSyms.contains(symName) {
                    nodeDeltas.append(WorkingTreeNodeDelta(
                        id: slugIdentifier("wip_add_\(rel)_\(symName)"),
                        kind: sym.kind == "ipc" || sym.kind == "route" ? "handler" : "module",
                        label: symName,
                        state: "added",
                        detail: "+new \(sym.kind) at \(rel):\(sym.line)",
                        repoPath: path,
                        elementName: name,
                        filePath: rel,
                        line: sym.line,
                        handlerId: ["fn", "ipc", "route"].contains(sym.kind) ? "\(rel)::\(symName)::\(sym.line)" : nil
                    ))
                }
                for symName in oldSyms where newSyms[symName] == nil {
                    nodeDeltas.append(WorkingTreeNodeDelta(
                        id: slugIdentifier("wip_rem_\(rel)_\(symName)"),
                        kind: "module",
                        label: symName,
                        state: "removed",
                        detail: "-removed from \(rel)",
                        repoPath: path,
                        elementName: name,
                        filePath: rel
                    ))
                }

                let dIf = (newText.components(separatedBy: "if ").count - oldText.components(separatedBy: "if ").count)
                let dCatch = (newText.components(separatedBy: "catch").count - oldText.components(separatedBy: "catch").count)
                if dIf != 0 || dCatch != 0 {
                    var parts: [String] = []
                    if dIf != 0 { parts.append(String(format: "%+d branch(es)", dIf)) }
                    if dCatch != 0 { parts.append(String(format: "%+d error path(s)", dCatch)) }
                    let matchingHandler = LogicFlowExtractor.extractElementInternals(at: root, elementName: name)
                        .handlers.first(where: { $0.filePath == rel })
                    logicDeltas.append(WorkingTreeNodeDelta(
                        id: slugIdentifier("wip_flow_\(rel)"),
                        kind: "logic",
                        label: rel.split(separator: "/").last.map(String.init) ?? rel,
                        state: "modified",
                        detail: parts.joined(separator: " · "),
                        repoPath: path,
                        elementName: name,
                        filePath: rel,
                        line: matchingHandler?.lineStart,
                        handlerId: matchingHandler?.id
                    ))
                }
            }

            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: root)
            var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: root.path, facts: scan.facts, lens: .c4Component)
            violations += DocsEngine.evaluateRules(graph: &g, rules: DocsEngine.loadRules(at: root))

            for doc in DocsEngine.scanDocs(at: root, facts: scan.facts) where doc.managedBlockCount > 0 {
                for patch in DocsEngine.previewDocSync(at: root, docRelPath: doc.relPath, facts: scan.facts) where patch.changed {
                    draftDocs.append(DraftDocPreview(
                        repoPath: path,
                        relPath: patch.relPath,
                        blockId: patch.blockId,
                        changed: true,
                        summary: "Block `\(patch.blockId)` would update on commit"
                    ))
                }
            }

            let notesDir = root.appendingPathComponent(".dcosmos/notes")
            if let items = try? FileManager.default.contentsOfDirectory(at: notesDir, includingPropertiesForKeys: nil) {
                for noteURL in items where noteURL.pathExtension.lowercased() == "md" {
                    if let raw = try? String(contentsOf: noteURL, encoding: .utf8),
                       dirty.contains(where: { raw.contains($0) }) {
                        staleNotes.append("\(name)/.dcosmos/notes/\(noteURL.lastPathComponent)")
                    }
                }
            }
        }

        let hasWip = !allDirty.isEmpty
        return WorkingTreeImpactReport(
            totalDirtyFiles: allDirty.count,
            dirtyFiles: allDirty,
            nodeDeltas: nodeDeltas,
            logicDeltas: logicDeltas,
            staleNotesIfCommitted: staleNotes,
            draftDocPreviews: draftDocs,
            ruleViolationCount: violations,
            hasUncommittedChanges: hasWip,
            message: hasWip
                ? "Previewing \(allDirty.count) uncommitted file(s) · \(nodeDeltas.count) contract delta(s) · \(logicDeltas.count) logic shift(s)"
                : "Working tree is clean — canvas matches committed HEAD"
        )
    }

    public static func syncImpactedArtifacts(
        projectPaths: [String],
        archRepoURL: URL?,
        cliId: String? = nil,
        onLogLine: ((String, Bool) -> Void)? = nil
    ) -> ImpactedArtifactReport {
        var commitsMap: [String: String] = [:]
        var allElements: [ElementInternals] = []
        var allFacts: [ExtractedFileFacts] = []
        var syncedFiles: [String] = []

        for path in projectPaths {
            let url = URL(fileURLWithPath: path)
            let name = url.lastPathComponent
            if let oid = GitWorktreeReader.resolveHeadOidFast(at: url) {
                commitsMap[name] = String(oid.prefix(12))
            }
            allElements.append(LogicFlowExtractor.extractElementInternals(at: url, elementName: name))
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            allFacts.append(contentsOf: scan.facts)

            // Sync any drifted managed docs inside each project
            let docs = DocsEngine.scanDocs(at: url, facts: scan.facts)
            for doc in docs where doc.driftedBlockCount > 0 {
                let count = DocsEngine.applyDocSync(at: url, docRelPath: doc.relPath, facts: scan.facts)
                if count > 0 { syncedFiles.append("\(name)/\(doc.relPath)") }
            }
        }

        var digestPath: String?
        if let targetRoot = archRepoURL ?? projectPaths.first.map({ URL(fileURLWithPath: $0) }) {
            if let rel = try? writeSystemDigest(at: targetRoot, projectCommits: commitsMap, elements: allElements, facts: allFacts) {
                digestPath = rel
                syncedFiles.append(rel)
            }
            let archURL = targetRoot.appendingPathComponent("docs/architecture.md")
            if let cliId, !cliId.isEmpty {
                let preReport = getWorkspaceCommitDrift(projectPaths: projectPaths, archRepoURL: targetRoot)
                let deltaSummary = preReport.projects
                    .filter { $0.commitsAhead > 0 || $0.topologyImpacted || !$0.staleNotes.isEmpty }
                    .map { "- \($0.name): +\($0.commitsAhead) commit(s), changed=[\($0.committedChangedFiles.prefix(8).joined(separator: ", "))]" }
                    .joined(separator: "\n")
                if let existing = try? String(contentsOf: archURL, encoding: .utf8), !deltaSummary.isEmpty {
                    let prompt = """
                    Perform an incremental delta update on this sCosmos `docs/architecture.md` based only on the committed changes below.
                    Preserve existing zones, node IDs, and formatting. Return only the updated Markdown.

                    Committed changes:
                    \(deltaSummary)

                    Current `docs/architecture.md`:
                    \(existing)
                    """
                    if let updatedRaw = try? runCliPrompt(cliId: cliId, prompt: prompt, cwd: targetRoot, extraDirs: projectPaths, onLogLine: onLogLine) {
                        let clean = extractCleanMarkdown(from: updatedRaw)
                        let stamped = stampProjectCommits(in: clean, commits: commitsMap)
                        try? stamped.write(to: archURL, atomically: true, encoding: .utf8)
                        syncedFiles.append("docs/architecture.md")
                    }
                } else if let existing = try? String(contentsOf: archURL, encoding: .utf8) {
                    let stamped = stampProjectCommits(in: existing, commits: commitsMap)
                    try? stamped.write(to: archURL, atomically: true, encoding: .utf8)
                    syncedFiles.append("docs/architecture.md")
                }
            } else if let existing = try? String(contentsOf: archURL, encoding: .utf8) {
                let stamped = stampProjectCommits(in: existing, commits: commitsMap)
                try? stamped.write(to: archURL, atomically: true, encoding: .utf8)
                syncedFiles.append("docs/architecture.md")
            }
        }

        var report = getWorkspaceCommitDrift(projectPaths: projectPaths, archRepoURL: archRepoURL)
        report.digestPath = digestPath
        report.syncedFiles = syncedFiles
        report.message = "Synced \(syncedFiles.count) artifact(s) & updated system digest"
        return report
    }

    static func parseProjectCommits(from archMd: String) -> [String: String] {
        var map: [String: String] = [:]
        var inCommits = false
        for line in archMd.components(separatedBy: "\n").prefix(40) {
            let t = line.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix("projectCommits:") { inCommits = true; continue }
            if inCommits {
                if t == "---" || (!line.hasPrefix(" ") && !line.hasPrefix("\t") && !t.isEmpty) {
                    break
                }
                if let sep = t.firstIndex(of: ":") {
                    let k = t[..<sep].trimmingCharacters(in: CharacterSet(charactersIn: " \"'"))
                    let v = t[t.index(after: sep)...].trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r"))
                    if !k.isEmpty && !v.isEmpty && v != "{}" {
                        map[k] = v
                    }
                }
            }
        }
        return map
    }

    static func stampProjectCommits(in archMd: String, commits: [String: String]) -> String {
        let iso = ISO8601DateFormatter().string(from: Date())
        var block = "anchoredAt: \"\(iso)\"\nprojectCommits:\n"
        for k in commits.keys.sorted() {
            block += "  \"\(k)\": \"\(commits[k] ?? "")\"\n"
        }
        let norm = archMd.replacingOccurrences(of: "\r\n", with: "\n")
        if norm.hasPrefix("---\n"), let endRange = norm.range(of: "\n---\n", range: norm.index(norm.startIndex, offsetBy: 4)..<norm.endIndex) {
            let header = String(norm[norm.index(norm.startIndex, offsetBy: 4)..<endRange.lowerBound])
            var kept: [String] = []
            var skipCommits = false
            for line in header.components(separatedBy: "\n") {
                let t = line.trimmingCharacters(in: .whitespaces)
                if t.hasPrefix("anchoredAt:") { continue }
                if t.hasPrefix("projectCommits:") { skipCommits = true; continue }
                if skipCommits {
                    if line.hasPrefix(" ") || line.hasPrefix("\t") { continue }
                    skipCommits = false
                }
                kept.append(line)
            }
            let newHeader = kept.joined(separator: "\n") + (kept.isEmpty ? "" : "\n") + block
            return "---\n" + newHeader + "---\n" + String(norm[endRange.upperBound...])
        }
        return "---\n\(block)---\n\n\(archMd)"
    }

    private static func isTopologyManifest(_ relPath: String) -> Bool {
        let low = relPath.lowercased()
        return low.hasSuffix("wrangler.toml") || low.hasSuffix("wrangler.json") || low.hasSuffix("wrangler.jsonc")
            || low.hasSuffix("cargo.toml") || low.hasSuffix("package.json") || low.hasSuffix("package.swift")
            || low.hasSuffix("dockerfile") || low.hasSuffix("schema.prisma") || low.hasSuffix(".sql")
    }
}
