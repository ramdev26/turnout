import { withTemplateDesignDefaults } from '../../../themes/templateDefaults';
import {
  LANDING_DESIGN_OVERRIDE_RESET,
  isPulseFamilyTemplate,
  type LandingDesignValue,
} from '../../../themes/landingDesign.types';
import { clubCtrlEmberCustomizationColors } from '../../../templates/templates';

/** Reset colours/fonts/sizes to the selected template defaults. */
export const applyTemplate = (
  design: LandingDesignValue,
  templateId: LandingDesignValue['templateId'],
): LandingDesignValue => {
  const next = withTemplateDesignDefaults(design, templateId);
  const ember = next.templateId === 'template-13';
  const emberColors = ember ? clubCtrlEmberCustomizationColors() : null;
  const pulseDefaults = isPulseFamilyTemplate(next.templateId)
  ? ember
      ? emberColors!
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
    primaryColor: emberColors?.primaryColor ?? next.primaryColor,
    secondaryColor: emberColors?.secondaryColor ?? next.secondaryColor,
    fontFamily: next.fontFamily,
    landingStyle: next.landingStyle,
    displayMode: next.displayMode,
    eventCategory: design.eventCategory,
  };
};
