import Foundation

/// Technologies, queues, tables and calls to other services found in source code.
enum InfraCodeReader {
    private static let extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".swift", ".sql", ".prisma"]
    private static let testMarks = [".test.", ".spec.", ".stories.", ".d.ts", ".min.js", "_test.go", "_test.py"]

    static func isCode(_ name: String) -> Bool {
        let low = name.lowercased()
        return extensions.contains { low.hasSuffix($0) }
            && !testMarks.contains { low[...].has($0) }
            && !low.hasPrefix("test_")
            && low != "tests.rs"
    }

    private static let tableCalls: [(token: String, family: String?)] = [
        ("pgTable(", "postgres"), ("mysqlTable(", "mysql"), ("sqliteTable(", nil), ("@Entity(", nil), ("__tablename__ =", nil),
        ("mongoose.model(", "mongodb"), ("TableName: ", "dynamodb"), ("dynamodb.Table(", "dynamodb"),
    ]
    private static let botoCalls = ["boto3.client(", "boto3.resource(", ".client(service_name="]
    private static let iacModules = ["aws-cdk-lib", "@aws-cdk/", "@pulumi/", "sst"]

    static func read(_ b: InfraBuilder, _ src: InfraSource, name: String) {
        let low = name.lowercased()
        if low.hasSuffix(".sql") { return readSql(b, src) }
        if low.hasSuffix(".prisma") { return readPrisma(b, src) }
        guard let unit = src.unit else { return }

        // Rust keeps its unit tests in the same file.
        var text = src.text
        if low.hasSuffix(".rs"), let at = text.offset(of: "#[cfg(test)]") { text = text.upTo(at) }
        let lines = InfraText.lines(of: text)
        let ext = low.split(separator: ".").last.map(String.init) ?? ""
        let comment = ext == "py" ? "#" : "//"
        var techs: [String] = []
        var isIac = false

        // Most files hold few of these tokens, so each is looked up once before the lines are read.
        let boto = botoCalls.filter { text.has($0) }
        let tables = tableCalls.filter { text.has($0.token) }
        let callsHosts = text.has("https://")
        let readsEnv = text.has("env")

        for (i, raw) in lines.enumerated() {
            let line = raw.trimmed()
            let no = i + 1
            if line.isEmpty || line.begins(with: comment) || line.begins(with: "*") || line.begins(with: "/*") { continue }
            for module in importedModules(line, ext: ext) {
                isIac = isIac || iacModules.contains { module.hasPrefix($0) }
                if let t = InfraTechTables.moduleTech(module), !techs.contains(t) {
                    techs.append(t)
                    for op in fileOps(t, text) {
                        b.use(InfraUsage(unit: unit, tech: t, name: nil, op: op, evidence: src.evidence(no, "imports \(module)")))
                    }
                }
            }
            for call in boto {
                guard let at = line.offset(of: call), let service = InfraText.quoted(after: at, in: line),
                      let t = InfraTechTables.lookup(InfraTechTables.boto3, service) else { continue }
                if !techs.contains(t) { techs.append(t) }
                for op in fileOps(t, text) {
                    b.use(InfraUsage(unit: unit, tech: t, name: nil, op: op, evidence: src.evidence(no, "creates the AWS client")))
                }
            }
            if callsHosts {
                var from = 0
                while let at = line.offset(of: "https://", from: from) {
                    if line.has("placeholder") { break }
                    from = at + 8
                    let rest = line.from(from)
                    if let (host, t) = InfraTechTables.hosts.first(where: { rest.begins(with: $0.key) }) {
                        b.use(InfraUsage(unit: unit, tech: t, name: nil, op: .use, evidence: src.evidence(no, "calls \(host)")))
                    }
                }
            }
            for (token, family) in tables where raw.has(token) {
                if let name = literal(after: token, lines, i) { b.table(src, family: family, name) }
            }
            if readsEnv, line.has("env") { readEnvLinks(b, src, unit, line, no) }
        }

        let uses = techs.map { NamedUse(tech: $0, text: text) }.filter { !$0.calls.isEmpty || $0.marker != nil }
        if uses.isEmpty && !isIac { return }
        for (i, raw) in lines.enumerated() {
            let line = raw.trimmed()
            if line.begins(with: comment) || line.begins(with: "*") { continue }
            for use in uses { readNamedUse(b, src, unit, use, lines, i) }
            if isIac { readConstruct(b, src, lines, i) }
        }
    }

    private static func readSql(_ b: InfraBuilder, _ src: InfraSource) {
        for name in createdTables(src.text) { b.table(src, family: nil, name) }
    }

    static func createdTables(_ sql: Substring) -> [String] {
        let filler: Set<String> = ["CREATE", "TABLE", "IF", "NOT", "EXISTS"]
        return InfraText.lines(of: sql).compactMap { raw in
            let line = raw.trimmed()
            guard line.utf8.count > 12, line.prefix(12).uppercased() == "CREATE TABLE" else { return nil }
            let word = line.split(whereSeparator: \.isWhitespace).first { !filler.contains($0.uppercased()) } ?? "table"
            let name = word.trimmed(["`", "\"", "'", "(", ";"]).split(separator: "(").first ?? "table"
            let bare = name.split(separator: ".").last ?? name
            return String(bare.trimmed(["\"", "`", "[", "]", "'"]))
        }
    }

    private static func readPrisma(_ b: InfraBuilder, _ src: InfraSource) {
        let lines = InfraText.lines(of: src.text)
        var provider: String?
        if let start = lines.firstIndex(where: { $0.has("datasource ") }) {
            provider = lines[start...].first { $0.trimmed().begins(with: "provider") }.flatMap { InfraText.quoted(after: 0, in: $0) }
        }
        let known = [
            "postgresql": "postgres", "postgres": "postgres", "cockroachdb": "postgres", "mysql": "mysql", "sqlite": "sqlite",
            "mongodb": "mongodb", "sqlserver": "mssql",
        ]
        let t = provider.flatMap { known[$0] }
        if let t, let unit = src.unit {
            let evidence = src.evidence(InfraText.line(of: "datasource ", in: src.text), "Prisma datasource")
            b.use(InfraUsage(unit: unit, tech: t, name: nil, op: .use, evidence: evidence))
        }
        for line in lines {
            if let model = line.removing(prefix: "model ") {
                b.table(src, family: t.map { InfraTechTables.tech($0).family }, String(model.trimmed([" ", "{", "\t"])))
            }
        }
    }

    /// Modules named on an import line, in the spelling of `InfraTechTables.modules`.
    static func importedModules(_ line: Substring, ext: String) -> [String] {
        func firstWord(_ s: Substring) -> String {
            s.trimmed().split(separator: " ", omittingEmptySubsequences: false).first.map(String.init) ?? ""
        }
        switch ext {
        case "py":
            if let (module, names) = line.removing(prefix: "from ")?.cut(" import ") {
                let base = String(module.trimmed())
                return [base] + names.split(separator: ",").map { "\(base).\(firstWord($0))" }
            }
            return line.removing(prefix: "import ").map { $0.split(separator: ",").map(firstWord) } ?? []
        case "go":
            let isPlain = line.hasSuffix("\"") && !line.contains { "(=:,".contains($0) }
            return isPlain ? [InfraText.quoted(after: 0, in: line)].compactMap { $0 } : []
        case "rs":
            guard let rest = line.removing(prefix: "pub use ") ?? line.removing(prefix: "use ") else { return [] }
            let crate = rest.cut("::")?.before ?? rest
            return [crate.trimmed([";"]).replacingOccurrences(of: "_", with: "-")]
        case "swift":
            return line.removing(prefix: "import ").map { [String($0.trimmed())] } ?? []
        default:
            if line.begins(with: "import type ") { return [] }
            for keyword in [" from ", "}from", "import ", "import(", "require("] {
                guard let at = line.offset(of: keyword) else { continue }
                let rest = line.from(at + keyword.utf8.count).trimmedStart()
                if rest.begins(with: "\"") || rest.begins(with: "'"), let module = InfraText.quoted(after: 0, in: rest) {
                    return [module]
                }
            }
            return []
        }
    }

    private static let publish = [
        "SendMessage", "send_message", "PublishCommand", "PublishBatch", ".publish(", "PutEvents", "put_events", "PutRecord", "put_record",
        ".producer(", "Producer(", "new Queue(", "@InjectQueue(", "sendToQueue(", "basic_publish(", "createSender(", "createProducer(",
        ".delay(", ".apply_async(", "StartExecution", "start_execution", "createTask(",
    ]
    private static let consume = [
        "ReceiveMessage", "receive_message", "Consumer.create(", ".consumer(", "Consumer(", "new Worker(", "@Processor(", ".consume(",
        "basic_consume(", "createReceiver(", "createProcessor(", ".subscription(", "@app.task", "@shared_task", "@MessagePattern(",
        "@EventPattern(", "@SqsMessageHandler(",
    ]

    private static func fileOps(_ t: String, _ text: Substring) -> [InfraOp] {
        guard ["queue", "topic", "stream"].contains(InfraTechTables.tech(t).kind) else { return [.use] }
        var ops: [InfraOp] = []
        if publish.contains(where: { text.has($0) }) { ops.append(.publish) }
        if consume.contains(where: { text.has($0) }) { ops.append(.consume) }
        return ops.isEmpty ? [.use] : ops
    }

    /// First string literal after `token`, also when the call wraps onto the next lines.
    private static func literal(after token: String, _ lines: [Substring], _ i: Int) -> String? {
        guard let found = lines[i].offset(of: token) else { return nil }
        let at = found + token.utf8.count
        if let s = InfraText.quoted(after: at, in: lines[i]) { return s }
        let open = lines[i].from(at).trimmed()
        guard open.isEmpty || open.hasSuffix("{") || open.hasSuffix("(") else { return nil }
        return lines[(i + 1)...].prefix(2).lazy.compactMap { InfraText.quoted(after: 0, in: $0) }.first
    }

    /// How one technology names its queues, topics and buckets in a file.
    private struct NamedUse {
        let tech: String
        let calls: [(token: String, op: InfraOp)]
        let marker: String?
        let ops: [InfraOp]

        init(tech: String, text: Substring) {
            self.tech = tech
            let all: [(token: String, op: InfraOp)]
            switch tech {
            case "bullmq":
                all = [("new Queue(", .publish), ("@InjectQueue(", .publish), ("new Worker(", .consume), ("@Processor(", .consume)]
            case "kafka": all = [("topic: ", .use), ("topics: ", .consume), ("topic=", .use)]
            case "rabbitmq":
                all = [("sendToQueue(", .publish), (".consume(", .consume), ("routing_key=", .publish), ("queue=", .consume)]
            case "pubsub": all = [(".topic(", .publish), (".subscription(", .consume)]
            case "servicebus": all = [("createSender(", .publish), ("createReceiver(", .consume), ("queue_name=", .use)]
            case "sqs": all = [("QueueName: ", .use), ("QueueName=", .use)]
            case "s3", "gcs": all = [("Bucket: ", .use), ("Bucket=", .use), (".bucket(", .use)]
            default: all = []
            }
            calls = all.filter { text.has($0.token) }
            let mark: String?
            switch tech {
            case "sqs", "azurequeue", "servicebus": mark = "QUEUE"
            case "sns", "kafka", "pubsub": mark = "TOPIC"
            case "s3", "gcs", "r2": mark = "BUCKET"
            default: mark = nil
            }
            marker = mark.flatMap { text.has($0) ? $0 : nil }
            ops = fileOps(tech, text)
        }
    }

    /// Names of queues, topics and buckets, with the direction of the call.
    private static func readNamedUse(
        _ b: InfraBuilder, _ src: InfraSource, _ unit: Int, _ use: NamedUse, _ lines: [Substring], _ i: Int
    ) {
        func add(_ name: String, _ op: InfraOp) {
            for op in op == .use ? use.ops : [op] {
                let note = op == .publish ? "publishes here" : op == .consume ? "consumes here" : "used here"
                b.use(InfraUsage(unit: unit, tech: use.tech, name: name, op: op, evidence: src.evidence(i + 1, note)))
            }
        }
        for (token, op) in use.calls {
            if let name = literal(after: token, lines, i), name.utf8.count < 80, !name.contains(where: { " ${/".contains($0) }) {
                add(name, op)
            }
        }
        guard let marker = use.marker, lines[i].has(marker), lines[i].has("env") else { return }
        for id in upperIdentifiers(lines[i]) where id != marker && id.has(marker) {
            var name = id
            for suffix in ["_URL", "_ARN", "_NAME"] { name = name.removing(suffix: suffix) ?? name }
            add(name.lowercased().replacingOccurrences(of: "_", with: "-"), .use)
        }
    }

    private static func upperIdentifiers(_ line: Substring) -> [Substring] {
        line.utf8.split { !InfraText.isAlphanumeric($0) && $0 != 95 }.compactMap { word in
            guard word.count > 3, word.contains(95), !word.contains(where: { $0 >= 97 && $0 <= 122 }) else { return nil }
            return Substring(word)
        }
    }

    /// `BACKEND_API_URL` in one project points at the project called `backend`.
    private static func readEnvLinks(_ b: InfraBuilder, _ src: InfraSource, _ unit: Int, _ line: Substring, _ no: Int) {
        for id in upperIdentifiers(line) {
            if id.hasSuffix("SMTP_HOST") {
                b.use(InfraUsage(unit: unit, tech: "smtp", name: nil, op: .use, evidence: src.evidence(no, "reads \(id)")))
            }
            if let hit = service(fromEnv: id, b, from: unit) {
                b.link(.unit(unit), .unit(hit.unit), hit.label, isAsync: hit.isAsync)
            }
        }
    }

    private static let vendorWords: Set<String> = {
        var out = Set(InfraTechTables.techs.map(\.id))
        for t in InfraTechTables.techs where t.provider == "saas" { out.formUnion(InfraText.words(t.name).filter { $0 != "api" }) }
        return out
    }()

    /// Workspace service that an environment variable name points to.
    static func service(fromEnv id: Substring, _ b: InfraBuilder, from: Int) -> (unit: Int, label: String, isAsync: Bool)? {
        let ends = ["_URL", "_HOST", "_ORIGIN", "_ENDPOINT", "_BASE", "_URI"]
        guard var base = ends.lazy.compactMap({ id.removing(suffix: $0) }).first else { return nil }
        let prefixes = ["NEXT_PUBLIC_", "EXPO_PUBLIC_", "REACT_APP_", "PUBLIC_", "VITE_"]
        base = prefixes.lazy.compactMap { base.removing(prefix: $0) }.first ?? base
        let parts = InfraText.words(String(base))
        let servers = b.units.indices.filter { $0 != from && b.units[$0].isServer }
        let isWebhook = parts.contains("webhook")
        let label = isWebhook ? "webhook" : "HTTP"
        let named = servers.filter { i in
            let own = b.units[i].nameWords
            guard !own.isEmpty, own.count <= parts.count else { return false }
            return (0...(parts.count - own.count)).contains { parts[$0..<($0 + own.count)] == own[...] }
        }
        if named.count == 1 { return (named[0], label, isWebhook) }
        let apis = servers.filter { b.units[$0].info.kind == "api" }
        let isGeneric = isWebhook || parts.contains("api") || parts.contains("backend")
        // `STRIPE_API_URL` names someone else's API.
        guard apis.count == 1, isGeneric, !parts.contains(where: { vendorWords.contains($0) }) else { return nil }
        return (apis[0], label, isWebhook)
    }

    private static func readConstruct(_ b: InfraBuilder, _ src: InfraSource, _ lines: [Substring], _ i: Int) {
        var from = 0
        while let at = lines[i].offset(of: "new ", from: from) {
            from = at + 4
            let rest = lines[i].from(from)
            let end = rest.utf8.firstIndex { $0 == UInt8(ascii: "(") || $0 == UInt8(ascii: "<") } ?? rest.endIndex
            let ctor = rest[..<end].trimmed()
            let hits = InfraTechTables.constructs.filter { key, _ in
                if ctor == key { return true }
                guard let before = ctor.removing(suffix: key) else { return false }
                return before.hasSuffix(".") || before.hasSuffix("aws_")
            }
            guard let t = hits.max(by: { $0.key.count < $1.key.count })?.tech else { continue }
            let name = literal(after: String(ctor), lines, i) ?? InfraTechTables.tech(t).name
            b.declare(src, t, name, src.evidence(i + 1, "new \(ctor)"))
        }
    }
}
