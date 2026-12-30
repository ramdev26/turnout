import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import type { Event, LandingDisplayMode, LandingStyle } from '../types';
import {
  CLUB_CTRL_EMBER_PALETTE,
  mergeClubCtrlEmberStoredColors,
  resolveLayoutTemplateId,
  type LayoutTemplateId,
} from '../templates/templates';
import { isEventCategoryId, resolveEventCategory } from './eventCategories';
import {
  resolveAvailableWeight,
  resolveLandingFont,
  resolveLandingFontKey,
  type LandingFontKey,
} from './landingFonts';
import { resolveTemplateDesignDefaults } from './templateDefaults';
import { TURNOUT_BRAND } from './brandColors';
import {
  bestTextOn,
  contrastRatio,
  ensureContrast,
  huesWithinDegrees,
  isNearWhiteOrBlack,
  mixSrgbHex,
  opaqueColorOver,
  readableAccent,
  worstCaseSolid,
} from './color';
import {
  EVENT_THEMES,
  resolveEventTheme,
  type LandingCustomizationInput,
} from './eventThemes';
import {
  migrateLegacyCustomization,
  needsLegacyLandingMigration,
} from './migrateLegacyLanding';

/** Dock / CSS controls that map onto --landing-* tokens. */
export type DesignControl =
  | 'pageBackground'
  | 'surface'
  | 'surfaceMuted'
  | 'border'
  | 'text'
  | 'mutedText'
  | 'heading'
  | 'accent'
  | 'buttonFill'
  | 'buttonText'
  | 'buttonRadius'
  | 'displayFont'
  | 'bodyFont'
  | 'buttonFont'
  | 'h1Size'
  | 'h1SizeMobile'
  | 'h2Size'
  | 'h2SizeMobile'
  | 'bodySize'
  | 'bodySizeMobile'
  | 'link'
  | 'icon'
  | 'bannerOutline'
  | 'buttonOutline'
  | 'buttonShadow'
  | 'underline';

/** Full CSS custom-property contract for public landings. */
export const LANDING_TOKEN_CONTRACT = [
  '--landing-page-bg',
  '--landing-page-bg-solid',
  '--landing-surface',
  '--landing-surface-muted',
  '--landing-border',
  '--landing-text',
  '--landing-text-muted',
  '--landing-heading',
  '--landing-h1-color',
  '--landing-h2-color',
  '--landing-h3-color',
  '--landing-p-color',
  '--landing-accent',
  '--landing-accent-readable',
  '--landing-accent-text',
  '--landing-accent-chip-bg',
  '--landing-success',
  '--landing-danger',
  '--landing-button',
  '--landing-on-button',
  '--landing-button-text',
  '--landing-on-primary',
  '--landing-button-radius',
  '--landing-font-display',
  '--landing-font-body',
  '--landing-h1-font',
  '--landing-h2-font',
  '--landing-h3-font',
  '--landing-body-font',
  '--landing-p-font',
  '--landing-button-font',
  '--landing-h1-size',
  '--landing-h1-size-mobile',
  '--landing-h2-size',
  '--landing-h2-size-mobile',
  '--landing-h3-size',
  '--landing-h3-size-mobile',
  '--landing-body-size',
  '--landing-body-size-mobile',
  '--landing-small-size',
  '--landing-button-size',
  '--landing-button-size-mobile',
  '--landing-link',
  '--landing-icon',
  '--landing-header-bg',
  '--landing-footer-bg',
  '--landing-banner-outline',
  '--landing-banner-outline-width',
  '--landing-button-outline-color',
  '--landing-button-outline-width',
  '--landing-button-shadow',
  '--landing-radius',
  '--landing-shadow',
  '--landing-shadow-hover',
  '--landing-glow',
  '--landing-glass-bg',
  '--landing-glass-border',
  '--primary',
  '--secondary',
  '--primary-on',
] as const;

export type LandingTokenName = (typeof LANDING_TOKEN_CONTRACT)[number];

export const DESIGN_CONTROL_TOKENS: Record<DesignControl, readonly LandingTokenName[]> = {
  pageBackground: ['--landing-page-bg', '--landing-page-bg-solid'],
  surface: ['--landing-surface'],
  surfaceMuted: ['--landing-surface-muted'],
  border: ['--landing-border'],
  text: ['--landing-text', '--landing-p-color'],
  mutedText: ['--landing-text-muted'],
  heading: ['--landing-heading', '--landing-h1-color'],
  accent: [
    '--landing-accent',
    '--landing-accent-readable',
    '--landing-accent-text',
    '--landing-accent-chip-bg',
    '--primary',
  ],
  buttonFill: ['--landing-button'],
  buttonText: ['--landing-button-text', '--landing-on-button'],
  buttonRadius: ['--landing-button-radius'],
  displayFont: ['--landing-font-display', '--landing-h1-font'],
  bodyFont: ['--landing-font-body', '--landing-body-font', '--landing-p-font'],
  buttonFont: ['--landing-button-font'],
  h1Size: ['--landing-h1-size'],
  h1SizeMobile: ['--landing-h1-size-mobile'],
  h2Size: ['--landing-h2-size'],
  h2SizeMobile: ['--landing-h2-size-mobile'],
  bodySize: ['--landing-body-size'],
  bodySizeMobile: ['--landing-body-size-mobile'],
  link: ['--landing-link'],
  icon: ['--landing-icon'],
  bannerOutline: ['--landing-banner-outline', '--landing-banner-outline-width'],
  buttonOutline: ['--landing-button-outline-color', '--landing-button-outline-width'],
  buttonShadow: ['--landing-button-shadow'],
  underline: [], // applied via --landing-*-decoration weight toggles
};

/** Core controls every layout template must visibly honour. */
export const CORE_DESIGN_CONTROLS: readonly DesignControl[] = [
  'pageBackground',
  'surface',
  'surfaceMuted',
  'border',
  'text',
  'mutedText',
  'heading',
  'accent',
  'buttonFill',
  'buttonText',
  'buttonRadius',
  'displayFont',
  'bodyFont',
  'buttonFont',
  'h1Size',
  'h1SizeMobile',
  'h2Size',
  'h2SizeMobile',
  'bodySize',
  'bodySizeMobile',
  'link',
  'icon',
] as const;

