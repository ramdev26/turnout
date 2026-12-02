import React from 'react';
import { Bold, Check, ChevronDown, Italic, Underline, X } from 'lucide-react';
import {
  LANDING_FONTS,
  LANDING_FONT_KEYS,
  loadLandingFont,
  type LandingFontKey,
} from '../../../themes/landingFonts';
import { TurnoutColorPicker } from '../../ui/TurnoutColorPicker';
import { cn } from '../../../utils/cn';
import {
  ACTIVE_BG,
  ACTIVE_BORDER,
  ACTIVE_TEXT,
  DOCK_BG,
  DOCK_BORDER,
  ROW_BORDER,
  SEG_BG,
  SEG_BORDER,
  TEXT,
  TEXT_MUTED,
  TEXT_SUBTLE,
} from './constants';
import { UNSUPPORTED_TOOLTIP } from './capabilities';

export type TypeStylePatch = { bold?: boolean; italic?: boolean; underline?: boolean };

/** Hide unsupported controls; title explains why when `mode` is disable. */
export function Gated({
  supported,
  children,
  mode = 'hide',
}: {
  supported: boolean;
  children: React.ReactNode;
  mode?: 'hide' | 'disable';
}) {
  if (supported) return <>{children}</>;
  if (mode === 'hide') return null;
  return (
    <div className="pointer-events-none opacity-45" title={UNSUPPORTED_TOOLTIP}>
      {children}
    </div>
  );
}

export function asHex(value: string | undefined, fallback: string): string {
  return /^#([0-9a-f]{6})$/i.test(value || '') ? (value as string) : fallback;
}

