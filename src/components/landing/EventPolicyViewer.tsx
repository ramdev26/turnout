import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, X } from 'lucide-react';
import { resolveEventPolicyHtml } from '../../utils/eventPolicy';
import { currentEventPageUrl, personalizeLegalHtml } from '../../utils/legalHtml';

type Props = {
  html?: string | null;
  open: boolean;
  onClose: () => void;
  title?: string;
  /** The modal renders outside the page, so themed callers pass their token class here. */
  className?: string;
};

/** Solid modal panel — no glass / blur / translucent surfaces. */
const solidPanelStyle: React.CSSProperties = {
  borderColor: 'var(--landing-border, rgba(255,255,255,0.12))',
  background: 'var(--landing-page-bg, #0c1f24)',
  color: 'var(--landing-text, #f4faf8)',
  boxShadow: '0 24px 48px rgba(0,0,0,0.45)',
};

const solidHeaderStyle: React.CSSProperties = {
  borderColor: 'var(--landing-border, rgba(255,255,255,0.12))',
  background: 'color-mix(in srgb, var(--landing-page-bg-solid, #0c1f24) 92%, var(--landing-text, #fff) 8%)',
};

export function EventPolicyViewerModal({
  html,
  open,
  onClose,
  title = 'Event policy',
  className = '',
}: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  const officialPageUrl = currentEventPageUrl();
  const content = personalizeLegalHtml(
    typeof html === 'string' && html.trim()
      ? html.trim()
      : resolveEventPolicyHtml(html),
    officialPageUrl
  );

  return createPortal(
    <div className={`fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-4 ${className}`}>
      <button
        type="button"
        aria-label="Close policy"
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 flex max-h-[min(88vh,720px)] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border shadow-2xl sm:rounded-2xl"
        style={solidPanelStyle}
      >
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3" style={solidHeaderStyle}>
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4" style={{ color: 'var(--landing-accent-readable, var(--primary))' }} />
            <h2 className="text-base font-semibold">{title}</h2>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg" aria-label="Close">
            <X className="h-4 w-4" style={{ color: 'var(--landing-text-muted)' }} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          <div className="event-policy-content text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: content }} />
        </div>
      </div>
    </div>,
    document.body
  );
}

export function EventPolicyLink({
  html,
  className,
  label = 'Event policy',
}: {
  html?: string | null;
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className}
        style={{ color: 'var(--landing-text-muted)' }}
      >
        {label}
      </button>
      <EventPolicyViewerModal html={html} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