const ADVANCED_FULL: readonly DesignControl[] = [
  'bannerOutline',
  'buttonOutline',
  'buttonShadow',
  'underline',
] as const;

/** Arena / Spotlight / Gather / Nova: no .landing-type-p or .landing-poster-frame. */
const NO_BODY_TYPE_OR_BANNER: readonly DesignControl[] = [
  'bodyFont',
  'bodySize',
  'bodySizeMobile',
  'bannerOutline',
];

function caps(
  extra: readonly DesignControl[] = [],
  omit: readonly DesignControl[] = []
): ReadonlySet<DesignControl> {
  const skip = new Set(omit);
  return new Set<DesignControl>([
    ...CORE_DESIGN_CONTROLS.filter((c) => !skip.has(c)),
    ...extra.filter((c) => !skip.has(c)),
  ]);
}

/**
 * Which design-dock controls each layout reads.
 * Advanced extras are declared even when optional so the dock can hide unsupported ones later.
 */
export const TEMPLATE_CAPABILITIES: Record<LayoutTemplateId, ReadonlySet<DesignControl>> = {
  'template-2': caps(ADVANCED_FULL),
  'template-5': caps(ADVANCED_FULL),
  'template-6': caps(['buttonOutline', 'buttonShadow', 'underline'], NO_BODY_TYPE_OR_BANNER),
  'template-7': caps(['buttonOutline', 'buttonShadow', 'underline'], NO_BODY_TYPE_OR_BANNER),
  'template-8': caps(['buttonOutline', 'buttonShadow', 'underline'], NO_BODY_TYPE_OR_BANNER),
  'template-10': caps(['buttonOutline', 'buttonShadow', 'underline'], NO_BODY_TYPE_OR_BANNER),
  'template-11': caps(['buttonShadow', 'underline']),
  'template-12': caps(['buttonShadow', 'underline']),
  'template-13': caps(['buttonShadow', 'underline']),
  'template-14': caps(['buttonShadow', 'underline']),
};

/** CSS file stem → layout template id(s) for the token check script. */
export const TEMPLATE_STYLE_FILES: Record<string, LayoutTemplateId[]> = {
  'landing-premium': ['template-2', 'template-5'],
  'landing-showcase': ['template-2'],
  'landing-arena': ['template-6'],
  'landing-arena-nova': ['template-10'],
  'landing-spotlight': ['template-7'],
  'landing-gather': ['template-8'],
  'landing-pulse': ['template-11', 'template-12', 'template-13'],
  'landing-literary': ['template-14'],
};

export type ContrastWarning = {
  token: string;
  fg: string;
  bg: string;
  ratio: number;
  min: number;
  message: string;
};

export type ResolvedLandingFonts = {
  pairingKey: LandingFontKey;
  /** Google Font keys for each typographic role (load these on public pages). */
  roleKeys: {
    h1: LandingFontKey;
    h2: LandingFontKey;
    h3: LandingFontKey;
    paragraph: LandingFontKey;
    button: LandingFontKey;
  };
  display: string;
  body: string;
  h1: string;
  h2: string;
  h3: string;
  paragraph: string;
  button: string;
};

export type ResolvedLandingTokens = {
  primary: string;
  secondary: string;
  accentReadable: string;
  /** Accent pushed to 4.5:1 for prices, kickers, chips, links, host names. */
  accentText: string;
  /** Solid tinted chip / highlight row background (checked with accentText). */
  accentChipBg: string;
  success: string;
  danger: string;
  onPrimary: string;
  buttonFill: string;
  onButton: string;
  buttonText: string;
  pageBg: string;
  /** Solid colour used for contrast checks against the page. */
  pageBgSolid: string;
  surface: string;
  surfaceMuted: string;
  text: string;
  textMuted: string;
  heading: string;
  h2: string;
  h3: string;
  icon: string;
  link: string;
  border: string;
  headerBg: string;
  footerBg: string;
  glassBg: string;
  glassBorder: string;
  shadow: string;
  shadowHover: string;
  glow: string;
  radius: string;
  bannerOutline: string;
  bannerOutlineWidth: string;
  buttonRadius?: string;
  buttonOutlineWidth?: string;
  buttonOutlineColor?: string;
  buttonShadow?: string;
};

export type ResolvedLandingDesign = {
  isDark: boolean;
  mode: LandingDisplayMode;
  style: LandingStyle;
  templateId: string | null | undefined;
  fonts: ResolvedLandingFonts;
  tokens: ResolvedLandingTokens;
  contrastWarnings: ContrastWarning[];
  cssVars: CSSProperties;
  customization: NonNullable<LandingCustomizationInput>;
};

type LandingSurfaces = {
  isDark: boolean;
  pageBg: string;
  pageBgSolid: string;
  surfaceBg: string;
  surfaceMutedBg: string;
  text: string;
  textMuted: string;
  borderColor: string;
  cardShadow: string;
  glassBg: string;
  glassBorder: string;
};

function storedHexColor(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized && /^#[0-9a-f]{6}$/.test(normalized) ? normalized : undefined;
}

function storedFontSizePx(value: number | undefined, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  if (rounded < min || rounded > max) return undefined;
  return rounded;
}

function pushWarning(
  warnings: ContrastWarning[],
  token: string,
  fg: string,
  bg: string,
  min: number,
  message?: string
): void {
  const ratio = contrastRatio(fg, bg);
  if (ratio === null || ratio >= min) return;
  warnings.push({
    token,
    fg,
    bg,
    ratio,
    min,
    message: message ?? `Low contrast ${ratio.toFixed(1)}:1, hard to read`,
  });
}

const TICKET_ROW_CONTRAST_MSG =
  'Ticket rows are too light for your accent and text colours';

