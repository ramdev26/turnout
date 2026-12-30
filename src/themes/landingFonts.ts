/**
 * Curated Google Font pairings for landing pages.
 * Each key maps display (headline) + body families with on-demand Google load URLs.
 */

export type LandingFontKey =
  | 'fraunces'
  | 'playfair'
  | 'sora'
  | 'space-grotesk'
  | 'dm-serif'
  | 'poppins'
  | 'manrope'
  | 'outfit'
  | 'figtree'
  | 'libre-baskerville'
  | 'archivo'
  | 'raleway'
  | 'rubik'
  | 'syne'
  | 'instrument-serif';

export type LandingFontDefinition = {
  key: LandingFontKey;
  name: string;
  /** Short descriptor shown in the picker */
  vibe: string;
  /** CSS font-family stack for headlines / display */
  display: string;
  /** CSS font-family stack for body copy */
  body: string;
  /**
   * Available display weights actually loaded from Google Fonts.
   * Bold requests resolve to the heaviest weight at or below the target.
   */
  weights: number[];
  /** Whether the display face ships an italic axis / style. */
  italic: boolean;
  /** Body face weights (defaults to `weights` when omitted). */
  bodyWeights?: number[];
  /** Whether the body face ships italic (defaults to `italic` when omitted). */
  bodyItalic?: boolean;
  /** Google Fonts family name for the display face (URL-encoded later). */
  displayGoogle: string;
  /** Optional opsz / other axes for variable display faces, e.g. `opsz,wght`. */
  displayAxes?: string;
  /** Google Fonts family name for the body face when different from display. */
  bodyGoogle?: string;
};

export const LANDING_FONTS: Record<LandingFontKey, LandingFontDefinition> = {
  fraunces: {
    key: 'fraunces',
    name: 'Fraunces',
    vibe: 'Editorial serif',
    display: '"Fraunces", Georgia, "Times New Roman", serif',
    body: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 500, 600, 700],
    italic: true,
    bodyWeights: [400, 500, 600, 700],
    bodyItalic: false,
    displayGoogle: 'Fraunces',
    displayAxes: 'opsz,wght',
    bodyGoogle: 'Plus Jakarta Sans',
  },
  playfair: {
    key: 'playfair',
    name: 'Playfair',
    vibe: 'Luxe & classic',
    display: '"Playfair Display", Georgia, serif',
    body: '"Source Sans 3", ui-sans-serif, system-ui, sans-serif',
    weights: [500, 600, 700, 800],
    italic: true,
    bodyWeights: [400, 500, 600, 700],
    bodyItalic: false,
    displayGoogle: 'Playfair Display',
    bodyGoogle: 'Source Sans 3',
  },
  sora: {
    key: 'sora',
    name: 'Sora',
    vibe: 'Modern & techy',
    display: '"Sora", ui-sans-serif, system-ui, sans-serif',
    body: '"Sora", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 500, 600, 700, 800],
    italic: false,
    displayGoogle: 'Sora',
  },
  'space-grotesk': {
    key: 'space-grotesk',
    name: 'Space Grotesk',
    vibe: 'Bold & geometric',
    display: '"Space Grotesk", ui-sans-serif, system-ui, sans-serif',
    body: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 500, 600, 700],
    italic: false,
    bodyWeights: [400, 500, 600, 700],
    bodyItalic: false,
    displayGoogle: 'Space Grotesk',
    bodyGoogle: 'Plus Jakarta Sans',
  },
  'dm-serif': {
    key: 'dm-serif',
    name: 'DM Serif',
    vibe: 'Refined & dramatic',
    display: '"DM Serif Display", Georgia, serif',
    body: '"DM Sans", ui-sans-serif, system-ui, sans-serif',
    weights: [400],
    italic: true,
    bodyWeights: [400, 500, 600, 700],
    bodyItalic: false,
    displayGoogle: 'DM Serif Display',
    bodyGoogle: 'DM Sans',
  },
  poppins: {
    key: 'poppins',
    name: 'Poppins',
    vibe: 'Friendly & rounded',
    display: '"Poppins", ui-sans-serif, system-ui, sans-serif',
    body: '"Poppins", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 500, 600, 700, 800],
    italic: true,
    displayGoogle: 'Poppins',
  },
  manrope: {
    key: 'manrope',
    name: 'Manrope',
    vibe: 'Clean & corporate',
    display: '"Manrope", ui-sans-serif, system-ui, sans-serif',
    body: '"Manrope", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 500, 600, 700, 800],
    italic: false,
    displayGoogle: 'Manrope',
  },
  outfit: {
    key: 'outfit',
    name: 'Outfit',
    vibe: 'Soft geometric',
    display: '"Outfit", ui-sans-serif, system-ui, sans-serif',
    body: '"Outfit", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 500, 600, 700, 800],
    italic: false,
    displayGoogle: 'Outfit',
  },
  figtree: {
    key: 'figtree',
    name: 'Figtree',
    vibe: 'Readable modern',
    display: '"Figtree", ui-sans-serif, system-ui, sans-serif',
    body: '"Figtree", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 500, 600, 700, 800],
    italic: true,
    displayGoogle: 'Figtree',
  },
  'libre-baskerville': {
    key: 'libre-baskerville',
    name: 'Libre Baskerville',
    vibe: 'Classic print',
    display: '"Libre Baskerville", Georgia, serif',
    body: '"Nunito Sans", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 700],
    italic: true,
    bodyWeights: [400, 500, 600, 700],
    bodyItalic: false,
    displayGoogle: 'Libre Baskerville',
    bodyGoogle: 'Nunito Sans',
  },
  archivo: {
    key: 'archivo',
    name: 'Archivo',
    vibe: 'Strong sans',
    display: '"Archivo", ui-sans-serif, system-ui, sans-serif',
    body: '"Archivo", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 500, 600, 700, 800],
    italic: true,
    displayGoogle: 'Archivo',
  },
  raleway: {
    key: 'raleway',
    name: 'Raleway',
    vibe: 'Elegant sans',
    display: '"Raleway", ui-sans-serif, system-ui, sans-serif',
    body: '"Raleway", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 500, 600, 700, 800],
    italic: true,
    displayGoogle: 'Raleway',
  },
  rubik: {
    key: 'rubik',
    name: 'Rubik',
    vibe: 'Rounded utilitarian',
    display: '"Rubik", ui-sans-serif, system-ui, sans-serif',
    body: '"Rubik", ui-sans-serif, system-ui, sans-serif',
    weights: [400, 500, 600, 700, 800],
    italic: true,
    displayGoogle: 'Rubik',
  },
  syne: {
    key: 'syne',
    name: 'Syne',
    vibe: 'Expressive display',
    display: '"Syne", ui-sans-serif, system-ui, sans-serif',
    body: '"Figtree", ui-sans-serif, system-ui, sans-serif',
    weights: [500, 600, 700, 800],
    italic: false,
    bodyWeights: [400, 500, 600, 700],
    bodyItalic: true,
    displayGoogle: 'Syne',
    bodyGoogle: 'Figtree',
  },
  'instrument-serif': {
    key: 'instrument-serif',
    name: 'Instrument Serif',
    vibe: 'Contemporary serif',
    display: '"Instrument Serif", Georgia, serif',
    body: '"Outfit", ui-sans-serif, system-ui, sans-serif',
    weights: [400],
    italic: true,
    bodyWeights: [400, 500, 600, 700],
    bodyItalic: false,
    displayGoogle: 'Instrument Serif',
    bodyGoogle: 'Outfit',
  },
};

