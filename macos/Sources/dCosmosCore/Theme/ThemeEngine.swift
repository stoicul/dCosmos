import Foundation
import SwiftUI

public struct AccentSwatch: Identifiable, Equatable {
    public let id: String
    public let label: String
    public let hex: String
    public let deepHex: String

    public static let presets: [AccentSwatch] = [
        AccentSwatch(id: "indigo", label: "Observatory Indigo", hex: "#818CF8", deepHex: "#4F46E5"),
        AccentSwatch(id: "coral", label: "Cosmos Coral", hex: "#FB923C", deepHex: "#EA580C"),
        AccentSwatch(id: "emerald", label: "Emerald Pulse", hex: "#34D399", deepHex: "#059669"),
        AccentSwatch(id: "sky", label: "Blueprint Sky", hex: "#38BDF8", deepHex: "#0284C7"),
        AccentSwatch(id: "amber", label: "Observatory Gold", hex: "#FACC15", deepHex: "#CA8A04"),
        AccentSwatch(id: "violet", label: "Violet Nebula", hex: "#C084FC", deepHex: "#9333EA"),
        AccentSwatch(id: "rose", label: "Rose Quartz", hex: "#FB7185", deepHex: "#E11D48"),
        AccentSwatch(id: "teal", label: "Glacier Teal", hex: "#2DD4BF", deepHex: "#0D9488"),
    ]
}

public struct CosmosTheme: Identifiable, Equatable {
    public let id: String
    public let label: String
    public let group: String
    public let bgHex: String
    public let panelHex: String
    public let elevatedHex: String
    public let textPrimaryHex: String
    public let textSecondaryHex: String
    public let textMutedHex: String
    public let accentHex: String
    public let accentDeepHex: String
    public let goldHex: String
    public let isLight: Bool

    public static let presets: [CosmosTheme] = [
        CosmosTheme(
            id: "dcosmos-observatory",
            label: "dCosmos Observatory",
            group: "Cosmos",
            bgHex: "#090D16",
            panelHex: "#101625",
            elevatedHex: "#172036",
            textPrimaryHex: "#F8FAFC",
            textSecondaryHex: "#CBD5E1",
            textMutedHex: "#7F93B0",
            accentHex: "#818CF8",
            accentDeepHex: "#4F46E5",
            goldHex: "#FACC15",
            isLight: false
        ),
        CosmosTheme(
            id: "blueprint-midnight",
            label: "Blueprint Midnight",
            group: "Cosmos",
            bgHex: "#071022",
            panelHex: "#0B1833",
            elevatedHex: "#122448",
            textPrimaryHex: "#E0F2FE",
            textSecondaryHex: "#BAE6FD",
            textMutedHex: "#7AA2C4",
            accentHex: "#38BDF8",
            accentDeepHex: "#0284C7",
            goldHex: "#FACC15",
            isLight: false
        ),
        CosmosTheme(
            id: "starlight-daylight",
            label: "Starlight Daylight",
            group: "Cosmos",
            bgHex: "#F8FAFC",
            panelHex: "#FFFFFF",
            elevatedHex: "#F1F5F9",
            textPrimaryHex: "#0F172A",
            textSecondaryHex: "#334155",
            textMutedHex: "#64748B",
            accentHex: "#4F46E5",
            accentDeepHex: "#3730A3",
            goldHex: "#CA8A04",
            isLight: true
        ),
        CosmosTheme(
            id: "gcosmos-solar",
            label: "Solar Coral",
            group: "Cosmos",
            bgHex: "#0B0E17",
            panelHex: "#121726",
            elevatedHex: "#1B2236",
            textPrimaryHex: "#F8FAFC",
            textSecondaryHex: "#CBD5E1",
            textMutedHex: "#8494AD",
            accentHex: "#FB923C",
            accentDeepHex: "#EA580C",
            goldHex: "#FBBF24",
            isLight: false
        ),
        CosmosTheme(
            id: "lcosmos-emerald",
            label: "Emerald Pulse",
            group: "Cosmos",
            bgHex: "#091516",
            panelHex: "#0D1F20",
            elevatedHex: "#142C2E",
            textPrimaryHex: "#ECFDF5",
            textSecondaryHex: "#A7F3D0",
            textMutedHex: "#6FA695",
            accentHex: "#34D399",
            accentDeepHex: "#059669",
            goldHex: "#2DD4BF",
            isLight: false
        ),
        CosmosTheme(
            id: "winter-frost",
            label: "Winter Frost",
            group: "Cosmos",
            bgHex: "#0D1B2A",
            panelHex: "#122538",
            elevatedHex: "#1B324A",
            textPrimaryHex: "#E0F2FE",
            textSecondaryHex: "#BAE6FD",
            textMutedHex: "#7CA2BE",
            accentHex: "#7DD3FC",
            accentDeepHex: "#0284C7",
            goldHex: "#FDE68A",
            isLight: false
        ),
        CosmosTheme(
            id: "tokyo-night",
            label: "Tokyo Night",
            group: "Developer",
            bgHex: "#1A1B26",
            panelHex: "#1F2335",
            elevatedHex: "#292E42",
            textPrimaryHex: "#C0CAF5",
            textSecondaryHex: "#A9B1D6",
            textMutedHex: "#6B7394",
            accentHex: "#7AA2F7",
            accentDeepHex: "#3D59A1",
            goldHex: "#BB9AF7",
            isLight: false
        ),
        CosmosTheme(
            id: "catppuccin-mocha",
            label: "Catppuccin Mocha",
            group: "Developer",
            bgHex: "#1E1E2E",
            panelHex: "#181825",
            elevatedHex: "#313244",
            textPrimaryHex: "#CDD6F4",
            textSecondaryHex: "#BAC2DE",
            textMutedHex: "#7F849C",
            accentHex: "#CBA6F7",
            accentDeepHex: "#8839EF",
            goldHex: "#F9E2AF",
            isLight: false
        ),
        CosmosTheme(
            id: "nord",
            label: "Nord",
            group: "Developer",
            bgHex: "#2E3440",
            panelHex: "#3B4252",
            elevatedHex: "#434C5E",
            textPrimaryHex: "#ECEFF4",
            textSecondaryHex: "#D8DEE9",
            textMutedHex: "#8D9AB2",
            accentHex: "#88C0D0",
            accentDeepHex: "#5E81AC",
            goldHex: "#EBCB8B",
            isLight: false
        ),
        CosmosTheme(
            id: "dracula",
            label: "Dracula",
            group: "Developer",
            bgHex: "#282A36",
            panelHex: "#21222C",
            elevatedHex: "#383A4A",
            textPrimaryHex: "#F8F8F2",
            textSecondaryHex: "#E2E2DC",
            textMutedHex: "#8E93AB",
            accentHex: "#BD93F9",
            accentDeepHex: "#9580FF",
            goldHex: "#F1FA8C",
            isLight: false
        ),
        CosmosTheme(
            id: "gruvbox-dark",
            label: "Gruvbox Dark",
            group: "Developer",
            bgHex: "#1D2021",
            panelHex: "#282828",
            elevatedHex: "#32302F",
            textPrimaryHex: "#EBDBB2",
            textSecondaryHex: "#D5C4A1",
            textMutedHex: "#928374",
            accentHex: "#FABD2F",
            accentDeepHex: "#D79921",
            goldHex: "#83A598",
            isLight: false
        ),
        CosmosTheme(
            id: "one-dark",
            label: "One Dark Pro",
            group: "Developer",
            bgHex: "#21252B",
            panelHex: "#282C34",
            elevatedHex: "#323842",
            textPrimaryHex: "#E6EDF3",
            textSecondaryHex: "#ABB2BF",
            textMutedHex: "#768090",
            accentHex: "#61AFEF",
            accentDeepHex: "#3B82F6",
            goldHex: "#E5C07B",
            isLight: false
        ),
        CosmosTheme(
            id: "rose-pine",
            label: "Rosé Pine",
            group: "Developer",
            bgHex: "#191724",
            panelHex: "#1F1D2E",
            elevatedHex: "#26233A",
            textPrimaryHex: "#E0DEF4",
            textSecondaryHex: "#C4A7E7",
            textMutedHex: "#908CAA",
            accentHex: "#EBBCBA",
            accentDeepHex: "#EB6F92",
            goldHex: "#F6C177",
            isLight: false
        ),
        CosmosTheme(
            id: "classic-pro",
            label: "macOS Pro Dark",
            group: "macOS Classic",
            bgHex: "#161618",
            panelHex: "#1E1E22",
            elevatedHex: "#2A2A30",
            textPrimaryHex: "#F5F5F7",
            textSecondaryHex: "#D1D1D6",
            textMutedHex: "#8E8E93",
            accentHex: "#0A84FF",
            accentDeepHex: "#0066CC",
            goldHex: "#FFD60A",
            isLight: false
        ),
        CosmosTheme(
            id: "classic-paper",
            label: "Solarized Paper",
            group: "macOS Classic",
            bgHex: "#FDF6E3",
            panelHex: "#EEE8D5",
            elevatedHex: "#FFFCF0",
            textPrimaryHex: "#073642",
            textSecondaryHex: "#586E75",
            textMutedHex: "#657B83",
            accentHex: "#268BD2",
            accentDeepHex: "#1D6FA5",
            goldHex: "#B58900",
            isLight: true
        ),
    ]

