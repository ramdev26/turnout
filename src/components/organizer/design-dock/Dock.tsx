import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronUp, Palette, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import {
  LANDING_FONTS,
  loadLandingFont,
  resolveLandingFontKey,
} from '../../../themes/landingFonts';
import { ensureContrast, isLightHex } from '../../../themes/color';
import { contrastWarningSummary, resolveLandingDesign } from '../../../themes/landingTokens';
import { LANDING_LAYOUT_TEMPLATES, type LandingDesignValue } from '../../../themes/landingDesign.types';
import type { LandingDisplayMode, LandingStyle } from '../../../types';
import { AdvancedPanel } from './AdvancedPanel';
import { applyTemplate } from './applyTemplate';
import { templateSupports, UNSUPPORTED_TOOLTIP } from './capabilities';
import { DOCK_BG, DOCK_BORDER, GLOW, TEXT, TEXT_MUTED, TEXT_SUBTLE } from './constants';
import { ChipGroup, ColorRow, Popover, RoleFontPicker, Segment, asHex } from './primitives';
import { TemplatePicker } from './TemplatePicker';
import type { ContrastToken, ContrastWarningMap } from './types';
import { useDesignHistory } from './useDesignHistory';

type DockControl = 'mode' | 'primary' | 'pageBg' | 'font' | 'corner' | 'button' | null;