/**
 * Adjust `fg` for readable contrast across reading surfaces without sequential
 * wash-out: try ensureContrast against each background independently; if one
 * adjusted colour passes all, use it. Otherwise keep page-adjusted colour and
 * report the surfaces that still fail.
 */
function resolveReadableOnSurfaces(
  fg: string,
  surfaces: readonly { token: string; bg: string }[],
  min: number,
  opts?: { brandHue?: string; hueDegrees?: number }
): { color: string; failed: { token: string; bg: string }[] } {
  if (!surfaces.length) return { color: fg, failed: [] };

  const hueOk = (candidate: string) =>
    !opts?.brandHue || huesWithinDegrees(opts.brandHue, candidate, opts.hueDegrees ?? 15);

  const passesAll = (candidate: string) =>
    surfaces.every((s) => (contrastRatio(candidate, s.bg) ?? 0) >= min) && hueOk(candidate);

  if (passesAll(fg)) return { color: fg, failed: [] };

  for (const surface of surfaces) {
    const adjusted = ensureContrast(fg, surface.bg, min);
    if (passesAll(adjusted)) return { color: adjusted, failed: [] };
  }

  const page = surfaces[0];
  let pageAdjusted = ensureContrast(fg, page.bg, min);
  if (!hueOk(pageAdjusted) && opts?.brandHue) {
    pageAdjusted = ensureContrast(opts.brandHue, page.bg, min);
    if (!hueOk(pageAdjusted)) pageAdjusted = opts.brandHue;
  }

  const failed = surfaces.filter((s) => (contrastRatio(pageAdjusted, s.bg) ?? 0) < min);
  return { color: pageAdjusted, failed };
}

function pushTicketRowFailures(
  warnings: ContrastWarning[],
  fg: string,
  failed: readonly { token: string; bg: string }[],
  min: number
): void {
  for (const item of failed) {
    if (item.token !== 'surfaceColor' && item.token !== 'surfaceMutedColor') continue;
    pushWarning(warnings, item.token, fg, item.bg, min, TICKET_ROW_CONTRAST_MSG);
  }
}

/**
 * Maps stored customization to what the public landing should render.
 * Missing design fields fall back to the selected template's defaults.
 * Legacy neo-green/midnight/sunset (and pre-category events) are migrated to
 * explicit colour overrides before defaults are applied.
 */
export function normalizeLandingCustomization(
  customization: LandingCustomizationInput,
  templateId?: string | null
): NonNullable<LandingCustomizationInput> {
  const migrated = needsLegacyLandingMigration(customization, templateId)
    ? migrateLegacyCustomization(customization, templateId)
    : { ...(customization ?? {}) };

  const category = resolveEventCategory(
    isEventCategoryId(migrated.eventCategory) ? migrated.eventCategory : 'default'
  );
  const resolvedTemplate = resolveLayoutTemplateId(templateId);
  const defaults = resolveTemplateDesignDefaults(resolvedTemplate);

  const emberColors =
    resolvedTemplate === 'template-13'
      ? mergeClubCtrlEmberStoredColors(migrated as Record<string, string | undefined>)
      : null;

  return {
    ...migrated,
    ...(emberColors ?? {}),
    themeId: 'minimal',
    eventCategory: category.id,
    primaryColor:
      emberColors?.primaryColor ??
      (storedHexColor(migrated.primaryColor) ?? defaults.primaryColor),
    secondaryColor:
      emberColors?.secondaryColor ??
      (storedHexColor(migrated.secondaryColor) ?? defaults.secondaryColor),
    fontFamily: migrated.fontFamily?.trim()
      ? resolveLandingFontKey(migrated.fontFamily)
      : defaults.fontFamily,
    landingStyle:
      migrated.landingStyle === 'minimal' ||
      migrated.landingStyle === 'bold' ||
      migrated.landingStyle === 'glass'
        ? migrated.landingStyle
        : defaults.landingStyle,
    displayMode:
      migrated.displayMode === 'light' ||
      migrated.displayMode === 'dark' ||
      migrated.displayMode === 'auto'
        ? migrated.displayMode
        : defaults.displayMode,
  };
}

function resolveModeAndTone(
  c: NonNullable<LandingCustomizationInput>,
  templateId: string | null | undefined
): { mode: LandingDisplayMode; isDark: boolean } {
  const mode: LandingDisplayMode =
    c.displayMode === 'light' || c.displayMode === 'dark' ? c.displayMode : 'auto';

  if (mode === 'dark') return { mode, isDark: true };
  if (mode === 'light') return { mode, isDark: false };

  // auto → template default, else minimal app tone
  const templateDefault = resolveTemplateDesignDefaults(templateId).displayMode;
  if (templateDefault === 'dark') return { mode, isDark: true };
  if (templateDefault === 'light') return { mode, isDark: false };

  return { mode, isDark: EVENT_THEMES.minimal.ui.isDark };
}

function resolveLandingStyle(c: NonNullable<LandingCustomizationInput>): LandingStyle {
  return c.landingStyle === 'minimal' || c.landingStyle === 'bold' ? c.landingStyle : 'glass';
}

