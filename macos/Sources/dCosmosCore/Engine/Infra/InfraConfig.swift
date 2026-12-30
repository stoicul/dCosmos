import Foundation

/// Compose, Kubernetes, wrangler, Terraform, CloudFormation / SAM / Serverless, Bicep, manifests and CI.
final class InfraConfigReader {
    private struct TfBlock {
        let dir: String
        let kind: String
        let address: String
        /// `type.label` addresses in order, with the attribute they appear in.
        let refs: [(attr: String, address: String)]
    }

    private let b: InfraBuilder
    /// Terraform resources by `folder|type.label`.
    private var tfResources: [String: String] = [:]
    private var tfBlocks: [TfBlock] = []

    init(_ builder: InfraBuilder) { b = builder }

    static func isConfig(_ name: String, path: String) -> Bool {
        let low = name.lowercased()
        if low[...].has("lock") || path[...].has("/locales/") { return false }
        return [".yml", ".yaml", ".tf", ".bicep"].contains { low.hasSuffix($0) }
            || ["wrangler.toml", "wrangler.json", "wrangler.jsonc", "package.json", "cargo.toml"].contains(low)
    }

    func read(_ src: InfraSource, name: String) {
        let low = name.lowercased()
        switch low {
        case "wrangler.toml": readWrangler(src, .toml(String(src.text)))
        case "wrangler.json", "wrangler.jsonc": readWrangler(src, .json(InfraText.stripJsonComments(src.text)))
        case "package.json": readPackageJson(src)
        case "cargo.toml": readCargo(src)
        default:
            if low.hasSuffix(".tf") {
                readTerraform(src)
            } else if low.hasSuffix(".bicep") {
                readBicep(src)
            } else if src.dir.hasSuffix("/.github/workflows") {
                readWorkflow(src, name)
            } else if low[...].has("compose") {
                if !low[...].has("test") { readCompose(src) }
            } else if low.hasPrefix("serverless") || src.text.has("AWS::") {
                readCloudFormation(src)
            } else if src.text.has("apiVersion:") {
                readKubernetes(src)
            }
        }
    }

    // MARK: - Compose and Kubernetes

    /// Image name without registry, namespace, tag or digest, and the tag.
    private static func splitImage(_ image: String) -> (name: String, tag: String?) {
        let last = image.split(separator: "/", omittingEmptySubsequences: false).last ?? ""
        let (name, tag) = last.cut(":").map { ($0.before, $0.after.has("$") ? nil : String($0.after)) } ?? (last, nil)
        return ((name.cut("@")?.before ?? name).lowercased(), tag)
    }

    private static func imageTech(_ image: String) -> String? {
        let name = splitImage(image).name[...]
        return InfraTechTables.images.first { name.has($0.key) }?.tech
    }

    /// `db` running PostgreSQL is shown as PostgreSQL, `orders-db` keeps its name.
    private static func instanceName(_ service: String, _ t: String) -> String {
        let tech = InfraTechTables.tech(t)
        let generic = ["db", "database", "cache", "queue", "broker", "storage", "mail", "server"]
        let known = Set(generic + InfraText.words(tech.name) + InfraText.words(t) + InfraText.words(tech.family))
        return InfraText.words(service).allSatisfy(known.contains) ? tech.name : service
    }

    private struct ComposeService {
        var line = 0
        var image = ""
        var context = ""
        var dockerfile = ""
        var ports: [String] = []
        var dependsOn: [String] = []
        var env: [String] = []
    }

