import type React from "react";
import type { AmbientEffect, AppSettings, BackdropEffect } from "../../bridge/types";

export interface AmbientModeSpec {
  id: AmbientEffect;
  label: string;
  shortLabel: string;
  season?: "winter" | "spring" | "summer" | "autumn";
  description: string;
  defaultIntensity?: number;
}

export const AMBIENT_EFFECT_MODES: AmbientModeSpec[] = [
  {
    id: "none",
    label: "None (Standard)",
    shortLabel: "Off",
    description: "Clean workspace without animated seasonal or ambient effects.",
  },
  {
    id: "snowfall",
    label: "Winter (Snowfall)",
    shortLabel: "Winter",
    season: "winter",
    description:
      "Works with any theme. Gentle falling snow with interactive bottom snowdrifts that melt during activity.",
    defaultIntensity: 0.6,
  },
];

export function getAmbientModeSpec(id?: string | null): AmbientModeSpec {
  return AMBIENT_EFFECT_MODES.find((m) => m.id === id) ?? AMBIENT_EFFECT_MODES[0];
}

export interface ThemePreset {
  id: string;
  label: string;
  group: "Cosmos" | "Developer" | "macOS Classic";
  isLight?: boolean;
  isWinter?: boolean;
  swatchBg: string;
  swatchFg: string;
  swatchAccent: string;
  bgObsidianRgb: string;
  bgPanelRgb: string;
  bgElevatedRgb: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentPrimary: string;
  accentDeep: string;
  accentSecondary: string;
  borderSubtle: string;
  borderStrong: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "dcosmos-observatory",
    label: "dCosmos Observatory",
    group: "Cosmos",
    swatchBg: "#090d16",
    swatchFg: "#f8fafc",
    swatchAccent: "#6366f1",
    bgObsidianRgb: "9, 13, 22",
    bgPanelRgb: "16, 22, 37",
    bgElevatedRgb: "23, 32, 54",
    textPrimary: "#f8fafc",
    textSecondary: "#cbd5e1",
    textMuted: "#7f93b0",
    accentPrimary: "#818cf8",
    accentDeep: "#4f46e5",
    accentSecondary: "#facc15",
    borderSubtle: "rgba(129, 140, 248, 0.18)",
    borderStrong: "rgba(129, 140, 248, 0.42)",
  },
  {
    id: "blueprint-midnight",
    label: "Blueprint Midnight",
    group: "Cosmos",
    swatchBg: "#071022",
    swatchFg: "#e0f2fe",
    swatchAccent: "#38bdf8",
    bgObsidianRgb: "7, 16, 34",
    bgPanelRgb: "11, 24, 51",
    bgElevatedRgb: "18, 36, 72",
    textPrimary: "#e0f2fe",
    textSecondary: "#bae6fd",
    textMuted: "#7aa2c4",
    accentPrimary: "#38bdf8",
    accentDeep: "#0284c7",
    accentSecondary: "#facc15",
    borderSubtle: "rgba(56, 189, 248, 0.18)",
    borderStrong: "rgba(56, 189, 248, 0.40)",
  },
  {
    id: "starlight-daylight",
    label: "Starlight Daylight",
    group: "Cosmos",
    isLight: true,
    swatchBg: "#f8fafc",
    swatchFg: "#0f172a",
    swatchAccent: "#4f46e5",
    bgObsidianRgb: "248, 250, 252",
    bgPanelRgb: "255, 255, 255",
    bgElevatedRgb: "241, 245, 249",
    textPrimary: "#0f172a",
    textSecondary: "#334155",
    textMuted: "#64748b",
    accentPrimary: "#4f46e5",
    accentDeep: "#3730a3",
    accentSecondary: "#ca8a04",
    borderSubtle: "rgba(15, 23, 42, 0.12)",
    borderStrong: "rgba(79, 70, 229, 0.35)",
  },
  {
    id: "gcosmos-solar",
    label: "Solar Coral",
    group: "Cosmos",
    swatchBg: "#0b0e17",
    swatchFg: "#f8fafc",
    swatchAccent: "#fb923c",
    bgObsidianRgb: "11, 14, 23",
    bgPanelRgb: "18, 23, 38",
    bgElevatedRgb: "27, 34, 54",
    textPrimary: "#f8fafc",
    textSecondary: "#cbd5e1",
    textMuted: "#8494ad",
    accentPrimary: "#fb923c",
    accentDeep: "#ea580c",
    accentSecondary: "#fbbf24",
    borderSubtle: "rgba(251, 146, 60, 0.18)",
    borderStrong: "rgba(251, 146, 60, 0.42)",
  },
  {
    id: "lcosmos-emerald",
    label: "Emerald Pulse",
    group: "Cosmos",
    swatchBg: "#091516",
    swatchFg: "#ecfdf5",
    swatchAccent: "#34d399",
    bgObsidianRgb: "9, 21, 22",
    bgPanelRgb: "13, 31, 32",
    bgElevatedRgb: "20, 44, 46",
    textPrimary: "#ecfdf5",
    textSecondary: "#a7f3d0",
    textMuted: "#6fa695",
    accentPrimary: "#34d399",
    accentDeep: "#059669",
    accentSecondary: "#2dd4bf",
    borderSubtle: "rgba(52, 211, 153, 0.18)",
    borderStrong: "rgba(52, 211, 153, 0.40)",
  },
  {
    id: "tokyo-night",
    label: "Tokyo Night",
    group: "Developer",
    swatchBg: "#1a1b26",
    swatchFg: "#c0caf5",
    swatchAccent: "#7aa2f7",
    bgObsidianRgb: "26, 27, 38",
    bgPanelRgb: "31, 35, 53",
    bgElevatedRgb: "41, 46, 66",
    textPrimary: "#c0caf5",
    textSecondary: "#a9b1d6",
    textMuted: "#6b7394",
    accentPrimary: "#7aa2f7",
    accentDeep: "#3d59a1",
    accentSecondary: "#bb9af7",
    borderSubtle: "rgba(122, 162, 247, 0.18)",
    borderStrong: "rgba(122, 162, 247, 0.40)",
  },
  {
    id: "catppuccin-mocha",
    label: "Catppuccin Mocha",
    group: "Developer",
    swatchBg: "#1e1e2e",
    swatchFg: "#cdd6f4",
    swatchAccent: "#cba6f7",
    bgObsidianRgb: "30, 30, 46",
    bgPanelRgb: "24, 24, 37",
    bgElevatedRgb: "49, 50, 68",
    textPrimary: "#cdd6f4",
    textSecondary: "#bac2de",
    textMuted: "#7f849c",
    accentPrimary: "#cba6f7",
    accentDeep: "#8839ef",
    accentSecondary: "#f9e2af",
    borderSubtle: "rgba(203, 166, 247, 0.18)",
    borderStrong: "rgba(203, 166, 247, 0.38)",
  },
  {
    id: "nord",
    label: "Nord",
    group: "Developer",
    swatchBg: "#2e3440",
    swatchFg: "#eceff4",
    swatchAccent: "#88c0d0",
    bgObsidianRgb: "46, 52, 64",
    bgPanelRgb: "59, 66, 82",
    bgElevatedRgb: "67, 76, 94",
    textPrimary: "#eceff4",
    textSecondary: "#d8dee9",
    textMuted: "#8d9ab2",
    accentPrimary: "#88c0d0",
    accentDeep: "#5e81ac",
    accentSecondary: "#ebcb8b",
    borderSubtle: "rgba(136, 192, 208, 0.20)",
    borderStrong: "rgba(136, 192, 208, 0.40)",
  },
  {
    id: "dracula",
    label: "Dracula",
    group: "Developer",
    swatchBg: "#282a36",
    swatchFg: "#f8f8f2",
    swatchAccent: "#bd93f9",
    bgObsidianRgb: "40, 42, 54",
    bgPanelRgb: "33, 34, 44",
    bgElevatedRgb: "56, 58, 74",
    textPrimary: "#f8f8f2",
    textSecondary: "#e2e2dc",
    textMuted: "#8e93ab",
    accentPrimary: "#bd93f9",
    accentDeep: "#9580ff",
    accentSecondary: "#f1fa8c",
    borderSubtle: "rgba(189, 147, 249, 0.20)",
    borderStrong: "rgba(189, 147, 249, 0.42)",
  },
  {
    id: "gruvbox-dark",
    label: "Gruvbox Dark",
    group: "Developer",
    swatchBg: "#1d2021",
    swatchFg: "#ebdbb2",
    swatchAccent: "#fabd2f",
    bgObsidianRgb: "29, 32, 33",
    bgPanelRgb: "40, 40, 40",
    bgElevatedRgb: "50, 48, 47",
    textPrimary: "#ebdbb2",
    textSecondary: "#d5c4a1",
    textMuted: "#928374",
    accentPrimary: "#fabd2f",
    accentDeep: "#d79921",
    accentSecondary: "#83a598",
    borderSubtle: "rgba(250, 189, 47, 0.18)",
    borderStrong: "rgba(250, 189, 47, 0.38)",
  },
  {
    id: "one-dark",
    label: "One Dark Pro",
    group: "Developer",
    swatchBg: "#21252b",
    swatchFg: "#abb2bf",
    swatchAccent: "#61afef",
    bgObsidianRgb: "33, 37, 43",
    bgPanelRgb: "40, 44, 52",
    bgElevatedRgb: "50, 56, 66",
    textPrimary: "#e6edf3",
    textSecondary: "#abb2bf",
    textMuted: "#768090",
    accentPrimary: "#61afef",
    accentDeep: "#3b82f6",
    accentSecondary: "#e5c07b",
    borderSubtle: "rgba(97, 175, 239, 0.18)",
    borderStrong: "rgba(97, 175, 239, 0.40)",
  },
  {
    id: "rose-pine",
    label: "Rosé Pine",
    group: "Developer",
    swatchBg: "#191724",
    swatchFg: "#e0def4",
    swatchAccent: "#ebbcba",
    bgObsidianRgb: "25, 23, 36",
    bgPanelRgb: "31, 29, 46",
    bgElevatedRgb: "38, 35, 58",
    textPrimary: "#e0def4",
    textSecondary: "#c4a7e7",
    textMuted: "#908caa",
    accentPrimary: "#ebbcba",
    accentDeep: "#eb6f92",
    accentSecondary: "#f6c177",
    borderSubtle: "rgba(235, 188, 186, 0.20)",
    borderStrong: "rgba(235, 188, 186, 0.42)",
  },
  {
    id: "winter-frost",
    label: "Winter Frost",
    group: "Cosmos",
    isWinter: true,
    swatchBg: "#0d1b2a",
    swatchFg: "#e0f2fe",
    swatchAccent: "#7dd3fc",
    bgObsidianRgb: "13, 27, 42",
    bgPanelRgb: "18, 37, 56",
    bgElevatedRgb: "27, 50, 74",
    textPrimary: "#e0f2fe",
    textSecondary: "#bae6fd",
    textMuted: "#7ca2be",
    accentPrimary: "#7dd3fc",
    accentDeep: "#0284c7",
    accentSecondary: "#fde68a",
    borderSubtle: "rgba(125, 211, 252, 0.20)",
    borderStrong: "rgba(125, 211, 252, 0.45)",
  },
  {
    id: "classic-pro",
    label: "macOS Pro Dark",
    group: "macOS Classic",
    swatchBg: "#161618",
    swatchFg: "#f5f5f7",
    swatchAccent: "#0a84ff",
    bgObsidianRgb: "22, 22, 24",
    bgPanelRgb: "30, 30, 34",
    bgElevatedRgb: "42, 42, 48",
    textPrimary: "#f5f5f7",
    textSecondary: "#d1d1d6",
    textMuted: "#8e8e93",
    accentPrimary: "#0a84ff",
    accentDeep: "#0066cc",
    accentSecondary: "#ffd60a",
    borderSubtle: "rgba(255, 255, 255, 0.12)",
    borderStrong: "rgba(10, 132, 255, 0.44)",
  },
  {
    id: "classic-paper",
    label: "Solarized Paper",
    group: "macOS Classic",
    isLight: true,
    swatchBg: "#fdf6e3",
    swatchFg: "#073642",
    swatchAccent: "#268bd2",
    bgObsidianRgb: "253, 246, 227",
    bgPanelRgb: "238, 232, 213",
    bgElevatedRgb: "255, 252, 240",
    textPrimary: "#073642",
    textSecondary: "#586e75",
    textMuted: "#657b83",
    accentPrimary: "#268bd2",
    accentDeep: "#1d6fa5",
    accentSecondary: "#b58900",
    borderSubtle: "rgba(7, 54, 66, 0.14)",
    borderStrong: "rgba(38, 139, 210, 0.40)",
  },
];

