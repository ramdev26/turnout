import { useEffect, useMemo } from 'react';
import type { LandingDesignValue } from './landingDesign.types';
import type { LandingStyle } from '../types';
import { loadLandingFont, resolveLandingFont, resolveLandingFontKey } from './landingFonts';
import { EVENT_THEMES, type CreateThemeUI, type EventThemeId } from './eventThemes';
import { resolveLandingDesign } from './landingTokens';

/** @deprecated Import companionSecondaryColor from './color' instead. */
export { companionSecondaryColor } from './color';

export function uiIsDark(displayMode: LandingDesignValue['displayMode'], fallbackIsDark: boolean): boolean {
  if (displayMode === 'dark') return true;
  if (displayMode === 'light') return false;
  return fallbackIsDark;
}

function optionalFontKey(value: string | undefined) {
  return value ? resolveLandingFontKey(value) : undefined;
}

export function landingCustomizationFromDesign(
  design: LandingDesignValue,
  themeId: EventThemeId = 'minimal'
) {
  return {
    themeId,
    eventCategory: design.eventCategory,
    primaryColor: design.primaryColor,
    secondaryColor: design.secondaryColor,
    fontFamily: design.fontFamily,
    displayMode: design.displayMode,
    landingStyle: design.landingStyle,
    buttonColor: design.buttonColor || undefined,
    headingColor: design.headingColor || undefined,
    bodyTextColor: design.bodyTextColor || undefined,
    mutedTextColor: design.mutedTextColor || undefined,
    pageBackgroundColor: design.pageBackgroundColor || undefined,
    surfaceColor: design.surfaceColor || undefined,
    surfaceMutedColor: design.surfaceMutedColor || undefined,
    borderColor: design.borderColor || undefined,
    headerBgColor: design.headerBgColor || undefined,
    footerBgColor: design.footerBgColor || undefined,
    h2Color: design.h2Color || undefined,
    h3Color: design.h3Color || undefined,
    buttonTextColor: design.buttonTextColor || undefined,
    iconColor: design.iconColor || undefined,
    linkColor: design.linkColor || undefined,
    bannerOutlineColor: design.bannerOutlineColor || undefined,
    bannerOutlineWidth: design.bannerOutlineWidth ?? undefined,
    h1FontFamily: optionalFontKey(design.h1FontFamily),
    h2FontFamily: optionalFontKey(design.h2FontFamily),
    h3FontFamily: optionalFontKey(design.h3FontFamily),
    bodyFontFamily: optionalFontKey(design.bodyFontFamily),
    buttonFontFamily: optionalFontKey(design.buttonFontFamily),
    h1FontSize: design.h1FontSize || undefined,
    h2FontSize: design.h2FontSize || undefined,
    bodyFontSize: design.bodyFontSize || undefined,
    smallFontSize: design.smallFontSize || undefined,
    h1FontSizeMobile: design.h1FontSizeMobile || undefined,
    h2FontSizeMobile: design.h2FontSizeMobile || undefined,
    h3FontSize: design.h3FontSize || undefined,
    h3FontSizeMobile: design.h3FontSizeMobile || undefined,
    bodyFontSizeMobile: design.bodyFontSizeMobile || undefined,
    buttonFontSize: design.buttonFontSize || undefined,
    buttonFontSizeMobile: design.buttonFontSizeMobile || undefined,
    h1Bold: design.h1Bold || undefined,
    h1Italic: design.h1Italic || undefined,
    h1Underline: design.h1Underline || undefined,
    h2Bold: design.h2Bold || undefined,
    h2Italic: design.h2Italic || undefined,
    h2Underline: design.h2Underline || undefined,
    bodyBold: design.bodyBold || undefined,
    bodyItalic: design.bodyItalic || undefined,
    bodyUnderline: design.bodyUnderline || undefined,
    smallBold: design.smallBold || undefined,
    smallItalic: design.smallItalic || undefined,
    smallUnderline: design.smallUnderline || undefined,
    h3Bold: design.h3Bold || undefined,
    h3Italic: design.h3Italic || undefined,
    h3Underline: design.h3Underline || undefined,
    buttonTextBold: design.buttonTextBold || undefined,
    buttonTextItalic: design.buttonTextItalic || undefined,
    buttonTextUnderline: design.buttonTextUnderline || undefined,
    buttonRadius: design.buttonRadius ?? undefined,
    buttonOutlineWidth: design.buttonOutlineWidth ?? undefined,
    buttonOutlineColor: design.buttonOutlineColor || undefined,
    buttonShadow: design.buttonShadow || undefined,
  };
}

