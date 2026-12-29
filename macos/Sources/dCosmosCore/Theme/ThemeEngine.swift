import Foundation
import SwiftUI

public struct ThemeRGBA: Equatable, Sendable {
    public let r: Double
    public let g: Double
    public let b: Double
    public let a: Double

    public init(_ r: Int, _ g: Int, _ b: Int, _ a: Double) {
        self.r = Double(r) / 255.0
        self.g = Double(g) / 255.0
        self.b = Double(b) / 255.0
        self.a = a
    }

    public var color: Color {
        Color(red: r, green: g, blue: b).opacity(a)
    }
}

public struct AccentSwatch: Identifiable, Equatable {
    public let id: String
    public let label: String
    public let hex: String
    public let deepHex: String

    /// Synced with Windows `ACCENT_SWATCHES` in `windows/apps/desktop/src/features/settings/themes.ts`.
    public static let presets: [AccentSwatch] = [
        AccentSwatch(id: "indigo", label: "Observatory Indigo", hex: "#818CF8", deepHex: "#4F46E5"),
        AccentSwatch(id: "coral", label: "Cosmos Coral", hex: "#FB923C", deepHex: "#EA580C"),
        AccentSwatch(id: "sky", label: "Sky", hex: "#38BDF8", deepHex: "#0284C7"),
        AccentSwatch(id: "emerald", label: "Emerald", hex: "#34D399", deepHex: "#059669"),
        AccentSwatch(id: "violet", label: "Violet", hex: "#A855F7", deepHex: "#7E22CE"),
        AccentSwatch(id: "ice", label: "Winter Ice", hex: "#7DD3FC", deepHex: "#0EA5E9"),
        AccentSwatch(id: "amber", label: "Amber", hex: "#FBBF24", deepHex: "#D97706"),
        AccentSwatch(id: "rose", label: "Rose", hex: "#F43F5E", deepHex: "#E11D48"),
        AccentSwatch(id: "pink", label: "Pink", hex: "#EC4899", deepHex: "#DB2777"),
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
    public let borderSubtle: ThemeRGBA
    public let borderStrong: ThemeRGBA
    public let isLight: Bool

    public var borderSubtleColor: Color { borderSubtle.color }
    public var borderStrongColor: Color { borderStrong.color }

    /// Synced with Windows `THEME_PRESETS` in `windows/apps/desktop/src/features/settings/themes.ts`.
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
            borderSubtle: ThemeRGBA(129, 140, 248, 0.18),
            borderStrong: ThemeRGBA(129, 140, 248, 0.42),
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
            borderSubtle: ThemeRGBA(56, 189, 248, 0.18),
            borderStrong: ThemeRGBA(56, 189, 248, 0.40),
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
            borderSubtle: ThemeRGBA(15, 23, 42, 0.12),
            borderStrong: ThemeRGBA(79, 70, 229, 0.35),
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
            borderSubtle: ThemeRGBA(251, 146, 60, 0.18),
            borderStrong: ThemeRGBA(251, 146, 60, 0.42),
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
            borderSubtle: ThemeRGBA(52, 211, 153, 0.18),
            borderStrong: ThemeRGBA(52, 211, 153, 0.40),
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
            borderSubtle: ThemeRGBA(125, 211, 252, 0.20),
            borderStrong: ThemeRGBA(125, 211, 252, 0.45),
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
            borderSubtle: ThemeRGBA(122, 162, 247, 0.18),
            borderStrong: ThemeRGBA(122, 162, 247, 0.40),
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
            borderSubtle: ThemeRGBA(203, 166, 247, 0.18),
            borderStrong: ThemeRGBA(203, 166, 247, 0.38),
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
            borderSubtle: ThemeRGBA(136, 192, 208, 0.20),
            borderStrong: ThemeRGBA(136, 192, 208, 0.40),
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
            borderSubtle: ThemeRGBA(189, 147, 249, 0.20),
            borderStrong: ThemeRGBA(189, 147, 249, 0.42),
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
            borderSubtle: ThemeRGBA(250, 189, 47, 0.18),
            borderStrong: ThemeRGBA(250, 189, 47, 0.38),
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
            borderSubtle: ThemeRGBA(97, 175, 239, 0.18),
            borderStrong: ThemeRGBA(97, 175, 239, 0.40),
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
            borderSubtle: ThemeRGBA(235, 188, 186, 0.20),
            borderStrong: ThemeRGBA(235, 188, 186, 0.42),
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
            borderSubtle: ThemeRGBA(255, 255, 255, 0.12),
            borderStrong: ThemeRGBA(10, 132, 255, 0.44),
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
            borderSubtle: ThemeRGBA(7, 54, 66, 0.14),
            borderStrong: ThemeRGBA(38, 139, 210, 0.40),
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
    public let accentDeepHex: String
    public let surfaceOpacity: Double
    public let chromeAlpha: Double
    public let ambientEffect: AmbientEffect
    public let ambientEffectIntensity: Double
    public let hasProjectOverride: Bool

    public var borderSubtleColor: Color { theme.borderSubtleColor }
    public var borderStrongColor: Color { Color(hex: accentHex).opacity(0.48) }

    public static func resolve(settings: AppSettings, projectPath: String?) -> ResolvedAppearance {
        let key = projectPath.map { normalizeProjectPathKey($0) }
        let ov = key.flatMap { settings.projectAppearances[$0] }
        let theme = CosmosTheme.resolve(ov?.themeId ?? settings.themeId)
        let accent = ov?.accentColor ?? settings.accentColor ?? theme.accentHex
        let matchingSwatch = AccentSwatch.presets.first {
            $0.hex.caseInsensitiveCompare(accent) == .orderedSame
        }
        let accentDeep = matchingSwatch?.deepHex ?? theme.accentDeepHex
        let opacity = min(1.0, max(0.2, ov?.surfaceOpacity ?? settings.surfaceOpacity))
        let chromeAlpha = settings.translucentChrome ? min(0.96, max(0.2, opacity)) : 0.98
        let ambient = ov?.ambientEffect ?? settings.ambientEffect
        let intensity = min(1.0, max(0.15, ov?.ambientEffectIntensity ?? settings.ambientEffectIntensity))
        return ResolvedAppearance(
            theme: theme,
            accentHex: accent,
            accentDeepHex: accentDeep,
            surfaceOpacity: opacity,
            chromeAlpha: chromeAlpha,
            ambientEffect: ambient,
            ambientEffectIntensity: intensity,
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
