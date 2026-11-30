import type { Event } from '../types';
import { isEventCategoryId } from './eventCategories';
import { TURNOUT_APP_PAGE_BG, TURNOUT_BRAND } from './brandColors';
import type { TemplateId } from '../templates/templates';

export type EventThemeId = 'minimal' | 'neo-green' | 'midnight' | 'sunset';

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
  'neo-green': {
    id: 'neo-green',
    name: 'Neo Green',
    primary: '#34d399',
    secondary: '#10b981',
    templateId: 'template-2',
    ui: {
      pageBg: 'linear-gradient(180deg, #ecfdf5 0%, #d1fae5 42%, #f0fdf4 100%)',
      headerBg: 'rgba(255,255,255,0.82)',
      footerBg: 'rgba(236,253,245,0.95)',
      borderColor: '#a7f3d0',
      cardBg: 'rgba(255,255,255,0.88)',
      cardMutedBg: 'rgba(236,253,245,0.75)',
      fieldBg: 'rgba(255,255,255,0.92)',
      pillBg: 'rgba(255,255,255,0.9)',
      accent: '#059669',
      accentHover: '#047857',
      accentOn: '#ffffff',
      accentSoft: 'rgba(5,150,105,0.15)',
      text: '#064e3b',
      textMuted: '#047857',
      textSubtle: '#0d9488',
      dotActive: '#059669',
      dotInactive: '#86efac',
      lineDashed: '#6ee7b7',
      bannerFrame: 'border-emerald-200 bg-emerald-50/90 hover:border-emerald-300',
      bannerPlaceholder: 'text-emerald-800',
      isDark: false,
    },
    landing: {
      pageBg: 'linear-gradient(180deg, #ecfdf5 0%, #d1fae5 42%, #f0fdf4 100%)',
      surfaceBg: 'rgba(255,255,255,0.92)',
      surfaceMutedBg: 'rgba(236,253,245,0.85)',
      text: '#064e3b',
      textMuted: '#047857',
      borderColor: '#a7f3d0',
      cardShadow: '0 14px 40px rgba(5, 150, 105, 0.12)',
    },
  },
  midnight: {
    id: 'midnight',
    name: 'Midnight',
    primary: '#818cf8',
    secondary: '#a78bfa',
    templateId: 'template-2',
    ui: {
      pageBg: 'linear-gradient(160deg, #0f172a 0%, #1e1b4b 48%, #4c1d95 100%)',
      headerBg: 'rgba(15,23,42,0.75)',
      footerBg: 'rgba(15,23,42,0.88)',
      borderColor: 'rgba(129,140,248,0.35)',
      cardBg: 'rgba(255,255,255,0.07)',
      cardMutedBg: 'rgba(255,255,255,0.05)',
      fieldBg: 'rgba(255,255,255,0.08)',
      pillBg: 'rgba(255,255,255,0.08)',
      accent: '#818cf8',
      accentHover: '#6366f1',
      accentOn: '#ffffff',
      accentSoft: 'rgba(129,140,248,0.22)',
      text: '#f8fafc',
      textMuted: '#c7d2fe',
      textSubtle: '#a5b4fc',
      dotActive: '#a5b4fc',
      dotInactive: 'rgba(255,255,255,0.35)',
      lineDashed: 'rgba(165,180,252,0.45)',
      bannerFrame: 'border-indigo-400/40 bg-indigo-950/40 hover:border-indigo-300/60',
      bannerPlaceholder: 'text-indigo-100',
      isDark: true,
    },
    landing: {
      pageBg: 'linear-gradient(160deg, #0f172a 0%, #1e1b4b 48%, #4c1d95 100%)',
      surfaceBg: 'rgba(15,23,42,0.65)',
      surfaceMutedBg: 'rgba(255,255,255,0.06)',
      text: '#f8fafc',
      textMuted: '#c7d2fe',
      borderColor: 'rgba(129,140,248,0.35)',
      cardShadow: '0 14px 40px rgba(15, 23, 42, 0.45)',
    },
  },
  sunset: {
    id: 'sunset',
    name: 'Sunset',
    primary: '#f97316',
    secondary: '#ec4899',
    templateId: 'template-2',
    ui: {
      pageBg: 'linear-gradient(165deg, #fff7ed 0%, #ffedd5 38%, #fce7f3 78%, #fdf2f8 100%)',
      headerBg: 'rgba(255,255,255,0.85)',
      footerBg: 'rgba(255,247,237,0.95)',
      borderColor: '#fdba74',
      cardBg: 'rgba(255,255,255,0.9)',
      cardMutedBg: 'rgba(255,237,213,0.65)',
      fieldBg: 'rgba(255,255,255,0.92)',
      pillBg: 'rgba(255,255,255,0.9)',
      accent: '#ea580c',
      accentHover: '#c2410c',
      accentOn: '#ffffff',
      accentSoft: 'rgba(234,88,12,0.14)',
      text: '#7c2d12',
      textMuted: '#c2410c',
      textSubtle: '#db2777',
      dotActive: '#ea580c',
      dotInactive: '#fdba74',
      lineDashed: '#fb923c',
      bannerFrame: 'border-orange-200 bg-orange-50/80 hover:border-orange-300',
      bannerPlaceholder: 'text-orange-900',
      isDark: false,
    },
    landing: {
      pageBg: 'linear-gradient(165deg, #fff7ed 0%, #ffedd5 38%, #fce7f3 78%, #fdf2f8 100%)',
      surfaceBg: 'rgba(255,255,255,0.94)',
      surfaceMutedBg: 'rgba(255,237,213,0.55)',
      text: '#7c2d12',
      textMuted: '#9a3412',
      borderColor: '#fdba74',
      cardShadow: '0 14px 40px rgba(234, 88, 12, 0.12)',
    },
  },
};

export const EVENT_THEME_IDS = Object.keys(EVENT_THEMES) as EventThemeId[];

export function isEventThemeId(value: string | undefined | null): value is EventThemeId {
  return !!value && value in EVENT_THEMES;
}

/** Loosely-typed customization input; landing helpers only read a subset. */
export type LandingCustomizationInput = Partial<Event['customization']> | undefined;

/** Events created before event categories — keep their saved palette when present. */
export function isLegacyLandingCustomization(customization: LandingCustomizationInput): boolean {
  return !isEventCategoryId(customization?.eventCategory);
}

/** Theme resolution used for older events (themeId + historic accent colours). */
export function resolveLegacyEventTheme(customization: LandingCustomizationInput): EventThemeDefinition {
  const themeId = customization?.themeId;
  if (isEventThemeId(themeId)) {
    return EVENT_THEMES[themeId];
  }

  const primary = customization?.primaryColor?.toLowerCase();
  if (primary === '#34d399' || primary === '#10b981' || primary === '#059669') {
    return EVENT_THEMES['neo-green'];
  }
  if (primary === '#818cf8' || primary === '#4f46e5' || primary === '#7c3aed') {
    return EVENT_THEMES.midnight;
  }
  if (primary === '#f97316' || primary === '#ec4899' || primary === '#ea580c') {
    return EVENT_THEMES.sunset;
  }

  return EVENT_THEMES.minimal;
}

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