export const LANDING_FONT_KEYS = Object.keys(LANDING_FONTS) as LandingFontKey[];

export const DEFAULT_LANDING_FONT: LandingFontKey = 'fraunces';

/** Legacy `fontFamily` values stored on older events map onto a curated key. */
const LEGACY_FONT_ALIASES: Record<string, LandingFontKey> = {
  inter: 'manrope',
  'plus jakarta sans': 'fraunces',
  fraunces: 'fraunces',
  playfair: 'playfair',
  'playfair display': 'playfair',
  sora: 'sora',
  'space grotesk': 'space-grotesk',
  poppins: 'poppins',
  manrope: 'manrope',
  'dm serif': 'dm-serif',
  'dm serif display': 'dm-serif',
  outfit: 'outfit',
  figtree: 'figtree',
  'libre baskerville': 'libre-baskerville',
  archivo: 'archivo',
  raleway: 'raleway',
  rubik: 'rubik',
  syne: 'syne',
  'instrument serif': 'instrument-serif',
};

export function isLandingFontKey(value: string | undefined | null): value is LandingFontKey {
  return !!value && value in LANDING_FONTS;
}

export function resolveLandingFontKey(fontFamily: string | undefined | null): LandingFontKey {
  if (isLandingFontKey(fontFamily)) return fontFamily;
  const normalized = (fontFamily || '').trim().toLowerCase();
  return LEGACY_FONT_ALIASES[normalized] || DEFAULT_LANDING_FONT;
}

export function resolveLandingFont(fontFamily: string | undefined | null): LandingFontDefinition {
  return LANDING_FONTS[resolveLandingFontKey(fontFamily)];
}

/** Heaviest available weight at or below `target` (falls back to lightest). */
export function resolveAvailableWeight(weights: readonly number[], target: number): number {
  if (!weights.length) return target;
  const sorted = [...weights].sort((a, b) => a - b);
  let best = sorted[0];
  for (const w of sorted) {
    if (w <= target) best = w;
    else break;
  }
  return best;
}

export function fontSupportsBold(font: LandingFontDefinition, role: 'display' | 'body' = 'display'): boolean {
  const weights = role === 'body' ? font.bodyWeights ?? font.weights : font.weights;
  return weights.some((w) => w >= 600);
}

export function fontSupportsItalic(font: LandingFontDefinition, role: 'display' | 'body' = 'display'): boolean {
  return role === 'body' ? font.bodyItalic ?? font.italic : font.italic;
}

function encodeFamilyName(name: string): string {
  return name.trim().replace(/\s+/g, '+');
}

