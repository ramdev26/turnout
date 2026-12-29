import { withTemplateDesignDefaults } from '../../../themes/templateDefaults';
import {
  LANDING_DESIGN_OVERRIDE_RESET,
  isPulseFamilyTemplate,
  type LandingDesignValue,
} from '../../../themes/landingDesign.types';
import { CLUB_CTRL_EMBER_PALETTE } from '../../../templates/templates';

/** Reset colours/fonts/sizes to the selected template defaults. */
export const applyTemplate = (
  design: LandingDesignValue,
  templateId: LandingDesignValue['templateId'],
): LandingDesignValue => {
  const next = withTemplateDesignDefaults(design, templateId);
  const ember = next.templateId === 'template-13';
  const pulseDefaults = isPulseFamilyTemplate(next.templateId)
  ? ember
      ? {
          pageBackgroundColor: CLUB_CTRL_EMBER_PALETTE.pageBackgroundColor,
          surfaceColor: CLUB_CTRL_EMBER_PALETTE.surfaceColor,
          surfaceMutedColor: CLUB_CTRL_EMBER_PALETTE.surfaceMutedColor,
          buttonColor: CLUB_CTRL_EMBER_PALETTE.buttonColor,
          buttonTextColor: CLUB_CTRL_EMBER_PALETTE.buttonTextColor,
          headingColor: CLUB_CTRL_EMBER_PALETTE.text,
          bodyTextColor: CLUB_CTRL_EMBER_PALETTE.text,
          mutedTextColor: CLUB_CTRL_EMBER_PALETTE.mutedText,
          borderColor: CLUB_CTRL_EMBER_PALETTE.lines,
          linkColor: CLUB_CTRL_EMBER_PALETTE.smallRedText,
          iconColor: CLUB_CTRL_EMBER_PALETTE.accentRed,
        }
      : {
          pageBackgroundColor: '#000000',
          surfaceColor: '#141414',
          surfaceMutedColor: '#0f0f0f',
          buttonColor: next.templateId === 'template-12' ? '#E8342A' : '#FF2D8F',
          buttonTextColor: '#000000',
          headingColor: '#ffffff',
          bodyTextColor: '#ffffff',
          mutedTextColor: '#8c8c8c',
          borderColor: '#2a2a2a',
        }
    : {};
  return {
    ...design,
    ...LANDING_DESIGN_OVERRIDE_RESET,
    ...pulseDefaults,
    templateId: next.templateId,
    primaryColor: next.primaryColor,
    secondaryColor: next.secondaryColor,
    fontFamily: next.fontFamily,
    landingStyle: next.landingStyle,
    displayMode: next.displayMode,
    eventCategory: design.eventCategory,
  };
};
