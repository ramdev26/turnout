import type { ContrastWarning } from '../../../themes/landingTokens';
import type { LandingDesignValue } from '../../../themes/landingDesign.types';

/** Applies a patch through undo history. Same coalesceKey merges rapid edits into one step. */
export type DesignUpdater = (patch: Partial<LandingDesignValue>, coalesceKey?: string) => void;

export type ContrastToken =
  | 'buttonTextColor'
  | 'bodyTextColor'
  | 'headingColor'
  | 'mutedTextColor'
  | 'iconColor'
  | 'linkColor';

export type ContrastWarningMap = Partial<Record<ContrastToken, ContrastWarning>>;
