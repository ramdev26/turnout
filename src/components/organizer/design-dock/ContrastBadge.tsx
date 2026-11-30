import React from 'react';
import type { ContrastWarning } from '../../../themes/landingTokens';
import { WARNING_TEXT } from './constants';

export function ContrastBadge({
  warning,
  message,
  onFix,
}: {
  warning?: ContrastWarning | null;
  message?: string;
  onFix: () => void;
}) {
  const text = warning?.message || message;
  if (!text) return null;
  return (
    <div className="mt-1.5 flex items-start justify-between gap-2 rounded-md px-1.5 py-1" style={{ background: 'rgba(252,211,77,0.08)' }}>
      <p className="text-[10px] font-medium leading-snug" style={{ color: WARNING_TEXT }}>
        {text}
      </p>
      <button
        type="button"
        onClick={onFix}
        className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
        style={{ color: WARNING_TEXT, borderColor: 'rgba(252,211,77,0.35)' }}
      >
        Fix
      </button>
    </div>
  );
}
