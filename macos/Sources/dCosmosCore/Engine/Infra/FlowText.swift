import Foundation

/// A string literal in code.
struct FlowLiteral {
    /// Offset of the opening quote and the offset after the closing one.
    let start: Int
    let end: Int
    /// The content; every inserted value is `FlowText.variable`.
    let text: String
    /// The inserted expressions, in order.
    let vars: [String]
}

/// Source code as UTF-8 bytes. All positions are byte offsets.
struct FlowText {
    /// Stands for a value that is only known at run time.
    static let variable: Unicode.Scalar = "\u{1}"
    private static let newline = UInt8(ascii: "\n")

    let bytes: [UInt8]
    private let lineStarts: [Int]

    init(_ bytes: [UInt8]) {
        self.bytes = bytes
        lineStarts = [0] + bytes.indices.filter { bytes[$0] == Self.newline }.map { $0 + 1 }
    }

    var count: Int { bytes.count }

    func string(_ from: Int, _ to: Int) -> String {
        String(decoding: bytes[min(from, to)..<to], as: UTF8.self)
    }

    /// 1-based line of an offset.
    func line(at offset: Int) -> Int {
        var (low, high) = (0, lineStarts.count)
        while high - low > 1 {
            let mid = (low + high) / 2
            if lineStarts[mid] <= offset { low = mid } else { high = mid }
        }
        return low + 1
    }

    func find(_ needle: String, from: Int = 0, to: Int? = nil) -> Int? {
        let end = to ?? count
        guard from <= end else { return nil }
        var needle = needle
        return bytes.withUnsafeBufferPointer { all in
            needle.withUTF8 { InfraText.search(UnsafeBufferPointer(rebasing: all[..<end]), $0, from: from) }
        }
    }

    func has(_ needle: String) -> Bool { find(needle) != nil }

    /// Offsets of every `needle`, without overlaps.
    func all(_ needle: String) -> [Int] {
        var out: [Int] = []
        var from = 0
        while let at = find(needle, from: from) {
            out.append(at)
            from = at + needle.utf8.count
        }
        return out
    }

    func isNext(_ s: String, at offset: Int) -> Bool {
        offset <= count && bytes[offset...].starts(with: s.utf8)
    }

    /// True when the text before `offset` ends with `s`.
    func ends(_ offset: Int, with s: String) -> Bool {
        let n = s.utf8.count
        return offset >= n && bytes[(offset - n)..<offset].elementsEqual(s.utf8)
    }

    func skipSpace(_ offset: Int) -> Int {
        var i = offset
        while i < count, InfraText.isSpace(bytes[i]) { i += 1 }
        return i
    }

    /// The end of the text before `offset` without trailing spaces.
    func trimEnd(_ offset: Int) -> Int {
        var i = offset
        while i > 0, InfraText.isSpace(bytes[i - 1]) { i -= 1 }
        return i
    }

    /// The identifier that starts at `offset`.
    func word(at offset: Int) -> String {
        var end = offset
        while end < count, InfraText.isAlphanumeric(bytes[end]) || bytes[end] == UInt8(ascii: "_") { end += 1 }
        return string(offset, end)
    }

    /// The identifier that ends right before `offset`.
    func word(before offset: Int) -> String {
        var from = offset
        while from > 0, InfraText.isAlphanumeric(bytes[from - 1]) || bytes[from - 1] == UInt8(ascii: "_") || bytes[from - 1] == UInt8(ascii: "$") {
            from -= 1
        }
        return string(from, offset)
    }

    /// First quoted string at or after `from`.
    func quoted(from: Int, to: Int) -> String? {
        guard let start = (from..<max(from, to)).first(where: { [34, 39, 96].contains(bytes[$0]) }),
              let end = ((start + 1)..<max(start + 1, to)).first(where: { bytes[$0] == bytes[start] }), end > start + 1 else { return nil }
        return string(start + 1, end)
    }