function generatedDarkSurfaces(primary: string, secondary?: string): LandingSurfaces {
  const accent = secondary || primary;
  const stopA = mixSrgbHex(accent, TURNOUT_BRAND.teal900, 18) || TURNOUT_BRAND.teal900;
  // Mid/radial tints stay on teal900 (not teal700) so the lightest stop remains dark enough
  // for TURNOUT muted (#93B5B7) at 4.5:1 on the page and on a 6% white card.
  const stopB = mixSrgbHex(primary, TURNOUT_BRAND.teal900, 6) || TURNOUT_BRAND.teal900;
  const stopC = TURNOUT_BRAND.teal900;
  // Radial accent over the darkest base (opaque approx of color-mix with transparent).
  // Cap at 6%: 10% lime on teal900 fails muted vs the 6% white card.
  const radial = mixSrgbHex(primary, TURNOUT_BRAND.teal900, 6) || TURNOUT_BRAND.teal900;
  return {
    isDark: true,
    pageBg: `radial-gradient(ellipse 70% 50% at 50% -10%, color-mix(in srgb, ${primary} 6%, transparent) 0%, transparent 60%), linear-gradient(165deg, color-mix(in srgb, ${accent} 18%, ${TURNOUT_BRAND.teal900}) 0%, color-mix(in srgb, ${primary} 6%, ${TURNOUT_BRAND.teal900}) 52%, ${TURNOUT_BRAND.teal900} 100%)`,
    pageBgSolid: worstCaseSolid(true, [stopA, stopB, stopC, radial], TURNOUT_BRAND.teal900),
    surfaceBg: 'rgba(255, 255, 255, 0.06)',
    surfaceMutedBg: 'rgba(255, 255, 255, 0.04)',
    text: TURNOUT_BRAND.text,
    textMuted: TURNOUT_BRAND.textMuted,
    borderColor: TURNOUT_BRAND.limeLine,
    cardShadow: '0 18px 44px rgba(5, 46, 48, 0.55)',
    glassBg: 'rgba(5, 46, 48, 0.72)',
    glassBorder: TURNOUT_BRAND.limeLine,
  };
}

function generatedLightSurfaces(primary: string, secondary?: string): LandingSurfaces {
  const accent = secondary || primary;
  const stopA = '#fafaf9';
  const stopB = mixSrgbHex(accent, '#f1f5f9', 6) || '#f1f5f9';
  const stopC = '#eef2f7';
  const radial = mixSrgbHex(primary, '#fafaf9', 12) || '#fafaf9';
  return {
    isDark: false,
    pageBg: `radial-gradient(ellipse 90% 60% at 50% -8%, color-mix(in srgb, ${primary} 12%, transparent) 0%, transparent 55%), linear-gradient(180deg, #fafaf9 0%, color-mix(in srgb, ${accent} 6%, #f1f5f9) 48%, #eef2f7 100%)`,
    pageBgSolid: worstCaseSolid(false, [stopA, stopB, stopC, radial], '#fafaf9'),
    surfaceBg: '#ffffff',
    surfaceMutedBg: '#f4f6fa',
    text: '#0c1222',
    textMuted: '#5b6478',
    borderColor: '#d8e0ec',
    cardShadow: '0 1px 2px rgba(15, 23, 42, 0.04), 0 12px 32px rgba(15, 23, 42, 0.07)',
    glassBg: 'rgba(255, 255, 255, 0.86)',
    glassBorder: 'rgba(15, 23, 42, 0.08)',
  };
}

function resolveLandingSurfaces(
  c: NonNullable<LandingCustomizationInput>,
  isDark: boolean
): LandingSurfaces {
  const theme = resolveEventTheme(c);
  const primary = c.primaryColor || theme.primary;
  const secondary = c.secondaryColor || theme.secondary;

  const themeIsDark = theme.ui.isDark;
  const tinted = isDark ? generatedDarkSurfaces(primary, secondary) : generatedLightSurfaces(primary, secondary);

  if (isDark === themeIsDark) {
    const landing = theme.landing;
    return {
      ...tinted,
      // Prefer tinted page (brand-aware); keep text/border from theme landing for native tone.
      pageBg: tinted.pageBg,
      pageBgSolid: tinted.pageBgSolid,
      text: landing.text,
      textMuted: landing.textMuted,
      borderColor: landing.borderColor,
      cardShadow: landing.cardShadow,
      glassBg: themeIsDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.72)',
      glassBorder: themeIsDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.65)',
    };
  }

  return tinted;
}

function applyStyleOverrides(style: LandingStyle, surfaces: LandingSurfaces, primary: string): LandingSurfaces {
  if (style === 'minimal') {
    return {
      ...surfaces,
      surfaceBg: surfaces.isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
      glassBg: surfaces.isDark ? 'rgba(15,23,42,0.78)' : 'rgba(255,255,255,0.92)',
      glassBorder: surfaces.isDark ? surfaces.glassBorder : 'rgba(15, 23, 42, 0.1)',
      cardShadow: surfaces.isDark
        ? '0 1px 0 rgba(255,255,255,0.05)'
        : '0 1px 2px rgba(15, 23, 42, 0.05), 0 16px 40px rgba(15, 23, 42, 0.08)',
    };
  }
  if (style === 'bold') {
    return {
      ...surfaces,
      surfaceBg: surfaces.isDark
        ? `color-mix(in srgb, ${primary} 12%, rgba(255,255,255,0.05))`
        : `color-mix(in srgb, ${primary} 6%, #ffffff)`,
      borderColor: `color-mix(in srgb, ${primary} 38%, ${surfaces.borderColor})`,
      cardShadow: surfaces.isDark
        ? `0 22px 50px rgba(0,0,0,0.55), 0 0 0 1px color-mix(in srgb, ${primary} 30%, transparent)`
        : `0 22px 50px color-mix(in srgb, ${primary} 22%, rgba(15,23,42,0.12))`,
    };
  }
  return surfaces;
}

function roleWeight(
  fontKey: LandingFontKey,
  wantBold: boolean | undefined,
  target: number,
  role: 'display' | 'body'
): string | undefined {
  if (!wantBold) return undefined;
  const font = resolveLandingFont(fontKey);
  const weights = role === 'body' ? font.bodyWeights ?? font.weights : font.weights;
  return String(resolveAvailableWeight(weights, target));
}