    private func readCompose(_ src: InfraSource) {
        var services: [String: ComposeService] = [:]
        for e in InfraText.yamlEntries(src.text) where e.path.count >= 2 && e.path[0] == "services" {
            var s = services[e.path[1]] ?? ComposeService()
            defer { services[e.path[1]] = s }
            if e.path.count == 2 {
                s.line = e.line
                continue
            }
            let leaf = e.path.count > 3 ? e.path[3] : ""
            switch (e.path[2], leaf) {
            case ("image", _): s.image = e.value
            case ("build", ""), ("build", "context"): s.context = e.value
            case ("build", "dockerfile"): s.dockerfile = e.value
            case ("ports", ""): s.ports += InfraText.flowList(e.value)
            case ("ports", _) where e.path.count == 4: s.ports.append(e.value)
            case ("depends_on", ""): s.dependsOn += InfraText.flowList(e.value)
            case ("depends_on", _) where leaf.hasPrefix("-"): s.dependsOn.append(e.value)
            case ("depends_on", _) where e.path.count == 4: s.dependsOn.append(leaf)
            case ("environment", _) where leaf.hasPrefix("-"):
                if let value = e.value[...].cut("=")?.after { s.env.append(String(value)) }
            case ("environment", _) where !leaf.isEmpty: s.env.append(e.value)
            default: break
            }
        }

        let names = services.keys.sorted()
        var ends: [String: InfraEnd] = [:]
        for name in names {
            guard let s = services[name] else { continue }
            let evidence = src.evidence(s.line, "Compose service \(name)")
            let key: String
            if let t = Self.imageTech(s.image) {
                let shown = Self.instanceName(name, t)
                key = b.declare(src, t, id: "\(InfraText.matchName(shown))_r\(src.root)", shown, evidence)
                if let tag = Self.splitImage(s.image).tag { b.fact(key, "Version \(tag)") }
            } else if let unit = composeUnit(src, name, s) {
                ends[name] = .unit(unit)
                continue
            } else {
                key = b.declare(src, "container", id: "\(name)_r\(src.root)", name, evidence)
                let image = Self.splitImage(s.image).name
                if !image.isEmpty { b.fact(key, "Image \(image)") }
            }
            b.markCompose(key, root: src.root)
            for port in s.ports where !port.contains("$") { b.fact(key, "Port \(port)") }
            ends[name] = .component(key)
        }
        for name in names {
            guard let s = services[name], let from = ends[name] else { continue }
            let called = s.env.compactMap { value -> String? in
                guard let after = value[...].cut("://")?.after else { return nil }
                let host = after.split(separator: "@", omittingEmptySubsequences: false).last ?? after
                return host.split(omittingEmptySubsequences: false) { ":/?".contains($0) }.first.map(String.init)
            }
            for target in called + s.dependsOn {
                guard let to = ends[target] else { continue }
                if case .component(let key) = to {
                    if from != to { b.linkOp(from, key, .use) }
                } else {
                    b.link(from, to, "HTTP", isAsync: false)
                }
            }
        }
    }

    /// Workspace project that a Compose service runs.
    private func composeUnit(_ src: InfraSource, _ name: String, _ s: ComposeService) -> Int? {
        if !s.context.isEmpty && !s.context.contains("$") {
            var dir = src.dir.split(separator: "/").map(String.init)
            let steps = s.context.split(separator: "/") + s.dockerfile.split(separator: "/").filter { !$0.has("ockerfile") }
            for step in steps where step != "." {
                if step == ".." { _ = dir.popLast() } else { dir.append(String(step)) }
            }
            let path = "/" + dir.joined(separator: "/")
            if let i = b.units.firstIndex(where: { $0.dir == path }) { return i }
        }
        func called(_ n: String) -> Int? { b.units.firstIndex { $0.root == src.root && $0.isCalled(n) } }
        let image = Self.splitImage(s.image).name
        return (image.isEmpty ? nil : called(image)) ?? called(name)
    }

    private func readKubernetes(_ src: InfraSource) {
        var name = ""
        for e in InfraText.yamlEntries(src.text) {
            if e.path == ["metadata", "name"] {
                name = e.value
            } else if e.key == "image", let t = Self.imageTech(e.value) {
                let shown = Self.instanceName(name, t)
                let id = "\(InfraText.matchName(shown))_r\(src.root)"
                let key = b.declare(src, t, id: id, shown, src.evidence(e.line, "Kubernetes container"))
                b.markCompose(key, root: src.root)
            } else if e.path == ["spec", "schedule"] {
                declareCron(src, e.value, e.line)
            }
        }
    }

    private func declareCron(_ src: InfraSource, _ expr: String, _ line: Int) {
        let id = "\(src.unit ?? src.root + 1000)_\(src.rel)_\(line)"
        let key = b.declare(src, "cron", id: id, "Cron \(expr)", src.evidence(line, "schedule"))
        if let unit = src.unit { b.linkOp(.unit(unit), key, .consume) }
    }

    // MARK: - Cloudflare