function uniqueSorted(weights: readonly number[]): number[] {
  return [...new Set(weights.filter((w) => Number.isFinite(w)))].sort((a, b) => a - b);
}

/**
 * Build a Google Fonts CSS2 `family=` fragment for one face.
 * Includes italic styles only when requested and supported.
 */
export function buildGoogleFamilyParam(
  familyName: string,
  weights: readonly number[],
  opts?: { italic?: boolean; axes?: string }
): string {
  const encoded = encodeFamilyName(familyName);
  const wghts = uniqueSorted(weights);
  if (!wghts.length) return encoded;

  if (opts?.axes === 'opsz,wght') {
    // Variable Fraunces-style: opsz + wght (+ optional italic)
    if (opts.italic) {
      const pairs = wghts.flatMap((w) => [`9..144,0,${w}`, `9..144,1,${w}`]);
      return `${encoded}:opsz,ital,wght@${pairs.join(';')}`;
    }
    return `${encoded}:opsz,wght@${wghts.map((w) => `9..144,${w}`).join(';')}`;
  }

  if (opts?.italic) {
    // ital,wght matrix: roman + italic for each weight
    const pairs = wghts.flatMap((w) => [`0,${w}`, `1,${w}`]);
    return `${encoded}:ital,wght@${pairs.join(';')}`;
  }

  // Single-weight faces that expose ital@0;1 without a wght axis (DM Serif / Instrument).
  if (wghts.length === 1 && wghts[0] === 400) {
    return opts?.italic ? `${encoded}:ital@0;1` : encoded;
  }

  return `${encoded}:wght@${wghts.join(';')}`;
}

export type LoadLandingFontOptions = {
  /** Include italic styles for faces that support them. */
  italic?: boolean;
  /** Include the body face's italic even when the pairing doesn't offer it to organizers. */
  bodyItalic?: boolean;
  /** Extra weights to request (merged with definition weights). */
  weights?: number[];
};

function familyQueryForDefinition(font: LandingFontDefinition, opts?: LoadLandingFontOptions): string {
  const needItalic = !!opts?.italic;
  const extra = opts?.weights ?? [];
  const displayWeights = uniqueSorted([...font.weights, ...extra]);
  const bodyWeights = uniqueSorted([...(font.bodyWeights ?? font.weights), ...extra]);

  const parts = [
    buildGoogleFamilyParam(font.displayGoogle, displayWeights, {
      italic: needItalic && font.italic,
      axes: font.displayAxes,
    }),
  ];

  if (font.bodyGoogle && font.bodyGoogle !== font.displayGoogle) {
    parts.push(
      buildGoogleFamilyParam(font.bodyGoogle, bodyWeights, {
        italic: !!opts?.bodyItalic || (needItalic && (font.bodyItalic ?? false)),
      })
    );
  }

  return parts.map((p) => `family=${p}`).join('&');
}

/** Build the full Google Fonts CSS2 URL for a pairing. */
export function buildGoogleFontsUrl(
  fontFamily: string | undefined | null,
  opts?: LoadLandingFontOptions
): string {
  const font = resolveLandingFont(fontFamily);
  const query = familyQueryForDefinition(font, opts);
  return `https://fonts.googleapis.com/css2?${query}&display=swap`;
}

const loadedFonts = new Set<string>();

/**
 * Inject a Google Fonts stylesheet for the chosen pairing (idempotent).
 * Safe to call repeatedly; only loads each unique family set once.
 */
export function loadLandingFont(
  fontFamily: string | undefined | null,
  opts?: LoadLandingFontOptions
): void {
  if (typeof document === 'undefined') return;
  const font = resolveLandingFont(fontFamily);
  const query = familyQueryForDefinition(font, opts);
  if (!query) return;

  const cacheKey = `${font.key}|${query}`;
  if (loadedFonts.has(cacheKey)) return;
  loadedFonts.add(cacheKey);

  const href = `https://fonts.googleapis.com/css2?${query}&display=swap`;
  const marker = `${font.key}:${opts?.italic ? 'i' : 'r'}${opts?.bodyItalic ? 'b' : ''}:${(opts?.weights ?? []).join(',')}`;
  if (document.querySelector(`link[data-landing-font="${marker}"]`)) return;

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.dataset.landingFont = marker;
  document.head.appendChild(link);
}

/** Preload the display face stylesheet, then load it (EventLanding). */
export function preloadLandingDisplayFont(
  fontFamily: string | undefined | null,
  opts?: LoadLandingFontOptions
): void {
  if (typeof document === 'undefined') return;
  const href = buildGoogleFontsUrl(fontFamily, opts);
  const font = resolveLandingFont(fontFamily);
  const preloadId = `preload-${font.key}`;
  if (!document.querySelector(`link[data-landing-font-preload="${preloadId}"]`)) {
    const preload = document.createElement('link');
    preload.rel = 'preload';
    preload.as = 'style';
    preload.href = href;
    preload.dataset.landingFontPreload = preloadId;
    document.head.appendChild(preload);
  }
  loadLandingFont(fontFamily, opts);
}