export function ColorRow({
  label,
  value,
  fallback,
  onChange,
  onClear,
  disabled,
  disabledReason,
  badge,
}: {
  label: string;
  value: string | undefined;
  fallback: string;
  onChange: (hex: string) => void;
  onClear?: () => void;
  disabled?: boolean;
  disabledReason?: string;
  badge?: React.ReactNode;
}) {
  const hex = asHex(value, fallback);
  return (
    <div
      className={cn('rounded-lg border px-2.5 py-2', disabled && 'opacity-45')}
      style={{ borderColor: ROW_BORDER }}
      title={disabled ? disabledReason : undefined}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold" style={{ color: TEXT }}>
            {label}
          </p>
          <p className="truncate font-mono text-[10px]" style={{ color: TEXT_SUBTLE }}>
            {value ? hex : `Auto · ${fallback}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {value && onClear && !disabled ? (
            <button
              type="button"
              onClick={onClear}
              className="rounded px-1.5 py-1 text-[10px] font-semibold"
              style={{ color: TEXT_MUTED }}
            >
              Auto
            </button>
          ) : null}
          <div className={cn(disabled && 'pointer-events-none')}>
            <TurnoutColorPicker
              value={hex}
              onChange={onChange}
              ariaLabel={label}
              tone="dark"
              align="end"
              swatchClassName="ring-white/20"
            />
          </div>
        </div>
      </div>
      {badge}
    </div>
  );
}

export function FontSizeRow({
  label,
  value,
  fallback,
  min,
  max,
  onChange,
  onClear,
  disabled,
  disabledReason,
}: {
  label: string;
  value: number | undefined;
  fallback: number;
  min: number;
  max: number;
  onChange: (px: number) => void;
  onClear?: () => void;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const current = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return (
    <div
      className={cn('rounded-lg border px-2.5 py-2', disabled && 'opacity-45')}
      style={{ borderColor: ROW_BORDER }}
      title={disabled ? disabledReason : undefined}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-xs font-semibold" style={{ color: TEXT }}>
          {label}
        </p>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px]" style={{ color: TEXT_SUBTLE }}>
            {typeof value === 'number' ? `${Math.round(value)}px` : `Auto · ${fallback}px`}
          </span>
          {typeof value === 'number' && onClear && !disabled ? (
            <button
              type="button"
              onClick={onClear}
              className="rounded px-1.5 py-1 text-[10px] font-semibold"
              style={{ color: TEXT_MUTED }}
            >
              Auto
            </button>
          ) : null}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        disabled={disabled}
        value={Math.min(max, Math.max(min, Math.round(current)))}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-emerald-400"
        aria-label={label}
      />
    </div>
  );
}

export function TypeStyleRow({
  label,
  bold,
  italic,
  underline,
  onChange,
  allowBold = true,
  allowItalic = true,
  allowUnderline = true,
}: {
  label: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  onChange: (patch: { bold?: boolean; italic?: boolean; underline?: boolean }) => void;
  allowBold?: boolean;
  allowItalic?: boolean;
  allowUnderline?: boolean;
}) {
  const Toggle = ({
    active,
    title,
    onClick,
    children,
  }: {
    active?: boolean;
    title: string;
    onClick: () => void;
    children: React.ReactNode;
  }) => (
    <button
      type="button"
      title={title}
      aria-pressed={!!active}
      onClick={onClick}
      className="grid h-8 w-8 place-items-center rounded-lg border text-xs font-bold transition"
      style={{
        borderColor: active ? ACTIVE_BORDER : 'rgba(255,255,255,0.14)',
        background: active ? ACTIVE_BG : 'rgba(255,255,255,0.06)',
        color: active ? ACTIVE_TEXT : TEXT_MUTED,
      }}
    >
      {children}
    </button>
  );

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border px-2.5 py-2" style={{ borderColor: ROW_BORDER }}>
      <p className="text-xs font-semibold" style={{ color: TEXT }}>
        {label}
      </p>
      <div className="flex items-center gap-1.5">
        {allowBold ? (
          <Toggle
            active={bold}
            title="Bold"
            onClick={() => onChange({ bold: !bold, italic: !!italic, underline: !!underline })}
          >
            <Bold className="h-3.5 w-3.5" />
          </Toggle>
        ) : null}
        {allowItalic ? (
          <Toggle
            active={italic}
            title="Italic"
            onClick={() => onChange({ bold: !!bold, italic: !italic, underline: !!underline })}
          >
            <Italic className="h-3.5 w-3.5" />
          </Toggle>
        ) : null}
        {allowUnderline ? (
          <Toggle
            active={underline}
            title="Underline"
            onClick={() => onChange({ bold: !!bold, italic: !!italic, underline: !underline })}
          >
            <Underline className="h-3.5 w-3.5" />
          </Toggle>
        ) : null}
      </div>
    </div>
  );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-0.5 pt-1 text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: TEXT_SUBTLE }}>
      {children}
    </p>
  );
}

export function RoleFontPicker({
  label,
  value,
  pageFont,
  onChange,
  allowClear = true,
}: {
  label: string;
  value: LandingFontKey | undefined;
  pageFont: LandingFontKey;
  onChange: (next: LandingFontKey | undefined) => void;
  allowClear?: boolean;
}) {
  const active = value || pageFont;
  return (
    <div className="rounded-lg border px-2.5 py-2" style={{ borderColor: ROW_BORDER }}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-xs font-semibold" style={{ color: TEXT }}>
          {label}
        </p>
        <span className="truncate text-[10px]" style={{ color: TEXT_SUBTLE, fontFamily: LANDING_FONTS[active].display }}>
          {value ? LANDING_FONTS[value].name : allowClear ? `Auto · ${LANDING_FONTS[pageFont].name}` : LANDING_FONTS[pageFont].name}
        </span>
      </div>
      <div className="flex max-h-28 flex-col gap-0.5 overflow-y-auto">
        {allowClear ? (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="flex min-h-[32px] items-center justify-between rounded-md px-2 py-1 text-left transition hover:bg-white/10"
          >
            <span className="text-xs font-medium" style={{ color: TEXT }}>
              Same as page
            </span>
            {!value ? <Check className="h-3.5 w-3.5" style={{ color: ACTIVE_TEXT }} /> : null}
          </button>
        ) : null}
        {LANDING_FONT_KEYS.map((key) => {
          const font = LANDING_FONTS[key];
          const selected = allowClear ? value === key : active === key;
          return (
            <button
              key={key}
              type="button"
              onMouseEnter={() => loadLandingFont(key)}
              onFocus={() => loadLandingFont(key)}
              onClick={() => {
                loadLandingFont(key);
                onChange(key);
              }}
              className="flex min-h-[32px] items-center justify-between rounded-md px-2 py-1 text-left transition hover:bg-white/10"
              style={{ background: selected ? 'rgba(16,185,129,0.16)' : undefined }}
            >
              <span className="truncate text-sm" style={{ color: TEXT, fontFamily: font.display }}>
                {font.name}
              </span>
              {selected ? <Check className="h-3.5 w-3.5 shrink-0" style={{ color: ACTIVE_TEXT }} /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function RoleTypeBlock({
  title,
  bold,
  italic,
  underline,
  onStyleChange,
  allowBold = true,
  allowItalic = true,
  allowUnderline = true,
  deskValue,
  deskFallback,
  deskMin,
  deskMax,
  onDeskChange,
  onDeskClear,
  mobileValue,
  mobileFallback,
  mobileMin,
  mobileMax,
  onMobileChange,
  onMobileClear,
  sizeDisabled,
  sizeDisabledReason,
}: {
  title: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  onStyleChange: (patch: { bold?: boolean; italic?: boolean; underline?: boolean }) => void;
  allowBold?: boolean;
  allowItalic?: boolean;
  allowUnderline?: boolean;
  deskValue: number | undefined;
  deskFallback: number;
  deskMin: number;
  deskMax: number;
  onDeskChange: (px: number) => void;
  onDeskClear: () => void;
  mobileValue: number | undefined;
  mobileFallback: number;
  mobileMin: number;
  mobileMax: number;
  onMobileChange: (px: number) => void;
  onMobileClear: () => void;
  sizeDisabled?: boolean;
  sizeDisabledReason?: string;
}) {
  return (
    <div className="space-y-2 rounded-xl border p-2" style={{ borderColor: 'rgba(255,255,255,0.10)', background: 'rgba(255,255,255,0.03)' }}>
      <TypeStyleRow
        label={title}
        bold={bold}
        italic={italic}
        underline={underline}
        onChange={onStyleChange}
        allowBold={allowBold}
        allowItalic={allowItalic}
        allowUnderline={allowUnderline}
      />
      <FontSizeRow
        label="Desk"
        value={deskValue}
        fallback={deskFallback}
        min={deskMin}
        max={deskMax}
        onChange={onDeskChange}
        onClear={onDeskClear}
        disabled={sizeDisabled}
        disabledReason={sizeDisabledReason}
      />
      <FontSizeRow
        label="Mobile"
        value={mobileValue}
        fallback={mobileFallback}
        min={mobileMin}
        max={mobileMax}
        onChange={onMobileChange}
        onClear={onMobileClear}
        disabled={sizeDisabled}
        disabledReason={sizeDisabledReason}
      />
    </div>
  );
}

export function Segment({
  icon,
  label,
  value,
  active,
  onClick,
  disabled,
  disabledReason,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  disabledReason?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={disabled ? disabledReason : undefined}
      className={cn(
        'flex min-h-[46px] w-full items-center gap-1.5 rounded-xl px-2.5 py-2.5 text-left transition sm:gap-2 sm:px-3',
        disabled ? 'cursor-not-allowed opacity-45' : 'hover:brightness-110',
      )}
      style={{
        background: active ? 'rgba(255,255,255,0.12)' : SEG_BG,
        border: `1px solid ${SEG_BORDER}`,
      }}
    >
      <span className="shrink-0">{icon}</span>
      <span className="shrink-0 whitespace-nowrap text-sm font-medium" style={{ color: TEXT }}>
        {label}
      </span>
      <span className="ml-auto flex min-w-0 items-center gap-1">
        {/* Value can truncate in 6-col; keep readable from sm–xl (3-col) and show fully at xl+. */}
        <span className="max-w-[5.5rem] truncate text-sm xl:max-w-none" style={{ color: TEXT_MUTED }} title={value}>
          {value}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: TEXT_MUTED }} />
      </span>
    </button>
  );
}

export function Popover({
  children,
  title,
  align = 'left',
  className,
  onClose,
}: {
  children: React.ReactNode;
  title: string;
  align?: 'left' | 'center' | 'right';
  className?: string;
  onClose: () => void;
}) {
  return (
    <div
      className={cn(
        'absolute bottom-[calc(100%+10px)] z-50 max-h-[min(70vh,520px)] w-[min(92vw,380px)] overflow-y-auto rounded-2xl p-3 shadow-2xl',
        align === 'center' ? 'left-1/2 -translate-x-1/2' : align === 'right' ? 'right-0' : 'left-0',
        className,
      )}
      style={{ background: DOCK_BG, border: `1px solid ${DOCK_BORDER}`, backdropFilter: 'blur(20px)' }}
    >
      <div className="mb-2 flex items-center justify-between border-b pb-2" style={{ borderColor: 'rgba(255,255,255,0.10)' }}>
        <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: TEXT_MUTED }}>
          {title}
        </p>
        <button type="button" onClick={onClose} className="rounded p-1" aria-label={`Close ${title}`}>
          <X className="h-3.5 w-3.5" style={{ color: TEXT_MUTED }} />
        </button>
      </div>
      {children}
    </div>
  );
}

export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.min(options.length, 3)}, minmax(0, 1fr))` }}>
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className="rounded-lg border px-2 py-2 text-xs font-semibold transition"
            style={{
              borderColor: active ? ACTIVE_BORDER : 'rgba(255,255,255,0.14)',
              background: active ? ACTIVE_BG : 'rgba(255,255,255,0.06)',
              color: active ? ACTIVE_TEXT : TEXT_MUTED,
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
