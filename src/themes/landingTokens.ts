import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import type { Event, LandingDisplayMode, LandingStyle } from '../types';
import type { LayoutTemplateId } from '../templates/templates';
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
  readableAccent,
} from './color';
import {
  EVENT_THEMES,
  isEventThemeId,
  isLegacyLandingCustomization,
  resolveEventTheme,
  resolveLegacyEventTheme,
  type LandingCustomizationInput,
} from './eventThemes';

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
  pageBackground: ['--landing-page-bg'],
  surface: ['--landing-surface'],
  surfaceMuted: ['--landing-surface-muted'],
  border: ['--landing-border'],
  text: ['--landing-text', '--landing-p-color'],
  mutedText: ['--landing-text-muted'],
  heading: ['--landing-heading', '--landing-h1-color'],
  accent: ['--landing-accent', '--landing-accent-readable', '--primary'],
  buttonFill: ['--landing-button'],
  buttonText: ['--landing-button-text', '--landing-on-button'],
  buttonRadius: ['--landing-button-radius'],
  displayFont: ['--landing-font-display', '--landing-h1-font'],
  bodyFont: ['--landing-font-body', '--landing-body-font', '--landing-p-font'],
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
  'h1Size',
  'h1SizeMobile',
  'h2Size',
  'h2SizeMobile',
  'bodySize',
  'bodySizeMobile',
  'link',
  'icon',
] as const;

const ADVANCED_SHARED: readonly DesignControl[] = [
  'bannerOutline',
  'buttonOutline',
  'buttonShadow',
  'underline',
] as const;

function caps(...extra: DesignControl[]): ReadonlySet<DesignControl> {
  return new Set<DesignControl>([...CORE_DESIGN_CONTROLS, ...extra]);
}

/**
 * Which design-dock controls each layout reads.
 * Advanced extras are declared even when optional so the dock can hide unsupported ones later.
 */
export const TEMPLATE_CAPABILITIES: Record<LayoutTemplateId, ReadonlySet<DesignControl>> = {
  'template-2': caps(...ADVANCED_SHARED),
  'template-5': caps(...ADVANCED_SHARED),
  'template-6': caps(...ADVANCED_SHARED),
  'template-7': caps(...ADVANCED_SHARED),
  'template-8': caps(...ADVANCED_SHARED),
  'template-10': caps(...ADVANCED_SHARED),
  'template-11': caps('buttonShadow', 'underline'),
  'template-12': caps('buttonShadow', 'underline'),
};

/** CSS file stem → layout template id(s) for the token check script. */
export const TEMPLATE_STYLE_FILES: Record<string, LayoutTemplateId[]> = {
  'landing-premium': ['template-2', 'template-5'],
  'landing-showcase': ['template-2'],
  'landing-arena': ['template-6'],
  'landing-arena-nova': ['template-10'],
  'landing-spotlight': ['template-7'],
  'landing-gather': ['template-8'],
  'landing-pulse': ['template-11', 'template-12'],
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
  pairingKey: string;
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
  isLegacy: boolean;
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
  min: number
): void {
  const ratio = contrastRatio(fg, bg);
  if (ratio === null || ratio >= min) return;
  warnings.push({
    token,
    fg,
    bg,
    ratio,
    min,
    message: `Low contrast ${ratio.toFixed(1)}:1, hard to read`,
  });
}

/**
 * Maps stored customization to what the public landing should render.
 * Missing design fields fall back to the selected template's defaults.
 * Decide legacy from the RAW input before calling this (eventCategory may be filled).
 */
