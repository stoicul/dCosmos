import AppKit
import dCosmosCore
import SwiftUI

struct ProjectsSidebarView: View {
    @EnvironmentObject var store: ObservatoryStore
    @State private var filterText: String = ""
    @State private var creatingWs: Bool = false
    @State private var newWsName: String = ""
    @State private var seedProjectPath: String?
    @State private var managingMembers: Bool = false
    @State private var expandedRepos: Set<String> = []

    var body: some View {
        let theme = store.theme
        let hiddenSet = Set(store.settings.hiddenRepos.map { normalizeProjectPathKey($0) })
        let visibleAll = store.workspaces.filter { !hiddenSet.contains(normalizeProjectPathKey($0.path)) }
        let activeGroup = store.activeWorkspaceGroup
        let displayed = managingMembers ? visibleAll : store.activeWorkspaceProjects
        let q = filterText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let filtered = q.isEmpty ? displayed : displayed.filter { ws in
            ws.name.lowercased().contains(q)
                || ws.path.lowercased().contains(q)
                || (ws.branch ?? "").lowercased().contains(q)
                || ws.subprojects.contains { $0.name.lowercased().contains(q) || $0.relPath.lowercased().contains(q) }
        }
        let memberSet = Set((activeGroup?.projectPaths ?? []).map { normalizeProjectPathKey($0) })

        VStack(spacing: 0) {
            // Top Header
            HStack {
                Text("WORKSPACES")
                    .font(.system(size: 10.5, weight: .bold))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                Spacer()
                Button(action: { store.rescanWorkspaces() }) {
                    if store.isRescanningWorkspaces {
                        ProgressView()
                            .controlSize(.mini)
                            .frame(width: 14, height: 14)
                    } else {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 11))
                            .frame(width: 14, height: 14)
                    }
                }
                .buttonStyle(.plain)
                .disabled(store.isRescanningWorkspaces)
                .help(store.isRescanningWorkspaces ? "Scanning workspace folders…" : "Rescan workspace folders")

                Button(action: { store.sidebarOpen = false }) {
                    Image(systemName: "sidebar.left")
                        .font(.system(size: 11))
                }
                .buttonStyle(.plain)
                .help("Collapse Workspaces (⌘B)")
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)

