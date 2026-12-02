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

/** Near-white / near-black — unsuitable as a brand accent for text roles. */
export function isNearWhiteOrBlack(hex: string): boolean {
  const lum = relativeLuminance(hex);
  if (lum === null) return false;
  return lum >= 0.9 || lum <= 0.08;
}

/** Hue in degrees 0–360, or null if unparsable. Achromatic → 0. */
export function hexHueDegrees(hex: string): number | null {
  const rgb = parseHex(hex);
  if (!rgb) return null;
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 1e-6) return 0;
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return h * 360;
}

/** True when two colours sit within `degrees` on the hue wheel. */
export function huesWithinDegrees(a: string, b: string, degrees: number): boolean {
  const ha = hexHueDegrees(a);
  const hb = hexHueDegrees(b);
  if (ha === null || hb === null) return false;
  let d = Math.abs(ha - hb);
  if (d > 180) d = 360 - d;
  return d <= degrees;
}

function toHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Resolve CSS `color-mix(in srgb, a P%, b)` to an opaque #RRGGBB.
 * `percentA` is the percentage of colour `a` (0–100).
 */
export function mixSrgbHex(a: string, b: string, percentA: number): string | null {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return null;
  const t = Math.max(0, Math.min(100, percentA)) / 100;
  return toHex({
    r: Math.round(ca.r * t + cb.r * (1 - t)),
    g: Math.round(ca.g * t + cb.g * (1 - t)),
    b: Math.round(ca.b * t + cb.b * (1 - t)),
  });
}

/** Parse `rgba(r,g,b,a)` / `rgb(r,g,b)` into channels + alpha (0–1). */
export function parseCssRgb(value: string): (Rgb & { a: number }) | null {
  const m = value
    .trim()
    .match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (!m) return null;
  return {
    r: Math.round(Number(m[1])),
    g: Math.round(Number(m[2])),
    b: Math.round(Number(m[3])),
    a: m[4] === undefined ? 1 : Number(m[4]),
  };
}

/** Composite a (possibly translucent) CSS colour over an opaque hex background. */
export function opaqueColorOver(fg: string, bgHex: string): string | null {
  const bg = parseHex(bgHex);
  if (!bg) return null;
  const hexFg = parseHex(fg);
  if (hexFg) return toHex(hexFg);
  const rgba = parseCssRgb(fg);
  if (!rgba) return null;
  const a = Math.max(0, Math.min(1, rgba.a));
  return toHex({
    r: Math.round(rgba.r * a + bg.r * (1 - a)),
    g: Math.round(rgba.g * a + bg.g * (1 - a)),
    b: Math.round(rgba.b * a + bg.b * (1 - a)),
  });
}

/**
 * Worst-case solid for contrast against a gradient:
 * dark pages → lightest stop; light pages → darkest stop.
 */
export function worstCaseSolid(isDark: boolean, stops: readonly string[], fallback: string): string {
  const parsed = stops
    .map((s) => ({ hex: s, lum: relativeLuminance(s) }))
    .filter((s): s is { hex: string; lum: number } => s.lum !== null);
  if (!parsed.length) return fallback;
  parsed.sort((a, b) => a.lum - b.lum);
  return isDark ? parsed[parsed.length - 1].hex : parsed[0].hex;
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