function buildCssVars(
  tokens: ResolvedLandingTokens,
  fonts: ResolvedLandingFonts,
  c: NonNullable<LandingCustomizationInput>,
  sizes: Record<string, string | undefined>,
  roleFontKeys: {
    h1: LandingFontKey;
    h2: LandingFontKey;
    h3: LandingFontKey;
    paragraph: LandingFontKey;
    button: LandingFontKey;
  }
): CSSProperties {
  return {
    ['--primary' as string]: tokens.primary,
    ['--secondary' as string]: tokens.secondary,
    ['--landing-accent-readable' as string]: tokens.accentReadable,
    ['--landing-accent-text' as string]: tokens.accentText,
    ['--landing-accent-chip-bg' as string]: tokens.accentChipBg,
    ['--landing-success' as string]: tokens.success,
    ['--landing-danger' as string]: tokens.danger,
    ['--landing-on-primary' as string]: tokens.onPrimary,
    ['--landing-button' as string]: tokens.buttonFill,
    ['--landing-on-button' as string]: tokens.onButton,
    ['--landing-button-text' as string]: tokens.buttonText,
    ['--landing-page-bg' as string]: tokens.pageBg,
    ['--landing-page-bg-solid' as string]: tokens.pageBgSolid,
    ['--landing-surface' as string]: tokens.surface,
    ['--landing-surface-muted' as string]: tokens.surfaceMuted,
    ['--landing-text' as string]: tokens.text,
    ['--landing-text-muted' as string]: tokens.textMuted,
    ['--landing-heading' as string]: tokens.heading,
    ['--landing-h1-color' as string]: tokens.heading,
    ['--landing-h2-color' as string]: tokens.h2,
    ['--landing-h3-color' as string]: tokens.h3,
    ['--landing-p-color' as string]: tokens.text,
    ['--landing-icon' as string]: tokens.icon,
    ['--landing-link' as string]: tokens.link,
    ['--landing-banner-outline' as string]: tokens.bannerOutline,
    ['--landing-banner-outline-width' as string]: tokens.bannerOutlineWidth,
    ['--landing-border' as string]: tokens.border,
    ['--landing-header-bg' as string]: tokens.headerBg,
    ['--landing-footer-bg' as string]: tokens.footerBg,
    ['--landing-shadow' as string]: tokens.shadow,
    ['--landing-shadow-hover' as string]: tokens.shadowHover,
    ['--landing-glow' as string]: tokens.glow,
    ['--landing-glass-bg' as string]: tokens.glassBg,
    ['--landing-glass-border' as string]: tokens.glassBorder,
    ['--landing-radius' as string]: tokens.radius,
    ['--landing-font-display' as string]: fonts.display,
    ['--landing-font-body' as string]: fonts.body,
    ['--landing-h1-font' as string]: fonts.h1,
    ['--landing-h2-font' as string]: fonts.h2,
    ['--landing-h3-font' as string]: fonts.h3,
    ['--landing-p-font' as string]: fonts.paragraph,
    ['--landing-body-font' as string]: fonts.paragraph,
    ['--landing-button-font' as string]: fonts.button,
    ['--landing-accent' as string]: tokens.primary,
    ['--primary-on' as string]: tokens.onPrimary,
    ...(sizes.h1 ? { ['--landing-h1-size' as string]: sizes.h1 } : {}),
    ...(sizes.h1Mobile ? { ['--landing-h1-size-mobile' as string]: sizes.h1Mobile } : {}),
    ...(sizes.h2 ? { ['--landing-h2-size' as string]: sizes.h2 } : {}),
    ...(sizes.h2Mobile ? { ['--landing-h2-size-mobile' as string]: sizes.h2Mobile } : {}),
    ...(sizes.h3 ? { ['--landing-h3-size' as string]: sizes.h3 } : {}),
    ...(sizes.h3Mobile ? { ['--landing-h3-size-mobile' as string]: sizes.h3Mobile } : {}),
    ...(sizes.body ? { ['--landing-body-size' as string]: sizes.body } : {}),
    ...(sizes.bodyMobile ? { ['--landing-body-size-mobile' as string]: sizes.bodyMobile } : {}),
    ...(sizes.small ? { ['--landing-small-size' as string]: sizes.small } : {}),
    ...(sizes.button ? { ['--landing-button-size' as string]: sizes.button } : {}),
    ...(sizes.buttonMobile ? { ['--landing-button-size-mobile' as string]: sizes.buttonMobile } : {}),
    ...(tokens.buttonRadius ? { ['--landing-button-radius' as string]: tokens.buttonRadius } : {}),
    ...(tokens.buttonOutlineWidth
      ? { ['--landing-button-outline-width' as string]: tokens.buttonOutlineWidth }
      : {}),
    ...(tokens.buttonOutlineColor
      ? { ['--landing-button-outline-color' as string]: tokens.buttonOutlineColor }
      : {}),
    ...(tokens.buttonShadow ? { ['--landing-button-shadow' as string]: tokens.buttonShadow } : {}),
    ...(() => {
      const h1w = roleWeight(roleFontKeys.h1, c.h1Bold, 800, 'display');
      const h2w = roleWeight(roleFontKeys.h2, c.h2Bold, 700, 'display');
      const h3w = roleWeight(roleFontKeys.h3, c.h3Bold, 700, 'display');
      const bodyW = roleWeight(roleFontKeys.paragraph, c.bodyBold, 700, 'body');
      const smallW = roleWeight(roleFontKeys.paragraph, c.smallBold, 700, 'body');
      const btnW = roleWeight(roleFontKeys.button, c.buttonTextBold, 800, 'body');
      return {
        ...(h1w ? { ['--landing-h1-weight' as string]: h1w } : {}),
        ...(c.h1Italic ? { ['--landing-h1-style' as string]: 'italic' } : {}),
        ...(c.h1Underline ? { ['--landing-h1-decoration' as string]: 'underline' } : {}),
        ...(h2w ? { ['--landing-h2-weight' as string]: h2w } : {}),
        ...(c.h2Italic ? { ['--landing-h2-style' as string]: 'italic' } : {}),
        ...(c.h2Underline ? { ['--landing-h2-decoration' as string]: 'underline' } : {}),
        ...(h3w ? { ['--landing-h3-weight' as string]: h3w } : {}),
        ...(c.h3Italic ? { ['--landing-h3-style' as string]: 'italic' } : {}),
        ...(c.h3Underline ? { ['--landing-h3-decoration' as string]: 'underline' } : {}),
        ...(bodyW ? { ['--landing-body-weight' as string]: bodyW } : {}),
        ...(c.bodyItalic ? { ['--landing-body-style' as string]: 'italic' } : {}),
        ...(c.bodyUnderline ? { ['--landing-body-decoration' as string]: 'underline' } : {}),
        ...(smallW ? { ['--landing-small-weight' as string]: smallW } : {}),
        ...(c.smallItalic ? { ['--landing-small-style' as string]: 'italic' } : {}),
        ...(c.smallUnderline ? { ['--landing-small-decoration' as string]: 'underline' } : {}),
        ...(btnW ? { ['--landing-button-weight' as string]: btnW } : {}),
        ...(c.buttonTextItalic ? { ['--landing-button-style' as string]: 'italic' } : {}),
        ...(c.buttonTextUnderline ? { ['--landing-button-decoration' as string]: 'underline' } : {}),
      };
    })(),
  };
}

