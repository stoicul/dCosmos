import Foundation

public struct FencedMermaidBlock {
    public let sync: ParsedSyncDirective?
    public let innerStartByte: Int
    public let innerEndByte: Int
    public let startLine: Int
    public let endLine: Int
    public let usesCRLF: Bool
    public let innerContent: String
}

/// Exact UTF-8 byte-range splicer for Astro Starlight (`.mdx`), VitePress, and Markdown.
/// Preserves YAML frontmatter, JSX components, line endings, and prose byte-for-byte.
public enum DocSurgicalSplicer {
    public static func findMermaidBlocks(in content: String) -> [FencedMermaidBlock] {
        let data = Data(content.utf8)
        var blocks: [FencedMermaidBlock] = []
        var offset = 0
        var lineNumber = 0
        var inFence = false
        var innerStart = 0
        var fenceStartLine = 1
        var innerCRLF = false

        while offset < data.count {
            lineNumber += 1
            let lineStart = offset
            while offset < data.count && data[offset] != 0x0A {
                offset += 1
            }
            let hasLF = offset < data.count && data[offset] == 0x0A
            let lineEnd = hasLF ? offset + 1 : offset
            let isCRLF = offset > lineStart && data[offset - 1] == 0x0D
            let rawLine = String(decoding: data[lineStart..<(isCRLF ? offset - 1 : offset)], as: UTF8.self)
            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)

            if !inFence {
                if trimmed.hasPrefix("```") && trimmed.dropFirst(3).trimmingCharacters(in: .whitespaces).lowercased().hasPrefix("mermaid") {
                    inFence = true
                    innerStart = lineEnd
                    fenceStartLine = lineNumber + 1
                    innerCRLF = isCRLF
                }
            } else if trimmed.hasPrefix("```") {
                let inner = String(decoding: data[innerStart..<lineStart], as: UTF8.self)
                let sync = inner.split(separator: "\n").compactMap { MermaidCodec.parseSyncDirective(String($0)) }.first
                blocks.append(FencedMermaidBlock(
                    sync: sync,
                    innerStartByte: innerStart,
                    innerEndByte: lineStart,
                    startLine: fenceStartLine,
                    endLine: max(fenceStartLine, lineNumber - 1),
                    usesCRLF: innerCRLF,
                    innerContent: inner
                ))
                inFence = false
            }
            offset = lineEnd
        }
        return blocks
    }

    public static func spliceBlock(original: String, block: FencedMermaidBlock, newMermaidLF: String) -> String {
        let eol = block.usesCRLF ? "\r\n" : "\n"
        let normalized = newMermaidLF.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: CharacterSet(charactersIn: "\n"))
        let replacement = (block.usesCRLF ? normalized.replacingOccurrences(of: "\n", with: "\r\n") : normalized) + eol
        let origData = Data(original.utf8)
        var out = Data()
        out.append(origData[0..<block.innerStartByte])
        out.append(Data(replacement.utf8))
        out.append(origData[block.innerEndByte..<origData.count])
        return String(decoding: out, as: UTF8.self)
    }
}