    private func readWrangler(_ src: InfraSource, _ v: InfraTree) {
        guard let unit = src.unit else { return }
        let me = InfraEnd.unit(unit)
        func text(_ item: InfraTree, _ keys: [String]) -> String? { keys.lazy.compactMap { item[$0].string }.first }
        func found(_ needle: String, _ note: String) -> InfraEvidence {
            src.evidence(InfraText.line(of: needle, in: src.text), note)
        }
        let sections: [(section: String, tech: String, names: [String])] = [
            ("kv_namespaces", "kv", ["binding", "id"]),
            ("d1_databases", "d1", ["database_name", "binding"]),
            ("r2_buckets", "r2", ["bucket_name", "binding"]),
            ("vectorize", "vectorize", ["index_name", "binding"]),
            ("hyperdrive", "hyperdrive", ["binding", "id"]),
            ("workflows", "cfworkflow", ["name", "binding"]),
        ]
        for (section, t, names) in sections {
            for item in v[section].array {
                guard let name = text(item, names) else { continue }
                let key = b.declare(src, t, name, found(name, "wrangler \(section)"))
                if let binding = item["binding"].string { b.fact(key, "Binding \(binding)") }
                b.linkOp(me, key, .use)
            }
        }
        for item in v["durable_objects"]["bindings"].array {
            guard let name = text(item, ["class_name", "name"]) else { continue }
            b.linkOp(me, b.declare(src, "durable-objects", name, found(name, "wrangler durable_objects")), .use)
        }
        for (section, op) in [("producers", InfraOp.publish), ("consumers", .consume)] {
            for item in v["queues"][section].array {
                guard let name = text(item, ["queue"]) else { continue }
                let key = b.declare(src, "cfqueue", name, found(name, "wrangler queue \(section)"))
                if let binding = item["binding"].string { b.fact(key, "Binding \(binding)") }
                for (field, label) in [("max_batch_size", "Batch size"), ("max_retries", "Retries")] {
                    if let n = item[field].int { b.fact(key, "\(label) \(n)") }
                }
                b.linkOp(me, key, op)
                if let dlq = item["dead_letter_queue"].string {
                    let dead = b.declare(src, "cfqueue", dlq, found(dlq, "dead-letter queue"))
                    b.fact(dead, "Dead-letter queue of \(name)")
                    b.link(.component(key), .component(dead), "failed messages", isAsync: true)
                }
            }
        }
        for expr in v["triggers"]["crons"].array.compactMap(\.string) {
            declareCron(src, expr, InfraText.line(of: expr, in: src.text))
        }
        if v["ai"].object != nil {
            b.linkOp(me, b.declare(src, "workersai", "Workers AI", found("ai", "wrangler ai")), .use)
        }
        if !v["send_email"].array.isEmpty {
            b.linkOp(me, b.declare(src, "cfemail", "Email Routing", found("send_email", "wrangler send_email")), .use)
        }
        for item in v["services"].array {
            guard let name = text(item, ["service"]), let target = b.units.firstIndex(where: { $0.isCalled(name) }) else { continue }
            b.link(me, .unit(target), "service binding", isAsync: false)
        }
        for variable in (v["vars"].object ?? [:]).keys {
            if let hit = InfraCodeReader.service(fromEnv: variable[...], b, from: unit) {
                b.link(me, .unit(hit.unit), hit.label, isAsync: hit.isAsync)
            }
        }
    }

    // MARK: - Manifests and CI

    private func readPackageJson(_ src: InfraSource) {
        guard let unit = src.unit else { return }
        let deps = InfraTree.json(String(src.text))["dependencies"]
        func has(_ name: String) -> Bool { deps[name].string != nil }
        // These load the driver by name, so no import shows it.
        guard ["typeorm", "sequelize", "knex", "@mikro-orm/core"].contains(where: has) else { return }
        for driver in ["pg", "mysql2", "mysql", "mssql", "better-sqlite3", "sqlite3", "mongodb"] where has(driver) {
            guard let t = InfraTechTables.moduleTech(driver) else { continue }
            let evidence = src.evidence(InfraText.line(of: "\"\(driver)\"", in: src.text), "depends on \(driver)")
            b.use(InfraUsage(unit: unit, tech: t, name: nil, op: .use, evidence: evidence))
        }
    }

    private func readCargo(_ src: InfraSource) {
        guard let unit = src.unit, let deps = InfraTree.toml(String(src.text))["dependencies"].object else { return }
        for name in deps.keys.sorted() {
            var found = InfraTechTables.moduleTech(name.replacingOccurrences(of: "_", with: "-"))
            if name == "sqlx" {
                let features = (deps[name] ?? .null)["features"].array.compactMap(\.string)
                found = ["postgres", "mysql", "sqlite"].first { f in features.contains { $0[...].has(f) } }
            }
            if let found {
                let evidence = src.evidence(InfraText.line(of: name, in: src.text), "depends on \(name)")
                b.use(InfraUsage(unit: unit, tech: found, name: nil, op: .use, evidence: evidence))
            }
        }
    }