    public static func resolve(_ id: String) -> CosmosTheme {
        presets.first(where: { $0.id == id }) ?? presets[0]
    }
}

public struct ResolvedAppearance: Equatable {
    public let theme: CosmosTheme
    public let accentHex: String
    public let surfaceOpacity: Double
    public let ambientEffect: AmbientEffect
    public let ambientEffectIntensity: Double
    public let hasProjectOverride: Bool

    public static func resolve(settings: AppSettings, projectPath: String?) -> ResolvedAppearance {
        let key = projectPath.map { normalizeProjectPathKey($0) }
        let ov = key.flatMap { settings.projectAppearances[$0] }
        let theme = CosmosTheme.resolve(ov?.themeId ?? settings.themeId)
        let accent = ov?.accentColor ?? settings.accentColor ?? theme.accentHex
        let opacity = ov?.surfaceOpacity ?? settings.surfaceOpacity
        let ambient = ov?.ambientEffect ?? settings.ambientEffect
        let intensity = ov?.ambientEffectIntensity ?? settings.ambientEffectIntensity
        return ResolvedAppearance(
            theme: theme,
            accentHex: accent,
            surfaceOpacity: min(1.0, max(0.55, opacity)),
            ambientEffect: ambient,
            ambientEffectIntensity: min(1.0, max(0.15, intensity)),
            hasProjectOverride: ov != nil
        )
    }
}

public func normalizeProjectPathKey(_ path: String) -> String {
    var s = path.trimmingCharacters(in: .whitespacesAndNewlines)
        .replacingOccurrences(of: "\\", with: "/")
    while s.count > 1 && s.hasSuffix("/") {
        s.removeLast()
    }
    return s.lowercased()
}

public extension Color {
    init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&int)
        let r = Double((int >> 16) & 0xFF) / 255.0
        let g = Double((int >> 8) & 0xFF) / 255.0
        let b = Double(int & 0xFF) / 255.0
        self.init(red: r, green: g, blue: b)
    }
}