export function normalizeLandingCustomization(
  customization: LandingCustomizationInput,
  templateId?: string | null
): NonNullable<LandingCustomizationInput> {
  const category = resolveEventCategory(
    isEventCategoryId(customization?.eventCategory) ? customization.eventCategory : 'default'
  );
  const defaults = resolveTemplateDesignDefaults(templateId);
  const legacy = isLegacyLandingCustomization(customization);

  if (legacy) {
    const landingStyle = customization?.landingStyle;
    return {
      ...(customization ?? {}),
      themeId: isEventThemeId(customization?.themeId) ? customization.themeId : 'minimal',
      eventCategory: 'default',
      primaryColor: storedHexColor(customization?.primaryColor) ?? defaults.primaryColor,
      secondaryColor: storedHexColor(customization?.secondaryColor) ?? defaults.secondaryColor,
      fontFamily: customization?.fontFamily?.trim()
        ? resolveLandingFontKey(customization.fontFamily)
        : defaults.fontFamily,
      landingStyle:
        landingStyle === 'minimal' || landingStyle === 'bold' || landingStyle === 'glass'
          ? landingStyle
          : defaults.landingStyle,
      displayMode:
        customization?.displayMode === 'light' ||
        customization?.displayMode === 'dark' ||
        customization?.displayMode === 'auto'
          ? customization.displayMode
          : defaults.displayMode,
    };
  }

  return {
    ...(customization ?? {}),
    themeId: 'minimal',
    eventCategory: category.id,
    primaryColor: customization?.primaryColor ?? defaults.primaryColor,
    secondaryColor: customization?.secondaryColor ?? defaults.secondaryColor,
    fontFamily: customization?.fontFamily ?? defaults.fontFamily,
    landingStyle:
      customization?.landingStyle === 'minimal' ||
      customization?.landingStyle === 'bold' ||
      customization?.landingStyle === 'glass'
        ? customization.landingStyle
        : defaults.landingStyle,
    displayMode:
      customization?.displayMode === 'light' ||
      customization?.displayMode === 'dark' ||
      customization?.displayMode === 'auto'
        ? customization.displayMode
        : defaults.displayMode,
  };
}

function resolveModeAndTone(
  c: NonNullable<LandingCustomizationInput>,
  templateId: string | null | undefined,
  isLegacy: boolean,
  raw: LandingCustomizationInput
): { mode: LandingDisplayMode; isDark: boolean } {
  const mode: LandingDisplayMode =
    c.displayMode === 'light' || c.displayMode === 'dark' ? c.displayMode : 'auto';

  if (mode === 'dark') return { mode, isDark: true };
  if (mode === 'light') return { mode, isDark: false };

  // auto → template default (or legacy theme native tone)
  const templateDefault = resolveTemplateDesignDefaults(templateId).displayMode;
  if (templateDefault === 'dark') return { mode, isDark: true };
  if (templateDefault === 'light') return { mode, isDark: false };

  if (isLegacy) {
    return { mode, isDark: resolveLegacyEventTheme(raw).ui.isDark };
  }
  return { mode, isDark: EVENT_THEMES.minimal.ui.isDark };
}

function resolveLandingStyle(c: NonNullable<LandingCustomizationInput>): LandingStyle {
  return c.landingStyle === 'minimal' || c.landingStyle === 'bold' ? c.landingStyle : 'glass';
}