    private func readWorkflow(_ src: InfraSource, _ name: String) {
        let key = b.declare(src, "ghactions", id: "r\(src.root)", "GitHub Actions", src.evidence(1, "workflow \(name)"))
        b.item(key, name)
        let label = src.text.lowercased()[...].has("deploy") ? "deploy" : "build"
        let root = InfraPath.parent(InfraPath.parent(src.dir))
        for (i, unit) in b.units.enumerated() where unit.info.kind != "library" && InfraPath.contains(root, unit.dir) {
            let rel = InfraPath.relative(unit.dir, to: root)
            if rel.isEmpty || src.text.has("\(rel)/") || src.text.has("working-directory: \(rel)") {
                b.link(.component(key), .unit(i), label, isAsync: true)
            }
        }
    }

    // MARK: - Infrastructure as code

    private func readBicep(_ src: InfraSource) {
        let lines = InfraText.lines(of: src.text)
        for (i, line) in lines.enumerated() {
            guard let rest = line.trimmed().removing(prefix: "resource "),
                  let kind = InfraText.quoted(after: 0, in: rest),
                  let t = InfraTechTables.lookup(InfraTechTables.bicep, String(kind[...].cut("@")?.before ?? kind[...])) else { continue }
            let label = rest.split(whereSeparator: \.isWhitespace).first.map(String.init) ?? InfraTechTables.tech(t).name
            let name = lines[(i + 1)...].prefix(6).lazy
                .compactMap { $0.trimmed().removing(prefix: "name:") }.first
                .flatMap { InfraText.quoted(after: 0, in: $0) }
                .map(InfraText.stripInterpolation) ?? ""
            b.declare(src, t, name.isEmpty ? label : name, src.evidence(i + 1, "Bicep \(label)"))
        }
    }

    private static let tfNames = [
        "name", "bucket", "identifier", "cluster_identifier", "function_name", "cluster_id", "replication_group_id", "queue_name",
    ]
    private static let tfFacts = [
        ("engine_version", "Engine version"), ("instance_class", "Instance"), ("node_type", "Node"), ("runtime", "Runtime"),
        ("billing_mode", "Billing"), ("schedule_expression", "Schedule"), ("schedule", "Schedule"),
    ]

    private func readTerraform(_ src: InfraSource) {
        let lines = InfraText.lines(of: src.text)
        var i = 0
        while i < lines.count {
            let start = i
            i += 1
            guard let rest = lines[start].trimmed().removing(prefix: "resource ") else { continue }
            let parts = rest.split(separator: "\"", omittingEmptySubsequences: false)
            guard parts.count >= 4 else { continue }
            let (kind, label) = (String(parts[1]), String(parts[3]))
            var depth = 0
            var attrs: [String: String] = [:]
            var refs: [(attr: String, address: String)] = []
            for j in start..<lines.count {
                let code = lines[j].cut(" #")?.before ?? lines[j]
                if let (rawKey, rawValue) = code.cut("=") {
                    let key = String(rawKey.trimmed().trimmed(["\""]))
                    let value = rawValue.trimmed()
                    let words = value.utf8.split { !InfraText.isAlphanumeric($0) && $0 != 95 && $0 != 46 && $0 != 45 }
                    for word in words {
                        let path = Substring(word).split(separator: ".", omittingEmptySubsequences: false)
                        if path.count > 1, path[0].contains("_"), !path[0].hasPrefix("data") {
                            refs.append((key, "\(path[0]).\(path[1])"))
                        }
                    }
                    if depth == 1, value.begins(with: "\""), attrs[key] == nil { attrs[key] = String(InfraText.unquote(value)) }
                }
                for c in code.utf8 {
                    if c == UInt8(ascii: "{") || c == UInt8(ascii: "[") { depth += 1 }
                    if c == UInt8(ascii: "}") || c == UInt8(ascii: "]") { depth -= 1 }
                }
                i = j + 1
                if depth <= 0 { break }
            }
            let address = "\(kind).\(label)"
            if let t = InfraTechTables.lookup(InfraTechTables.terraform, kind) {
                let name = Self.tfNames.lazy.compactMap { attrs[$0] }.first.map(InfraText.stripInterpolation) ?? ""
                let key = b.declare(src, t, name.isEmpty ? label : name, src.evidence(start + 1, "Terraform \(address)"))
                for (attr, title) in Self.tfFacts {
                    if let v = attrs[attr], !v[...].has("${") { b.fact(key, "\(title) \(v)") }
                }
                if let engine = attrs["engine"] { b.engine(key, engine) }
                tfResources["\(src.dir)|\(address)"] = key
            }
            tfBlocks.append(TfBlock(dir: src.dir, kind: kind, address: address, refs: refs))
        }
    }

