import { resolveTemplateDesignDefaults } from '../../../themes/templateDefaults';
import type { LandingDesignValue } from '../../../themes/landingDesign.types';

/** Every LandingDesignValue field that lives under the Advanced section. */
export const ADVANCED_DESIGN_KEYS: readonly (keyof LandingDesignValue)[] = [
  'secondaryColor',
  'surfaceColor',
  'surfaceMutedColor',
  'borderColor',
  'headerBgColor',
  'footerBgColor',
  'headingColor',
  'h2Color',
  'h3Color',
  'bodyTextColor',
  'mutedTextColor',
  'buttonTextColor',
  'iconColor',
  'linkColor',
  'bannerOutlineColor',
  'bannerOutlineWidth',
  'h1FontFamily',
  'h2FontFamily',
  'h3FontFamily',
  'bodyFontFamily',
  'buttonFontFamily',
  'h1FontSize',
  'h2FontSize',
  'h3FontSize',
  'bodyFontSize',
  'smallFontSize',
  'buttonFontSize',
  'h1FontSizeMobile',
  'h2FontSizeMobile',
  'h3FontSizeMobile',
  'bodyFontSizeMobile',
  'buttonFontSizeMobile',
  'h1Bold',
  'h1Italic',
  'h1Underline',
  'h2Bold',
  'h2Italic',
  'h2Underline',
  'h3Bold',
  'h3Italic',
  'h3Underline',
  'bodyBold',
  'bodyItalic',
  'bodyUnderline',
  'smallBold',
  'smallItalic',
  'smallUnderline',
  'buttonTextBold',
  'buttonTextItalic',
  'buttonTextUnderline',
  'buttonRadius',
  'buttonOutlineWidth',
  'buttonOutlineColor',
  'buttonShadow',
];

function isSet(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false && value !== '';
}

/** True when any Advanced field differs from the template baseline. */
export function hasAdvancedOverrides(design: LandingDesignValue): boolean {
  const defaults = resolveTemplateDesignDefaults(design.templateId);
  return ADVANCED_DESIGN_KEYS.some((key) => {
    const value = design[key];
    if (key === 'secondaryColor') {
      return isSet(value) && String(value).toLowerCase() !== defaults.secondaryColor.toLowerCase();
    }
    return isSet(value);
  });
}
