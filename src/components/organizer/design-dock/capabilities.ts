import { TEMPLATE_CAPABILITIES, type DesignControl } from '../../../themes/landingTokens';
import { LANDING_FONTS, resolveLandingFontKey, type LandingFontKey } from '../../../themes/landingFonts';

export type { DesignControl };

export const UNSUPPORTED_TOOLTIP = 'Not used by this layout';

/** Unknown templates are treated as fully capable so controls never vanish unexpectedly. */
export function templateSupports(templateId: string | null | undefined, control: DesignControl): boolean {
  const caps = templateId ? (TEMPLATE_CAPABILITIES as Record<string, ReadonlySet<DesignControl>>)[templateId] : undefined;
  return caps ? caps.has(control) : true;
}

type FontWithFaces = (typeof LANDING_FONTS)[LandingFontKey] & {
  weights?: readonly number[];
  italic?: boolean;
};

const DEFAULT_WEIGHTS: readonly number[] = [400, 500, 600, 700, 800];

export function fontSupportsBold(fontKey: string | null | undefined): boolean {
  const font = LANDING_FONTS[resolveLandingFontKey(fontKey)] as FontWithFaces;
  const weights = font.weights && font.weights.length > 0 ? font.weights : DEFAULT_WEIGHTS;
  return Math.max(...weights) >= 600;
}

export function fontSupportsItalic(fontKey: string | null | undefined): boolean {
  const font = LANDING_FONTS[resolveLandingFontKey(fontKey)] as FontWithFaces;
  return font.italic !== false;
}

/** Role font override, otherwise the page font pairing. */
export function resolveRoleFontKey(
  roleFont: string | null | undefined,
  pageFont: string | null | undefined,
): LandingFontKey {
  return resolveLandingFontKey(roleFont || pageFont);
}
