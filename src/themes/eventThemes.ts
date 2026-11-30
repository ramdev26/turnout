import type { Event } from '../types';
import { TURNOUT_APP_PAGE_BG, TURNOUT_BRAND } from './brandColors';
import type { TemplateId } from '../templates/templates';

/** Active create-flow / app-chrome theme ids. Legacy neo-green/midnight/sunset live only in migrateLegacyLanding. */
export type EventThemeId = 'minimal';

export type CreateThemeUI = {
  pageBg: string;
  headerBg: string;
  footerBg: string;
  borderColor: string;
  cardBg: string;
  cardMutedBg: string;
  fieldBg: string;
  pillBg: string;
  accent: string;
  accentHover: string;
  accentOn: string;
  accentSoft: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  dotActive: string;
  dotInactive: string;
  lineDashed: string;
  bannerFrame: string;
  bannerPlaceholder: string;
  isDark: boolean;
};

export type LandingThemeUI = {
  pageBg: string;
  surfaceBg: string;
  surfaceMutedBg: string;
  text: string;
  textMuted: string;
  borderColor: string;
  cardShadow: string;
};

export type EventThemeDefinition = {
  id: EventThemeId;
  name: string;
  primary: string;
  secondary: string;
  templateId: TemplateId;
  ui: CreateThemeUI;
  landing: LandingThemeUI;
};

export const EVENT_THEMES: Record<EventThemeId, EventThemeDefinition> = {
  minimal: {
    id: 'minimal',
    name: 'Minimal',
    primary: TURNOUT_BRAND.teal700,
    secondary: TURNOUT_BRAND.lime500,
    templateId: 'template-2',
    ui: {
      pageBg: TURNOUT_APP_PAGE_BG,
      headerBg: 'rgba(5, 46, 48, 0.88)',
      footerBg: 'rgba(5, 46, 48, 0.94)',
      borderColor: TURNOUT_BRAND.limeLine,
      cardBg: 'rgba(255, 255, 255, 0.06)',
      cardMutedBg: 'rgba(255, 255, 255, 0.04)',
      fieldBg: 'rgba(255, 255, 255, 0.08)',
      pillBg: 'rgba(255, 255, 255, 0.07)',
      accent: TURNOUT_BRAND.lime500,
      accentHover: TURNOUT_BRAND.lime400,
      accentOn: TURNOUT_BRAND.ink,
      accentSoft: TURNOUT_BRAND.limeSoft,
      text: TURNOUT_BRAND.text,
      textMuted: TURNOUT_BRAND.textMuted,
      textSubtle: TURNOUT_BRAND.textSubtle,
      dotActive: TURNOUT_BRAND.lime500,
      dotInactive: 'rgba(147, 181, 183, 0.35)',
      lineDashed: 'rgba(147, 181, 183, 0.45)',
      bannerFrame: 'border-teal-400/30 bg-teal-950/40 hover:border-lime-400/40',
      bannerPlaceholder: 'text-teal-100',
      isDark: true,
    },
    landing: {
      pageBg: TURNOUT_APP_PAGE_BG,
      surfaceBg: 'rgba(255, 255, 255, 0.06)',
      surfaceMutedBg: 'rgba(255, 255, 255, 0.04)',
      text: TURNOUT_BRAND.text,
      textMuted: TURNOUT_BRAND.textMuted,
      borderColor: TURNOUT_BRAND.limeLine,
      cardShadow: '0 18px 44px rgba(5, 46, 48, 0.55)',
    },
  },
};

export const EVENT_THEME_IDS = Object.keys(EVENT_THEMES) as EventThemeId[];

export function isEventThemeId(value: string | undefined | null): value is EventThemeId {
  return !!value && value in EVENT_THEMES;
}

/** Loosely-typed customization input; landing helpers only read a subset. */
export type LandingCustomizationInput = Partial<Event['customization']> | undefined;

/** Public landings always use the Minimal theme definition. */
export function resolveEventTheme(_customization?: LandingCustomizationInput): EventThemeDefinition {
  return EVENT_THEMES.minimal;
}

/* -------------------------------------------------------------------------- */
/* @deprecated re-exports — prefer landingTokens / color / templates directly */
/* -------------------------------------------------------------------------- */

export {
  relativeLuminance,
  isLightHex,
  companionSecondaryColor,
  bestTextOn,
  contrastRatio,
  ensureContrast,
  readableAccent,
} from './color';

export {
  LANDING_TOKEN_CONTRACT,
  CORE_DESIGN_CONTROLS,
  DESIGN_CONTROL_TOKENS,
  TEMPLATE_CAPABILITIES,
  TEMPLATE_STYLE_FILES,
  normalizeLandingCustomization,
  resolveLandingDesign,
  landingCssVars,
  useLandingDesign,
  contrastWarningSummary,
  /** @deprecated Prefer resolveLandingDesign(...).isDark */
  landingToneIsDark,
  /** @deprecated Prefer resolveLandingDesign(...).mode / .isDark */
  resolveDisplayMode,
} from './landingTokens';

export type {
  ContrastWarning,
  DesignControl,
  LandingTokenName,
  ResolvedLandingDesign,
  ResolvedLandingFonts,
  ResolvedLandingTokens,
} from './landingTokens';

export {
  migrateLegacyCustomization,
  detectLegacyLandingThemeId,
  needsLegacyLandingMigration,
  LEGACY_LANDING_THEME_OVERRIDES,
} from './migrateLegacyLanding';

export type { LegacyLandingThemeId, LegacyLandingOverrides } from './migrateLegacyLanding';
