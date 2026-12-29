import AppKit
import dCosmosCore
import SwiftUI

// MARK: - Documentation Map (DocsFlowPanelView)

struct DocsFlowPanelView: View {
    @EnvironmentObject var store: ObservatoryStore
    @Environment(\.openWindow) private var openWindow

    @State private var query: String = ""
    @State private var collapsedFolders: Set<String> = []
    @State private var readingDocPath: String? = nil

    private func folderOf(_ relPath: String) -> String {
        let norm = relPath.replacingOccurrences(of: "\\", with: "/")
        guard let idx = norm.lastIndex(of: "/") else { return "/" }
        return String(norm[..<idx])
    }

    private func fileNameOf(_ relPath: String) -> String {
        let norm = relPath.replacingOccurrences(of: "\\", with: "/")
        guard let idx = norm.lastIndex(of: "/") else { return norm }
        return String(norm[norm.index(after: idx)...])
    }

    private func findRelatedNode(for doc: DocTargetSummary, in nodes: [BlueprintNode]) -> BlueprintNode? {
        let normDoc = doc.relPath.replacingOccurrences(of: "\\", with: "/").lowercased()
        let docFolder = folderOf(normDoc).lowercased()
        for node in nodes {
            if node.boundPaths.contains(where: { bp in
                let normBp = bp.replacingOccurrences(of: "\\", with: "/").lowercased()
                return normDoc.hasPrefix(normBp) || (docFolder != "/" && normBp.hasPrefix(docFolder))
            }) {
                return node
            }
        }
        return nil
    }

    private func isDocLinkedToSelectedNode(_ doc: DocTargetSummary, selectedNode: BlueprintNode?) -> Bool {
        guard let selectedNode else { return false }
        let normDoc = doc.relPath.replacingOccurrences(of: "\\", with: "/").lowercased()
        let docFolder = folderOf(normDoc).lowercased()
        return selectedNode.boundPaths.contains { bp in
            let normBp = bp.replacingOccurrences(of: "\\", with: "/").lowercased()
            return normDoc.hasPrefix(normBp) || (docFolder != "/" && normBp.hasPrefix(docFolder))
        }
    }