/**
 * Single source of truth for public landing, checkout, access gate and live preview tokens.
 */
export function resolveLandingDesign(
  customization: LandingCustomizationInput,
  templateId?: string | null
): ResolvedLandingDesign {
  const c = normalizeLandingCustomization(customization, templateId);
  const { mode, isDark } = resolveModeAndTone(c, templateId);
  const style = resolveLandingStyle(c);
  const theme = resolveEventTheme(c);
  const primary = c.primaryColor || theme.primary;
  const secondary = c.secondaryColor || theme.secondary;

  const surfaces = applyStyleOverrides(style, resolveLandingSurfaces(c, isDark), primary);

  const pageBackgroundColor = storedHexColor(c.pageBackgroundColor);
  const pageBg = pageBackgroundColor || surfaces.pageBg;
  const pageBgSolid = pageBackgroundColor || surfaces.pageBgSolid;

  const accentReadable = readableAccent(primary, secondary, pageBgSolid, isDark);

  const buttonColor = storedHexColor(c.buttonColor);
  const headingColor = storedHexColor(c.headingColor);
  const bodyTextColor = storedHexColor(c.bodyTextColor);
  const mutedTextColor = storedHexColor(c.mutedTextColor);
  const surfaceColor = storedHexColor(c.surfaceColor);
  const surfaceMutedColor = storedHexColor(c.surfaceMutedColor);
  const borderColor = storedHexColor(c.borderColor);
  const headerBgColor = storedHexColor(c.headerBgColor);
  const footerBgColor = storedHexColor(c.footerBgColor);
  const h2Color = storedHexColor(c.h2Color);
  const h3Color = storedHexColor(c.h3Color);
  const buttonTextColor = storedHexColor(c.buttonTextColor);
  const iconColor = storedHexColor(c.iconColor);
  const linkColor = storedHexColor(c.linkColor);
  const bannerOutlineColor = storedHexColor(c.bannerOutlineColor);
  const buttonOutlineColor = storedHexColor(c.buttonOutlineColor);

  const contrastWarnings: ContrastWarning[] = [];

  let buttonFill = buttonColor || accentReadable;
  let onButton = bestTextOn(buttonFill);
  if (!buttonTextColor) {
    // Defaults must always pass 4.5:1 — darken/lighten the fill if neither label reaches it.
    if ((contrastRatio(onButton, buttonFill) ?? 0) < 4.5) {
      buttonFill = ensureContrast(buttonFill, onButton, 4.5);
      onButton = bestTextOn(buttonFill);
      if ((contrastRatio(onButton, buttonFill) ?? 0) < 4.5) {
        onButton = ensureContrast(onButton, buttonFill, 4.5);
      }
    }
  } else {
    pushWarning(contrastWarnings, 'buttonTextColor', buttonTextColor, buttonFill, 4.5);
  }

  const onPrimary = bestTextOn(primary);
  // Keep --primary as organiser/template primary; only adjust on-primary text.
  let resolvedOnPrimary = buttonColor ? onButton : onPrimary;
  if (!buttonColor && (contrastRatio(resolvedOnPrimary, primary) ?? 0) < 4.5) {
    resolvedOnPrimary = ensureContrast(resolvedOnPrimary, primary, 4.5);
  }

  const surfaceBg = surfaceColor || surfaces.surfaceBg;
  const surfaceMutedBg = surfaceMutedColor || surfaces.surfaceMutedBg;
  const surfaceSolid =
    opaqueColorOver(surfaceBg, pageBgSolid) || storedHexColor(surfaceBg) || pageBgSolid;
  // Ticket rows / muted panels: surface-muted composited over the page solid.
  const surfaceMutedSolid =
    opaqueColorOver(surfaceMutedBg, pageBgSolid) ||
    storedHexColor(surfaceMutedBg) ||
    surfaceSolid;
  const textColor = bodyTextColor || surfaces.text;
  const textMuted = mutedTextColor || surfaces.textMuted;
  const heading = headingColor || textColor;
  const border = borderColor || surfaces.borderColor;
  const headerBg = headerBgColor || surfaceBg;
  const footerBg = footerBgColor || `color-mix(in srgb, ${surfaceBg} 55%, transparent)`;
  const buttonText = buttonTextColor || onButton;

  // Tinted chip / featured-row solid (14% accent over surface) — accent text must pass here too.
  const accentChipBg =
    mixSrgbHex(accentReadable, surfaceSolid, 14) ||
    mixSrgbHex(primary, surfaceSolid, 14) ||
    surfaceSolid;

  const readingSurfaces = [
    { token: 'page', bg: pageBgSolid },
    { token: 'surfaceColor', bg: surfaceSolid },
    { token: 'surfaceMutedColor', bg: surfaceMutedSolid },
  ] as const;

  const accentSurfaces = [
    ...readingSurfaces,
    { token: 'accentChipBg', bg: accentChipBg },
  ] as const;

  const passesAccentText = (fg: string) =>
    accentSurfaces.every((s) => (contrastRatio(fg, s.bg) ?? 0) >= 4.5);

  // Brand-first accent text: keep PRIMARY when it already passes. Only consider secondary when
  // it is hue-similar (~40°) and not near-white/black. Otherwise adjust PRIMARY per-surface
  // (never sequential wash-out that greys out the brand hue).
  let accentText: string;
  if (passesAccentText(primary)) {
    accentText = primary;
  } else if (
    secondary &&
    !isNearWhiteOrBlack(secondary) &&
    huesWithinDegrees(primary, secondary, 40) &&
    passesAccentText(secondary)
  ) {
    accentText = secondary;
  } else {
    const accentResolved = resolveReadableOnSurfaces(primary, accentSurfaces, 4.5, {
      brandHue: primary,
      hueDegrees: 15,
    });
    accentText = accentResolved.color;
    pushTicketRowFailures(contrastWarnings, accentText, accentResolved.failed, 4.5);
  }

  if (templateId === 'template-13') {
    accentText = linkColor || CLUB_CTRL_EMBER_PALETTE.smallRedText;
  }

  const successResolved = resolveReadableOnSurfaces('#16a34a', readingSurfaces, 4.5);
  const dangerResolved = resolveReadableOnSurfaces('#dc2626', readingSurfaces, 4.5);
  const success = successResolved.color;
  const danger = dangerResolved.color;

  const iconTone = iconColor || accentReadable;
  const linkTone = linkColor || accentText;

  const warnText = (token: string, fg: string, min: number) => {
    pushWarning(contrastWarnings, token, fg, pageBgSolid, min);
    if (surfaceSolid.toLowerCase() !== pageBgSolid.toLowerCase()) {
      pushWarning(contrastWarnings, `${token}:surface`, fg, surfaceSolid, min);
    }
    if (surfaceMutedSolid.toLowerCase() !== pageBgSolid.toLowerCase() &&
        surfaceMutedSolid.toLowerCase() !== surfaceSolid.toLowerCase()) {
      pushWarning(contrastWarnings, `${token}:surfaceMuted`, fg, surfaceMutedSolid, min);
    }
  };

  if (bodyTextColor) warnText('bodyTextColor', bodyTextColor, 4.5);
  if (headingColor) warnText('headingColor', headingColor, 3);
  if (mutedTextColor) warnText('mutedTextColor', mutedTextColor, 4.5);
  if (iconColor) pushWarning(contrastWarnings, 'iconColor', iconColor, pageBgSolid, 3);
  if (linkColor) pushWarning(contrastWarnings, 'linkColor', linkColor, pageBgSolid, 3);

  let finalText = textColor;
  let finalHeading = heading;
  let finalMuted = textMuted;
  if (!bodyTextColor) {
    const textResolved = resolveReadableOnSurfaces(finalText, readingSurfaces, 4.5);
    finalText = textResolved.color;
    pushTicketRowFailures(contrastWarnings, finalText, textResolved.failed, 4.5);
  }
  if (!headingColor) {
    const headingResolved = resolveReadableOnSurfaces(finalHeading, readingSurfaces, 3);
    finalHeading = headingResolved.color;
    pushTicketRowFailures(contrastWarnings, finalHeading, headingResolved.failed, 3);
  }
  if (!mutedTextColor) {
    const mutedResolved = resolveReadableOnSurfaces(finalMuted, readingSurfaces, 4.5);
    finalMuted = mutedResolved.color;
    pushTicketRowFailures(contrastWarnings, finalMuted, mutedResolved.failed, 4.5);
  }

  const h2Tone = h2Color || finalMuted || finalHeading;
  const h3Tone = h3Color || finalMuted || finalHeading;

  const font = resolveLandingFont(c.fontFamily);
  const pageFontKey = resolveLandingFontKey(c.fontFamily);
  const resolveRoleFont = (
    roleKey: string | undefined,
    fallbackStack: string,
    preferDisplay: boolean
  ): string => {
    if (!roleKey?.trim()) return fallbackStack;
    const resolved = resolveLandingFont(roleKey);
    return preferDisplay ? resolved.display : resolved.body;
  };
  const resolveRoleKey = (roleKey: string | undefined): LandingFontKey =>
    roleKey?.trim() ? resolveLandingFontKey(roleKey) : pageFontKey;

  const roleFontKeys = {
    h1: resolveRoleKey(c.h1FontFamily),
    h2: resolveRoleKey(c.h2FontFamily),
    h3: resolveRoleKey(c.h3FontFamily),
    paragraph: resolveRoleKey(c.bodyFontFamily),
    button: resolveRoleKey(c.buttonFontFamily),
  };

  const fonts: ResolvedLandingFonts = {
    pairingKey: pageFontKey,
    roleKeys: {
      h1: roleFontKeys.h1,
      h2: roleFontKeys.h2,
      h3: roleFontKeys.h3,
      paragraph: roleFontKeys.paragraph,
      button: roleFontKeys.button,
    },
    display: font.display,
    body: font.body,
    h1: resolveRoleFont(c.h1FontFamily, font.display, true),
    h2: resolveRoleFont(c.h2FontFamily, font.display, true),
    h3: resolveRoleFont(c.h3FontFamily, font.display, true),
    paragraph: resolveRoleFont(c.bodyFontFamily, font.body, false),
    button: resolveRoleFont(c.buttonFontFamily, font.body, false),
  };

  const radius = style === 'bold' ? '1.75rem' : style === 'minimal' ? '1rem' : '1.5rem';
  const bannerOutline = bannerOutlineColor || border;
  const bannerOutlineWidth = storedFontSizePx(c.bannerOutlineWidth, 0, 24);
  const buttonRadius = storedFontSizePx(c.buttonRadius, 0, 999);
  const buttonOutlineWidth = storedFontSizePx(c.buttonOutlineWidth, 0, 12);

  const buttonShadowPreset = c.buttonShadow;
  const buttonShadowCss =
    buttonShadowPreset === 'none'
      ? 'none'
      : buttonShadowPreset === 'soft'
        ? `0 2px 10px color-mix(in srgb, ${buttonFill} 22%, transparent)`
        : buttonShadowPreset === 'strong'
          ? `0 10px 36px color-mix(in srgb, ${buttonFill} 48%, transparent), 0 2px 0 rgba(0,0,0,0.06)`
          : buttonShadowPreset === 'medium'
            ? `0 4px 20px color-mix(in srgb, ${buttonFill} 35%, transparent)`
            : undefined;

  const h1FontSize = storedFontSizePx(c.h1FontSize, 20, 96);
  const h2FontSize = storedFontSizePx(c.h2FontSize, 14, 64);
  const bodyFontSize = storedFontSizePx(c.bodyFontSize, 12, 28);
  const smallFontSize = storedFontSizePx(c.smallFontSize, 10, 20);
  const h1FontSizeMobile = storedFontSizePx(c.h1FontSizeMobile, 16, 72);
  const h2FontSizeMobile = storedFontSizePx(c.h2FontSizeMobile, 12, 48);
  const h3FontSize = storedFontSizePx(c.h3FontSize, 10, 40) ?? smallFontSize;
  const h3FontSizeMobile = storedFontSizePx(c.h3FontSizeMobile, 10, 32);
  const bodyFontSizeMobile = storedFontSizePx(c.bodyFontSizeMobile, 11, 24);
  const buttonFontSize = storedFontSizePx(c.buttonFontSize, 10, 28);
  const buttonFontSizeMobile = storedFontSizePx(c.buttonFontSizeMobile, 10, 24);

  const tokens: ResolvedLandingTokens = {
    primary,
    secondary,
    accentReadable: buttonColor || accentReadable,
    accentText,
    accentChipBg,
    success,
    danger,
    onPrimary: resolvedOnPrimary,
    buttonFill,
    onButton,
    buttonText,
    pageBg,
    pageBgSolid,
    surface: surfaceBg,
    surfaceMuted: surfaceMutedBg,
    text: finalText,
    textMuted: finalMuted,
    heading: finalHeading,
    h2: h2Tone,
    h3: h3Tone,
    icon: iconTone,
    link: linkTone,
    border,
    headerBg,
    footerBg,
    glassBg: surfaces.glassBg,
    glassBorder: surfaces.glassBorder,
    shadow: surfaces.cardShadow,
    shadowHover: isDark
      ? '0 24px 48px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255,255,255,0.06)'
      : '0 24px 48px rgba(15, 23, 42, 0.14), 0 0 0 1px rgba(15, 23, 42, 0.04)',
    glow: `color-mix(in srgb, ${primary} 35%, transparent)`,
    radius,
    bannerOutline,
    bannerOutlineWidth: `${bannerOutlineWidth ?? 1}px`,
    buttonRadius: buttonRadius != null ? `${buttonRadius}px` : undefined,
    buttonOutlineWidth: buttonOutlineWidth != null ? `${buttonOutlineWidth}px` : undefined,
    buttonOutlineColor: buttonOutlineColor || undefined,
    buttonShadow: buttonShadowCss,
  };

  const sizes = {
    h1: h1FontSize ? `${h1FontSize}px` : undefined,
    h1Mobile: h1FontSizeMobile ? `${h1FontSizeMobile}px` : undefined,
    h2: h2FontSize ? `${h2FontSize}px` : undefined,
    h2Mobile: h2FontSizeMobile ? `${h2FontSizeMobile}px` : undefined,
    h3: h3FontSize ? `${h3FontSize}px` : undefined,
    h3Mobile: h3FontSizeMobile ? `${h3FontSizeMobile}px` : undefined,
    body: bodyFontSize ? `${bodyFontSize}px` : undefined,
    bodyMobile: bodyFontSizeMobile ? `${bodyFontSizeMobile}px` : undefined,
    small: smallFontSize ? `${smallFontSize}px` : undefined,
    button: buttonFontSize ? `${buttonFontSize}px` : undefined,
    buttonMobile: buttonFontSizeMobile ? `${buttonFontSizeMobile}px` : undefined,
  };

  const cssVars = buildCssVars(tokens, fonts, c, sizes, roleFontKeys);

  return {
    isDark,
    mode,
    style,
    templateId,
    fonts,
    tokens,
    contrastWarnings,
    cssVars,
    customization: c,
  };
}