function generatedDarkSurfaces(primary: string, secondary?: string): LandingSurfaces {
  const accent = secondary || primary;
  return {
    isDark: true,
    pageBg: `radial-gradient(ellipse 70% 50% at 50% -10%, color-mix(in srgb, ${primary} 24%, transparent) 0%, transparent 60%), linear-gradient(165deg, color-mix(in srgb, ${accent} 18%, ${TURNOUT_BRAND.teal900}) 0%, color-mix(in srgb, ${primary} 16%, ${TURNOUT_BRAND.teal700}) 52%, ${TURNOUT_BRAND.teal800} 100%)`,
    pageBgSolid: TURNOUT_BRAND.teal900,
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
  return {
    isDark: false,
    pageBg: `radial-gradient(ellipse 90% 60% at 50% -8%, color-mix(in srgb, ${primary} 12%, transparent) 0%, transparent 55%), linear-gradient(180deg, #fafaf9 0%, color-mix(in srgb, ${accent} 6%, #f1f5f9) 48%, #eef2f7 100%)`,
    pageBgSolid: '#fafaf9',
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
  isDark: boolean,
  isLegacy: boolean,
  raw: LandingCustomizationInput
): LandingSurfaces {
  const theme = resolveEventTheme(c);
  const primary = c.primaryColor || theme.primary;
  const secondary = c.secondaryColor || theme.secondary;

  if (isLegacy) {
    const legacyTheme = resolveLegacyEventTheme(raw);
    const themeIsDark = legacyTheme.ui.isDark;
    if (isDark === themeIsDark) {
      const landing = legacyTheme.landing;
      return {
        isDark,
        pageBg: landing.pageBg,
        pageBgSolid: themeIsDark ? '#0f172a' : '#ecfdf5',
        surfaceBg: landing.surfaceBg,
        surfaceMutedBg: landing.surfaceMutedBg,
        text: landing.text,
        textMuted: landing.textMuted,
        borderColor: landing.borderColor,
        cardShadow: landing.cardShadow,
        glassBg: themeIsDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.72)',
        glassBorder: themeIsDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.65)',
      };
    }
    return isDark ? generatedDarkSurfaces(primary, secondary) : generatedLightSurfaces(primary, secondary);
  }

  const themeIsDark = theme.ui.isDark;
  const tinted = isDark ? generatedDarkSurfaces(primary, secondary) : generatedLightSurfaces(primary, secondary);

  if (isDark === themeIsDark) {
    const landing = theme.landing;
    return {
      ...tinted,
      // Prefer tinted page (brand-aware); keep text/border from theme landing for native tone.
      pageBg: isDark ? tinted.pageBg : tinted.pageBg,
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
    ['--landing-on-primary' as string]: tokens.onPrimary,
    ['--landing-button' as string]: tokens.buttonFill,
    ['--landing-on-button' as string]: tokens.onButton,
    ['--landing-button-text' as string]: tokens.buttonText,
    ['--landing-page-bg' as string]: tokens.pageBg,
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
  const isLegacy = isLegacyLandingCustomization(customization);
  const c = normalizeLandingCustomization(customization, templateId);
  const { mode, isDark } = resolveModeAndTone(c, templateId, isLegacy, customization);
  const style = resolveLandingStyle(c);
  const theme = resolveEventTheme(c);
  const primary = c.primaryColor || theme.primary;
  const secondary = c.secondaryColor || theme.secondary;

  const surfaces = applyStyleOverrides(
    style,
    resolveLandingSurfaces(c, isDark, isLegacy, customization),
    primary
  );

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
  // Primary-on for accent chips when no custom button colour
  let resolvedOnPrimary = buttonColor ? onButton : onPrimary;
  if (!buttonColor && (contrastRatio(resolvedOnPrimary, primary) ?? 0) < 4.5) {
    const adjustedPrimaryFill = ensureContrast(primary, resolvedOnPrimary, 4.5);
    // Keep --primary as organiser/template primary; only adjust on-primary text.
    resolvedOnPrimary = ensureContrast(resolvedOnPrimary, primary, 4.5);
    void adjustedPrimaryFill;
  }

  const surfaceBg = surfaceColor || surfaces.surfaceBg;
  const surfaceMutedBg = surfaceMutedColor || surfaces.surfaceMutedBg;
  const textColor = bodyTextColor || surfaces.text;
  const textMuted = mutedTextColor || surfaces.textMuted;
  const heading = headingColor || textColor;
  const border = borderColor || surfaces.borderColor;
  const headerBg = headerBgColor || surfaceBg;
  const footerBg = footerBgColor || `color-mix(in srgb, ${surfaceBg} 55%, transparent)`;
  const h2Tone = h2Color || textMuted || heading;
  const h3Tone = h3Color || textMuted || heading;
  const buttonText = buttonTextColor || onButton;

  const defaultLink = readableAccent(primary, secondary, pageBgSolid, isDark);
  const iconTone = iconColor || defaultLink;
  const linkTone = linkColor || defaultLink;

  if (bodyTextColor) pushWarning(contrastWarnings, 'bodyTextColor', bodyTextColor, pageBgSolid, 4.5);
  if (headingColor) pushWarning(contrastWarnings, 'headingColor', headingColor, pageBgSolid, 3);
  if (mutedTextColor) pushWarning(contrastWarnings, 'mutedTextColor', mutedTextColor, pageBgSolid, 4.5);
  if (iconColor) pushWarning(contrastWarnings, 'iconColor', iconColor, pageBgSolid, 3);
  if (linkColor) pushWarning(contrastWarnings, 'linkColor', linkColor, pageBgSolid, 3);

  // Defaults must pass — nudge default body/heading text if generated surfaces fail (rare).
  let finalText = textColor;
  let finalHeading = heading;
  let finalMuted = textMuted;
  if (!bodyTextColor && (contrastRatio(finalText, pageBgSolid) ?? 99) < 4.5) {
    finalText = ensureContrast(finalText, pageBgSolid, 4.5);
  }
  if (!headingColor && (contrastRatio(finalHeading, pageBgSolid) ?? 99) < 3) {
    finalHeading = ensureContrast(finalHeading, pageBgSolid, 3);
  }
  if (!mutedTextColor && (contrastRatio(finalMuted, pageBgSolid) ?? 99) < 4.5) {
    finalMuted = ensureContrast(finalMuted, pageBgSolid, 4.5);
  }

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
    isLegacy,
    templateId,
    fonts,
    tokens,
    contrastWarnings,
    cssVars,
    customization: c,
  };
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
