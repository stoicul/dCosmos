import Foundation
import SwiftUI

public struct CosmosTheme: Identifiable, Equatable {
    public let id: String
    public let label: String
    public let bgHex: String
    public let panelHex: String
    public let accentHex: String
    public let goldHex: String
    public let isLight: Bool

    public static let presets: [CosmosTheme] = [
        CosmosTheme(id: "dcosmos-observatory", label: "dCosmos Observatory", bgHex: "#090D16", panelHex: "#101625", accentHex: "#818CF8", goldHex: "#FACC15", isLight: false),
        CosmosTheme(id: "blueprint-midnight", label: "Blueprint Midnight", bgHex: "#071022", panelHex: "#0B1833", accentHex: "#38BDF8", goldHex: "#FACC15", isLight: false),
        CosmosTheme(id: "starlight-daylight", label: "Starlight Daylight", bgHex: "#F8FAFC", panelHex: "#FFFFFF", accentHex: "#4F46E5", goldHex: "#CA8A04", isLight: true),
        CosmosTheme(id: "gcosmos-solar", label: "Solar Coral", bgHex: "#0B0E17", panelHex: "#121726", accentHex: "#FB923C", goldHex: "#FBBF24", isLight: false),
        CosmosTheme(id: "lcosmos-emerald", label: "Emerald Pulse", bgHex: "#091516", panelHex: "#0D1F20", accentHex: "#34D399", goldHex: "#2DD4BF", isLight: false),
        CosmosTheme(id: "tokyo-night", label: "Tokyo Night", bgHex: "#1A1B26", panelHex: "#1F2335", accentHex: "#7AA2F7", goldHex: "#BB9AF7", isLight: false),
        CosmosTheme(id: "catppuccin-mocha", label: "Catppuccin Mocha", bgHex: "#1E1E2E", panelHex: "#181825", accentHex: "#CBA6F7", goldHex: "#F9E2AF", isLight: false),
        CosmosTheme(id: "nord", label: "Nord", bgHex: "#2E3440", panelHex: "#3B4252", accentHex: "#88C0D0", goldHex: "#EBCB8B", isLight: false),
        CosmosTheme(id: "dracula", label: "Dracula", bgHex: "#282A36", panelHex: "#21222C", accentHex: "#BD93F9", goldHex: "#F1FA8C", isLight: false),
        CosmosTheme(id: "gruvbox-dark", label: "Gruvbox Dark", bgHex: "#1D2021", panelHex: "#282828", accentHex: "#FABD2F", goldHex: "#83A598", isLight: false),
        CosmosTheme(id: "one-dark", label: "One Dark Pro", bgHex: "#21252B", panelHex: "#282C34", accentHex: "#61AFEF", goldHex: "#E5C07B", isLight: false),
        CosmosTheme(id: "rose-pine", label: "Rosé Pine", bgHex: "#191724", panelHex: "#1F1D2E", accentHex: "#EBBCBA", goldHex: "#F6C177", isLight: false),
        CosmosTheme(id: "winter-frost", label: "Winter Frost", bgHex: "#0D1B2A", panelHex: "#122538", accentHex: "#7DD3FC", goldHex: "#FDE68A", isLight: false),
        CosmosTheme(id: "classic-pro", label: "macOS Pro Dark", bgHex: "#161618", panelHex: "#1E1E22", accentHex: "#0A84FF", goldHex: "#FFD60A", isLight: false),
        CosmosTheme(id: "classic-paper", label: "Solarized Paper", bgHex: "#FDF6E3", panelHex: "#EEE8D5", accentHex: "#268BD2", goldHex: "#B58900", isLight: true),
    ]

    public static func resolve(_ id: String) -> CosmosTheme {
        presets.first(where: { $0.id == id }) ?? presets[0]
    }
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