/** Human summary for dock / save: unique colour roles with contrast issues. */
export function contrastWarningSummary(warnings: readonly ContrastWarning[]): string | null {
  if (!warnings.length) return null;
  const ticketRow = warnings.find((w) => w.message === TICKET_ROW_CONTRAST_MSG);
  if (ticketRow) return TICKET_ROW_CONTRAST_MSG;
  const unique = new Set(
    warnings.map((w) => w.token.replace(/:surface$/, '').replace(/:.*$/, ''))
  );
  const n = unique.size;
  if (!n) return null;
  return n === 1 ? '1 colour is hard to read' : `${n} colours are hard to read`;
}

/** Thin wrapper — prefer resolveLandingDesign / useLandingDesign. */
export function landingCssVars(
  customization: LandingCustomizationInput,
  templateId?: string | null
): CSSProperties {
  return resolveLandingDesign(customization, templateId).cssVars;
}

/** Memoised resolver for public landing, checkout, gate and preview. */
export function useLandingDesign(
  event: Pick<Event, 'customization' | 'templateId'> | null | undefined
): ResolvedLandingDesign {
  return useMemo(
    () => resolveLandingDesign(event?.customization, event?.templateId),
    [event?.customization, event?.templateId]
  );
}

/** @deprecated Prefer resolveLandingDesign(...).isDark — kept for temporary re-exports. */
export function landingToneIsDark(
  customization: LandingCustomizationInput,
  templateId?: string | null
): boolean {
  return resolveLandingDesign(customization, templateId).isDark;
}

/** @deprecated Prefer resolveLandingDesign(...).mode / .isDark */
export function resolveDisplayMode(
  customization: LandingCustomizationInput,
  templateId?: string | null
): { mode: LandingDisplayMode; isDark: boolean } {
  const resolved = resolveLandingDesign(customization, templateId);
  return { mode: resolved.mode, isDark: resolved.isDark };
}
