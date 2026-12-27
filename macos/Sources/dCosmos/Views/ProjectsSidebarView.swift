import AppKit
import dCosmosCore
import SwiftUI

struct ProjectsSidebarView: View {
    @EnvironmentObject var store: ObservatoryStore
    @State private var filterText: String = ""
    @State private var creatingWs: Bool = false
    @State private var newWsName: String = ""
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
                    Image(systemName: "arrow.clockwise")
                        .font(.system(size: 11))
                }
                .buttonStyle(.plain)
                .help("Rescan workspace folders")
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
                            store.updateSettings { $0.activeWorkspaceId = (val == "__all__" ? nil : val) }
                            store.refreshCommitDrift()
                        }
                    )) {
                        Text("All Projects (\(visibleAll.count))").tag("__all__")
                        ForEach(store.settings.workspaceGroups) { g in
                            Text("\(g.name) (\(g.projectPaths.count))").tag(g.id)
                        }
                    }
                    .labelsHidden()
                    .frame(maxWidth: .infinity)

                    Button(action: { creatingWs.toggle() }) {
                        Label("New", systemImage: "plus")
                            .font(.caption2.bold())
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)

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
                    }
                }

                if creatingWs {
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
            }
            .padding(.horizontal, 10)
            .padding(.bottom, 8)

            // Projects Subheader
            HStack {
                Text(managingMembers && activeGroup != nil ? "PICK PROJECTS" : (activeGroup != nil ? "PROJECTS · \(activeGroup!.name.uppercased())" : "PROJECTS"))
                    .font(.system(size: 10, weight: .bold))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                Spacer()
                if activeGroup != nil {
                    Button(managingMembers ? "Done" : "Pick") {
                        managingMembers.toggle()
                    }
                    .font(.caption2)
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                }
                Button(action: {
                    if let url = store.pickFolder(title: "Open Project Folder") {
                        store.addExistingProject(url.path)
                    }
                }) {
                    Image(systemName: "folder.badge.plus")
                        .font(.system(size: 11))
                }
                .buttonStyle(.plain)
                Button(action: {
                    store.addProjectInitialTab = .open
                    store.addProjectOpen = true
                }) {
                    Image(systemName: "plus.square")
                        .font(.system(size: 11))
                }
                .buttonStyle(.plain)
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
                    ForEach(filtered) { ws in
                        let isActive = store.activeRepo.map { normalizeProjectPathKey($0) == normalizeProjectPathKey(ws.path) } ?? false
                        let isMember = memberSet.contains(normalizeProjectPathKey(ws.path))
                        let isExpanded = expandedRepos.contains(ws.path)

                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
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
                                                .font(.system(size: 12, weight: isActive ? .semibold : .medium))
                                                .foregroundColor(Color(hex: theme.textPrimaryHex))
                                                .lineLimit(1)
                                            Spacer()
                                            if ws.dirtyCount > 0 {
                                                Text("\(ws.dirtyCount)M")
                                                    .font(.system(size: 9.5, design: .monospaced))
                                                    .padding(.horizontal, 4)
                                                    .padding(.vertical, 1)
                                                    .background(Color(hex: theme.goldHex).opacity(0.2))
                                                    .foregroundColor(Color(hex: theme.goldHex))
                                                    .cornerRadius(4)
                                            }
                                            if let fw = ws.docFramework {
                                                Text(fw.displayName)
                                                    .font(.system(size: 9))
                                                    .foregroundColor(Color(hex: theme.textMutedHex))
                                            }
                                        }
                                        HStack(spacing: 6) {
                                            if let br = ws.branch {
                                                Label(br, systemImage: "arrow.triangle.branch")
                                                    .font(.system(size: 9.5, design: .monospaced))
                                                    .foregroundColor(Color(hex: theme.textMutedHex))
                                                    .lineLimit(1)
                                            }
                                            if !ws.subprojects.isEmpty {
                                                Text("· \(ws.subprojects.count) pkgs")
                                                    .font(.system(size: 9.5))
                                                    .foregroundColor(Color(hex: theme.textMutedHex))
                                            }
                                        }
                                    }
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 6)
                            .background(isActive ? Color(hex: store.appearance.accentHex).opacity(0.18) : Color.clear)
                            .cornerRadius(6)
                            .contextMenu {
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
                                if !store.settings.workspaceGroups.isEmpty {
                                    Menu("Move / Add to Workspace") {
                                        ForEach(store.settings.workspaceGroups) { g in
                                            Button(g.name) {
                                                store.moveProjectToWorkspace(fromWorkspaceId: activeGroup?.id, toWorkspaceId: g.id, repoPath: ws.path)
                                            }
                                        }
                                    }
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
                                Button("Remove from dCosmos", role: .destructive) {
                                    store.removePinnedProject(ws.path)
                                }
                            }

                            if isExpanded && !ws.subprojects.isEmpty {
                                ForEach(ws.subprojects) { sub in
                                    Button(action: { store.openRepo(sub.path) }) {
                                        HStack(spacing: 5) {
                                            Image(systemName: "shippingbox")
                                                .font(.system(size: 9.5))
                                            Text(sub.name)
                                                .font(.system(size: 11))
                                                .lineLimit(1)
                                            Spacer()
                                            Text(sub.kind)
                                                .font(.system(size: 9, design: .monospaced))
                                                .foregroundColor(Color(hex: theme.textMutedHex))
                                        }
                                        .padding(.leading, 22)
                                        .padding(.trailing, 8)
                                        .padding(.vertical, 3)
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
        .frame(width: 245)
        .background(Color(hex: theme.panelHex).opacity(store.appearance.surfaceOpacity))
    }

    private func createWsAction() {
        let clean = newWsName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        store.createWorkspaceGroup(name: clean)
        newWsName = ""
        creatingWs = false
    }
}
