import type { LandingButtonShadow } from '../../../types';

export const DOCK_BG = 'rgba(21, 22, 26, 0.96)';
export const DOCK_BORDER = 'rgba(255, 255, 255, 0.14)';
export const SEG_BG = 'rgba(255, 255, 255, 0.07)';
export const SEG_BORDER = 'rgba(255, 255, 255, 0.14)';
export const TEXT = '#ffffff';
export const TEXT_MUTED = 'rgba(255, 255, 255, 0.62)';
export const TEXT_SUBTLE = 'rgba(255, 255, 255, 0.45)';
export const GLOW = '0 0 0 1px rgba(16,185,129,0.35), 0 10px 28px rgba(16,185,129,0.18)';
export const ROW_BORDER = 'rgba(255,255,255,0.12)';
export const ACTIVE_BORDER = 'rgba(16,185,129,0.55)';
export const ACTIVE_BG = 'rgba(16,185,129,0.22)';
export const ACTIVE_TEXT = '#6ee7b7';
export const WARNING_TEXT = '#fcd34d';

export const BUTTON_SHADOWS: { id: LandingButtonShadow; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'soft', label: 'Soft' },
  { id: 'strong', label: 'Strong' },
];
