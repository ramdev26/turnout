import React from 'react';
import type { CheckoutFieldDefinition } from '../../types';
import { resolveCheckoutFieldType, YES_NO_OPTIONS } from '../../utils/checkoutFields';
import { CheckoutFileInput, type FileInputColors } from '../ui/CheckoutFileInput';
import { TurnoutSelect } from '../ui/TurnoutSelect';

type Props = {
  eventId: string;
  fields: CheckoutFieldDefinition[];
  values: Record<string, string>;
  /** Called per answer, because an upload can finish while other questions are being answered. */
  onChange: (key: string, value: string) => void;
  idPrefix?: string;
  selectTone?: 'light' | 'literary';
};

const inputStyle: React.CSSProperties = {
  borderColor: 'var(--landing-border)',
  background: 'var(--landing-surface-muted)',
  color: 'var(--landing-text)',
};

const fileColors: FileInputColors = {
  text: 'var(--landing-text)',
  muted: 'var(--landing-text-muted)',
  border: 'var(--landing-border)',
  background: 'var(--landing-surface-muted)',
  accent: 'var(--landing-accent-readable, var(--primary))',
  danger: 'var(--landing-danger)',
};

export function CheckoutCustomFields({ eventId, fields, values, onChange, idPrefix = 'cf', selectTone = 'light' }: Props) {
  if (fields.length < 1) return null;

  return (
    <div className="space-y-3">
      {fields.map((field) => {
        const type = resolveCheckoutFieldType(field.type);
        const inputId = `${idPrefix}-${field.key}`;
        const value = values[field.key] ?? '';
        const label = (
          <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
            {field.label}
            {field.required ? ' *' : ''}
          </span>
        );

        if (type === 'file') {
          return (
            <CheckoutFileInput
              key={field.id}
              eventId={eventId}
              field={field}
              value={value}
              onChange={(next) => onChange(field.key, next)}
              colors={fileColors}
              labelClassName="text-xs font-semibold uppercase tracking-wide"
            />
          );
        }

        if (type === 'textarea') {
          return (
            <label key={field.id} className="flex flex-col gap-1.5">
              {label}
              <textarea
                id={inputId}
                required={field.required}
                rows={3}
                value={value}
                onChange={(e) => onChange(field.key, e.target.value)}
                placeholder={field.placeholder || field.label}
                className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
                style={inputStyle}
              />
            </label>
          );
        }

        if (type === 'number') {
          return (
            <label key={field.id} className="flex flex-col gap-1.5">
              {label}
              <input
                id={inputId}
                type="number"
                inputMode="decimal"
                required={field.required}
                value={value}
                onChange={(e) => onChange(field.key, e.target.value)}
                placeholder={field.placeholder || field.label}
                className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
                style={inputStyle}
              />
            </label>
          );
        }

        if (type === 'select') {
          return (
            <div key={field.id} className="flex flex-col gap-1.5">
              <label htmlFor={inputId}>{label}</label>
              <TurnoutSelect
                id={inputId}
                value={value}
                required={field.required}
                onChange={(next) => onChange(field.key, next)}
                placeholder={field.placeholder || 'Select an option'}
                ariaLabel={field.label}
                tone={selectTone}
                style={inputStyle}
                buttonClassName="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
                options={(field.options || []).map((opt) => ({
                  value: opt.value,
                  label: opt.label,
                }))}
              />
            </div>
          );
        }

        if (type === 'radio' || type === 'yesno') {
          const options = type === 'yesno' ? YES_NO_OPTIONS : field.options || [];
          return (
            <fieldset key={field.id} className="flex flex-col gap-2">
              <legend className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
                {field.label}
                {field.required ? ' *' : ''}
              </legend>
              <div className={type === 'yesno' ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
                {options.map((opt) => {
                  const radioId = `${inputId}-${opt.id}`;
                  return (
                    <label
                      key={opt.id}
                      htmlFor={radioId}
                      className="flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5"
                      style={{
                        borderColor:
                          value === opt.value
                            ? 'var(--landing-accent-readable, var(--primary))'
                            : 'var(--landing-border)',
                        background: 'var(--landing-surface-muted)',
                        color: 'var(--landing-text)',
                      }}
                    >
                      <input
                        id={radioId}
                        type="radio"
                        name={inputId}
                        required={field.required}
                        checked={value === opt.value}
                        onChange={() => onChange(field.key, opt.value)}
                        className="h-4 w-4"
                      />
                      <span className="text-sm font-medium">{opt.label}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        }

        return (
          <label key={field.id} className="flex flex-col gap-1.5">
            {label}
            <input
              id={inputId}
              type="text"
              required={field.required}
              value={value}
              onChange={(e) => onChange(field.key, e.target.value)}
              placeholder={field.placeholder || field.label}
              className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
              style={inputStyle}
            />
          </label>
        );
      })}
    </div>
  );
}