export const ACCENT_SWATCHES: Array<{ id: string; label: string; color: string; deep: string }> = [
  { id: "indigo", label: "Observatory Indigo", color: "#818cf8", deep: "#4f46e5" },
  { id: "coral", label: "Cosmos Coral", color: "#fb923c", deep: "#ea580c" },
  { id: "sky", label: "Sky", color: "#38bdf8", deep: "#0284c7" },
  { id: "emerald", label: "Emerald", color: "#34d399", deep: "#059669" },
  { id: "violet", label: "Violet", color: "#a855f7", deep: "#7e22ce" },
  { id: "ice", label: "Winter Ice", color: "#7dd3fc", deep: "#0ea5e9" },
  { id: "amber", label: "Amber", color: "#fbbf24", deep: "#d97706" },
  { id: "rose", label: "Rose", color: "#f43f5e", deep: "#e11d48" },
  { id: "pink", label: "Pink", color: "#ec4899", deep: "#db2777" },
];

export const BACKDROP_OPTIONS: Array<{ id: BackdropEffect; label: string }> = [
  { id: "none", label: "None (Clear)" },
  { id: "acrylic", label: "Acrylic (Frosted Blur)" },
  { id: "mica", label: "Mica" },
  { id: "tabbed", label: "Mica Alt / Tabbed" },
];

