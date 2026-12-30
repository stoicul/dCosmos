import Foundation

// Small line-based readers. They keep line numbers, which the evidence needs.
// Searches work on UTF-8 bytes: every line of every source file passes through them.

extension Substring {
    /// UTF-8 offset of the first `needle` at or after `from`.
    func offset(of needle: String, from: Int = 0) -> Int? {
        let found: Int?? = utf8.withContiguousStorageIfAvailable { hay in
            needle.utf8.withContiguousStorageIfAvailable { InfraText.search(hay, $0, from: from) } ?? nil
        }
        if let found { return found }
        return Array(utf8).withUnsafeBufferPointer { hay in
            Array(needle.utf8).withUnsafeBufferPointer { InfraText.search(hay, $0, from: from) }
        }
    }

    func has(_ needle: String) -> Bool { offset(of: needle) != nil }

    func begins(with prefix: String) -> Bool { utf8.starts(with: prefix.utf8) }

    /// The text from UTF-8 offset `n` on.
    func from(_ n: Int) -> Substring { self[utf8.index(startIndex, offsetBy: n)...] }

    /// The text before UTF-8 offset `n`.
    func upTo(_ n: Int) -> Substring { self[..<utf8.index(startIndex, offsetBy: n)] }

    func removing(prefix: String) -> Substring? {
        begins(with: prefix) ? from(prefix.utf8.count) : nil
    }

    func removing(suffix: String) -> Substring? {
        hasSuffix(suffix) ? upTo(utf8.count - suffix.utf8.count) : nil
    }

    /// The parts around the first `separator`.
    func cut(_ separator: String) -> (before: Substring, after: Substring)? {
        offset(of: separator).map { (upTo($0), from($0 + separator.utf8.count)) }
    }

    func trimmedStart() -> Substring {
        guard let i = utf8.firstIndex(where: { !InfraText.isSpace($0) }) else { return self[endIndex...] }
        return self[i...]
    }

    func trimmed() -> Substring {
        let rest = trimmedStart()
        guard let last = rest.utf8.lastIndex(where: { !InfraText.isSpace($0) }) else { return rest }
        return rest[...last]
    }

    func trimmed(_ characters: Set<Character>) -> Substring {
        guard let first = firstIndex(where: { !characters.contains($0) }),
              let last = lastIndex(where: { !characters.contains($0) }) else { return self[endIndex...] }
        return self[first...last]
    }
}

/// One `key: value` pair or list item, with the keys that lead to it. List items are `-0`, `-1`, …
struct YamlEntry: Equatable {
    let path: [String]
    let value: String
    let line: Int

    var key: String { path.last ?? "" }
}

enum InfraText {
    static func isSpace(_ b: UInt8) -> Bool { b == 32 || (b >= 9 && b <= 13) }

    static func isAlphanumeric(_ b: UInt8) -> Bool {
        (b >= 48 && b <= 57) || (b >= 65 && b <= 90) || (b >= 97 && b <= 122)
    }

    static func search(_ hay: UnsafeBufferPointer<UInt8>, _ needle: UnsafeBufferPointer<UInt8>, from: Int) -> Int? {
        guard let n = needle.baseAddress, needle.count > 0, let h = hay.baseAddress else { return needle.count == 0 ? from : nil }
        var at = from
        while at + needle.count <= hay.count {
            guard let hit = memchr(h + at, Int32(n[0]), hay.count - needle.count - at + 1) else { return nil }
            at = UnsafeRawPointer(hit) - UnsafeRawPointer(h)
            if memcmp(h + at, n, needle.count) == 0 { return at }
            at += 1
        }
        return nil
    }

    static func lines(of text: Substring) -> [Substring] {
        text.utf8.split(separator: 10, omittingEmptySubsequences: false).map {
            Substring($0.last == 13 ? $0.dropLast() : $0)
        }
    }

    /// Reads block-style YAML. Anchors and multi-document files are read as plain entries.
    static func yamlEntries(_ text: Substring) -> [YamlEntry] {
        var stack: [(indent: Int, key: String)] = []
        var out: [YamlEntry] = []
        var items = 0
        for (index, raw) in lines(of: text).enumerated() {
            var body = raw
            if let at = raw.offset(of: " #"), raw.upTo(at).utf8.filter({ $0 == 34 || $0 == 39 }).count % 2 == 0 {
                body = raw.upTo(at)
            }
            var rest = body.trimmedStart()
            var indent = body.utf8.count - rest.utf8.count
            rest = rest.trimmed()
            if rest.isEmpty || rest.begins(with: "#") || rest == "---" { continue }
            while rest == "-" || rest.begins(with: "- ") {
                while let top = stack.last, top.indent > indent || (top.indent == indent && top.key.hasPrefix("-")) {
                    stack.removeLast()
                }
                stack.append((indent, "-\(items)"))
                items += 1
                let after = rest.from(1).trimmedStart()
                indent += rest.utf8.count - after.utf8.count
                rest = after
            }
            if rest.isEmpty { continue }

            var pair: (key: Substring, value: Substring)?
            let isQuoted = ["\"", "'", "{", "["].contains { rest.begins(with: $0) }
            if isQuoted && !rest.hasSuffix(":") && !rest.has("\": ") {
                pair = nil
            } else if let (key, value) = rest.cut(": ") {
                pair = (key, value.trimmed())
            } else if let key = rest.removing(suffix: ":") {
                pair = (key, "")
            }
            if let pair {
                while let top = stack.last, top.indent >= indent { stack.removeLast() }
                stack.append((indent, String(unquote(pair.key))))
                out.append(YamlEntry(path: stack.map(\.key), value: String(unquote(pair.value)), line: index + 1))
            } else {
                out.append(YamlEntry(path: stack.map(\.key), value: String(unquote(rest)), line: index + 1))
            }
        }
        return out
    }

