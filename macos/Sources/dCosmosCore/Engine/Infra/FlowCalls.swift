import Foundation

/// Finds requests in code and matches them to the endpoints of the workspace.
enum FlowCallReader {
    private static let variable = FlowText.variable

    // MARK: - Paths

    /// Path parts that can be compared. `*` is a value that is only known at run time.
    static func segments(_ path: String) -> [String]? {
        let path = path.unicodeScalars.prefix { $0 != "?" && $0 != "#" }
        if path.contains(where: { $0.properties.isWhitespace || "<>=,;|\"".unicodeScalars.contains($0) }) { return nil }
        var out: [String] = path.split(separator: "/").map { part in
            var fixed = part
            while fixed.last == variable { fixed.removeLast() }
            let isValue = ([":", variable, "[", "{"] as [Unicode.Scalar]).contains(part.first!) || fixed.contains(variable)
            // `chores${query}` is `chores`: what follows a name is a query string.
            return isValue ? "*" : String(fixed).lowercased()
        }
        // Gateways and proxies add or remove these in front.
        while out.count > 1, out[0] == "api" || out[0] == "proxy" { out.removeFirst() }
        return out.isEmpty ? nil : out
    }

    private static func isVersion(_ s: String) -> Bool {
        s.utf8.count > 1 && s.hasPrefix("v") && s.utf8.dropFirst().allSatisfy { $0 >= 48 && $0 <= 57 }
    }

    /// The path of a literal without the server in front of it. Calls to a public host leave the workspace.
    static func requestPath(_ literal: String) -> String? {
        var rest = literal[...]
        if let (_, address) = rest.cut("://") {
            guard let slash = address.offset(of: "/") else { return nil }
            let host = address.upTo(slash)
            let isLocal = ["localhost", "127.0.0.1", "0.0.0.0", "10.0.2.2"].contains { host.hasPrefix($0) }
            if host.contains("."), !host.unicodeScalars.contains(variable), !isLocal { return nil }
            rest = address.from(slash)
        } else {
            rest = Substring(rest.unicodeScalars.drop { $0 == variable })
        }
        let bytes = Array(rest.utf8.prefix(2))
        let isVersioned = rest.begins(with: "api/") || bytes.count == 2 && bytes[0] == UInt8(ascii: "v") && bytes[1] >= 48 && bytes[1] <= 57
        return rest.begins(with: "/") && !rest.begins(with: "//") || isVersioned ? String(rest) : nil
    }

    // MARK: - Calls

    struct Request: Equatable {
        let line: Int
        /// Empty when the code does not say.
        let method: String
        let path: String
    }

    private static let notARequest: Set<String> = [
        "push", "replace", "redirect", "permanentRedirect", "startsWith", "endsWith", "includes", "navigate", "link", "Link", "join", "test",
        "describe", "it", "Controller", "log", "error", "warn", "revalidatePath", "prefetch",
    ]

    private static func method(of function: String, _ text: FlowText, after: Int) -> String {
        let low = function.lowercased()
        if DataFlowScanner.verbs.contains(low) { return low.uppercased() }
        if low == "del" { return "DELETE" }
        let limit = min(text.count, after + 600)
        let end = text.find(";", from: after, to: limit) ?? limit
        for key in ["method:", "method =", "method=", "httpMethod ="] {
            if let at = text.find(key, from: after, to: end) { return text.quoted(from: at, to: end)?.uppercased() ?? "" }
        }
        return low == "fetch" || low == "request" ? "GET" : ""
    }

    static func requests(in text: FlowText, literals: [FlowLiteral], fileName: String) -> [Request] {
        var out: [Request] = []
        var constants: [String: String] = [:]
        let opens = text.bytes.indices.filter { text.bytes[$0] == UInt8(ascii: "(") }
        var (nextOpen, nextLiteral) = (0, 0)
        // Walk strings and `f(NAME` in the order of the file, so a name has the value it was given last.
        while nextOpen < opens.count || nextLiteral < literals.count {
            if nextOpen < opens.count, nextLiteral == literals.count || opens[nextOpen] < literals[nextLiteral].start {
                let open = opens[nextOpen]
                nextOpen += 1
                let argument = text.skipSpace(open + 1)
                let word = text.word(at: argument)
                let after = text.skipSpace(argument + word.utf8.count)
                guard let path = constants[word], text.isNext(",", at: after) || text.isNext(")", at: after) else { continue }
                let function = text.callee(before: open + 1)
                if !function.isEmpty, !notARequest.contains(function), function != "encodeURIComponent" {
                    out.append(Request(line: text.line(at: open), method: method(of: function, text, after: argument), path: path))
                }
                continue
            }
            let literal = literals[nextLiteral]
            nextLiteral += 1
            while nextOpen < opens.count, opens[nextOpen] < literal.end { nextOpen += 1 }
            if let request = request(literal, text, fileName, &constants) { out.append(request) }
        }
        return out
    }