            // Workspace Selector & New Workspace
            VStack(spacing: 6) {
                HStack(spacing: 6) {
                    Picker("", selection: Binding(
                        get: { store.settings.activeWorkspaceId ?? "__all__" },
                        set: { val in
                            managingMembers = false
                            store.setActiveWorkspaceId(val == "__all__" ? nil : val)
                        }
                    )) {
                        Text("All Projects (\(visibleAll.count))").tag("__all__")
                        ForEach(store.settings.workspaceGroups) { g in
                            Text("\(g.name) (\(g.projectPaths.count))").tag(g.id)
                        }
                    }
                    .labelsHidden()
                    .frame(maxWidth: .infinity)
                    .help(activeGroup.map { "Active workspace group: \($0.name)" } ?? "Showing all discovered and added projects")

                    Button(action: {
                        seedProjectPath = nil
                        creatingWs.toggle()
                    }) {
                        Label("New", systemImage: "plus")
                            .font(.caption2.bold())
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .help("Create a new named workspace group")

                    if let group = activeGroup {
                        Button(action: {
                            managingMembers = false
                            store.deleteWorkspaceGroup(group.id)
                        }) {
                            Image(systemName: "trash")
                                .font(.caption2)
                        }
                        .buttonStyle(.plain)
                        .foregroundColor(.secondary)
                        .help("Delete workspace \"\(group.name)\" (repos are untouched)")
                    }
                }

                if creatingWs {
                    VStack(alignment: .leading, spacing: 4) {
                        if let seed = seedProjectPath {
                            let seedName = URL(fileURLWithPath: seed).lastPathComponent
                            Text("Seeded with: \(seedName)")
                                .font(.system(size: 9.5, weight: .semibold))
                                .foregroundColor(Color(hex: store.appearance.accentHex))
                        }
                        HStack(spacing: 6) {
                            TextField("New workspace name…", text: $newWsName)
                                .textFieldStyle(.roundedBorder)
                                .font(.caption)
                                .onSubmit { createWsAction() }
                            Button("Create") { createWsAction() }
                                .buttonStyle(.borderedProminent)
                                .controlSize(.small)
                                .disabled(newWsName.trimmingCharacters(in: .whitespaces).isEmpty)
                        }
                    }
                }

                // System Architecture Button
                Button(action: { store.resetSystemToTop() }) {
                    HStack(spacing: 6) {
                        Image(systemName: "point.3.connected.trianglepath.dotted")
                            .font(.system(size: 12))
                        Text("System Architecture")
                            .font(.caption.bold())
                        Spacer()
                        Text("\(activeGroup?.projectPaths.count ?? visibleAll.count)")
                            .font(.caption2.monospacedDigit())
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color(hex: store.appearance.accentHex).opacity(0.2))
                            .clipShape(Capsule())
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 6)
                    .background(store.workspaceSurface == .system ? Color(hex: store.appearance.accentHex).opacity(0.22) : Color(hex: theme.elevatedHex))
                    .foregroundColor(Color(hex: theme.textPrimaryHex))
                    .cornerRadius(7)
                    .overlay(
                        RoundedRectangle(cornerRadius: 7)
                            .stroke(store.workspaceSurface == .system ? Color(hex: store.appearance.accentHex) : Color.clear, lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)
                .help(activeGroup.map { "Open System Architecture for \($0.name)" } ?? "Open System Architecture across all projects")
            }
            .padding(.horizontal, 10)
            .padding(.bottom, 8)

            // Projects Subheader
            HStack {
                Text(managingMembers && activeGroup != nil ? "PICK PROJECTS" : (activeGroup != nil ? "PROJECTS · \(activeGroup!.name.uppercased())" : "PROJECTS"))
                    .font(.system(size: 10, weight: .bold))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                    .lineLimit(1)
                Spacer()
                if let group = activeGroup {
                    Button(managingMembers ? "Done" : "Pick") {
                        managingMembers.toggle()
                    }
                    .font(.caption2)
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                    .help(managingMembers ? "Finish choosing projects for \"\(group.name)\"" : "Pick existing projects for \"\(group.name)\"")
                }
                Button(action: {
                    let title = activeGroup.map { "Add Project to \"\($0.name)\"" } ?? "Open Project Folder"
                    if let url = store.pickFolder(title: title) {
                        store.addExistingProject(url.path)
                    }
                }) {
                    Image(systemName: "folder.badge.plus")
                        .font(.system(size: 11))
                }
                .buttonStyle(.plain)
                .help(activeGroup.map { "Add folder into \"\($0.name)\"" } ?? "Open project folder")

                Button(action: {
                    store.addProjectInitialTab = .open
                    store.addProjectOpen = true
                }) {
                    Image(systemName: "plus.square")
                        .font(.system(size: 11))
                }
                .buttonStyle(.plain)
                .help("Add or create a project (⌘N)")
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 4)

            // Search Filter
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.caption2)
                    .foregroundColor(Color(hex: theme.textMutedHex))
                TextField("Filter projects…", text: $filterText)
                    .textFieldStyle(.plain)
                    .font(.caption)
                if !filterText.isEmpty {
                    Button(action: { filterText = "" }) {
                        Image(systemName: "xmark.circle.fill")
                            .font(.caption2)
                            .foregroundColor(Color(hex: theme.textMutedHex))
                    }
                    .buttonStyle(.plain)
                    .help("Clear project filter")
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 5)
            .background(Color(hex: theme.elevatedHex).opacity(0.65))
            .cornerRadius(6)
            .padding(.horizontal, 10)
            .padding(.bottom, 6)

            // Projects List
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 4) {
                    if filtered.isEmpty {
                        emptyStateView(activeGroup: activeGroup, hasFilter: !q.isEmpty, theme: theme)
                    } else {
                        ForEach(filtered) { ws in
                            let isRepoActive = store.activeRepo.map { normalizeProjectPathKey($0) == normalizeProjectPathKey(ws.path) } ?? false
                            let isHighlighted = store.workspaceSurface == .project && isRepoActive
                            let isMember = memberSet.contains(normalizeProjectPathKey(ws.path))
                            let isExpanded = expandedRepos.contains(ws.path)

                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 5) {
                                    if managingMembers, let group = activeGroup {
                                        Button(action: { store.toggleProjectInWorkspace(workspaceId: group.id, repoPath: ws.path) }) {
                                            Image(systemName: isMember ? "checkmark.square.fill" : "square")
                                                .foregroundColor(isMember ? Color(hex: store.appearance.accentHex) : .secondary)
                                        }
                                        .buttonStyle(.plain)
                                    } else if !ws.subprojects.isEmpty {
                                        Button(action: {
                                            if isExpanded { expandedRepos.remove(ws.path) } else { expandedRepos.insert(ws.path) }
                                        }) {
                                            Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                                                .font(.system(size: 9))
                                                .foregroundColor(Color(hex: theme.textMutedHex))
                                        }
                                        .buttonStyle(.plain)
                                        .help(isExpanded ? "Collapse subprojects" : "Expand subprojects")
                                    }

                                    Button(action: {
                                        if managingMembers, let group = activeGroup {
                                            store.toggleProjectInWorkspace(workspaceId: group.id, repoPath: ws.path)
                                        } else {
                                            store.openRepo(ws.path)
                                        }
                                    }) {
                                        VStack(alignment: .leading, spacing: 2) {
                                            HStack(spacing: 4) {
                                                Text(ws.name)
                                                    .font(.system(size: 12, weight: isHighlighted ? .semibold : .medium))
                                                    .foregroundColor(Color(hex: theme.textPrimaryHex))
                                                    .lineLimit(1)
                                                Spacer()
                                                if ws.activeAgentCount > 0 {
                                                    Text("\(ws.activeAgentCount) active")
                                                        .font(.system(size: 9, weight: .bold))
                                                        .padding(.horizontal, 4)
                                                        .padding(.vertical, 1)
                                                        .background(Color(hex: theme.goldHex).opacity(0.22))
                                                        .foregroundColor(Color(hex: theme.goldHex))
                                                        .clipShape(Capsule())
                                                } else if ws.dirtyCount > 0 {
                                                    Text("\(ws.dirtyCount)M")
                                                        .font(.system(size: 9.5, design: .monospaced))
                                                        .padding(.horizontal, 4)
                                                        .padding(.vertical, 1)
                                                        .background(Color(hex: theme.goldHex).opacity(0.2))
                                                        .foregroundColor(Color(hex: theme.goldHex))
                                                        .cornerRadius(4)
                                                }
                                            }
                                            HStack(spacing: 5) {
                                                if let br = ws.branch {
                                                    Label(br, systemImage: "arrow.triangle.branch")
                                                        .font(.system(size: 9.5, design: .monospaced))
                                                        .foregroundColor(Color(hex: theme.textMutedHex))
                                                        .lineLimit(1)
                                                }
                                                if let fw = ws.docFramework {
                                                    Text("· \(fw.displayName)")
                                                        .font(.system(size: 9))
                                                        .foregroundColor(Color(hex: theme.textMutedHex))
                                                        .lineLimit(1)
                                                }
                                            }
                                        }
                                    }
                                    .buttonStyle(.plain)

                                    if !managingMembers && !ws.subprojects.isEmpty {
                                        Button(action: {
                                            if isExpanded { expandedRepos.remove(ws.path) } else { expandedRepos.insert(ws.path) }
                                        }) {
                                            Text("\(ws.subprojects.count) sub")
                                                .font(.system(size: 9, weight: .semibold, design: .monospaced))
                                                .padding(.horizontal, 5)
                                                .padding(.vertical, 2)
                                                .background(Color(hex: theme.elevatedHex))
                                                .foregroundColor(Color(hex: theme.textSecondaryHex))
                                                .clipShape(Capsule())
                                        }
                                        .buttonStyle(.plain)
                                        .help(isExpanded ? "Hide \(ws.subprojects.count) subprojects" : "Show \(ws.subprojects.count) subprojects")
                                    }

                                    if !managingMembers {
                                        Menu {
                                            projectMenuItems(ws: ws, activeGroup: activeGroup)
                                        } label: {
                                            Image(systemName: "ellipsis")
                                                .font(.system(size: 11))
                                                .foregroundColor(Color(hex: theme.textMutedHex))
                                                .frame(width: 20, height: 22)
                                                .contentShape(Rectangle())
                                        }
                                        .menuStyle(.borderlessButton)
                                        .menuIndicator(.hidden)
                                        .fixedSize()
                                        .help("Project actions for \(ws.name)")
                                    }
                                }
                                .padding(.horizontal, 8)
                                .padding(.vertical, 6)
                                .background(isHighlighted ? Color(hex: store.appearance.accentHex).opacity(0.18) : Color.clear)
                                .cornerRadius(6)
                                .contextMenu {
                                    projectMenuItems(ws: ws, activeGroup: activeGroup)
                                }

                                if isExpanded && !ws.subprojects.isEmpty {
                                    ForEach(ws.subprojects) { sub in
                                        let isSubActive = store.workspaceSurface == .project &&
                                            (store.activeRepo.map { normalizeProjectPathKey($0) == normalizeProjectPathKey(sub.path) } ?? false)
                                        Button(action: { store.openRepo(sub.path) }) {
                                            HStack(spacing: 5) {
                                                Image(systemName: "shippingbox")
                                                    .font(.system(size: 9.5))
                                                    .foregroundColor(isSubActive ? Color(hex: store.appearance.accentHex) : Color(hex: theme.textMutedHex))
                                                Text(sub.relPath)
                                                    .font(.system(size: 10.5, weight: isSubActive ? .semibold : .regular))
                                                    .foregroundColor(Color(hex: isSubActive ? theme.textPrimaryHex : theme.textSecondaryHex))
                                                    .lineLimit(1)
                                                    .truncationMode(.middle)
                                                Spacer()
                                                Text(sub.kind)
                                                    .font(.system(size: 9, design: .monospaced))
                                                    .foregroundColor(Color(hex: theme.textMutedHex))
                                            }
                                            .padding(.leading, 22)
                                            .padding(.trailing, 8)
                                            .padding(.vertical, 3)
                                            .background(isSubActive ? Color(hex: store.appearance.accentHex).opacity(0.16) : Color.clear)
                                            .cornerRadius(5)
                                        }
                                        .buttonStyle(.plain)
                                        .help(sub.path)
                                    }

                                    Button(action: {
                                        store.openMonorepoAsWorkspace(parentName: ws.name, subprojectPaths: ws.subprojects.map { $0.path })
                                    }) {
                                        HStack(spacing: 5) {
                                            Image(systemName: "square.stack.3d.up")
                                                .font(.system(size: 9.5))
                                            Text("Open as '\(ws.name)' Workspace")
                                                .font(.system(size: 10.5, weight: .semibold))
                                                .lineLimit(1)
                                            Spacer()
                                        }
                                        .padding(.leading, 22)
                                        .padding(.trailing, 8)
                                        .padding(.vertical, 4)
                                        .foregroundColor(Color(hex: store.appearance.accentHex))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }

                    if !store.settings.hiddenRepos.isEmpty {
                        Button("Restore \(store.settings.hiddenRepos.count) removed project(s)") {
                            store.restoreHiddenProjects()
                        }
                        .font(.caption2)
                        .buttonStyle(.link)
                        .padding(.horizontal, 10)
                        .padding(.top, 6)
                    }
                }
                .padding(.horizontal, 6)
                .padding(.bottom, 12)
            }
        }
        .frame(width: 260)
        .background(Color(hex: theme.panelHex).opacity(store.appearance.chromeAlpha))
        .overlay(alignment: .trailing) {
            Rectangle().fill(store.appearance.borderSubtleColor).frame(width: 1)
        }
    }

    @ViewBuilder
    private func projectMenuItems(ws: WorkspaceEntry, activeGroup: WorkspaceGroup?) -> some View {
        Button("Open Blueprint (C4)") { store.openRepo(ws.path, lens: .c4Container) }
        Button("Inspect in System View") {
            store.openRepo(ws.path, preserveSurface: true)
            store.workspaceSurface = .system
            store.systemDrillStack = [
                .system(label: "System"),
                .internals(label: ws.name, repoPath: ws.path, elementName: ws.name, scopePath: nil)
            ]
        }
        if !ws.subprojects.isEmpty {
            Button("Open Monorepo as Workspace") {
                store.openMonorepoAsWorkspace(parentName: ws.name, subprojectPaths: ws.subprojects.map { $0.path })
            }
        }
        Divider()
        let otherGroups = store.settings.workspaceGroups.filter { $0.id != activeGroup?.id }
        if !otherGroups.isEmpty {
            Menu(activeGroup != nil ? "Move to:" : "Add to:") {
                ForEach(otherGroups) { g in
                    Button(g.name) {
                        store.moveProjectToWorkspace(fromWorkspaceId: activeGroup?.id, toWorkspaceId: g.id, repoPath: ws.path)
                    }
                }
            }
        }
        Button("+ New workspace with '\(ws.name)'") {
            seedProjectPath = ws.path
            newWsName = "\(ws.name) Workspace"
            creatingWs = true
        }
        Button("Project Theme…") {
            store.settingsFocusProject = ws.path
            store.settingsInitialTab = .projects
            store.settingsOpen = true
        }
        Button("Reveal in Finder") {
            NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: ws.path)])
        }
        Divider()
        if let group = activeGroup {
            Button("Remove from '\(group.name)'", role: .destructive) {
                store.removeProjectFromWorkspace(workspaceId: group.id, repoPath: ws.path)
            }
        } else {
            Button("Remove from dCosmos", role: .destructive) {
                store.removePinnedProject(ws.path)
            }
        }
    }

    private func emptyStateView(activeGroup: WorkspaceGroup?, hasFilter: Bool, theme: CosmosTheme) -> some View {
        VStack(spacing: 8) {
            Image(systemName: hasFilter ? "magnifyingglass" : "folder.badge.questionmark")
                .font(.system(size: 18))
                .foregroundColor(Color(hex: theme.textMutedHex))
            Text(
                hasFilter
                    ? "No matching projects."
                    : (activeGroup != nil ? "No projects in \"\(activeGroup!.name)\" yet." : "No projects added yet.")
            )
            .font(.caption)
            .foregroundColor(Color(hex: theme.textSecondaryHex))
            .multilineTextAlignment(.center)

            if hasFilter {
                Button("Clear Filter") { filterText = "" }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
            } else {
                HStack(spacing: 6) {
                    if activeGroup != nil {
                        Button("Pick Existing") { managingMembers = true }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.mini)
                    }
                    Button("Add Folder") {
                        let title = activeGroup.map { "Add Project to \"\($0.name)\"" } ?? "Open Project Folder"
                        if let url = store.pickFolder(title: title) {
                            store.addExistingProject(url.path)
                        }
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                }
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 22)
        .padding(.horizontal, 10)
    }

    private func createWsAction() {
        let clean = newWsName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        let seed = seedProjectPath.map { [$0] } ?? []
        store.createWorkspaceGroup(name: clean, projectPaths: seed)
        newWsName = ""
        seedProjectPath = nil
        creatingWs = false
    }
}
