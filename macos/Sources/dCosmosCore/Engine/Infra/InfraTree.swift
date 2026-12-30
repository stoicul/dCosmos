import Foundation

/// A parsed JSON or TOML document. Missing keys read as `.null`.
enum InfraTree: Equatable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([InfraTree])
    case object([String: InfraTree])

    subscript(key: String) -> InfraTree {
        if case .object(let o) = self { return o[key] ?? .null }
        return .null
    }

    var string: String? {
        if case .string(let s) = self { return s }
        return nil
    }

    var int: Int? {
        if case .number(let n) = self { return Int(exactly: n) }
        return nil
    }

    var array: [InfraTree] {
        if case .array(let a) = self { return a }
        return []
    }

    var object: [String: InfraTree]? {
        if case .object(let o) = self { return o }
        return nil
    }

    var isNull: Bool { self == .null }

    static func json(_ text: String) -> InfraTree {
        guard let any = try? JSONSerialization.jsonObject(with: Data(text.utf8)) else { return .null }
        return convert(any)
    }

    private static func convert(_ any: Any) -> InfraTree {
        switch any {
        case let s as String: return .string(s)
        case let a as [Any]: return .array(a.map(convert))
        case let o as [String: Any]: return .object(o.mapValues(convert))
        case let n as NSNumber: return .number(n.doubleValue)
        default: return .null
        }
    }

    /// Reads the TOML that manifests use. A line that cannot be read is skipped.
    static func toml(_ text: String) -> InfraTree {
        var reader = TomlReader(bytes: Array(text.utf8))
        return reader.document()
    }

    /// Sets `value` below `path`. A table array along the way means its last table.
    fileprivate mutating func set(_ path: ArraySlice<String>, _ value: InfraTree, appending: Bool = false) {
        guard let key = path.first else { return }
        if case .array(var list) = self, !list.isEmpty {
            list[list.count - 1].set(path, value, appending: appending)
            self = .array(list)
            return
        }
        var table = object ?? [:]
        var child = table[key] ?? .null
        if path.count > 1 {
            child.set(path.dropFirst(), value, appending: appending)
        } else if appending {
            child = .array(child.array + [value])
        } else if value == .object([:]), !child.isNull {
            return
        } else {
            child = value
        }
        table[key] = child
        self = .object(table)
    }
}

private struct TomlReader {
    let bytes: [UInt8]
    var at = 0

    init(bytes: [UInt8]) { self.bytes = bytes }

    private var peek: UInt8? { at < bytes.count ? bytes[at] : nil }

    private func isNext(_ s: StaticString) -> Bool {
        let n = s.utf8CodeUnitCount
        guard at + n <= bytes.count else { return false }
        return (0..<n).allSatisfy { bytes[at + $0] == s.utf8Start[$0] }
    }

    private mutating func take(_ c: Character) -> Bool {
        guard let p = peek, p == c.asciiValue else { return false }
        at += 1
        return true
    }

    private mutating func skipLine() {
        while let c = peek, c != 10 { _ = c; at += 1 }
    }

    /// Skips spaces and, inside arrays, line ends and comments.
    private mutating func skipSpace(lines: Bool = false) {
        while let c = peek {
            if c == 32 || c == 9 || c == 13 || (lines && c == 10) {
                at += 1
            } else if lines && c == UInt8(ascii: "#") {
                skipLine()
            } else {
                return
            }
        }
    }

    mutating func document() -> InfraTree {
        var root = InfraTree.object([:])
        var table: [String] = []
        while true {
            skipSpace(lines: true)
            guard let c = peek else { return root }
            if c == UInt8(ascii: "[") {
                at += 1
                let isList = take("[")
                let path = keyPath()
                if !path.isEmpty {
                    table = path
                    root.set(path[...], .object([:]), appending: isList)
                }
                skipLine()
                continue
            }
            let path = keyPath()
            skipSpace()
            if !path.isEmpty, take("=") {
                skipSpace()
                root.set((table + path)[...], value())
            }
            skipLine()
        }
    }

    private mutating func keyPath() -> [String] {
        var out: [String] = []
        while true {
            skipSpace()
            if let quote = peek, quote == 34 || quote == 39 {
                out.append(quotedString())
            } else {
                let start = at
                while let c = peek, InfraText.isAlphanumeric(c) || c == UInt8(ascii: "_") || c == UInt8(ascii: "-") { at += 1 }
                if at == start { return out }
                out.append(String(decoding: bytes[start..<at], as: UTF8.self))
            }
            skipSpace()
            if !take(".") { return out }
        }
    }

    private mutating func value() -> InfraTree {
        guard let c = peek else { return .null }
        switch c {
        case 34, 39:
            return .string(quotedString())
        case UInt8(ascii: "["):
            at += 1
            var list: [InfraTree] = []
            while true {
                skipSpace(lines: true)
                if peek == nil || take("]") { return .array(list) }
                let before = at
                list.append(value())
                skipSpace(lines: true)
                if !take(","), at == before { at += 1 }
            }
        case UInt8(ascii: "{"):
            at += 1
            var table = InfraTree.object([:])
            while true {
                skipSpace(lines: true)
                if peek == nil || take("}") { return table }
                let before = at
                let path = keyPath()
                skipSpace()
                if !path.isEmpty, take("=") {
                    skipSpace()
                    table.set(path[...], value())
                }
                skipSpace(lines: true)
                if !take(","), at == before { at += 1 }
            }
        default:
            let start = at
            while let c = peek, !InfraText.isSpace(c), ![UInt8(ascii: ","), UInt8(ascii: "]"), UInt8(ascii: "}"), UInt8(ascii: "#")].contains(c) {
                at += 1
            }
            let word = String(decoding: bytes[start..<at], as: UTF8.self)
            if word == "true" || word == "false" { return .bool(word == "true") }
            return Double(word.replacingOccurrences(of: "_", with: "")).map(InfraTree.number) ?? .string(word)
        }
    }

    private mutating func quotedString() -> String {
        let quote = bytes[at]
        let isLong = quote == 34 ? isNext("\"\"\"") : isNext("'''")
        at += isLong ? 3 : 1
        var out: [UInt8] = []
        while let c = peek {
            if c == quote, !isLong || (quote == 34 ? isNext("\"\"\"") : isNext("'''")) {
                at += isLong ? 3 : 1
                break
            }
            if c == 10, !isLong { break }
            at += 1
            if c == UInt8(ascii: "\\"), quote == 34, let escaped = peek {
                at += 1
                switch escaped {
                case UInt8(ascii: "n"): out.append(10)
                case UInt8(ascii: "t"): out.append(9)
                case UInt8(ascii: "r"): out.append(13)
                default: out.append(escaped)
                }
            } else {
                out.append(c)
            }
        }
        return String(decoding: out, as: UTF8.self)
    }
}