    var body: some View {
        let theme = store.theme
        let accent = store.appearance.accentHex

        if let docPath = readingDocPath, let repo = store.activeRepo {
            DocReaderView(
                repoPath: repo,
                docRelPath: docPath,
                theme: theme,
                accentHex: accent,
                onBack: { readingDocPath = nil },
                onOpenPopOut: {
                    openWindow(value: DetachedDocPayload(repoPath: repo, docRelPath: docPath))
                }
            )
        } else {
            let nodes = store.graph.nodes
            let selectedNode = nodes.first(where: { $0.id == store.selectedNodeId })
            let trimmedQuery = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

            let filteredDocs: [DocTargetSummary] = store.docs.filter { doc in
                guard !trimmedQuery.isEmpty else { return true }
                return doc.relPath.lowercased().contains(trimmedQuery)
                    || doc.title.lowercased().contains(trimmedQuery)
                    || doc.framework.displayName.lowercased().contains(trimmedQuery)
            }

            let grouped = Dictionary(grouping: filteredDocs, by: { folderOf($0.relPath) })
            let sortedFolders = grouped.keys.sorted()
            let totalManaged = store.docs.reduce(0) { $0 + $1.managedBlockCount }
            let totalIssues = store.docs.reduce(0) { $0 + $1.driftedBlockCount + $1.brokenRefs.count }

            VStack(spacing: 0) {
                // Header
                HStack(spacing: 8) {
                    Image(systemName: "book.closed.fill")
                        .font(.system(size: 13))
                        .foregroundColor(Color(hex: accent))
                    Text("Documentation Map")
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))

                    Text("\(sortedFolders.count) folder\(sortedFolders.count == 1 ? "" : "s") · \(store.docs.count) file\(store.docs.count == 1 ? "" : "s")")
                        .font(.system(size: 10, weight: .medium))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Capsule().fill(Color(hex: theme.elevatedHex)))
                        .foregroundColor(Color(hex: theme.textMutedHex))

                    Spacer()

                    if totalManaged > 0 {
                        Text("\(totalManaged) synced")
                            .font(.system(size: 10, design: .monospaced))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                    }

                    if totalIssues > 0 {
                        HStack(spacing: 3) {
                            Image(systemName: "exclamationmark.triangle.fill")
                                .font(.system(size: 10))
                            Text("\(totalIssues) issue\(totalIssues == 1 ? "" : "s")")
                                .font(.system(size: 10.5, weight: .semibold))
                        }
                        .foregroundColor(.orange)
                    } else {
                        HStack(spacing: 3) {
                            Image(systemName: "checkmark.circle.fill")
                                .font(.system(size: 10))
                            Text("aligned")
                                .font(.system(size: 10.5, weight: .semibold))
                        }
                        .foregroundColor(.green)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(Color(hex: theme.panelHex))

                Divider()

                // Search bar
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 11))
                        .foregroundColor(Color(hex: theme.textMutedHex))
                    TextField("Filter docs folders & files (.md, .mdx, .rst, .adoc)…", text: $query)
                        .textFieldStyle(.plain)
                        .font(.system(size: 11.5))
                    if !query.isEmpty {
                        Button(action: { query = "" }) {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 11))
                                .foregroundColor(Color(hex: theme.textMutedHex))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Color(hex: theme.elevatedHex).opacity(0.6))
                .overlay(
                    Rectangle()
                        .frame(height: 1)
                        .foregroundColor(store.appearance.borderSubtleColor),
                    alignment: .bottom
                )

                // Body
                if store.docs.isEmpty {
                    VStack(spacing: 10) {
                        Image(systemName: "doc.text.magnifyingglass")
                            .font(.system(size: 28))
                            .foregroundColor(Color(hex: theme.textMutedHex).opacity(0.7))
                        Text("No documentation files found in this project.")
                            .font(.system(size: 12.5, weight: .medium))
                            .foregroundColor(Color(hex: theme.textSecondaryHex))
                        Text("Supported formats: .md, .mdx, .rst, .adoc, .qmd")
                            .font(.system(size: 11))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .padding(24)
                } else if sortedFolders.isEmpty {
                    VStack(spacing: 8) {
                        Image(systemName: "line.3.horizontal.decrease.circle")
                            .font(.system(size: 22))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                        Text("No documentation files match \"\(query)\".")
                            .font(.system(size: 12))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .padding(24)
                } else {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 10) {
                            ForEach(sortedFolders, id: \.self) { folder in
                                let items = (grouped[folder] ?? []).sorted { $0.relPath < $1.relPath }
                                let isCollapsed = collapsedFolders.contains(folder)
                                let folderIssues = items.reduce(0) { $0 + $1.driftedBlockCount + $1.brokenRefs.count }

                                VStack(alignment: .leading, spacing: 0) {
                                    // Collapsible folder header
                                    Button(action: {
                                        if isCollapsed {
                                            collapsedFolders.remove(folder)
                                        } else {
                                            collapsedFolders.insert(folder)
                                        }
                                    }) {
                                        HStack(spacing: 6) {
                                            Image(systemName: isCollapsed ? "chevron.right" : "chevron.down")
                                                .font(.system(size: 10, weight: .semibold))
                                                .foregroundColor(Color(hex: theme.textMutedHex))
                                                .frame(width: 12)
                                            Image(systemName: "folder.fill")
                                                .font(.system(size: 12))
                                                .foregroundColor(Color(hex: accent))
                                            Text(folder == "/" ? "Root" : folder)
                                                .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                                                .foregroundColor(Color(hex: theme.textPrimaryHex))
                                                .lineLimit(1)
                                            Text("\(items.count)")
                                                .font(.system(size: 10, design: .monospaced))
                                                .foregroundColor(Color(hex: theme.textMutedHex))
                                            Spacer()
                                            if folderIssues > 0 {
                                                Text("\(folderIssues)")
                                                    .font(.system(size: 9.5, weight: .bold))
                                                    .padding(.horizontal, 6)
                                                    .padding(.vertical, 1.5)
                                                    .background(Capsule().fill(Color.orange.opacity(0.2)))
                                                    .foregroundColor(.orange)
                                            }
                                        }
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 7)
                                        .contentShape(Rectangle())
                                    }
                                    .buttonStyle(.plain)

                                    if !isCollapsed {
                                        Divider().opacity(0.5)
                                        LazyVGrid(
                                            columns: [GridItem(.adaptive(minimum: 220, maximum: 380), spacing: 8)],
                                            spacing: 8
                                        ) {
                                            ForEach(items) { doc in
                                                let isSelected = (doc.relPath == store.selectedDocPath)
                                                let relatedNode = findRelatedNode(for: doc, in: nodes)
                                                let isLinked = isDocLinkedToSelectedNode(doc, selectedNode: selectedNode)
                                                let hasIssue = doc.driftedBlockCount > 0 || !doc.brokenRefs.isEmpty

                                                DocMapCardView(
                                                    doc: doc,
                                                    filename: fileNameOf(doc.relPath),
                                                    relatedNode: relatedNode,
                                                    isSelected: isSelected,
                                                    isLinked: isLinked,
                                                    hasIssue: hasIssue,
                                                    theme: theme,
                                                    accentHex: accent,
                                                    onSelect: {
                                                        store.selectDoc(doc.relPath)
                                                        if let relatedNode {
                                                            store.selectedNodeId = relatedNode.id
                                                        }
                                                    },
                                                    onRead: {
                                                        store.selectDoc(doc.relPath)
                                                        readingDocPath = doc.relPath
                                                    },
                                                    onPopOut: store.activeRepo.map { repo in
                                                        {
                                                            openWindow(value: DetachedDocPayload(repoPath: repo, docRelPath: doc.relPath))
                                                        }
                                                    }
                                                )
                                            }
                                        }
                                        .padding(10)
                                    }
                                }
                                .background(RoundedRectangle(cornerRadius: 9).fill(Color(hex: theme.panelHex).opacity(0.85)))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 9)
                                        .strokeBorder(store.appearance.borderSubtleColor, lineWidth: 1)
                                )
                            }
                        }
                        .padding(12)
                    }
                }
            }
            .background(Color(hex: theme.bgHex))
        }
    }
}