export const AMBIENT_OPTIONS: Array<{ id: AmbientEffect; label: string }> = [
  { id: "none", label: "None" },
  { id: "snowfall", label: "Winter Snowfall" },
];

export function normalizeProjectKey(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

export function resolveTheme(themeId: string): ThemePreset {
  return THEME_PRESETS.find((t) => t.id === themeId) ?? THEME_PRESETS[0];
}

export interface EffectiveAppearance {
  theme: ThemePreset;
  accentPrimary: string;
  accentDeep: string;
  surfaceOpacity: number;
  ambientEffect: AmbientEffect;
  ambientEffectIntensity: number;
  isWinter: boolean;
  hasProjectOverride: boolean;
}

export function resolveEffectiveAppearance(
  settings: AppSettings,
  activeRepo?: string | null
): EffectiveAppearance {
  const override = activeRepo
    ? settings.projectAppearances?.[normalizeProjectKey(activeRepo)]
    : undefined;
  const hasProjectOverride = Boolean(
    override &&
      (override.themeId ||
        override.accentColor ||
        override.surfaceOpacity != null ||
        override.ambientEffect ||
        override.ambientEffectIntensity != null)
  );

  const theme = resolveTheme(override?.themeId ?? settings.themeId);
  const accentPrimary = override?.accentColor ?? settings.accentColor ?? theme.accentPrimary;
  const matchingSwatch = ACCENT_SWATCHES.find(
    (s) => s.color.toLowerCase() === accentPrimary.toLowerCase()
  );
  const accentDeep = matchingSwatch ? matchingSwatch.deep : theme.accentDeep;
  const rawOpacity = override?.surfaceOpacity ?? settings.surfaceOpacity ?? 0.94;
  const surfaceOpacity = Math.max(0.2, Math.min(1.0, rawOpacity));
  const ambientEffect = (override?.ambientEffect ?? settings.ambientEffect ?? "none") as AmbientEffect;
  const ambientEffectIntensity = Math.max(
    0.15,
    Math.min(1.0, override?.ambientEffectIntensity ?? settings.ambientEffectIntensity ?? 0.55)
  );

  return {
    theme,
    accentPrimary,
    accentDeep,
    surfaceOpacity,
    ambientEffect,
    ambientEffectIntensity,
    isWinter: Boolean(ambientEffect === "snowfall"),
    hasProjectOverride,
  };
}

function hexToRgba(hex: string, alpha: number): string | null {
  const cleaned = hex.replace("#", "");
  if (cleaned.length !== 6) return null;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildThemeCssVars(
  resolved: EffectiveAppearance,
  translucentChrome: boolean,
  monoFontSize = 12
): React.CSSProperties {
  const { theme, accentPrimary, accentDeep, surfaceOpacity } = resolved;
  const borderStrong = hexToRgba(accentPrimary, 0.48) ?? theme.borderStrong;
  const chromeAlpha = translucentChrome ? Math.max(0.2, Math.min(0.96, surfaceOpacity)) : 0.98;

  return {
    ["--bg-obsidian-rgb" as string]: theme.bgObsidianRgb,
    ["--bg-panel-rgb" as string]: theme.bgPanelRgb,
    ["--bg-elevated-rgb" as string]: theme.bgElevatedRgb,
    ["--bg-obsidian" as string]: `rgba(${theme.bgObsidianRgb}, ${surfaceOpacity.toFixed(2)})`,
    ["--bg-panel" as string]: `rgba(${theme.bgPanelRgb}, ${chromeAlpha.toFixed(2)})`,
    ["--bg-elevated" as string]: `rgba(${theme.bgElevatedRgb}, ${Math.min(1, surfaceOpacity + 0.04).toFixed(2)})`,
    ["--surface-alpha" as string]: surfaceOpacity.toFixed(2),
    ["--chrome-alpha" as string]: chromeAlpha.toFixed(2),
    ["--mono-font-size" as string]: `${Math.max(10, Math.min(18, monoFontSize))}px`,
    ["--text-primary" as string]: theme.textPrimary,
    ["--text-secondary" as string]: theme.textSecondary,
    ["--text-muted" as string]: theme.textMuted,
    ["--accent" as string]: accentPrimary,
    ["--accent-deep" as string]: accentDeep,
    ["--accent-gold" as string]: theme.accentSecondary,
    ["--border-subtle" as string]: theme.borderSubtle,
    ["--border-strong" as string]: borderStrong,
    colorScheme: theme.isLight ? "light" : "dark",
  };
}

export function themeToCssVars(
  theme: ThemePreset,
  opacity: number,
  accentOverride?: string | null
): React.CSSProperties {
  const accent = accentOverride || theme.accentPrimary;
  const matchingSwatch = ACCENT_SWATCHES.find(
    (s) => s.color.toLowerCase() === accent.toLowerCase()
  );
  return buildThemeCssVars(
    {
      theme,
      accentPrimary: accent,
      accentDeep: matchingSwatch ? matchingSwatch.deep : theme.accentDeep,
      surfaceOpacity: opacity,
      ambientEffect: "none",
      ambientEffectIntensity: 0.55,
      isWinter: Boolean(theme.isWinter),
      hasProjectOverride: false,
    },
    true,
    12
  );
}
