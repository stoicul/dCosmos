import dCosmosCore
import SwiftUI

/// One arrow into or out of the selected card.
struct InfraConnection: Identifiable {
    let id: String
    let otherId: String
    let otherLabel: String
    let label: String
    let isOutgoing: Bool
}

/// What a system card is connected to, what it holds, and where it was found.
struct InfraDetailsView: View {
    let component: InfraComponent?
    let connections: [InfraConnection]
    let theme: CosmosTheme
    let accent: String
    let onSelect: (String) -> Void
    let onCopy: (String) -> Void

    var body: some View {
        if component != nil || !connections.isEmpty {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    if let component { facts(component) }
                    if !connections.isEmpty { connectionList }
                    if let component, !component.evidence.isEmpty { evidence(component) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(maxHeight: 240)
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder
    private func facts(_ c: InfraComponent) -> some View {
        let lines = (c.declared ? [] : ["Found in code only"]) + c.facts
        if !lines.isEmpty {
            Text(lines.joined(separator: " · "))
                .font(.system(size: 10, design: .monospaced))
                .foregroundColor(Color(hex: theme.textSecondaryHex))
                .fixedSize(horizontal: false, vertical: true)
        }
        if !c.items.isEmpty {
            DisclosureGroup("\(c.kind == "ci" ? "Workflows" : "Tables") (\(c.items.count))") {
                Text(c.items.joined(separator: ", "))
                    .font(.system(size: 10, design: .monospaced))
                    .foregroundColor(Color(hex: theme.textSecondaryHex))
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .font(.system(size: 10.5, weight: .semibold))
        }
    }

    private var connectionList: some View {
        VStack(alignment: .leading, spacing: 3) {
            heading("Connections (\(connections.count))")
            ForEach(connections) { c in
                Button(action: { onSelect(c.otherId) }) {
                    HStack(spacing: 5) {
                        Image(systemName: c.isOutgoing ? "arrow.right" : "arrow.left")
                            .font(.system(size: 8.5, weight: .bold))
                            .foregroundColor(Color(hex: accent))
                            .accessibilityLabel(c.isOutgoing ? "to" : "from")
                        Text(c.otherLabel)
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundColor(Color(hex: theme.textPrimaryHex))
                            .lineLimit(1)
                        Text(c.label)
                            .font(.system(size: 10))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                            .lineLimit(1)
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func evidence(_ c: InfraComponent) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            heading("Found in (\(c.evidence.count))")
            ForEach(Array(c.evidence.enumerated()), id: \.offset) { _, e in
                let place = "\(e.repoPath)/\(e.file):\(e.line)"
                Button(action: { onCopy(place) }) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("\(URL(fileURLWithPath: e.repoPath).lastPathComponent)/\(e.file):\(e.line)")
                            .font(.system(size: 10, design: .monospaced))
                            .foregroundColor(Color(hex: theme.textPrimaryHex))
                            .lineLimit(1)
                            .truncationMode(.middle)
                        Text(e.note)
                            .font(.system(size: 9.5))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help("Copy \(place)")
            }
        }
    }

    private func heading(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 10.5, weight: .semibold))
            .foregroundColor(Color(hex: theme.textSecondaryHex))
    }
}