private struct DocMapCardView: View {
    let doc: DocTargetSummary
    let filename: String
    let relatedNode: BlueprintNode?
    let isSelected: Bool
    let isLinked: Bool
    let hasIssue: Bool
    let theme: CosmosTheme
    let accentHex: String
    let onSelect: () -> Void
    let onRead: () -> Void
    let onPopOut: (() -> Void)?

    private var borderColor: Color {
        if isSelected {
            return Color(hex: accentHex)
        }
        if isLinked {
            return Color(hex: "#38BDF8")
        }
        if hasIssue {
            return Color.orange.opacity(0.5)
        }
        return Color.primary.opacity(0.12)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            // Top row: icon, title, status
            HStack(spacing: 5) {
                Image(systemName: "doc.text")
                    .font(.system(size: 11))
                    .foregroundColor(isSelected ? Color(hex: accentHex) : Color(hex: theme.textMutedHex))
                Text(doc.title)
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundColor(Color(hex: theme.textPrimaryHex))
                    .lineLimit(1)
                Spacer(minLength: 4)
                Image(systemName: hasIssue ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                    .font(.system(size: 11))
                    .foregroundColor(hasIssue ? .orange : .green)
            }

            // Filename
            Text(filename)
                .font(.system(size: 10, design: .monospaced))
                .foregroundColor(Color(hex: theme.textMutedHex))
                .lineLimit(1)

            // Meta badges
            HStack(spacing: 5) {
                Text(doc.framework.displayName)
                    .font(.system(size: 9.5, weight: .semibold))
                    .padding(.horizontal, 5)
                    .padding(.vertical, 1.5)
                    .background(Capsule().fill(Color(hex: accentHex).opacity(0.16)))
                    .foregroundColor(Color(hex: accentHex))

                if doc.managedBlockCount > 0 {
                    Text("\(doc.managedBlockCount) block\(doc.managedBlockCount == 1 ? "" : "s")")
                        .font(.system(size: 9.5))
                        .foregroundColor(Color(hex: theme.textSecondaryHex))
                }

                if !doc.brokenRefs.isEmpty {
                    Text("\(doc.brokenRefs.count) broken")
                        .font(.system(size: 9.5, weight: .semibold))
                        .foregroundColor(.orange)
                }

                if let relatedNode {
                    HStack(spacing: 2) {
                        Image(systemName: "link")
                            .font(.system(size: 8.5))
                        Text(relatedNode.label)
                            .lineLimit(1)
                    }
                    .font(.system(size: 9.5, weight: .medium))
                    .padding(.horizontal, 5)
                    .padding(.vertical, 1.5)
                    .background(Capsule().fill(Color(hex: "#38BDF8").opacity(0.16)))
                    .foregroundColor(Color(hex: "#38BDF8"))
                    .help("Linked to \(relatedNode.label)")
                }
            }
            .lineLimit(1)

            // Actions
            HStack(spacing: 6) {
                Button(action: onRead) {
                    Label("Read", systemImage: "book.open")
                        .font(.system(size: 10, weight: .medium))
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)

                if let onPopOut {
                    Button(action: onPopOut) {
                        Label("Pop Out", systemImage: "arrow.up.forward.square")
                            .font(.system(size: 10, weight: .medium))
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                }

                Spacer()
            }
            .padding(.top, 2)
        }
        .padding(9)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 8)
                .fill(isSelected ? Color(hex: accentHex).opacity(0.1) : Color(hex: theme.elevatedHex).opacity(0.75))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .strokeBorder(borderColor, lineWidth: isSelected || isLinked ? 1.5 : 1)
        )
        .contentShape(Rectangle())
        .onTapGesture(count: 2) {
            onRead()
        }
        .onTapGesture(count: 1) {
            onSelect()
        }
        .help("Click to highlight linked node · Double-click to read")
    }
}

// MARK: - Docs & Drift Inspector

struct DocsInspectorView: View {
    @EnvironmentObject var store: ObservatoryStore
    @Environment(\.openWindow) private var openWindow
    @State private var syncingPath: String? = nil