    /// The request that a string is the address of. A path that is given to a name is kept in `constants`.
    private static func request(_ literal: FlowLiteral, _ text: FlowText, _ fileName: String, _ constants: inout [String: String]) -> Request? {
        var value = ""
        var vars = literal.vars[...]
        for c in literal.text.unicodeScalars {
            if c == variable, let known = vars.popFirst().flatMap({ constants[$0] }) {
                value += known
            } else {
                value.unicodeScalars.append(c)
            }
        }
        if value.utf8.last == UInt8(ascii: "/"), text.isNext("+", at: text.skipSpace(literal.end)) { value.unicodeScalars.append(variable) }
        guard let path = requestPath(value) else { return nil }

        var before = text.trimEnd(literal.start)
        while text.ends(before, with: "f") || text.ends(before, with: "F") { before -= 1 }
        before = text.trimEnd(before)
        if text.ends(before, with: "=") {
            let end = text.trimEnd(before - 1)
            var from = end
            while from > 0, !"\n;{(".utf8.contains(text.bytes[from - 1]) { from -= 1 }
            let declared = text.string(from, end)[...].trimmed()
            let isAttribute = text.ends(literal.start, with: "=")
            if !isAttribute || fileName.hasSuffix(".py") && !declared.has(" ") {
                let name = declared.prefix { $0 != ":" && $0 != "=" }
                let word = FlowText(Array(name.trimmed().utf8))
                constants[word.word(before: word.count)] = path
            }
            return nil
        }
        let keys = ["url", "path", "endpoint", "uri", "string"]
        let function: String
        if text.ends(before, with: "(") {
            function = text.callee(before: before)
        } else if text.ends(before, with: "+") || text.ends(before, with: ":") && keys.contains(text.word(before: before - 1)) {
            function = "request-config"
        } else {
            return nil
        }
        if function.isEmpty || notARequest.contains(function) { return nil }
        return Request(line: text.line(at: literal.start), method: method(of: function, text, after: literal.end), path: path)
    }

    // MARK: - Matching

    static func read(_ sources: [DataFlowScanner.Source], flow: DataFlow) -> [FlowCall] {
        func project(_ file: Int) -> Int { flow.areas[flow.files[file].area].project }
        struct Place: Hashable {
            let file: Int
            let line: Int
        }
        var byLength: [Int: [(endpoint: Int, parts: [String])]] = [:]
        var commands: [String: Int] = [:]
        var own = Set<Place>()
        for (i, e) in flow.endpoints.enumerated() {
            own.insert(Place(file: e.file, line: e.line))
            if e.method == "IPC" {
                commands[e.path] = i
            } else if !["[...", "[[", "*"].contains(where: { e.path[...].has($0) }), let parts = segments(e.path) {
                byLength[parts.count, default: []].append((i, parts))
            }
        }

        var out = Set<FlowCall>()
        for source in sources {
            let text = source.text
            if !commands.isEmpty, text.has("invoke") {
                for literal in source.literals {
                    let before = text.trimEnd(literal.start)
                    guard let endpoint = commands[literal.text], text.ends(before, with: "("),
                          text.callee(before: before).lowercased().contains("invoke") else { continue }
                    out.insert(FlowCall(file: source.file, line: text.line(at: literal.start), endpoint: endpoint))
                }
            }
            for request in requests(in: text, literals: source.literals, fileName: source.name) {
                guard let want = segments(request.path), !own.contains(Place(file: source.file, line: request.line)) else { continue }
                var best: (score: (Int, Int), endpoint: Int)?
                for (endpoint, have) in byLength[want.count] ?? [] {
                    let e = flow.endpoints[endpoint]
                    guard request.method.isEmpty || e.method == "ANY" || e.method == request.method,
                          zip(want, have).allSatisfy({ $0 == $1 || $0 == "*" || $1 == "*" }) else { continue }
                    // `/v1/forecast` and `/v1/:id` share only the version.
                    let same = zip(want, have).filter { $0 == $1 && $0 != "*" && !isVersion($0) }.count
                    // A handler next to the caller wins over one with the same path in another project.
                    let score = (same, project(e.file) == project(source.file) ? 1 : 0)
                    if same > 0, best.map({ score > $0.score }) ?? true { best = (score, endpoint) }
                }
                if let best { out.insert(FlowCall(file: source.file, line: request.line, endpoint: best.endpoint)) }
            }
        }
        return out.sorted { ($0.file, $0.line, $0.endpoint) < ($1.file, $1.line, $1.endpoint) }
    }
}