const MODE_OPTIONS: { id: LandingDisplayMode; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

const STYLE_OPTIONS: { id: LandingStyle; label: string }[] = [
  { id: 'minimal', label: 'Minimal' },
  { id: 'glass', label: 'Glass' },
  { id: 'bold', label: 'Bold' },
];

function templateName(templateId: LandingDesignValue['templateId']): string {
  return LANDING_LAYOUT_TEMPLATES.find((t) => t.id === templateId)?.name ?? 'this layout';
}

function buildWarningMap(design: LandingDesignValue): ContrastWarningMap {
  const warnings = resolveLandingDesign(design, design.templateId).contrastWarnings;
  const map: ContrastWarningMap = {};
  for (const w of warnings) {
    if (
      w.token === 'buttonTextColor' ||
      w.token === 'bodyTextColor' ||
      w.token === 'headingColor' ||
      w.token === 'mutedTextColor' ||
      w.token === 'iconColor' ||
      w.token === 'linkColor'
    ) {
      map[w.token] = w;
    }
  }
  return map;
}

export function LandingDesignDock({
  design,
  onDesignChange,
}: {
  design: LandingDesignValue;
  onDesignChange: (next: LandingDesignValue) => void;
}) {
  const [open, setOpen] = useState<DockControl>(null);
  const [expanded, setExpanded] = useState(false);
  const [offerDefaults, setOfferDefaults] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { commit, undo, redo, canUndo, canRedo } = useDesignHistory(design, onDesignChange);

  const update = (patch: Partial<LandingDesignValue>, coalesceKey?: string) => {
    commit((cur) => ({ ...cur, ...patch }), coalesceKey ? { coalesceKey } : undefined);
  };

  const toggle = (control: DockControl) => setOpen((cur) => (cur === control ? null : control));

  const selectTemplate = (templateId: LandingDesignValue['templateId']) => {
    if (templateId === design.templateId) return;
    commit({ ...design, templateId });
    setOfferDefaults(true);
    setOpen(null);
  };

  const useLayoutDefaults = () => {
    const next = applyTemplate(design, design.templateId);
    loadLandingFont(next.fontFamily);
    commit(next);
    setOfferDefaults(false);
    setOpen(null);
  };

  const resetToDefault = () => {
    const name = templateName(design.templateId);
    const ok = window.confirm(`Reset colours and fonts to the ${name} defaults?`);
    if (!ok) return;
    const next = applyTemplate(design, design.templateId);
    loadLandingFont(next.fontFamily);
    commit(next);
    setOfferDefaults(false);
    setOpen(null);
  };

  useEffect(() => {
    const needItalic = !!(
      design.h1Italic ||
      design.h2Italic ||
      design.h3Italic ||
      design.bodyItalic ||
      design.smallItalic ||
      design.buttonTextItalic
    );
    loadLandingFont(design.fontFamily, { italic: needItalic });
    for (const key of [design.h1FontFamily, design.h2FontFamily, design.h3FontFamily, design.bodyFontFamily, design.buttonFontFamily]) {
      if (key) loadLandingFont(key, { italic: needItalic });
    }
  }, [
    design.fontFamily,
    design.h1FontFamily,
    design.h2FontFamily,
    design.h3FontFamily,
    design.bodyFontFamily,
    design.buttonFontFamily,
    design.h1Italic,
    design.h2Italic,
    design.h3Italic,
    design.bodyItalic,
    design.smallItalic,
    design.buttonTextItalic,
  ]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-turnout-picker]')) return;
      setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable ||
          t instanceof HTMLTextAreaElement ||
          (t instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color'].includes(t.type)))
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (!canUndo) return;
        e.preventDefault();
        undo();
        return;
      }
      if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (!canRedo) return;
        e.preventDefault();
        redo();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [undo, redo, canUndo, canRedo]);

  const warnings = useMemo(() => buildWarningMap(design), [design]);
  const resolved = useMemo(() => resolveLandingDesign(design, design.templateId), [design]);
  const warningSummary = useMemo(
    () => contrastWarningSummary(resolved.contrastWarnings),
    [resolved.contrastWarnings]
  );

  const fixContrast = (token: ContrastToken) => {
    const warning = warnings[token];
    if (!warning) return;
    const bg =
      token === 'buttonTextColor'
        ? resolved.tokens.buttonFill
        : resolved.tokens.pageBgSolid;
    const next = ensureContrast(warning.fg, bg, warning.min);
    update({ [token]: next } as Partial<LandingDesignValue>);
  };

  const fontKey = resolveLandingFontKey(design.fontFamily);
  const fontsValue = LANDING_FONTS[fontKey].name;
  const modeValue = MODE_OPTIONS.find((o) => o.id === design.displayMode)?.label ?? 'Auto';
  const cornerValue = STYLE_OPTIONS.find((o) => o.id === design.landingStyle)?.label ?? 'Glass';
  const templateValue = templateName(design.templateId);
  const summary = `${templateValue} · ${fontsValue} · ${modeValue} · ${cornerValue}`;

  // Sit in the main content column (sidebar is fixed w-[240px] z-50 at lg+).
  // z-[60] keeps Mode / dock chrome above the sidebar nav.
  const dockPosition =
    'pointer-events-none fixed bottom-0 left-0 right-0 z-[60] flex justify-center px-3 lg:left-[240px] sm:px-4';

  if (!expanded) {
    return (
      <div className={`${dockPosition} pb-[max(1rem,env(safe-area-inset-bottom))]`}>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="pointer-events-auto inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold shadow-2xl transition hover:brightness-110"
          style={{ background: DOCK_BG, border: `1px solid ${DOCK_BORDER}`, color: TEXT, backdropFilter: 'blur(20px)' }}
          aria-label="Open design bar"
        >
          <Palette className="h-4 w-4" style={{ color: design.primaryColor }} />
          Customize design
          <ChevronUp className="h-4 w-4" style={{ color: TEXT_MUTED }} />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={`${dockPosition} pb-[max(0.75rem,env(safe-area-inset-bottom))]`}
    >
      <div
        className="landing-fade-in pointer-events-auto w-full max-w-5xl rounded-2xl px-3 pb-3 pt-2 shadow-2xl sm:px-4 sm:pb-4"
        style={{
          background: DOCK_BG,
          border: `1px solid ${DOCK_BORDER}`,
          backdropFilter: 'blur(20px)',
          boxShadow: GLOW,
        }}
      >
        <button
          type="button"
          onClick={() => {
            setExpanded(false);
            setOpen(null);
          }}
          className="group mx-auto mb-2 flex w-full min-h-[32px] flex-col items-center justify-center gap-1 py-1"
          aria-label="Hide design bar"
          title="Hide design bar"
        >
          <span className="h-1 w-9 rounded-full transition group-hover:w-12" style={{ background: 'rgba(255,255,255,0.25)' }} />
        </button>

        {warningSummary ? (
          <div
            className="mb-2 rounded-xl border px-3 py-2 text-xs font-semibold"
            style={{
              borderColor: 'rgba(251, 191, 36, 0.45)',
              background: 'rgba(251, 191, 36, 0.12)',
              color: '#fde68a',
            }}
            role="status"
          >
            {warningSummary}
          </div>
        ) : null}

        <div className="mb-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: TEXT_SUBTLE }}>
                System design console
              </p>
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: TEXT_MUTED }}>
                Customize design
              </p>
              <p className="text-[11px]" style={{ color: TEXT_SUBTLE }}>
                {summary}
              </p>
            </div>
          </div>

          <div className="h-px w-full" style={{ background: 'linear-gradient(90deg, rgba(16,185,129,0) 0%, rgba(16,185,129,0.45) 50%, rgba(16,185,129,0) 100%)' }} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium" style={{ color: TEXT_MUTED }}>
              Changes apply live on this page
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={undo}
                disabled={!canUndo}
                className="inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold disabled:opacity-40"
                style={{ color: TEXT_MUTED, borderColor: 'rgba(255,255,255,0.16)', background: 'rgba(255,255,255,0.04)' }}
                title="Undo (Ctrl/Cmd+Z)"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={!canRedo}
                className="inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold disabled:opacity-40"
                style={{ color: TEXT_MUTED, borderColor: 'rgba(255,255,255,0.16)', background: 'rgba(255,255,255,0.04)' }}
                title="Redo (Shift+Ctrl/Cmd+Z)"
              >
                <Redo2 className="h-3.5 w-3.5" />
                Redo
              </button>
              <button
                type="button"
                onClick={resetToDefault}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
                style={{ color: TEXT_MUTED, borderColor: 'rgba(255,255,255,0.16)', background: 'rgba(255,255,255,0.04)' }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            </div>
          </div>

          {offerDefaults ? (
            <button
              type="button"
              onClick={useLayoutDefaults}
              className="text-left text-[11px] font-semibold underline-offset-2 hover:underline"
              style={{ color: '#6ee7b7' }}
            >
              Use this layout&apos;s default look
            </button>
          ) : null}
        </div>

        <TemplatePicker templateId={design.templateId} onSelect={selectTemplate} />

        {/* Below xl (~1280) keep 3-up / 2 rows so values stay readable with the sidebar offset. */}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          <div className="relative col-span-1">
            <Segment
              icon={<span className="text-[10px] font-bold" style={{ color: TEXT_MUTED }}>Aa</span>}
              label="Mode"
              value={modeValue}
              active={open === 'mode'}
              onClick={() => toggle('mode')}
            />
            {open === 'mode' ? (
              <Popover title="Mode" onClose={() => setOpen(null)}>
                <ChipGroup
                  options={MODE_OPTIONS}
                  value={design.displayMode}
                  onChange={(displayMode) => {
                    update({ displayMode });
                    setOpen(null);
                  }}
                />
              </Popover>
            ) : null}
          </div>

          <div className="relative col-span-1">
            <Segment
              icon={
                <span
                  className="h-3.5 w-3.5 rounded-full ring-1 ring-white/30"
                  style={{ background: design.primaryColor }}
                />
              }
              label="Primary"
              value={asHex(design.primaryColor, '#059669')}
              active={open === 'primary'}
              onClick={() => toggle('primary')}
              disabled={!templateSupports(design.templateId, 'accent')}
              disabledReason={UNSUPPORTED_TOOLTIP}
            />
            {open === 'primary' ? (
              <Popover title="Primary colour" onClose={() => setOpen(null)}>
                <ColorRow
                  label="Primary"
                  value={design.primaryColor}
                  fallback="#059669"
                  onChange={(hex) => update({ primaryColor: hex }, 'primaryColor')}
                />
              </Popover>
            ) : null}
          </div>

          <div className="relative col-span-1">
            <Segment
              icon={
                <span
                  className="h-3.5 w-3.5 rounded-sm ring-1 ring-white/30"
                  style={{ background: asHex(design.pageBackgroundColor, '#ffffff') }}
                />
              }
              label="Page bg"
              value={design.pageBackgroundColor ? asHex(design.pageBackgroundColor, '#ffffff') : 'Auto'}
              active={open === 'pageBg'}
              onClick={() => toggle('pageBg')}
              disabled={!templateSupports(design.templateId, 'pageBackground')}
              disabledReason={UNSUPPORTED_TOOLTIP}
            />
            {open === 'pageBg' ? (
              <Popover title="Page background" onClose={() => setOpen(null)}>
                <ColorRow
                  label="Page background"
                  value={design.pageBackgroundColor}
                  fallback="#ffffff"
                  onChange={(hex) => {
                    const patch: Partial<LandingDesignValue> = { pageBackgroundColor: hex };
                    if (!isLightHex(hex)) {
                      if (!design.surfaceColor || isLightHex(design.surfaceColor)) {
                        patch.surfaceColor = '#141414';
                      }
                      if (!design.surfaceMutedColor || isLightHex(design.surfaceMutedColor)) {
                        patch.surfaceMutedColor = '#0f0f0f';
                      }
                      if (design.displayMode !== 'dark') {
                        patch.displayMode = 'dark';
                      }
                    }
                    update(patch, 'pageBackgroundColor');
                  }}
                  onClear={() => update({ pageBackgroundColor: undefined })}
                />
              </Popover>
            ) : null}
          </div>

          <div className="relative col-span-1">
            <Segment
              icon={
                <span className="text-sm font-semibold" style={{ color: TEXT, fontFamily: LANDING_FONTS[fontKey].display }}>
                  Ag
                </span>
              }
              label="Font"
              value={fontsValue}
              active={open === 'font'}
              onClick={() => toggle('font')}
              disabled={!templateSupports(design.templateId, 'displayFont')}
              disabledReason={UNSUPPORTED_TOOLTIP}
            />
            {open === 'font' ? (
              <Popover title="Font pairing" align="center" onClose={() => setOpen(null)}>
                <RoleFontPicker
                  label="All text"
                  value={design.fontFamily}
                  pageFont={fontKey}
                  allowClear={false}
                  onChange={(next) => {
                    if (next) update({ fontFamily: next });
                  }}
                />
              </Popover>
            ) : null}
          </div>

          <div className="relative col-span-1">
            <Segment
              icon={<span className="text-[10px] font-bold" style={{ color: TEXT_MUTED }}>[]</span>}
              label="Corners"
              value={cornerValue}
              active={open === 'corner'}
              onClick={() => toggle('corner')}
            />
            {open === 'corner' ? (
              <Popover title="Corner style" align="center" onClose={() => setOpen(null)}>
                <ChipGroup
                  options={STYLE_OPTIONS}
                  value={design.landingStyle}
                  onChange={(landingStyle) => {
                    update({ landingStyle });
                    setOpen(null);
                  }}
                />
              </Popover>
            ) : null}
          </div>

          <div className="relative col-span-1">
            <Segment
              icon={
                <span
                  className="h-3.5 w-3.5 rounded-full ring-1 ring-white/30"
                  style={{ background: asHex(design.buttonColor, design.primaryColor) }}
                />
              }
              label="Button"
              value={design.buttonColor ? asHex(design.buttonColor, design.primaryColor) : 'Auto'}
              active={open === 'button'}
              onClick={() => toggle('button')}
              disabled={!templateSupports(design.templateId, 'buttonFill')}
              disabledReason={UNSUPPORTED_TOOLTIP}
            />
            {open === 'button' ? (
              <Popover title="Button colour" align="right" onClose={() => setOpen(null)}>
                <ColorRow
                  label="Button"
                  value={design.buttonColor}
                  fallback={design.primaryColor}
                  onChange={(hex) => update({ buttonColor: hex }, 'buttonColor')}
                  onClear={() => update({ buttonColor: undefined })}
                  badge={
                    warnings.buttonTextColor ? (
                      <span className="sr-only">{warnings.buttonTextColor.message}</span>
                    ) : null
                  }
                />
                {design.buttonTextColor || warnings.buttonTextColor ? (
                  <div className="mt-2">
                    <ColorRow
                      label="Button text"
                      value={design.buttonTextColor}
                      fallback={resolved.tokens.buttonText}
                      onChange={(hex) => update({ buttonTextColor: hex }, 'buttonTextColor')}
                      onClear={() => update({ buttonTextColor: undefined })}
                      badge={
                        warnings.buttonTextColor ? (
                          // Advanced also shows this; surface Fix on the main button control when set.
                          <button
                            type="button"
                            className="mt-1.5 text-[10px] font-bold"
                            style={{ color: '#fcd34d' }}
                            onClick={() => fixContrast('buttonTextColor')}
                          >
                            {warnings.buttonTextColor.message} · Fix
                          </button>
                        ) : null
                      }
                    />
                  </div>
                ) : null}
              </Popover>
            ) : null}
          </div>
        </div>

        <AdvancedPanel design={design} update={update} warnings={warnings} onFixContrast={fixContrast} />
      </div>
    </div>
  );
}
