import React, { useEffect, useId, useRef, useState } from 'react';
import { FileText, Paperclip } from 'lucide-react';
import type { CheckoutFieldDefinition } from '../../types';
import {
  CHECKOUT_FILE_HINT,
  CHECKOUT_FILE_TYPES,
  FILE_UPLOADING,
  discardCheckoutFile,
  findUploadedFile,
  formatFileSize,
  uploadCheckoutFile,
} from '../../utils/checkoutFiles';

export type FileInputColors = {
  text: string;
  muted: string;
  border: string;
  background: string;
  accent: string;
  danger: string;
};

type Props = {
  eventId: string;
  field: CheckoutFieldDefinition;
  /** The uploaded file's ref, FILE_UPLOADING, or an empty string. */
  value: string;
  onChange: (value: string) => void;
  colors: FileInputColors;
  labelClassName: string;
};

export const CheckoutFileInput: React.FC<Props> = ({ eventId, field, value, onChange, colors, labelClassName }) => {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const running = useRef<AbortController | null>(null);
  const [upload, setUpload] = useState<{ name: string; percent: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  const file = upload ? undefined : findUploadedFile(value);

  const send = async (chosen: File) => {
    const previous = value;
    const controller = new AbortController();
    running.current = controller;
    setError(null);
    setUpload({ name: chosen.name, percent: 0 });
    onChange(FILE_UPLOADING);
    try {
      const sent = await uploadCheckoutFile(
        eventId,
        field.key,
        chosen,
        (percent) => setUpload({ name: chosen.name, percent }),
        controller.signal
      );
      onChange(sent.ref);
      if (previous) discardCheckoutFile(eventId, previous);
    } catch (e: unknown) {
      onChange(previous);
      if (!controller.signal.aborted) {
        setError(`${(e as Error).message}${previous ? ' Your earlier file is still attached.' : ''}`);
      }
    } finally {
      running.current = null;
      setUpload(null);
    }
  };

  const remove = () => {
    discardCheckoutFile(eventId, value);
    onChange('');
    setError(null);
    mainButton.current?.focus();
  };

  const buttonClass = 'min-h-10 shrink-0 rounded-lg border px-3 py-2 text-sm font-semibold';
  const buttonStyle = { borderColor: colors.border, color: colors.text, background: 'transparent' };

  return (
    <div role="group" aria-labelledby={`${id}-label`} className="flex flex-col gap-1.5">
      <span id={`${id}-label`} className={labelClassName} style={{ color: colors.muted }}>
        {field.label}
        {field.required ? ' *' : ''}
      </span>
      <div
        className="rounded-xl border px-3 py-3"
        style={{ borderColor: error ? colors.danger : colors.border, background: colors.background, color: colors.text }}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-1 basis-40 items-center gap-2.5" aria-live="polite">
            {file || upload ? (
              <FileText className="h-5 w-5 shrink-0" style={{ color: colors.accent }} aria-hidden />
            ) : (
              <Paperclip className="h-5 w-5 shrink-0" style={{ color: colors.muted }} aria-hidden />
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{upload?.name ?? file?.name ?? 'No file chosen'}</p>
              <p id={`${id}-hint`} className="text-xs" style={{ color: colors.muted }}>
                {upload ? (upload.percent < 100 ? 'Uploading…' : 'Almost done…') : file ? `Attached · ${formatFileSize(file.size)}` : CHECKOUT_FILE_HINT}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              ref={mainButton}
              type="button"
              aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
              onClick={() => (upload ? running.current?.abort() : input.current?.click())}
              className={buttonClass}
              style={buttonStyle}
            >
              {upload ? 'Cancel' : file ? 'Replace' : 'Choose file'}
            </button>
            {file ? (
              <button type="button" onClick={remove} className={buttonClass} style={buttonStyle}>
                Remove
              </button>
            ) : null}
          </div>
        </div>
        {upload ? (
          <div
            role="progressbar"
            aria-label={`Uploading ${upload.name}`}
            aria-valuenow={upload.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-3 h-1.5 overflow-hidden rounded-full"
            style={{ background: colors.border }}
          >
            <div
              className="h-full rounded-full transition-[width]"
              style={{ width: `${Math.max(4, upload.percent)}%`, background: colors.accent }}
            />
          </div>
        ) : null}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm" style={{ color: colors.danger }}>
          {error}
        </p>
      ) : null}
      <input
        ref={input}
        type="file"
        accept={CHECKOUT_FILE_TYPES.join(',')}
        className="hidden"
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          // Lets the same file be chosen again after an error.
          e.target.value = '';
          if (chosen) void send(chosen);
        }}
      />
    </div>
  );
};
