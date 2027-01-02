export type GunxThemeMode = "light" | "dark";

export const GUNX_PALETTE = {
  navy: "#0B1F3A",
  navyDeep: "#07172B",
  navySurface: "#102B4C",
  navyRaised: "#173B60",
  emerald: "#0F9D72",
  emeraldBright: "#21B987",
  emeraldSoft: "#DDF7ED",
  gold: "#D6AD55",
  goldSoft: "#FFF4D8",
  white: "#FFFFFF",
  ink: "#142D42",
  slate: "#526477",
  muted: "#8FA2B5",
  borderLight: "#DCE5EC",
  borderDark: "#29475D",
  canvasLight: "#F4F7FB",
  canvasDark: "#07172B",
  danger: "#D94B4B",
  warning: "#D99A2B",
  info: "#3286C8",
} as const;

export const GUNX_SPACING = {
  xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, "2xl": 24, "3xl": 32, "4xl": 40,
} as const;

export const GUNX_RADIUS = {
  sm: 8, md: 12, lg: 16, xl: 20, "2xl": 24, pill: 999,
} as const;

export const GUNX_TYPE = {
  display: 30, title: 24, heading: 18, body: 15, bodySmall: 13, caption: 11,
  weightRegular: "400" as const, weightMedium: "500" as const,
  weightSemibold: "600" as const, weightBold: "700" as const, weightHeavy: "800" as const,
};

export const GUNX_LAYOUT = {
  contentMaxWidth: 1280,
  wideContentMaxWidth: 1440,
  compactBreakpoint: 600,
  tabletBreakpoint: 840,
  desktopBreakpoint: 1024,
  wideDesktopBreakpoint: 1440,
  minimumTouchTarget: 44,
  screenGutter: 16,
  tabletGutter: 24,
  desktopGutter: 32,
  sectionGap: 20,
  desktopSectionGap: 24,
} as const;

export type GunxThemeTokens = {
  mode: GunxThemeMode;
  canvas: string;
  surface: string;
  surfaceRaised: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  accent: string;
  highlight: string;
  success: string;
  danger: string;
  warning: string;
};

export const GUNX_THEMES: Record<GunxThemeMode, GunxThemeTokens> = {
  dark: {
    mode: "dark",
    canvas: GUNX_PALETTE.canvasDark,
    surface: GUNX_PALETTE.navy,
    surfaceRaised: GUNX_PALETTE.navySurface,
    text: "#F4F7FA",
    textMuted: "#B8C7D5",
    border: GUNX_PALETTE.borderDark,
    primary: GUNX_PALETTE.navy,
    accent: GUNX_PALETTE.emeraldBright,
    highlight: GUNX_PALETTE.gold,
    success: GUNX_PALETTE.emeraldBright,
    danger: "#F07878",
    warning: "#F0C36A",
  },
  light: {
    mode: "light",
    canvas: GUNX_PALETTE.canvasLight,
    surface: GUNX_PALETTE.white,
    surfaceRaised: "#EDF3F8",
    text: GUNX_PALETTE.ink,
    textMuted: GUNX_PALETTE.slate,
    border: GUNX_PALETTE.borderLight,
    primary: GUNX_PALETTE.navy,
    accent: "#087F5B",
    highlight: "#A9791E",
    success: "#087F5B",
    danger: "#C93636",
    warning: "#9A650B",
  },
};

export function getGunxTheme(darkMode: boolean): GunxThemeTokens {
  return GUNX_THEMES[darkMode ? "dark" : "light"];
}
