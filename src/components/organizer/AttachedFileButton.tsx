import React, { useState } from 'react';
import { Loader2, Paperclip } from 'lucide-react';
import type { AttachedFile } from '../../types';
import type { CreateThemeUI } from '../../themes/eventThemes';
import { formatApiError } from '../../utils/apiError';
import { formatFileSize, openCheckoutFile } from '../../utils/checkoutFiles';

type Props = {
  eventId: string;
  file: AttachedFile;
  ui: CreateThemeUI;
};

/** A buyer's file, shown by name. The file is private, so it is fetched with the organizer's sign-in. */
export function AttachedFileButton({ eventId, file, ui }: Props) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = async () => {
    setOpening(true);
    setError(null);
    try {
      await openCheckoutFile(eventId, file);
    } catch (e: unknown) {
      setError(formatApiError(e, 'The file could not be opened. Please try again.'));
    } finally {
      setOpening(false);
    }
  };

  const Icon = opening ? Loader2 : Paperclip;
  return (
    <>
      <button
        type="button"
        onClick={() => void open()}
        disabled={opening}
        aria-label={`Open ${file.name} in a new tab`}
        className="inline-flex max-w-full items-start gap-1.5 text-left font-semibold underline underline-offset-2"
        style={{ color: ui.accent }}
      >
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${opening ? 'animate-spin' : ''}`} aria-hidden />
        <span className="min-w-0 break-words">{file.name}</span>
      </button>
      <span className="ml-1.5 whitespace-nowrap text-xs font-normal" style={{ color: ui.textMuted }}>
        {formatFileSize(file.size)}
      </span>
      {error ? (
        <span role="alert" className="mt-1 block text-xs font-normal" style={{ color: ui.isDark ? '#fecdd3' : '#be123c' }}>
          {error}
        </span>
      ) : null}
    </>
  );
}
