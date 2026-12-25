import AppKit
import dCosmosCore
import SwiftUI

struct ObservatoryView: View {
    @EnvironmentObject var store: ObservatoryStore
    @State private var zoom: Double = 1.0
    @State private var offset: CGSize = .zero

    var body: some View {
        ZStack {
            VisualEffectBackground()
            Color(hex: store.theme.bgHex).opacity(0.92)
            VStack(spacing: 0) {
                headerBar
                radarBar
                HStack(spacing: 0) {
                    if !store.zenZoom && store.sidebarOpen {
                        docsSidebar
                    }
                    blueprintCanvas
                    if !store.zenZoom && store.inspectorOpen {
                        inspectorPane
                    }
                }
                statusBar
            }
        }
        .sheet(isPresented: $store.settingsOpen) {
            settingsSheet
        }
        .sheet(isPresented: $store.newProjectOpen) {
            NewProjectSheet(store: store)
        }
        .onAppear {
            if store.activeRepoURL == nil {
                store.openRepo(URL(fileURLWithPath: FileManager.default.currentDirectoryPath))
            }
        }
    }

    private var headerBar: some View {
        HStack(spacing: 12) {
            BrandLogoView(size: 26)
            Text("dCosmos")
                .font(.headline)
            Spacer()
            Button("New Project…") {
                store.newProjectOpen = true
            }
            .keyboardShortcut("n", modifiers: .command)
            Button("Open Repo…") {
                let panel = NSOpenPanel()
                panel.canChooseDirectories = true
                panel.canChooseFiles = false
                if panel.runModal() == .OK, let url = panel.url {
                    store.openRepo(url)
                }
            }
            .keyboardShortcut("o", modifiers: .command)
            Button(action: { store.zenZoom.toggle() }) {
                Image(systemName: "arrow.up.left.and.arrow.down.right")
            }
            .keyboardShortcut("z", modifiers: [.command, .shift])
            Button(action: { store.settingsOpen = true }) {
                Image(systemName: "gearshape")
            }
            .keyboardShortcut(",", modifiers: .command)
        }
        .padding(.horizontal, 12)
        .frame(height: 44)
        .background(Color(hex: store.theme.panelHex).opacity(0.9))
    }

    private var radarBar: some View {
        HStack(spacing: 8) {
            Image(systemName: "waveform.path.ecg")
                .foregroundColor(Color(hex: store.theme.goldHex))
            Text("Agent Radar")
                .font(.caption.bold())
            if store.agents.isEmpty {
                Text("Idle — zero active file mutations")
                    .font(.caption)
                    .foregroundColor(.secondary)
            } else {
                ForEach(store.agents) { a in
                    Text("\(a.label) · \(a.declaredIntent ?? "")")
                        .font(.caption2)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Color(hex: store.theme.goldHex).opacity(0.16))
                        .clipShape(Capsule())
                }
            }
            Spacer()
        }
        .padding(.horizontal, 12)
        .frame(height: 30)
        .background(Color.black.opacity(0.22))
    }

    private var docsSidebar: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("DOCS & BLUEPRINTS")
                .font(.caption2.bold())
                .foregroundColor(.secondary)
                .padding(.horizontal, 10)
                .padding(.top, 8)
            List(store.docs) { doc in
                VStack(alignment: .leading, spacing: 2) {
                    Text(doc.title).font(.caption.bold())
                    Text("\(doc.framework) · \(doc.managedBlockCount) managed")
                        .font(.caption2)
                        .foregroundColor(.secondary)
                }
            }
            .listStyle(.sidebar)
        }
        .frame(width: 220)
    }

    private var blueprintCanvas: some View {
        Canvas { ctx, size in
            var transform = CGAffineTransform.identity
            transform = transform.translatedBy(x: offset.width, y: offset.height)
            transform = transform.scaledBy(x: zoom, y: zoom)
            ctx.concatenate(transform)

            for e in store.graph.edges where e.points.count >= 2 {
                var path = Path()
                path.move(to: CGPoint(x: e.points[0][0], y: e.points[0][1]))
                for p in e.points.dropFirst() {
                    path.addLine(to: CGPoint(x: p[0], y: p[1]))
                }
                ctx.stroke(path, with: .color(.secondary.opacity(0.6)), lineWidth: 1.6)
            }

            for n in store.graph.nodes {
                let rect = CGRect(x: n.x, y: n.y, width: n.width, height: n.height)
                let hasAgent = !n.activeAgentIds.isEmpty
                let strokeHex = hasAgent ? store.theme.goldHex : store.theme.accentHex
                let rounded = Path(roundedRect: rect, cornerRadius: 9)
                ctx.fill(rounded, with: .color(Color(hex: store.theme.panelHex)))
                ctx.stroke(rounded, with: .color(Color(hex: strokeHex)), lineWidth: hasAgent ? 2.4 : 1.5)
                ctx.draw(
                    Text(n.label).font(.system(size: 12.5, weight: .semibold)).foregroundColor(.primary),
                    at: CGPoint(x: n.x + 14, y: n.y + 20),
                    anchor: .topLeading
                )
                if let sub = n.subtitle {
                    ctx.draw(
                        Text(sub).font(.system(size: 10.5, design: .monospaced)).foregroundColor(.secondary),
                        at: CGPoint(x: n.x + 14, y: n.y + 40),
                        anchor: .topLeading
                    )
                }
            }
        }
        .gesture(
            DragGesture().onChanged { val in
                offset = CGSize(width: offset.width + val.translation.width * 0.08, height: offset.height + val.translation.height * 0.08)
            }
        )
        .gesture(
            MagnificationGesture().onChanged { mag in
                zoom = min(2.4, max(0.3, mag))
            }
        )
    }

    private var inspectorPane: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                Text("LIVE MERMAID (GITHUB / ASTRO)")
                    .font(.caption2.bold())
                    .foregroundColor(.secondary)
                Text(MermaidCodec.emitMermaid(graph: store.graph, syncId: "macos-live"))
                    .font(.system(size: 10.5, design: .monospaced))
                    .textSelection(.enabled)
            }
            .padding(10)
        }
        .frame(width: 280)
        .background(Color(hex: store.theme.panelHex).opacity(0.85))
    }

    private var statusBar: some View {
        HStack {
            Text("Idle 0.0% CPU · FSEvents Kernel Watcher")
            Spacer()
            Text("\(store.graph.nodes.count) nodes · \(store.docs.count) docs")
        }
        .font(.caption2)
        .foregroundColor(.secondary)
        .padding(.horizontal, 12)
        .frame(height: 24)
        .background(Color(hex: store.theme.panelHex))
    }

    private var settingsSheet: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Observatory Themes").font(.headline)
            Picker("Theme", selection: $store.themeId) {
                ForEach(CosmosTheme.presets) { t in
                    Text(t.label).tag(t.id)
                }
            }
            HStack {
                Spacer()
                Button("Done") { store.settingsOpen = false }
            }
        }
        .padding(20)
        .frame(width: 420)
    }
}

