import AppKit
import dCosmosCore
import SwiftUI

struct DocsInspectorView: View {
    @EnvironmentObject var store: ObservatoryStore
    @State private var showMermaid: Bool = true
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        let theme = store.theme
        let accent = store.appearance.accentHex

        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("DOCS & MERMAID STUDIO")
                    .font(.system(size: 10.5, weight: .bold))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                Spacer()
                Button(action: { store.inspectorOpen = false }) {
                    Image(systemName: "xmark")
                        .font(.caption2)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)

            // Docs Target List
            List(store.docs, selection: Binding(
                get: { store.selectedDocPath },
                set: { store.selectDoc($0) }
            )) { doc in
                VStack(alignment: .leading, spacing: 3) {
                    HStack {
                        Text(doc.title)
                            .font(.caption.bold())
                            .lineLimit(1)
                        Spacer()
                        if doc.driftedBlockCount > 0 {
                            Text("\(doc.driftedBlockCount) drifted")
                                .font(.system(size: 9.5, weight: .semibold))
                                .padding(.horizontal, 5)
                                .background(Color.orange.opacity(0.25))
                                .foregroundColor(.orange)
                                .cornerRadius(4)
                        }
                        if !doc.brokenRefs.isEmpty {
                            Text("\(doc.brokenRefs.count) broken")
                                .font(.system(size: 9.5, weight: .semibold))
                                .padding(.horizontal, 5)
                                .background(Color.red.opacity(0.25))
                                .foregroundColor(.red)
                                .cornerRadius(4)
                        }
                    }
                    Text("\(doc.framework.displayName) · \(doc.managedBlockCount) managed · \(doc.relPath)")
                        .font(.system(size: 10))
                        .foregroundColor(Color(hex: theme.textMutedHex))
                        .lineLimit(1)
                }
                .tag(doc.relPath)
            }
            .frame(height: 185)
            .listStyle(.inset)

            if let selPath = store.selectedDocPath, let repo = store.activeRepo {
                HStack(spacing: 6) {
                    Button("Read Doc") {
                        store.viewMode = .docs
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)

                    Button("Pop Out") {
                        openWindow(value: DetachedDocPayload(repoPath: repo, docRelPath: selPath))
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)

                    Spacer()

                    let dirtyPatches = store.docPatches.filter { $0.changed }.count
                    Button("Sync (\(dirtyPatches))") {
                        store.syncDoc(selPath)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                    .disabled(dirtyPatches == 0)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
            }

            Divider()

            HStack {
                Text("LIVE MERMAID (GITHUB / ASTRO)")
                    .font(.system(size: 10, weight: .bold))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                Spacer()
                Button("Copy") {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(store.mermaidPreview, forType: .string)
                    store.showToast("Copied Mermaid diagram to clipboard")
                }
                .font(.caption2)
                .buttonStyle(.plain)
                .foregroundColor(Color(hex: accent))
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)

            ScrollView {
                Text(store.mermaidPreview)
                    .font(.system(size: store.settings.monoFontSize, design: .monospaced))
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(10)
            }
        }
        .frame(width: 300)
        .background(Color(hex: theme.panelHex).opacity(store.appearance.surfaceOpacity))
    }
}

struct DocReaderView: View {
    let repoPath: String
    let docRelPath: String
    let theme: CosmosTheme
    let accentHex: String
    var onOpenPopOut: (() -> Void)?

    @State private var rawContent: String = ""
    @State private var showRaw: Bool = false

