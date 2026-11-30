import type { LandingButtonShadow, LandingDisplayMode, LandingStyle } from '../types';
import type { LayoutTemplateId } from '../templates/templates';
import type { LandingFontKey } from './landingFonts';

export type { LandingButtonShadow };

/** Organizer draft / dock design value (maps onto event.customization). */
export type LandingDesignValue = {
  templateId: LayoutTemplateId;
  eventCategory: string;
  primaryColor: string;
  secondaryColor: string;
  fontFamily: LandingFontKey;
  displayMode: LandingDisplayMode;
  landingStyle: LandingStyle;
  /** Deep colour overrides (optional hex). Empty/undefined uses template-derived tones. */
  buttonColor?: string;
  headingColor?: string;
  bodyTextColor?: string;
  mutedTextColor?: string;
  pageBackgroundColor?: string;
  surfaceColor?: string;
  surfaceMutedColor?: string;
  borderColor?: string;
  headerBgColor?: string;
  footerBgColor?: string;
  /** Typography role colours (H1 = headingColor; P = bodyTextColor). */
  h2Color?: string;
  h3Color?: string;
  buttonTextColor?: string;
  iconColor?: string;
  linkColor?: string;
  /** Main image / event banner outline. */
  bannerOutlineColor?: string;
  bannerOutlineWidth?: number;
  /** Per-role fonts (undefined = same as page fontFamily). */
  h1FontFamily?: LandingFontKey;
  h2FontFamily?: LandingFontKey;
  h3FontFamily?: LandingFontKey;
  bodyFontFamily?: LandingFontKey;
  buttonFontFamily?: LandingFontKey;
  /** Type scale overrides in px. Existing h1/h2/body/small = DESKTOP. */
  h1FontSize?: number;
  h2FontSize?: number;
  bodyFontSize?: number;
  smallFontSize?: number;
  h1FontSizeMobile?: number;
  h2FontSizeMobile?: number;
  h3FontSize?: number;
  h3FontSizeMobile?: number;
  bodyFontSizeMobile?: number;
  buttonFontSize?: number;
  buttonFontSizeMobile?: number;
  /** Per-element type emphasis. */
  h1Bold?: boolean;
  h1Italic?: boolean;
  h1Underline?: boolean;
  h2Bold?: boolean;
  h2Italic?: boolean;
  h2Underline?: boolean;
  bodyBold?: boolean;
  bodyItalic?: boolean;
  bodyUnderline?: boolean;
  smallBold?: boolean;
  smallItalic?: boolean;
  smallUnderline?: boolean;
  h3Bold?: boolean;
  h3Italic?: boolean;
  h3Underline?: boolean;
  buttonTextBold?: boolean;
  buttonTextItalic?: boolean;
  buttonTextUnderline?: boolean;
  /** Button chrome */
  buttonRadius?: number;
  buttonOutlineWidth?: number;
  buttonOutlineColor?: string;
  buttonShadow?: LandingButtonShadow;
};

/** Clears deep customize overrides when resetting to a template. */
export const LANDING_DESIGN_OVERRIDE_RESET: Partial<LandingDesignValue> = {
  buttonColor: undefined,
  headingColor: undefined,
  bodyTextColor: undefined,
  mutedTextColor: undefined,
  pageBackgroundColor: undefined,
  surfaceColor: undefined,
  surfaceMutedColor: undefined,
  borderColor: undefined,
  headerBgColor: undefined,
  footerBgColor: undefined,
  h2Color: undefined,
  h3Color: undefined,
  buttonTextColor: undefined,
  iconColor: undefined,
  linkColor: undefined,
  bannerOutlineColor: undefined,
  bannerOutlineWidth: undefined,
  h1FontFamily: undefined,
  h2FontFamily: undefined,
  h3FontFamily: undefined,
  bodyFontFamily: undefined,
  buttonFontFamily: undefined,
  h1FontSize: undefined,
  h2FontSize: undefined,
  bodyFontSize: undefined,
  smallFontSize: undefined,
  h1FontSizeMobile: undefined,
  h2FontSizeMobile: undefined,
  h3FontSize: undefined,
  h3FontSizeMobile: undefined,
  bodyFontSizeMobile: undefined,
  buttonFontSize: undefined,
  buttonFontSizeMobile: undefined,
  h1Bold: undefined,
  h1Italic: undefined,
  h1Underline: undefined,
  h2Bold: undefined,
  h2Italic: undefined,
  h2Underline: undefined,
  bodyBold: undefined,
  bodyItalic: undefined,
  bodyUnderline: undefined,
  smallBold: undefined,
  smallItalic: undefined,
  smallUnderline: undefined,
  h3Bold: undefined,
  h3Italic: undefined,
  h3Underline: undefined,
  buttonTextBold: undefined,
  buttonTextItalic: undefined,
  buttonTextUnderline: undefined,
  buttonRadius: undefined,
  buttonOutlineWidth: undefined,
  buttonOutlineColor: undefined,
  buttonShadow: undefined,
};

export const STYLE_OPTIONS: { id: LandingStyle; name: string; hint: string }[] = [
  { id: 'glass', name: 'Glass', hint: 'Frosted & layered' },
  { id: 'minimal', name: 'Minimal', hint: 'Flat & clean' },
  { id: 'bold', name: 'Bold', hint: 'Solid & punchy' },
];

export const DISPLAY_OPTIONS: { id: LandingDisplayMode; name: string }[] = [
  { id: 'auto', name: 'Auto' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
];

export { LANDING_LAYOUT_TEMPLATES, isPulseFamilyTemplate } from '../templates/templates';