    static func unquote(_ raw: Substring) -> Substring {
        let s = raw.trimmed()
        for quote in ["\"", "'"] where s.utf8.count >= 2 {
            if let inner = s.removing(prefix: quote)?.removing(suffix: quote) { return inner }
        }
        return s
    }

    /// Items of a flow list such as `[db, "cache"]`.
    static func flowList(_ value: String) -> [String] {
        guard let inner = value[...].removing(prefix: "[")?.removing(suffix: "]") else { return [] }
        return inner.split(separator: ",").map { String(unquote($0)) }.filter { !$0.isEmpty }
    }

    /// First quoted string at or after `from`, on the same line.
    static func quoted(after from: Int, in line: Substring) -> String? {
        let rest = line.from(from).utf8
        guard let start = rest.firstIndex(where: { $0 == 34 || $0 == 39 || $0 == 96 }) else { return nil }
        let inner = rest[rest.index(after: start)...]
        guard let end = inner.firstIndex(of: rest[start]), end > inner.startIndex else { return nil }
        return String(Substring(inner[..<end]))
    }

    /// Removes `//` and `/* */` comments outside strings, for `wrangler.jsonc`. Also drops trailing commas.
    static func stripJsonComments(_ text: Substring) -> String {
        let bytes = Array(text.utf8)
        var out: [UInt8] = []
        out.reserveCapacity(bytes.count)
        var i = 0
        var inString = false
        while i < bytes.count {
            let c = bytes[i]
            let next = i + 1 < bytes.count ? bytes[i + 1] : 0
            i += 1
            if inString {
                out.append(c)
                if c == UInt8(ascii: "\\"), i < bytes.count {
                    out.append(bytes[i])
                    i += 1
                } else if c == UInt8(ascii: "\"") {
                    inString = false
                }
            } else if c == UInt8(ascii: "/"), next == UInt8(ascii: "/") {
                while i < bytes.count, bytes[i] != 10 { i += 1 }
            } else if c == UInt8(ascii: "/"), next == UInt8(ascii: "*") {
                i += 1
                while i + 1 < bytes.count, !(bytes[i] == UInt8(ascii: "*") && bytes[i + 1] == UInt8(ascii: "/")) { i += 1 }
                i += 2
            } else {
                if c == UInt8(ascii: "]") || c == UInt8(ascii: "}"),
                   let last = out.lastIndex(where: { !isSpace($0) }), out[last] == UInt8(ascii: ",") {
                    out.removeSubrange(last...)
                }
                inString = c == UInt8(ascii: "\"")
                out.append(c)
            }
        }
        return String(decoding: out, as: UTF8.self)
    }

    /// 1-based line of the first occurrence of `needle`.
    static func line(of needle: String, in text: Substring) -> Int {
        guard let at = text.offset(of: needle) else { return 1 }
        return text.upTo(at).utf8.reduce(1) { $1 == 10 ? $0 + 1 : $0 }
    }

    /// Words of an identifier: `OrdersQueue`, `orders-queue` and `ORDERS_QUEUE_URL` share `orders`.
    static func words(_ raw: String) -> [String] {
        var out: [String] = []
        var current: [UInt8] = []
        var previousLower = false
        func flush() {
            if !current.isEmpty { out.append(String(decoding: current, as: UTF8.self)) }
            current.removeAll()
        }
        for b in raw.utf8 {
            guard isAlphanumeric(b) else {
                flush()
                previousLower = false
                continue
            }
            let isUpper = b >= 65 && b <= 90
            if isUpper && previousLower { flush() }
            previousLower = !isUpper
            current.append(isUpper ? b + 32 : b)
        }
        flush()
        return out
    }

    private static let filler: Set<String> = [
        "queue", "topic", "bucket", "url", "arn", "name", "stream", "id", "aws", "sqs", "sns", "s3",
    ]

    /// Key under which a declared resource and its use in code meet.
    static func matchName(_ raw: String) -> String {
        let all = words(raw)
        let kept = all.filter { !filler.contains($0) }
        return (kept.isEmpty ? all : kept).joined()
    }

    /// Drops `${…}` parts: `${var.env}-jobs` becomes `jobs`.
    static func stripInterpolation(_ raw: String) -> String {
        var out = ""
        var rest = raw[...]
        while let at = rest.offset(of: "${") {
            out += rest.upTo(at)
            rest = rest.from(at)
            var depth = 0
            var end: Substring.Index?
            for i in rest.indices {
                if rest[i] == "{" { depth += 1 }
                if rest[i] == "}" {
                    depth -= 1
                    if depth == 0 {
                        end = rest.index(after: i)
                        break
                    }
                }
            }
            rest = end.map { rest[$0...] } ?? ""
        }
        out += rest
        return String(out[...].trimmed(["-", "_", ".", ":", "/", " "]))
    }
}
