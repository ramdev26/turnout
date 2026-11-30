import { TURNOUT_BRAND } from './brandColors';

export const COLOR_INK = TURNOUT_BRAND.ink;
export const COLOR_WHITE = '#ffffff';

export type Rgb = { r: number; g: number; b: number };

/** Parse #RGB / #RRGGBB (with or without #) into 0–255 channels. */
export function parseHex(hex: string): Rgb | null {
  const raw = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    return {
      r: parseInt(raw[0] + raw[0], 16),
      g: parseInt(raw[1] + raw[1], 16),
      b: parseInt(raw[2] + raw[2], 16),
    };
  }
  if (/^[0-9a-f]{6}$/i.test(raw)) {
    return {
      r: parseInt(raw.slice(0, 2), 16),
      g: parseInt(raw.slice(2, 4), 16),
      b: parseInt(raw.slice(4, 6), 16),
    };
  }
  return null;
}

function srgbChannelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance (sRGB). */
export function relativeLuminance(hex: string): number | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  return (
    0.2126 * srgbChannelToLinear(rgb.r) +
    0.7152 * srgbChannelToLinear(rgb.g) +
    0.0722 * srgbChannelToLinear(rgb.b)
  );
}

/** WCAG contrast ratio between two hex colours (1–21). */
export function contrastRatio(a: string, b: string): number | null {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return null;
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Pick the candidate with the higher contrast against `bg`.
 * Defaults: ink vs white — replaces isLightHex(bg) >= 0.62 text picking.
 */
export function bestTextOn(
  bg: string,
  candidates: string[] = [COLOR_INK, COLOR_WHITE]
): string {
  if (candidates.length === 0) return COLOR_INK;
  let best = candidates[0];
  let bestRatio = contrastRatio(best, bg) ?? 0;
  for (let i = 1; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const ratio = contrastRatio(candidate, bg) ?? 0;
    if (ratio > bestRatio) {
      best = candidate;
      bestRatio = ratio;
    }
  }
  return best;
}

function mixToward(hex: string, target: Rgb, t: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const mix = (c: number, d: number) => Math.round(c + (d - c) * t);
  const r = mix(rgb.r, target.r);
  const g = mix(rgb.g, target.g);
  const b = mix(rgb.b, target.b);
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Mix `fg` toward black or white in small steps until contrast against `bg`
 * reaches `min` (or the better extreme is exhausted).
 */
export function ensureContrast(fg: string, bg: string, min: number): string {
  const start = contrastRatio(fg, bg);
  if (start !== null && start >= min) return fg;
  if (!parseHex(fg) || !parseHex(bg)) return fg;

  const towardBlack = { r: 0, g: 0, b: 0 };
  const towardWhite = { r: 255, g: 255, b: 255 };
  const blackEnd = mixToward(fg, towardBlack, 1);
  const whiteEnd = mixToward(fg, towardWhite, 1);
  const blackRatio = contrastRatio(blackEnd, bg) ?? 0;
  const whiteRatio = contrastRatio(whiteEnd, bg) ?? 0;
  const target = blackRatio >= whiteRatio ? towardBlack : towardWhite;

  let best = fg;
  let bestRatio = start ?? 0;
  for (let step = 1; step <= 40; step += 1) {
    const next = mixToward(fg, target, step / 40);
    const ratio = contrastRatio(next, bg) ?? 0;
    if (ratio > bestRatio) {
      best = next;
      bestRatio = ratio;
    }
    if (ratio >= min) return next;
  }
  return best;
}

/** True when luminance is high (surface / page heuristics — not for text picking). */
export function isLightHex(hex: string): boolean {
  const lum = relativeLuminance(hex);
  return lum !== null && lum >= 0.62;
}

/** Lighter companion for custom primary picks (#RRGGBB). */
export function companionSecondaryColor(primaryHex: string): string {
  const rgb = parseHex(primaryHex);
  if (!rgb) return primaryHex.trim().startsWith('#') ? primaryHex.trim() : `#${primaryHex.trim()}`;
  const mix = (channel: number) => Math.min(255, Math.round(channel + (255 - channel) * 0.35));
  const out = (mix(rgb.r) << 16) | (mix(rgb.g) << 8) | mix(rgb.b);
  return `#${out.toString(16).padStart(6, '0')}`;
}

/**
 * Accent used for links/icons against the page background (min 3:1 UI contrast).
 */
export function readableAccent(
  primary: string,
  secondary: string | undefined,
  pageBg: string,
  _isDark: boolean
): string {
  const primaryRatio = contrastRatio(primary, pageBg);
  if (primaryRatio !== null && primaryRatio >= 3) return primary;
  if (secondary) {
    const secondaryRatio = contrastRatio(secondary, pageBg);
    if (secondaryRatio !== null && secondaryRatio >= 3) return secondary;
  }
  return ensureContrast(primary, pageBg, 3);
}