    var body: some View {
        let theme = store.theme
        let accent = store.appearance.accentHex
        let selectedDoc = store.docs.first(where: { $0.relPath == store.selectedDocPath })
        let dirtyPatches = store.docPatches.filter { $0.changed }

        VStack(alignment: .leading, spacing: 0) {
            // Header
            HStack(spacing: 6) {
                Text("DOCS & DRIFT STUDIO")
                    .font(.system(size: 10.5, weight: .bold))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                Spacer()
                Button(action: {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(store.mermaidPreview, forType: .string)
                    store.showToast("Copied live Mermaid blueprint to clipboard")
                }) {
                    Image(systemName: "doc.on.doc")
                        .font(.system(size: 11))
                }
                .buttonStyle(.plain)
                .help("Copy live Mermaid")

                Button(action: { store.inspectorOpen = false }) {
                    Image(systemName: "xmark")
                        .font(.system(size: 11))
                }
                .buttonStyle(.plain)
                .help("Collapse Docs Panel")
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)

            Divider()

            // Docs Target List
            if store.docs.isEmpty {
                VStack(spacing: 6) {
                    Image(systemName: "doc.text")
                        .font(.system(size: 20))
                        .foregroundColor(Color(hex: theme.textMutedHex).opacity(0.6))
                    Text("No Markdown / Astro MDX docs found in workspace.")
                        .font(.system(size: 11))
                        .foregroundColor(Color(hex: theme.textMutedHex))
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 26)
                .padding(.horizontal, 12)
            } else {
                List(store.docs, selection: Binding(
                    get: { store.selectedDocPath },
                    set: { store.selectDoc($0) }
                )) { doc in
                    let hasIssues = doc.driftedBlockCount > 0 || !doc.brokenRefs.isEmpty
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 5) {
                            Image(systemName: "doc.plaintext")
                                .font(.system(size: 11))
                                .foregroundColor(Color(hex: theme.textMutedHex))
                            Text(doc.title)
                                .font(.caption.bold())
                                .lineLimit(1)
                            Spacer()
                            if hasIssues {
                                Image(systemName: "exclamationmark.triangle.fill")
                                    .font(.system(size: 10.5))
                                    .foregroundColor(.orange)
                            } else {
                                Image(systemName: "checkmark.circle.fill")
                                    .font(.system(size: 10.5))
                                    .foregroundColor(.green)
                            }
                        }
                        HStack(spacing: 4) {
                            Text(doc.framework.displayName)
                            if doc.managedBlockCount > 0 {
                                Text("· \(doc.managedBlockCount) managed")
                            }
                            if !doc.brokenRefs.isEmpty {
                                Text("· \(doc.brokenRefs.count) broken")
                                    .foregroundColor(.orange)
                            }
                        }
                        .font(.system(size: 10))
                        .foregroundColor(Color(hex: theme.textMutedHex))
                        .lineLimit(1)
                    }
                    .tag(doc.relPath)
                }
                .frame(height: 180)
                .listStyle(.inset)
            }

            Divider()

            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    if let doc = selectedDoc {
                        // Selected doc header & Sync Blocks button
                        VStack(alignment: .leading, spacing: 6) {
                            Text(doc.relPath)
                                .font(.system(size: 10, design: .monospaced))
                                .foregroundColor(Color(hex: theme.textSecondaryHex))
                                .lineLimit(2)

                            HStack(spacing: 6) {
                                Button("Read") {
                                    store.viewMode = .docs
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.small)

                                if let repo = store.activeRepo {
                                    Button("Pop Out") {
                                        openWindow(value: DetachedDocPayload(repoPath: repo, docRelPath: doc.relPath))
                                    }
                                    .buttonStyle(.bordered)
                                    .controlSize(.small)
                                }

                                Spacer()

                                if doc.managedBlockCount > 0 {
                                    Button(action: {
                                        syncingPath = doc.relPath
                                        store.syncDoc(doc.relPath)
                                        Task { @MainActor in
                                            try? await Task.sleep(nanoseconds: 250_000_000)
                                            if syncingPath == doc.relPath {
                                                syncingPath = nil
                                            }
                                        }
                                    }) {
                                        HStack(spacing: 4) {
                                            if syncingPath == doc.relPath {
                                                ProgressView()
                                                    .controlSize(.mini)
                                                    .scaleEffect(0.7)
                                            } else {
                                                Image(systemName: "arrow.triangle.2.circlepath")
                                                    .font(.system(size: 10))
                                            }
                                            Text(syncingPath == doc.relPath ? "Syncing…" : "Sync Blocks")
                                        }
                                    }
                                    .buttonStyle(.borderedProminent)
                                    .controlSize(.small)
                                    .disabled(syncingPath == doc.relPath)
                                }
                            }
                        }

                        // Broken / Stale References Box
                        if !doc.brokenRefs.isEmpty {
                            VStack(alignment: .leading, spacing: 5) {
                                Text("BROKEN / STALE REFERENCES")
                                    .font(.system(size: 9.5, weight: .bold))
                                    .foregroundColor(.orange)

                                ForEach(Array(doc.brokenRefs.prefix(8))) { ref in
                                    HStack(alignment: .top, spacing: 4) {
                                        Text("L\(ref.line):")
                                            .font(.system(size: 10, weight: .semibold, design: .monospaced))
                                            .foregroundColor(Color(hex: theme.textMutedHex))
                                        Text(ref.rawRef)
                                            .font(.system(size: 10, design: .monospaced))
                                            .foregroundColor(.red.opacity(0.9))
                                            .lineLimit(1)
                                        if let replacement = ref.suggestedReplacement, !replacement.isEmpty {
                                            Text("→ \(replacement)")
                                                .font(.system(size: 10, design: .monospaced))
                                                .foregroundColor(.green.opacity(0.9))
                                                .lineLimit(1)
                                        }
                                    }
                                }
                            }
                            .padding(8)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(RoundedRectangle(cornerRadius: 7).fill(Color.orange.opacity(0.08)))
                            .overlay(
                                RoundedRectangle(cornerRadius: 7)
                                    .strokeBorder(Color.orange.opacity(0.3), lineWidth: 1)
                            )
                        }

                        // Pending Surgical Mermaid Patch Box
                        if !dirtyPatches.isEmpty {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("PENDING SURGICAL MERMAID PATCH")
                                    .font(.system(size: 9.5, weight: .bold))
                                    .foregroundColor(Color(hex: accent))

                                ForEach(dirtyPatches) { patch in
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text("\(patch.blockId) · \(patch.lens.label)")
                                            .font(.system(size: 9.5, weight: .semibold, design: .monospaced))
                                            .foregroundColor(Color(hex: theme.textMutedHex))
                                        ScrollView(.horizontal, showsIndicators: false) {
                                            Text(patch.newContent)
                                                .font(.system(size: max(10, store.settings.monoFontSize - 1), design: .monospaced))
                                                .textSelection(.enabled)
                                                .foregroundColor(Color(hex: theme.textPrimaryHex))
                                        }
                                        .padding(6)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .background(RoundedRectangle(cornerRadius: 5).fill(Color(hex: theme.bgHex)))
                                    }
                                }
                            }
                            .padding(8)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(RoundedRectangle(cornerRadius: 7).fill(Color(hex: accent).opacity(0.08)))
                            .overlay(
                                RoundedRectangle(cornerRadius: 7)
                                    .strokeBorder(Color(hex: accent).opacity(0.3), lineWidth: 1)
                            )
                        }
                    }

                    // Live Standard Mermaid preview
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text("LIVE MERMAID (GITHUB / ASTRO)")
                                .font(.system(size: 9.5, weight: .bold))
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

                        ScrollView(.horizontal, showsIndicators: false) {
                            Text(store.mermaidPreview)
                                .font(.system(size: store.settings.monoFontSize, design: .monospaced))
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .padding(8)
                        .background(RoundedRectangle(cornerRadius: 7).fill(Color(hex: theme.bgHex)))
                    }
                }
                .padding(10)
            }
        }
        .frame(width: 300)
        .background(Color(hex: theme.panelHex).opacity(store.appearance.surfaceOpacity))
    }
}