/** Derive CreateThemeUI fields from the shared --landing-* vars (no parallel palette). */
function createThemeUiFromLandingVars(baseUi: CreateThemeUI, isDark: boolean, style: LandingStyle): CreateThemeUI {
  const cardBorder =
    style === 'bold'
      ? 'color-mix(in srgb, var(--primary) 42%, var(--landing-border))'
      : 'var(--landing-border)';

  return {
    ...baseUi,
    pageBg: 'var(--landing-page-bg)',
    headerBg: 'color-mix(in srgb, var(--landing-page-bg-solid) 62%, var(--landing-surface) 38%)',
    footerBg: 'color-mix(in srgb, var(--landing-page-bg-solid) 68%, var(--landing-surface) 32%)',
    borderColor: cardBorder,
    cardBg: style === 'glass' ? undefined : 'var(--landing-surface)',
    cardMutedBg: 'var(--landing-surface-muted)',
    fieldBg: 'color-mix(in srgb, var(--landing-surface) 76%, transparent)',
    pillBg: 'color-mix(in srgb, var(--landing-surface) 78%, transparent)',
    accent: 'var(--landing-button)',
    accentOn: 'var(--landing-on-button)',
    accentHover: 'color-mix(in srgb, var(--landing-button) 84%, black)',
    accentSoft: 'color-mix(in srgb, var(--landing-button) 18%, transparent)',
    text: 'var(--landing-text)',
    textMuted: 'var(--landing-text-muted)',
    textSubtle: 'color-mix(in srgb, var(--landing-text-muted) 70%, var(--landing-text) 30%)',
    dotActive: 'var(--landing-button)',
    dotInactive: 'color-mix(in srgb, var(--landing-text-muted) 45%, transparent)',
    lineDashed: 'color-mix(in srgb, var(--landing-border) 72%, transparent)',
    bannerFrame: baseUi.bannerFrame,
    bannerPlaceholder: baseUi.bannerPlaceholder,
    isDark,
  };
}

export function organizerPanelClassName(landingStyle: LandingStyle): string {
  if (landingStyle === 'glass') return 'landing-glass';
  if (landingStyle === 'bold') return 'landing-card-premium';
  return 'landing-surface-minimal';
}

export function organizerCardStyle(ui: CreateThemeUI, landingStyle: LandingStyle) {
  if (landingStyle === 'glass') {
    return { borderColor: ui.borderColor };
  }
  return {
    backgroundColor: ui.cardBg,
    borderColor: ui.borderColor,
    ...(landingStyle === 'bold' ? { boxShadow: 'var(--landing-shadow)' as const } : {}),
  };
}

export function useOrganizerLiveDesign(design: LandingDesignValue, themeId: EventThemeId = 'minimal') {
  const baseUi = EVENT_THEMES[themeId]?.ui || EVENT_THEMES.minimal.ui;

  useEffect(() => {
    loadLandingFont(design.fontFamily);
    const roleFonts = [
      design.h1FontFamily,
      design.h2FontFamily,
      design.h3FontFamily,
      design.bodyFontFamily,
      design.buttonFontFamily,
    ];
    for (const key of roleFonts) {
      if (key) loadLandingFont(key);
    }
  }, [
    design.fontFamily,
    design.h1FontFamily,
    design.h2FontFamily,
    design.h3FontFamily,
    design.bodyFontFamily,
    design.buttonFontFamily,
  ]);

  const resolved = useMemo(
    () => resolveLandingDesign(landingCustomizationFromDesign(design, themeId), design.templateId),
    [design, themeId]
  );

  const ui = useMemo(
    () => createThemeUiFromLandingVars(baseUi, resolved.isDark, design.landingStyle),
    [baseUi, resolved.isDark, design.landingStyle]
  );
  const fonts = useMemo(() => resolveLandingFont(design.fontFamily), [design.fontFamily]);
  const panelClass = useMemo(() => organizerPanelClassName(design.landingStyle), [design.landingStyle]);
  const cardStyle = useMemo(() => organizerCardStyle(ui, design.landingStyle), [ui, design.landingStyle]);
  const cardMutedStyle = useMemo(
    () => ({ backgroundColor: ui.cardMutedBg, borderColor: ui.borderColor }),
    [ui]
  );

  return {
    ui,
    landingVars: resolved.cssVars,
    titleFont: fonts.display,
    bodyFont: fonts.body,
    panelClass,
    cardStyle,
    cardMutedStyle,
    design: resolved,
  };
}
