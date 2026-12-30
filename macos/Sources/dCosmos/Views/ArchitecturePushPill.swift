import dCosmosCore
import SwiftUI

/// Top bar notice about pushes that the system architecture does not describe yet.
struct ArchitecturePushPill: View {
    @ObservedObject var store: ObservatoryStore
    let theme: CosmosTheme
    let accentHex: String

    var body: some View {
        let push = store.architecturePush
        let behind = push.projects.filter { $0.notPulled > 0 }
        if store.architectureUpdating {
            pill(icon: "arrow.triangle.2.circlepath", text: "Updating architecture…", hex: accentHex)
        } else if !push.key.isEmpty {
            Button(action: { store.updateArchitecture() }) {
                pill(icon: "sparkles", text: "New push in \(push.projectNames) · Update architecture", hex: theme.goldHex)
            }
            .buttonStyle(.plain)
            .help(pushedHelp(push.projects.filter { $0.newCommits > 0 }))
        } else if !behind.isEmpty {
            pill(icon: "arrow.down.to.line", text: "Pull to update architecture", hex: theme.textSecondaryHex)
                .help("On origin but not in your checkout:\n\(behind.map { "\($0.name) (\($0.branch)): \($0.notPulled) commits" }.joined(separator: "\n"))\nPull them, and the system architecture can be updated.")
        }
    }

    private func pushedHelp(_ projects: [ProjectPushStatus]) -> String {
        let lines = projects.map { "\($0.name) (\($0.branch)): \($0.newCommits) commits, \($0.changedFiles) files" }
        return "Pushed commits not in the system architecture yet:\n\(lines.joined(separator: "\n"))\nClick to update it with AI."
    }

    private func pill(icon: String, text: String, hex: String) -> some View {
        HStack(spacing: 5) {
            Image(systemName: icon)
                .font(.system(size: 10.5))
            Text(text)
                .font(.system(size: 10.5, weight: .semibold))
                .lineLimit(1)
        }
        .foregroundColor(Color(hex: hex))
        .padding(.horizontal, 9)
        .padding(.vertical, 5)
        .background(RoundedRectangle(cornerRadius: 7).fill(Color(hex: hex).opacity(0.16)))
        .overlay(RoundedRectangle(cornerRadius: 7).stroke(Color(hex: hex).opacity(0.55), lineWidth: 1))
    }
}