// MARK: - Rich Markdown & Mermaid Reader

struct DocReaderView: View {
    @EnvironmentObject var store: ObservatoryStore
    let repoPath: String
    let docRelPath: String
    let theme: CosmosTheme
    let accentHex: String
    var onBack: (() -> Void)? = nil
    var onOpenPopOut: (() -> Void)? = nil

    @State private var rawContent: String = ""
    @State private var loading: Bool = false
    @State private var errorMessage: String? = nil
    @State private var mode: ReaderMode = .preview

    private enum ReaderMode: String, CaseIterable {
        case preview = "Preview"
        case raw = "Raw"
    }

    var body: some View {
        let parsed = splitFrontmatter(rawContent)

        VStack(spacing: 0) {
            // Reader header
            HStack(spacing: 8) {
                if let onBack {
                    Button(action: onBack) {
                        HStack(spacing: 3) {
                            Image(systemName: "arrow.left")
                                .font(.system(size: 10.5, weight: .semibold))
                            Text("Back")
                                .font(.system(size: 11, weight: .medium))
                        }
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .help("Back to Documentation Map")
                }

                Image(systemName: "doc.text.fill")
                    .foregroundColor(Color(hex: accentHex))
                    .font(.system(size: 12))
                Text(docRelPath)
                    .font(.caption.bold())
                    .lineLimit(1)
                    .help(docRelPath)

                Spacer()

                Picker("", selection: $mode) {
                    Text("Preview").tag(ReaderMode.preview)
                    Text("Raw").tag(ReaderMode.raw)
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .frame(width: 132)

                Button(action: loadDoc) {
                    if loading {
                        ProgressView()
                            .controlSize(.mini)
                    } else {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 11.5))
                    }
                }
                .buttonStyle(.plain)
                .help("Reload document")

                if let onOpenPopOut {
                    Button(action: onOpenPopOut) {
                        Image(systemName: "arrow.up.forward.square")
                            .font(.system(size: 12))
                    }
                    .buttonStyle(.plain)
                    .help("Open document in its own window")
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(Color(hex: theme.panelHex))

            Divider()

            // Reader body
            if let errorMessage {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .foregroundColor(.red)
                        Text(errorMessage)
                            .font(.system(size: 12))
                            .foregroundColor(Color(hex: theme.textPrimaryHex))
                            .textSelection(.enabled)
                        Spacer()
                        Button("Retry", action: loadDoc)
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                    }
                    .padding(12)
                    .background(RoundedRectangle(cornerRadius: 8).fill(Color.red.opacity(0.12)))
                    .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Color.red.opacity(0.35), lineWidth: 1))
                    Spacer()
                }
                .padding(18)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            } else if loading && rawContent.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text("Loading document…")
                            .font(.system(size: 12))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                    }
                    ForEach(0..<4, id: \.self) { idx in
                        RoundedRectangle(cornerRadius: 4)
                            .fill(Color(hex: theme.elevatedHex).opacity(0.75))
                            .frame(width: idx == 3 ? 280 : nil, height: 12)
                    }
                    Spacer()
                }
                .padding(18)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        if mode == .raw {
                            Text(rawContent)
                                .font(.system(size: 12, design: .monospaced))
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        } else {
                            if !parsed.meta.isEmpty {
                                VStack(alignment: .leading, spacing: 4) {
                                    ForEach(parsed.meta, id: \.0) { pair in
                                        HStack(spacing: 6) {
                                            Text("\(pair.0):")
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

                            ForEach(Array(parseMarkdownBlocks(parsed.body).enumerated()), id: \.offset) { _, block in
                                renderBlock(block)
                            }
                        }
                    }
                    .padding(18)
                    .frame(maxWidth: 860, alignment: .leading)
                }
            }
        }
        .background(Color(hex: theme.bgHex))
        .onAppear(perform: loadDoc)
        .onChange(of: docRelPath) { _ in loadDoc() }
        .onChange(of: repoPath) { _ in loadDoc() }
        .onChange(of: store.activityPulse) { _ in loadDoc() }
    }

    private func loadDoc() {
        let url = URL(fileURLWithPath: repoPath).appendingPathComponent(docRelPath)
        loading = true
        errorMessage = nil
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let text = try String(contentsOf: url, encoding: .utf8)
                DispatchQueue.main.async {
                    self.rawContent = text
                    self.loading = false
                }
            } catch {
                DispatchQueue.main.async {
                    self.errorMessage = "Unable to load \(docRelPath): \(error.localizedDescription)"
                    self.loading = false
                }
            }
        }
    }

    private func inlineMarkdown(_ text: String) -> AttributedString {
        var result = AttributedString()
        let pattern = #"(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else {
            return AttributedString(text)
        }

        let nsText = text as NSString
        var cursor = 0
        let matches = regex.matches(in: text, range: NSRange(location: 0, length: nsText.length))

        for match in matches {
            if match.range.location > cursor {
                let plain = nsText.substring(with: NSRange(location: cursor, length: match.range.location - cursor))
                result.append(AttributedString(plain))
            }

            let token = nsText.substring(with: match.range)
            if token.hasPrefix("`") && token.hasSuffix("`") && token.count >= 2 {
                var attr = AttributedString(String(token.dropFirst().dropLast()))
                attr.font = .system(size: 12, design: .monospaced)
                attr.backgroundColor = Color(hex: theme.elevatedHex)
                attr.foregroundColor = Color(hex: accentHex)
                result.append(attr)
            } else if token.hasPrefix("**") && token.hasSuffix("**") && token.count >= 4 {
                var attr = AttributedString(String(token.dropFirst(2).dropLast(2)))
                attr.inlinePresentationIntent = .stronglyEmphasized
                result.append(attr)
            } else if token.hasPrefix("*") && token.hasSuffix("*") && token.count >= 2 {
                var attr = AttributedString(String(token.dropFirst().dropLast()))
                attr.inlinePresentationIntent = .emphasized
                result.append(attr)
            } else if token.hasPrefix("["), let mid = token.range(of: "]("), token.hasSuffix(")") {
                let label = String(token[token.index(after: token.startIndex)..<mid.lowerBound])
                let href = String(token[mid.upperBound..<token.index(before: token.endIndex)])
                var attr = AttributedString(label)
                attr.foregroundColor = Color(hex: "#38BDF8")
                attr.underlineStyle = .single
                if let url = URL(string: href) {
                    attr.link = url
                }
                result.append(attr)
            } else {
                result.append(AttributedString(token))
            }

            cursor = match.range.location + match.range.length
        }

        if cursor < nsText.length {
            result.append(AttributedString(nsText.substring(from: cursor)))
        }
        return result
    }

    @ViewBuilder
    private func renderBlock(_ block: MdBlock) -> some View {
        switch block {
        case .heading(let level, let text):
            Text(inlineMarkdown(text))
                .font(.system(size: max(14, 24 - CGFloat(level) * 2), weight: .bold))
                .foregroundColor(Color(hex: theme.textPrimaryHex))
                .textSelection(.enabled)
                .padding(.top, 4)

        case .code(let lang, let code):
            let isMermaid = lang.lowercased() == "mermaid"
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    if isMermaid {
                        Image(systemName: "point.3.connected.trianglepath.dotted")
                            .font(.system(size: 10.5))
                            .foregroundColor(Color(hex: accentHex))
                    }
                    Text(isMermaid ? "Mermaid Diagram Block" : (lang.isEmpty ? "code" : lang))
                        .font(.system(size: 10.5, weight: .bold))
                        .foregroundColor(isMermaid ? Color(hex: accentHex) : Color(hex: theme.textMutedHex))
                    Spacer()
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(isMermaid ? Color(hex: accentHex).opacity(0.14) : Color(hex: theme.elevatedHex).opacity(0.65))

                ScrollView(.horizontal, showsIndicators: false) {
                    Text(code)
                        .font(.system(size: 11.5, design: .monospaced))
                        .textSelection(.enabled)
                        .foregroundColor(Color(hex: theme.textSecondaryHex))
                }
                .padding(10)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(hex: isMermaid ? theme.elevatedHex : theme.panelHex).opacity(isMermaid ? 0.85 : 1))
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(
                RoundedRectangle(cornerRadius: 8)
                    .strokeBorder(
                        isMermaid ? Color(hex: accentHex).opacity(0.45) : store.appearance.borderSubtleColor,
                        lineWidth: 1
                    )
            )

        case .quote(let lines):
            VStack(alignment: .leading, spacing: 4) {
                ForEach(Array(lines.enumerated()), id: \.offset) { _, qLine in
                    Text(inlineMarkdown(qLine))
                        .font(.callout)
                        .foregroundColor(Color(hex: theme.textSecondaryHex))
                        .textSelection(.enabled)
                }
            }
            .padding(.leading, 12)
            .padding(.vertical, 2)
            .overlay(Rectangle().fill(Color(hex: accentHex)).frame(width: 3), alignment: .leading)

        case .table(let headers, let rows):
            ScrollView(.horizontal, showsIndicators: false) {
                Grid(alignment: .leading, horizontalSpacing: 0, verticalSpacing: 0) {
                    GridRow {
                        ForEach(Array(headers.enumerated()), id: \.offset) { _, header in
                            Text(inlineMarkdown(header))
                                .font(.system(size: 11.5, weight: .bold))
                                .foregroundColor(Color(hex: theme.textPrimaryHex))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 7)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color(hex: theme.elevatedHex))
                                .overlay(
                                    Rectangle()
                                        .strokeBorder(store.appearance.borderSubtleColor, lineWidth: 0.5)
                                )
                        }
                    }

                    ForEach(Array(rows.enumerated()), id: \.offset) { rowIdx, row in
                        GridRow {
                            ForEach(0..<headers.count, id: \.self) { colIdx in
                                let cell = colIdx < row.count ? row[colIdx] : ""
                                Text(inlineMarkdown(cell))
                                    .font(.system(size: 11.5))
                                    .foregroundColor(Color(hex: theme.textSecondaryHex))
                                    .textSelection(.enabled)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 6)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(
                                        rowIdx % 2 == 0
                                            ? Color(hex: theme.panelHex).opacity(0.6)
                                            : Color(hex: theme.bgHex).opacity(0.4)
                                    )
                                    .overlay(
                                        Rectangle()
                                            .strokeBorder(store.appearance.borderSubtleColor, lineWidth: 0.5)
                                    )
                            }
                        }
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 7))
                .overlay(
                    RoundedRectangle(cornerRadius: 7)
                        .strokeBorder(store.appearance.borderSubtleColor, lineWidth: 1)
                )
            }

        case .unorderedList(let items):
            VStack(alignment: .leading, spacing: 4) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .top, spacing: 7) {
                        Text("•")
                            .foregroundColor(Color(hex: accentHex))
                            .fontWeight(.bold)
                        Text(inlineMarkdown(item))
                            .foregroundColor(Color(hex: theme.textPrimaryHex))
                            .textSelection(.enabled)
                    }
                    .font(.body)
                }
            }
            .padding(.leading, 4)

        case .orderedList(let items):
            VStack(alignment: .leading, spacing: 4) {
                ForEach(Array(items.enumerated()), id: \.offset) { idx, item in
                    HStack(alignment: .top, spacing: 7) {
                        Text("\(idx + 1).")
                            .foregroundColor(Color(hex: accentHex))
                            .font(.system(size: 13, weight: .semibold, design: .monospaced))
                            .frame(minWidth: 20, alignment: .trailing)
                        Text(inlineMarkdown(item))
                            .foregroundColor(Color(hex: theme.textPrimaryHex))
                            .textSelection(.enabled)
                    }
                    .font(.body)
                }
            }
            .padding(.leading, 2)

        case .paragraph(let text):
            Text(inlineMarkdown(text))
                .font(.body)
                .foregroundColor(Color(hex: theme.textPrimaryHex))
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)

        case .hr:
            Divider()
                .padding(.vertical, 4)
        }
    }
}