struct NewProjectSheet: View {
    @ObservedObject var store: ObservatoryStore
    @State private var name: String = "my-system-docs"
    @State private var template: String = "markdown-docs"
    @State private var initGit: Bool = true
    @State private var parentURL: URL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Developer")
    @State private var errorText: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Create New dCosmos Project").font(.headline)
            TextField("Project Name", text: $name)
            HStack {
                Text(parentURL.path).font(.caption).lineLimit(1).truncationMode(.middle)
                Spacer()
                Button("Choose Folder…") {
                    let panel = NSOpenPanel()
                    panel.canChooseDirectories = true
                    panel.canChooseFiles = false
                    panel.canCreateDirectories = true
                    if panel.runModal() == .OK, let url = panel.url {
                        parentURL = url
                    }
                }
            }
            Picker("Template", selection: $template) {
                Text("Markdown + ADRs").tag("markdown-docs")
                Text("Astro Starlight (.mdx)").tag("astro-starlight")
            }
            Toggle("Initialize Git repository (git init -b main)", isOn: $initGit)
            if let errorText = errorText {
                Text(errorText).font(.caption).foregroundColor(.red)
            }
            HStack {
                Spacer()
                Button("Cancel") { store.newProjectOpen = false }
                Button("Create & Open") {
                    do {
                        try store.createProject(parentURL: parentURL, name: name, template: template, initGit: initGit)
                        store.newProjectOpen = false
                    } catch {
                        errorText = error.localizedDescription
                    }
                }
                .keyboardShortcut(.defaultAction)
            }
        }
        .padding(20)
        .frame(width: 440)
    }
}

struct BrandLogoView: View {
    let size: CGFloat

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.24)
                .fill(Color(hex: "#121726"))
                .overlay(
                    RoundedRectangle(cornerRadius: size * 0.24)
                        .stroke(Color(hex: "#6366F1"), lineWidth: 1.5)
                )
            Ellipse()
                .stroke(Color(hex: "#FACC15"), lineWidth: 2)
                .frame(width: size * 0.78, height: size * 0.28)
                .rotationEffect(.degrees(32))
            Circle()
                .fill(Color(hex: "#3730A3"))
                .overlay(Circle().stroke(Color(hex: "#818CF8"), lineWidth: 1.6))
                .frame(width: size * 0.48, height: size * 0.48)
            Text("d")
                .font(.system(size: size * 0.36, weight: .bold))
                .foregroundColor(.white)
        }
        .frame(width: size, height: size)
    }
}

struct VisualEffectBackground: NSViewRepresentable {
    func makeNSView(context: Context) -> NSVisualEffectView {
        let view = NSVisualEffectView()
        view.blendingMode = .behindWindow
        view.material = .hudWindow
        view.state = .active
        return view
    }
    func updateNSView(_ nsView: NSVisualEffectView, context: Context) {}
}