    /// The path given to a decorator or a routing function whose `(` is at `open`.
    func pathArgument(_ open: Int) -> String? {
        var i = skipSpace(open + 1)
        guard i < count else { return nil }
        if bytes[i] == UInt8(ascii: ")") { return "" }
        if bytes[i] == UInt8(ascii: "{") {
            guard let close = find("}", from: i), let key = find("path:", from: i, to: close) else { return nil }
            i = skipSpace(key + 5)
        } else if bytes[i] == UInt8(ascii: "[") {
            i = skipSpace(i + 1)
        }
        guard i < count, [34, 39, 96].contains(bytes[i]), let end = bytes[(i + 1)...].firstIndex(of: bytes[i]) else { return nil }
        return string(i + 1, end)
    }

    /// Name of the function whose `(` ends the text before `offset`, without type arguments.
    func callee(before offset: Int) -> String {
        var end = trimEnd(ends(offset, with: "(") ? offset - 1 : offset)
        if ends(end, with: ">"), !ends(end, with: "=>") {
            var depth = 0
            var i = end
            while i > 0 {
                i -= 1
                if bytes[i] == UInt8(ascii: ">"), !ends(i, with: "=") { depth += 1 }
                if bytes[i] == UInt8(ascii: "<") { depth -= 1 }
                if depth == 0 {
                    end = i
                    break
                }
            }
        }
        return word(before: end)
    }

    /// All string literals outside comments.
    func literals(fileName name: String) -> [FlowLiteral] {
        func has(_ extensions: String...) -> Bool { extensions.contains { name.hasSuffix($0) } }
        let (double, single, back, slash) = (UInt8(ascii: "\""), UInt8(ascii: "'"), UInt8(ascii: "`"), UInt8(ascii: "\\"))
        let isPython = has(".py")
        let isSwift = has(".swift")
        let isGo = has(".go")
        let quotes = has(".rs", ".swift") ? [double] : isGo ? [double, back] : isPython ? [double, single] : [double, single, back]
        func at(_ i: Int) -> UInt8 { i < count ? bytes[i] : 0 }

        var out: [FlowLiteral] = []
        var i = 0
        while i < count {
            let c = bytes[i]
            if isPython ? c == UInt8(ascii: "#") : c == UInt8(ascii: "/") && at(i + 1) == UInt8(ascii: "/") {
                while i < count, bytes[i] != Self.newline { i += 1 }
                continue
            }
            if !isPython, c == UInt8(ascii: "/"), at(i + 1) == UInt8(ascii: "*") {
                i = find("*/", from: i + 2).map { $0 + 2 } ?? count
                continue
            }
            guard quotes.contains(c) else {
                i += 1
                continue
            }
            let start = i
            let takesValues = c == back && !isGo
            let isFormat = isPython && start > 0 && (bytes[start - 1] == UInt8(ascii: "f") || bytes[start - 1] == UInt8(ascii: "F"))
            var content: [UInt8] = []
            var vars: [String] = []
            var closed = false
            i += 1
            while i < count {
                var open: (skip: Int, up: UInt8, down: UInt8)?
                if takesValues, bytes[i] == UInt8(ascii: "$"), at(i + 1) == UInt8(ascii: "{") {
                    open = (2, UInt8(ascii: "{"), UInt8(ascii: "}"))
                } else if isFormat, bytes[i] == UInt8(ascii: "{") {
                    open = (1, UInt8(ascii: "{"), UInt8(ascii: "}"))
                } else if isSwift, bytes[i] == slash, at(i + 1) == UInt8(ascii: "(") {
                    open = (2, UInt8(ascii: "("), UInt8(ascii: ")"))
                }
                if let open {
                    let from = i + open.skip
                    var depth = 1
                    i = from
                    while i < count, depth > 0 {
                        if bytes[i] == open.up { depth += 1 }
                        if bytes[i] == open.down { depth -= 1 }
                        i += 1
                    }
                    vars.append(String(string(from, max(from, i - 1))[...].trimmed()))
                    content.append(UInt8(Self.variable.value))
                    continue
                }
                if bytes[i] == slash {
                    i += 2
                    continue
                }
                if bytes[i] == c {
                    closed = true
                    i += 1
                    break
                }
                if bytes[i] == Self.newline, c != back { break }
                content.append(bytes[i])
                i += 1
            }
            if closed {
                out.append(FlowLiteral(start: start, end: i, text: String(decoding: content, as: UTF8.self), vars: vars))
            } else if c != back {
                // An apostrophe in markup is not a string: go on right after it.
                i = start + 1
            }
        }
        return out
    }
}