// MARK: - Markdown Block Parser

private enum MdBlock {
    case heading(Int, String)
    case code(String, String)
    case quote([String])
    case table(headers: [String], rows: [[String]])
    case unorderedList([String])
    case orderedList([String])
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

private func isHorizontalRule(_ trimmed: String) -> Bool {
    guard trimmed.count >= 3 else { return false }
    let chars = Set(trimmed)
    return chars == ["-"] || chars == ["*"] || chars == ["_"]
}

private func isTableSeparator(_ line: String) -> Bool {
    let trimmed = line.trimmingCharacters(in: .whitespaces)
    guard trimmed.contains("|") && trimmed.contains("-") else { return false }
    let allowed = CharacterSet(charactersIn: "|-: ")
    return trimmed.unicodeScalars.allSatisfy { allowed.contains($0) }
}

private func parseTableRow(_ row: String) -> [String] {
    var trimmed = row.trimmingCharacters(in: .whitespaces)
    if trimmed.hasPrefix("|") { trimmed.removeFirst() }
    if trimmed.hasSuffix("|") { trimmed.removeLast() }
    return trimmed.components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
}

private func isUnorderedListItem(_ line: String) -> Bool {
    let trimmed = line.trimmingCharacters(in: .whitespaces)
    return trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ") || trimmed.hasPrefix("+ ")
}

private func orderedListContent(_ line: String) -> String? {
    let trimmed = line.trimmingCharacters(in: .whitespaces)
    guard let dotIdx = trimmed.firstIndex(of: ".") else { return nil }
    let prefix = trimmed[..<dotIdx]
    guard !prefix.isEmpty && prefix.allSatisfy(\.isNumber) else { return nil }
    let afterDot = trimmed.index(after: dotIdx)
    guard afterDot < trimmed.endIndex, trimmed[afterDot] == " " else { return nil }
    return String(trimmed[trimmed.index(after: afterDot)...])
}

private func isHeadingLine(_ trimmed: String) -> Bool {
    let hashes = trimmed.prefix(while: { $0 == "#" }).count
    guard hashes >= 1 && hashes <= 6 else { return false }
    let after = trimmed.index(trimmed.startIndex, offsetBy: hashes)
    return after < trimmed.endIndex && trimmed[after] == " "
}

private func parseMarkdownBlocks(_ body: String) -> [MdBlock] {
    let lines = body.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
    var blocks: [MdBlock] = []
    var i = 0

    while i < lines.count {
        let line = lines[i]
        let trimmed = line.trimmingCharacters(in: .whitespaces)

        if trimmed.isEmpty {
            i += 1
            continue
        }

        // Fenced code block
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

        // Horizontal rule
        if isHorizontalRule(trimmed) {
            blocks.append(.hr)
            i += 1
            continue
        }

        // Heading
        if isHeadingLine(trimmed) {
            let hashes = trimmed.prefix(while: { $0 == "#" }).count
            let text = String(trimmed.dropFirst(hashes)).trimmingCharacters(in: .whitespaces)
            blocks.append(.heading(min(6, hashes), text))
            i += 1
            continue
        }

        // Blockquote
        if trimmed.hasPrefix(">") {
            var q: [String] = []
            while i < lines.count && lines[i].trimmingCharacters(in: .whitespaces).hasPrefix(">") {
                var content = String(lines[i].trimmingCharacters(in: .whitespaces).dropFirst())
                if content.hasPrefix(" ") { content.removeFirst() }
                q.append(content)
                i += 1
            }
            blocks.append(.quote(q))
            continue
        }

        // GFM Pipe Table
        if line.contains("|") && i + 1 < lines.count && isTableSeparator(lines[i + 1]) {
            let headers = parseTableRow(line)
            i += 2
            var rows: [[String]] = []
            while i < lines.count {
                let rowTrimmed = lines[i].trimmingCharacters(in: .whitespaces)
                if rowTrimmed.isEmpty || !lines[i].contains("|") { break }
                rows.append(parseTableRow(lines[i]))
                i += 1
            }
            blocks.append(.table(headers: headers, rows: rows))
            continue
        }

        // Unordered list
        if isUnorderedListItem(line) {
            var items: [String] = []
            while i < lines.count && isUnorderedListItem(lines[i]) {
                let t = lines[i].trimmingCharacters(in: .whitespaces)
                items.append(String(t.dropFirst(2)))
                i += 1
            }
            blocks.append(.unorderedList(items))
            continue
        }

        // Ordered list
        if orderedListContent(line) != nil {
            var items: [String] = []
            while i < lines.count, let content = orderedListContent(lines[i]) {
                items.append(content)
                i += 1
            }
            blocks.append(.orderedList(items))
            continue
        }

        // Consecutive prose lines joined into a single paragraph
        var paraLines: [String] = []
        while i < lines.count {
            let cur = lines[i]
            let curTrimmed = cur.trimmingCharacters(in: .whitespaces)
            if curTrimmed.isEmpty
                || curTrimmed.hasPrefix("```")
                || isHorizontalRule(curTrimmed)
                || isHeadingLine(curTrimmed)
                || curTrimmed.hasPrefix(">")
                || isUnorderedListItem(cur)
                || orderedListContent(cur) != nil
                || (cur.contains("|") && i + 1 < lines.count && isTableSeparator(lines[i + 1]))
            {
                break
            }
            paraLines.append(curTrimmed)
            i += 1
        }
        if !paraLines.isEmpty {
            blocks.append(.paragraph(paraLines.joined(separator: " ")))
        }
    }

    return blocks
}
