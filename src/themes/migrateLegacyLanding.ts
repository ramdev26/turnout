import type { LandingDisplayMode } from '../types';
import type { LandingCustomizationInput } from './eventThemes';

/**
 * Former EVENT_THEMES ids that are no longer registered.
 * Keep this list in sync with scripts/migrate_legacy_landing_themes.php.
 */
export type LegacyLandingThemeId = 'neo-green' | 'midnight' | 'sunset';

export type LegacyLandingOverrides = {
  primaryColor: string;
  secondaryColor: string;
  displayMode: LandingDisplayMode;
  pageBackgroundColor: string;
  surfaceColor: string;
  surfaceMutedColor: string;
  bodyTextColor: string;
  mutedTextColor: string;
  borderColor: string;
};

/**
 * Solid-hex reproductions of the deleted neo-green / midnight / sunset landing palettes.
 * Gradients are flattened to the theme page solid so stored overrides stay #RRGGBB.
 */
export const LEGACY_LANDING_THEME_OVERRIDES: Record<LegacyLandingThemeId, LegacyLandingOverrides> = {
  'neo-green': {
    primaryColor: '#34d399',
    secondaryColor: '#10b981',
    displayMode: 'light',
    pageBackgroundColor: '#ecfdf5',
    surfaceColor: '#ffffff',
    surfaceMutedColor: '#ecfdf5',
    bodyTextColor: '#064e3b',
    mutedTextColor: '#047857',
    borderColor: '#a7f3d0',
  },
  midnight: {
    primaryColor: '#818cf8',
    secondaryColor: '#a78bfa',
    displayMode: 'dark',
    pageBackgroundColor: '#0f172a',
    surfaceColor: '#1e293b',
    surfaceMutedColor: '#111827',
    bodyTextColor: '#f8fafc',
    mutedTextColor: '#c7d2fe',
    borderColor: '#6366f1',
  },
  sunset: {
    primaryColor: '#f97316',
    secondaryColor: '#ec4899',
    displayMode: 'light',
    pageBackgroundColor: '#fff7ed',
    surfaceColor: '#ffffff',
    surfaceMutedColor: '#ffedd5',
    bodyTextColor: '#7c2d12',
    mutedTextColor: '#c2410c',
    borderColor: '#fdba74',
  },
};

const LEGACY_THEME_IDS = new Set<string>(Object.keys(LEGACY_LANDING_THEME_OVERRIDES));

function isLegacyThemeId(value: string | undefined | null): value is LegacyLandingThemeId {
  return !!value && LEGACY_THEME_IDS.has(value);
}

/** Primary-colour heuristic only for Showcase (template-2) or missing template. */
function allowPrimaryHeuristic(templateId?: string | null): boolean {
  return !templateId || templateId === 'template-2';
}

/**
 * Detect legacy palette. Explicit themeId always wins.
 * Primary-colour heuristic runs only when templateId is template-2 or missing
 * (#059669 / #7c3aed are Classic / Gather defaults).
 */
export function detectLegacyLandingThemeId(
  customization: LandingCustomizationInput,
  templateId?: string | null
): LegacyLandingThemeId | null {
  const themeId = customization?.themeId;
  if (isLegacyThemeId(themeId)) return themeId;

  if (!allowPrimaryHeuristic(templateId)) return null;

  const primary = customization?.primaryColor?.trim().toLowerCase();
  if (primary === '#34d399' || primary === '#10b981' || primary === '#059669') {
    return 'neo-green';
  }
  if (primary === '#818cf8' || primary === '#4f46e5' || primary === '#7c3aed') {
    return 'midnight';
  }
  if (primary === '#f97316' || primary === '#ec4899' || primary === '#ea580c') {
    return 'sunset';
  }
  return null;
}

function hasEventCategory(customization: LandingCustomizationInput): boolean {
  const cat = customization?.eventCategory?.trim();
  return !!cat;
}

/**
 * True when stored customization still needs the legacy → token migration path.
 * (Missing eventCategory, or an old neo-green/midnight/sunset themeId.)
 */
export function needsLegacyLandingMigration(
  customization: LandingCustomizationInput,
  _templateId?: string | null
): boolean {
  // Only legacy themeIds or missing eventCategory. Primary-colour detection runs
  // inside migrateLegacyCustomization once migration is triggered — never alone.
  if (isLegacyThemeId(customization?.themeId)) return true;
  if (!hasEventCategory(customization)) return true;
  return false;
}

function pickHex(current: string | undefined, fallback: string): string {
  const v = current?.trim();
  return v && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
}

/**
 * Convert legacy themeId / historic accent colours into explicit --landing-* overrides
 * so old events keep their look after EVENT_THEMES legacy entries are removed.
 * Does not rename or remove stored fields; fills missing optional overrides only where needed.
 */
export function migrateLegacyCustomization(
  customization: LandingCustomizationInput,
  templateId?: string | null
): NonNullable<LandingCustomizationInput> {
  const base = { ...(customization ?? {}) };
  const detected = detectLegacyLandingThemeId(customization, templateId);

  if (detected) {
    const look = LEGACY_LANDING_THEME_OVERRIDES[detected];
    return {
      ...base,
      themeId: 'minimal',
      eventCategory: 'default',
      primaryColor: pickHex(base.primaryColor, look.primaryColor),
      secondaryColor: pickHex(base.secondaryColor, look.secondaryColor),
      displayMode:
        base.displayMode === 'light' || base.displayMode === 'dark' || base.displayMode === 'auto'
          ? base.displayMode
          : look.displayMode,
      pageBackgroundColor: pickHex(base.pageBackgroundColor, look.pageBackgroundColor),
      surfaceColor: pickHex(base.surfaceColor, look.surfaceColor),
      surfaceMutedColor: pickHex(base.surfaceMutedColor, look.surfaceMutedColor),
      bodyTextColor: pickHex(base.bodyTextColor, look.bodyTextColor),
      mutedTextColor: pickHex(base.mutedTextColor, look.mutedTextColor),
      borderColor: pickHex(base.borderColor, look.borderColor),
    };
  }

  // Pre-category events with no detectable legacy palette → just stamp category.
  return {
    ...base,
    themeId: 'minimal',
    eventCategory: 'default',
  };
}