    /// Terraform resources refer to each other across files, so their links come last.
    func linkResources() {
        for block in tfBlocks {
            func find(_ address: String) -> String? { tfResources["\(block.dir)|\(address)"] }
            func by(_ names: String...) -> String? {
                block.refs.lazy.filter { names.contains($0.attr) }.compactMap { find($0.address) }.first
            }
            func join(_ from: String?, _ to: String?, _ label: String) {
                if let from, let to { b.link(.component(from), .component(to), label, isAsync: true) }
            }
            switch block.kind {
            case "aws_lambda_event_source_mapping": join(by("event_source_arn"), by("function_name"), "trigger")
            case "aws_sns_topic_subscription": join(by("topic_arn"), by("endpoint"), "subscription")
            case "aws_cloudwatch_event_target": join(by("rule"), by("arn"), "event")
            case "aws_s3_bucket_notification": join(by("bucket"), by("queue_arn", "lambda_function_arn", "topic_arn"), "object event")
            default:
                guard let own = find(block.address) else { continue }
                for (attr, address) in block.refs {
                    guard let target = find(address), target != own else { continue }
                    if attr == "deadLetterTargetArn" {
                        join(own, target, "failed messages")
                    } else if ["lambda|", "ecs|", "cloudrun|"].contains(where: { own.hasPrefix($0) }) {
                        b.linkOp(.component(own), target, .use)
                    }
                }
            }
        }
    }

    private func readCloudFormation(_ src: InfraSource) {
        let entries = InfraText.yamlEntries(src.text)
        var logical: [(id: String, key: String)] = []
        for e in entries where e.key == "Type" && e.path.count >= 2 {
            guard let t = InfraTechTables.lookup(InfraTechTables.cloudFormation, e.value) else { continue }
            let parent = e.path.dropLast()
            let id = e.path[e.path.count - 2]
            func property(_ names: String...) -> String? {
                let hit = entries.first {
                    $0.path.count == parent.count + 2 && names.contains($0.key) && $0.path.prefix(parent.count) == parent
                }
                let value = hit.map { InfraText.stripInterpolation($0.value) } ?? ""
                return value.isEmpty || value.hasPrefix("!") ? nil : value
            }
            let name = property("QueueName", "TopicName", "BucketName", "TableName", "FunctionName", "DBInstanceIdentifier", "Name")
            let key = b.declare(src, t, name ?? id, src.evidence(e.line, "CloudFormation \(id)"))
            if let engine = property("Engine") { b.engine(key, engine) }
            logical.removeAll { $0.id == id }
            logical.append((id, key))
        }
        logical.sort { $0.id < $1.id }

        guard let unit = src.unit else { return }
        let me = InfraEnd.unit(unit)
        let kinds = [
            "sqs": "sqs", "sns": "sns", "stream": "kinesis", "s3": "s3", "eventBridge": "eventbridge", "schedule": "cron",
            "http": "apigateway", "httpApi": "apigateway",
        ]
        for e in entries where e.path.contains("events") || e.path.contains("Events") {
            let mentioned = Set(e.value.utf8.split { !InfraText.isAlphanumeric($0) }.map { String(Substring($0)) })
            if let (_, key) = logical.first(where: { mentioned.contains($0.id) }) {
                b.linkOp(me, key, .consume)
                continue
            }
            guard let t = e.path.reversed().lazy.compactMap({ kinds[$0] }).first else { continue }
            if t == "cron" {
                if e.value.hasPrefix("rate(") || e.value.hasPrefix("cron(") { declareCron(src, e.value, e.line) }
            } else if t == "apigateway" {
                let key = b.declare(src, t, id: "\(unit)_serverless", "API Gateway", src.evidence(e.line, "HTTP event"))
                b.linkOp(me, key, .consume)
            } else if e.value.hasPrefix("arn:") || (e.key == t && !e.value.isEmpty) {
                let last = e.value.split(separator: ":", omittingEmptySubsequences: false).last.map(String.init) ?? e.value
                let name = InfraText.stripInterpolation(last)
                if !name.isEmpty && !name.hasPrefix("!") {
                    b.linkOp(me, b.declare(src, t, name, src.evidence(e.line, "\(t) event")), .consume)
                }
            }
        }
    }
}
