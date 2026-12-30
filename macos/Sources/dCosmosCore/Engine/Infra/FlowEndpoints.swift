import Foundation

/// Finds the endpoints that a file answers.
enum FlowEndpointReader {
    static func read(_ source: DataFlowScanner.Source) -> [FlowEndpoint] {
        let text = source.text
        let name = source.name
        var out: [FlowEndpoint] = []
        func add(_ at: Int, _ method: String, _ path: String, _ handler: String) {
            out.append(FlowEndpoint(file: source.file, line: text.line(at: at), method: method.uppercased(), path: path, handler: handler))
        }

        if DataFlowScanner.isScript(name) {
            if text.has("@Controller(") {
                readNest(text, add)
            } else if !readRouteFile(source, add) {
                readRouter(text, add)
            }
        } else if name.hasSuffix(".py") {
            readPython(text, add)
        } else if name.hasSuffix(".rs") {
            readRust(text, add)
        } else if name.hasSuffix(".go") {
            readGo(text, add)
        }
        return out
    }

    private typealias Add = (_ at: Int, _ method: String, _ path: String, _ handler: String) -> Void

    private static func join(_ prefix: String, _ path: String) -> String {
        "/" + (prefix.split(separator: "/") + path.split(separator: "/")).joined(separator: "/")
    }

    private static func readNest(_ text: FlowText, _ add: Add) {
        var prefix = ""
        for at in text.all("@") {
            let word = text.word(at: at + 1)
            let open = at + 1 + word.utf8.count
            guard text.isNext("(", at: open) else { continue }
            if word == "Controller" {
                prefix = text.pathArgument(open) ?? ""
            } else if DataFlowScanner.verbs.contains(word.lowercased()) || word == "All", let path = text.pathArgument(open) {
                add(at, word == "All" ? "ANY" : word, join(prefix, path), methodName(text, after: open))
            }
        }
    }

    /// The method that follows a decorator, after any other decorators.
    private static func methodName(_ text: FlowText, after open: Int) -> String {
        var from = open
        for _ in 0..<14 {
            guard let end = text.find("\n", from: from) else { return "" }
            from = end + 1
            var i = from
            while i < text.count, text.bytes[i] != 10, InfraText.isSpace(text.bytes[i]) { i += 1 }
            for modifier in ["public ", "async "] {
                while text.isNext(modifier, at: i) { i += modifier.utf8.count }
            }
            let word = text.word(at: i)
            if !word.isEmpty, text.isNext("(", at: i + word.utf8.count) { return word }
        }
        return ""
    }

    /// Next.js: the folder of the file is the path. False when the file is not a route.
    private static func readRouteFile(_ source: DataFlowScanner.Source, _ add: Add) -> Bool {
        let folders = source.rel.split(separator: "/").map(String.init)
        let isRoute = ["route.ts", "route.js", "route.tsx"].contains(source.name)
        let pagesApi = folders.indices.dropLast().first { folders[$0] == "pages" && folders[$0 + 1] == "api" }
        guard let from = (isRoute ? folders.firstIndex(of: "app") : nil) ?? pagesApi else { return false }
        var parts = Array(folders[(from + 1)...])
        let stem = parts.popLast()?.split(separator: ".", omittingEmptySubsequences: false).first.map(String.init) ?? ""
        if pagesApi != nil && stem != "index" { parts.append(stem) }
        let path = join("", parts.filter { !$0.hasPrefix("(") }.joined(separator: "/"))
        if pagesApi != nil {
            add(0, "ANY", path, "handler")
            return true
        }
        for verb in DataFlowScanner.verbs.map({ $0.uppercased() }) {
            let forms = ["function \(verb)(", "const \(verb) ", "as \(verb)", "const \(verb):"]
            if let at = forms.lazy.compactMap({ source.text.find($0) }).first { add(at, verb, path, verb) }
        }
        return true
    }

    private static func readRouter(_ text: FlowText, _ add: Add) {
        let servers = ["express", "hono", "fastify", "koa-router", "@koa/router", "itty-router", "elysia"]
        guard servers.contains(where: { text.has("'\($0)'") || text.has("\"\($0)\"") }) else { return }
        for verb in DataFlowScanner.verbs + ["all"] {
            for at in text.all(".\(verb)(") {
                let owner = text.word(before: at).lowercased()
                let isRouter = owner.isEmpty || ["app", "router", "routes", "server", "fastify", "hono", "api"].contains { owner.hasSuffix($0) }
                if isRouter, let path = text.pathArgument(at + 1 + verb.utf8.count), path.hasPrefix("/") {
                    add(at, verb == "all" ? "ANY" : verb, path, "")
                }
            }
        }
    }

    private static func readPython(_ text: FlowText, _ add: Add) {
        var prefix = ""
        if let at = text.find("APIRouter("), let close = text.find(")", from: at), let key = text.find("prefix", from: at, to: close) {
            prefix = text.quoted(from: key, to: close) ?? ""
        }
        for verb in DataFlowScanner.verbs + ["route"] {
            for at in text.all(".\(verb)(") {
                var line = at
                while line > 0, text.bytes[line - 1] != 10 { line -= 1 }
                guard text.isNext("@", at: text.skipSpace(line)), let path = text.pathArgument(at + 1 + verb.utf8.count) else { continue }
                add(at, verb == "route" ? "ANY" : verb, join(prefix, path), text.find("def ", from: at).map { text.word(at: $0 + 4) } ?? "")
            }
        }
    }

    private static func readRust(_ text: FlowText, _ add: Add) {
        for at in text.all(".route(") {
            guard let path = text.pathArgument(at + 6) else { continue }
            let end = text.find(".route(", from: at + 1) ?? text.count
            for verb in DataFlowScanner.verbs {
                guard let found = text.find("\(verb)(", from: at, to: end) else { continue }
                let from = found + verb.utf8.count + 1
                let to = (from..<end).first { text.bytes[$0] == UInt8(ascii: ")") || text.bytes[$0] == UInt8(ascii: ",") } ?? end
                add(at, verb, path, text.string(from, to).components(separatedBy: "::").last ?? "")
            }
        }
        let command = "#[tauri::command"
        for at in text.all(command) {
            guard let function = text.find("fn ", from: at + command.utf8.count) else { continue }
            let handler = text.word(at: function + 3)
            add(at, "IPC", handler, handler)
        }
    }

    private static func readGo(_ text: FlowText, _ add: Add) {
        for verb in ["GET", "POST", "PUT", "PATCH", "DELETE", "Get", "Post", "Put", "Patch", "Delete", "HandleFunc", "Handle"] {
            for at in text.all(".\(verb)(\"") {
                guard let raw = text.pathArgument(at + 1 + verb.utf8.count) else { continue }
                // Go 1.22 patterns carry the method: `GET /orders/{id}`.
                let parts = raw.split(separator: " ", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
                let method = parts.count == 2 ? parts[0] : verb.hasPrefix("Handle") ? "ANY" : verb
                let path = parts[parts.count - 1]
                if path.hasPrefix("/") { add(at, method, path, "") }
            }
        }
    }
}