    var body: some View {
        let parsed = splitFrontmatter(rawContent)

        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: "doc.text.fill")
                    .foregroundColor(Color(hex: accentHex))
                Text(docRelPath)
                    .font(.caption.bold())
                    .lineLimit(1)
                Spacer()
                Button(showRaw ? "Rendered" : "Raw") { showRaw.toggle() }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                Button(action: loadDoc) {
                    Image(systemName: "arrow.clockwise")
                }
                .buttonStyle(.plain)
                if let onOpenPopOut {
                    Button(action: onOpenPopOut) {
                        Image(systemName: "arrow.up.forward.square")
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(Color(hex: theme.panelHex))

            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if !parsed.meta.isEmpty && !showRaw {
                        VStack(alignment: .leading, spacing: 4) {
                            ForEach(parsed.meta, id: \.0) { pair in
                                HStack(spacing: 6) {
                                    Text(pair.0)
                                        .font(.caption2.bold())
                                        .foregroundColor(Color(hex: accentHex))
                                    Text(pair.1)
                                        .font(.caption2.monospaced())
                                        .foregroundColor(Color(hex: theme.textSecondaryHex))
                                }
                            }
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color(hex: theme.elevatedHex))
                        .cornerRadius(8)
                    }

                    if showRaw {
                        Text(rawContent)
                            .font(.system(size: 12, design: .monospaced))
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    } else {
                        ForEach(Array(parseMarkdownBlocks(parsed.body).enumerated()), id: \.offset) { _, block in
                            renderBlock(block)
                        }
                    }
                }
                .padding(18)
                .frame(maxWidth: 860, alignment: .leading)
            }
        }
        .background(Color(hex: theme.bgHex))
        .onAppear(perform: loadDoc)
        .onChange(of: docRelPath) { _ in loadDoc() }
    }

    private func loadDoc() {
        let url = URL(fileURLWithPath: repoPath).appendingPathComponent(docRelPath)
        rawContent = (try? String(contentsOf: url, encoding: .utf8)) ?? "Unable to load \(docRelPath)"
    }

    @ViewBuilder
    private func renderBlock(_ block: MdBlock) -> some View {
        switch block {
        case .heading(let level, let text):
            Text(text)
                .font(.system(size: max(14, 24 - CGFloat(level) * 2), weight: .bold))
                .foregroundColor(Color(hex: theme.textPrimaryHex))
                .padding(.top, 4)
        case .code(let lang, let code):
            VStack(alignment: .leading, spacing: 4) {
                Text(lang.lowercased() == "mermaid" ? "Mermaid Diagram Block" : (lang.isEmpty ? "code" : lang))
                    .font(.caption2.bold())
                    .foregroundColor(Color(hex: accentHex))
                Text(code)
                    .font(.system(size: 11.5, design: .monospaced))
                    .textSelection(.enabled)
                    .foregroundColor(Color(hex: theme.textSecondaryHex))
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(hex: theme.panelHex))
            .cornerRadius(8)
        case .quote(let text):
            Text(text)
                .font(.callout)
                .foregroundColor(Color(hex: theme.textSecondaryHex))
                .padding(.leading, 10)
                .overlay(Rectangle().fill(Color(hex: accentHex)).frame(width: 3), alignment: .leading)
        case .list(let items):
            VStack(alignment: .leading, spacing: 4) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, it in
                    HStack(alignment: .top, spacing: 6) {
                        Text("•").foregroundColor(Color(hex: accentHex))
                        Text(it).foregroundColor(Color(hex: theme.textPrimaryHex))
                    }
                    .font(.body)
                }
            }
        case .paragraph(let text):
            Text(text)
                .font(.body)
                .foregroundColor(Color(hex: theme.textPrimaryHex))
                .textSelection(.enabled)
        case .hr:
            Divider()
        }
    }
}

private enum MdBlock {
    case heading(Int, String)
    case code(String, String)
    case quote(String)
    case list([String])
    case paragraph(String)
    case hr
}

private func splitFrontmatter(_ raw: String) -> (meta: [(String, String)], body: String) {
    let norm = raw.replacingOccurrences(of: "\r\n", with: "\n")
    guard norm.hasPrefix("---\n"),
          let endRange = norm.range(of: "\n---\n", range: norm.index(norm.startIndex, offsetBy: 4)..<norm.endIndex) else {
        return ([], norm)
    }
    let header = String(norm[norm.index(norm.startIndex, offsetBy: 4)..<endRange.lowerBound])
    var meta: [(String, String)] = []
    for line in header.components(separatedBy: "\n") {
        if let sep = line.firstIndex(of: ":") {
            let k = line[..<sep].trimmingCharacters(in: .whitespaces)
            let v = line[line.index(after: sep)...].trimmingCharacters(in: .whitespaces)
            if !k.isEmpty && !v.isEmpty { meta.append((k, v)) }
        }
    }
    return (meta, String(norm[endRange.upperBound...]))
}

private func parseMarkdownBlocks(_ body: String) -> [MdBlock] {
    let lines = body.components(separatedBy: "\n")
    var blocks: [MdBlock] = []
    var i = 0
    while i < lines.count {
        let line = lines[i]
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty { i += 1; continue }
        if trimmed.hasPrefix("```") {
            let lang = String(trimmed.dropFirst(3)).trimmingCharacters(in: .whitespaces)
            var code: [String] = []
            i += 1
            while i < lines.count && !lines[i].trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                code.append(lines[i])
                i += 1
            }
            i += 1
            blocks.append(.code(lang, code.joined(separator: "\n")))
            continue
        }
        if trimmed == "---" || trimmed == "***" {
            blocks.append(.hr); i += 1; continue
        }
        if trimmed.hasPrefix("#") {
            let hashes = trimmed.prefix(while: { $0 == "#" }).count
            let text = String(trimmed.dropFirst(hashes)).trimmingCharacters(in: .whitespaces)
            blocks.append(.heading(min(6, hashes), text))
            i += 1
            continue
        }
        if trimmed.hasPrefix(">") {
            var q: [String] = []
            while i < lines.count && lines[i].trimmingCharacters(in: .whitespaces).hasPrefix(">") {
                q.append(String(lines[i].trimmingCharacters(in: .whitespaces).dropFirst()).trimmingCharacters(in: .whitespaces))
                i += 1
            }
            blocks.append(.quote(q.joined(separator: "\n")))
            continue
        }
        if trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ") {
            var items: [String] = []
            while i < lines.count {
                let t = lines[i].trimmingCharacters(in: .whitespaces)
                if t.hasPrefix("- ") || t.hasPrefix("* ") {
                    items.append(String(t.dropFirst(2)))
                    i += 1
                } else {
                    break
                }
            }
            blocks.append(.list(items))
            continue
        }
        blocks.append(.paragraph(trimmed))
        i += 1
    }
    return blocks
}
