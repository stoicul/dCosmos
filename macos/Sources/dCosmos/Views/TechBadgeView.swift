import dCosmosCore
import SwiftUI

struct TechBadgePill: View {
    let entry: TechGlossaryEntry
    var displayLabel: String? = nil
    var compact: Bool = true

    @State private var isHovered: Bool = false
    @State private var isPinned: Bool = false

    private var badgeColor: Color { Color(hex: entry.colorHex) }

    var body: some View {
        Button(action: { isPinned.toggle() }) {
            HStack(spacing: compact ? 4 : 5) {
                Circle()
                    .fill(badgeColor)
                    .frame(width: compact ? 5 : 6, height: compact ? 5 : 6)

                Text(displayLabel ?? entry.label)
                    .font(.system(size: compact ? 9.5 : 10.5, weight: .semibold))
                    .foregroundColor(badgeColor.opacity(0.95))
                    .lineLimit(1)

                if displayLabel == nil {
                    Image(systemName: "questionmark.circle")
                        .font(.system(size: compact ? 8 : 9))
                        .foregroundColor(badgeColor.opacity(0.65))
                }
            }
            .padding(.horizontal, compact ? 6 : 7)
            .padding(.vertical, compact ? 2 : 3)
            .background(
                Capsule()
                    .fill(badgeColor.opacity(isHovered || isPinned ? 0.2 : 0.12))
            )
            .overlay(
                Capsule()
                    .strokeBorder(badgeColor.opacity(isPinned ? 0.75 : (isHovered ? 0.5 : 0.28)), lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
        .onHover { hovering in
            isHovered = hovering
        }
        .help("\(entry.category) · \(entry.summary)")
        .popover(isPresented: $isPinned, arrowEdge: .top) {
            TechGlossaryPopoverCard(entry: entry, onClose: { isPinned = false })
        }
        .accessibilityLabel("\(entry.label): \(entry.summary)")
    }
}

private struct TechGlossaryPopoverCard: View {
    let entry: TechGlossaryEntry
    let onClose: () -> Void

    private var badgeColor: Color { Color(hex: entry.colorHex) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 6) {
                Circle()
                    .fill(badgeColor)
                    .frame(width: 7, height: 7)

                Text(entry.label)
                    .font(.system(size: 13, weight: .bold))
                    .lineLimit(1)

                Text(entry.category)
                    .font(.system(size: 9.5, weight: .semibold))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Capsule().fill(badgeColor.opacity(0.16)))
                    .foregroundColor(badgeColor)

                Spacer(minLength: 4)

                Button(action: onClose) {
                    Image(systemName: "xmark")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundColor(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Close explanation")
            }

            Text(entry.summary)
                .font(.system(size: 11.5))
                .foregroundColor(.primary.opacity(0.92))
                .fixedSize(horizontal: false, vertical: true)

            VStack(alignment: .leading, spacing: 3) {
                Text("WHY IT'S USED")
                    .font(.system(size: 9, weight: .bold))
                    .foregroundColor(badgeColor)
                Text(entry.whyUsed)
                    .font(.system(size: 11))
                    .foregroundColor(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.04)))

            if let goodToKnow = entry.goodToKnow, !goodToKnow.isEmpty {
                VStack(alignment: .leading, spacing: 3) {
                    Text("GOOD TO KNOW")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundColor(.orange)
                    Text(goodToKnow)
                        .font(.system(size: 11))
                        .foregroundColor(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 6).fill(Color.orange.opacity(0.08)))
            }
        }
        .padding(12)
        .frame(width: 290, alignment: .leading)
    }
}

struct TechBadgeRow: View {
    @EnvironmentObject var store: ObservatoryStore
    let entries: [TechGlossaryEntry]
    var compact: Bool = true
    var showBadges: Bool? = nil

    private var shouldShow: Bool {
        showBadges ?? store.settings.showTechBadges
    }

    var body: some View {
        if shouldShow && !entries.isEmpty {
            BadgeWrapLayout(spacing: 5, lineSpacing: 5) {
                ForEach(entries) { entry in
                    TechBadgePill(entry: entry, compact: compact)
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Detected technologies and concepts")
        }
    }
}

private struct BadgeWrapLayout: Layout {
    var spacing: CGFloat = 5
    var lineSpacing: CGFloat = 5

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        var currentX: CGFloat = 0
        var currentY: CGFloat = 0
        var rowHeight: CGFloat = 0
        var totalWidth: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if currentX > 0 && currentX + size.width > maxWidth {
                currentX = 0
                currentY += rowHeight + lineSpacing
                rowHeight = 0
            }
            currentX += size.width + (currentX > 0 ? spacing : 0)
            totalWidth = max(totalWidth, currentX)
            rowHeight = max(rowHeight, size.height)
        }

        return CGSize(width: proposal.width ?? totalWidth, height: currentY + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var currentX = bounds.minX
        var currentY = bounds.minY
        var rowHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if currentX > bounds.minX && currentX + size.width > bounds.maxX {
                currentX = bounds.minX
                currentY += rowHeight + lineSpacing
                rowHeight = 0
            }
            subview.place(at: CGPoint(x: currentX, y: currentY), proposal: ProposedViewSize(size))
            currentX += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}
