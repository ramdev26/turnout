import { useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { cn } from '../../../utils/cn';
import type { LandingDesignValue } from '../../../themes/landingDesign.types';
import { hasAdvancedOverrides } from './advancedOverrides';
import { templateSupports } from './capabilities';
import { ButtonPanel } from './ButtonPanel';
import { ContrastBadge } from './ContrastBadge';
import { TEXT, TEXT_MUTED, TEXT_SUBTLE } from './constants';
import { ColorRow, FontSizeRow, Gated, SectionLabel } from './primitives';
import { TypePanel } from './TypePanel';
import type { ContrastToken, ContrastWarningMap, DesignUpdater } from './types';

export function AdvancedPanel({
  design,
  update,
  warnings,
  onFixContrast,
}: {
  design: LandingDesignValue;
  update: DesignUpdater;
  warnings: ContrastWarningMap;
  onFixContrast: (token: ContrastToken) => void;
}) {
  const [open, setOpen] = useState(false);
  const active = hasAdvancedOverrides(design);
  const templateId = design.templateId;

  const badge = (token: ContrastToken) => (
    <ContrastBadge warning={warnings[token]} onFix={() => onFixContrast(token)} />
  );

  const clear = (key: keyof LandingDesignValue) => () => update({ [key]: undefined } as Partial<LandingDesignValue>);
  const set = (key: keyof LandingDesignValue) => (hex: string) =>
    update({ [key]: hex } as Partial<LandingDesignValue>, key);

  return (
    <div className="mt-3 rounded-xl border" style={{ borderColor: 'rgba(255,255,255,0.12)' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full min-h-[44px] items-center justify-between gap-2 px-3 py-2 text-left"
      >
        <span className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: TEXT_MUTED }} />
          <span className="text-sm font-medium" style={{ color: TEXT }}>
            Advanced
          </span>
          {active ? (
            <span
              className="h-2 w-2 rounded-full"
              style={{ background: '#34d399', boxShadow: '0 0 8px rgba(52,211,153,0.8)' }}
              title="Advanced overrides are set"
              aria-label="Advanced overrides are set"
            />
          ) : null}
        </span>
        <span className="flex items-center gap-2">
          <span className="text-[11px]" style={{ color: TEXT_SUBTLE }}>
            {active ? 'Customised' : 'Template defaults'}
          </span>
          <ChevronDown className={cn('h-3.5 w-3.5 transition', open && 'rotate-180')} style={{ color: TEXT_MUTED }} />
        </span>
      </button>

      {open ? (
        <div className="max-h-[min(42vh,420px)] space-y-2 overflow-y-auto border-t px-3 pb-3 pt-2" style={{ borderColor: 'rgba(255,255,255,0.10)' }}>
          <SectionLabel>Colours</SectionLabel>
          <Gated supported={templateSupports(templateId, 'accent')}>
            <ColorRow
              label="Secondary"
              value={design.secondaryColor}
              fallback="#10b981"
              onChange={set('secondaryColor')}
            />
          </Gated>
          <Gated supported={templateSupports(templateId, 'surface')}>
            <ColorRow
              label="Cards / sections"
              value={design.surfaceColor}
              fallback="#ffffff"
              onChange={set('surfaceColor')}
              onClear={clear('surfaceColor')}
            />
          </Gated>
          <Gated supported={templateSupports(templateId, 'surfaceMuted')}>
            <ColorRow
              label="Muted surfaces"
              value={design.surfaceMutedColor}
              fallback="#f4f6fa"
              onChange={set('surfaceMutedColor')}
              onClear={clear('surfaceMutedColor')}
            />
          </Gated>
          <Gated supported={templateSupports(templateId, 'border')}>
            <ColorRow
              label="Borders"
              value={design.borderColor}
              fallback="#d8e0ec"
              onChange={set('borderColor')}
              onClear={clear('borderColor')}
            />
          </Gated>
          <ColorRow
            label="Header"
            value={design.headerBgColor}
            fallback="#ffffff"
            onChange={set('headerBgColor')}
            onClear={clear('headerBgColor')}
          />
          <ColorRow
            label="Footer"
            value={design.footerBgColor}
            fallback="#ffffff"
            onChange={set('footerBgColor')}
            onClear={clear('footerBgColor')}
          />
          <Gated supported={templateSupports(templateId, 'bannerOutline')}>
            <div className="space-y-2">
              <ColorRow
                label="Banner outline"
                value={design.bannerOutlineColor}
                fallback={design.borderColor || '#d8e0ec'}
                onChange={set('bannerOutlineColor')}
                onClear={clear('bannerOutlineColor')}
              />
              <FontSizeRow
                label="Banner outline weight"
                value={design.bannerOutlineWidth}
                fallback={1}
                min={0}
                max={12}
                onChange={(px) => update({ bannerOutlineWidth: px }, 'bannerOutlineWidth')}
                onClear={clear('bannerOutlineWidth')}
              />
            </div>
          </Gated>

          <SectionLabel>Text colours</SectionLabel>
          <Gated supported={templateSupports(templateId, 'heading')}>
            <div className="space-y-2">
              <ColorRow
                label="H1"
                value={design.headingColor}
                fallback={design.bodyTextColor || '#0f172a'}
                onChange={set('headingColor')}
                onClear={clear('headingColor')}
                badge={badge('headingColor')}
              />
              <ColorRow
                label="H2"
                value={design.h2Color}
                fallback={design.mutedTextColor || design.headingColor || '#0f172a'}
                onChange={set('h2Color')}
                onClear={clear('h2Color')}
              />
              <ColorRow
                label="H3"
                value={design.h3Color}
                fallback={design.mutedTextColor || '#64748b'}
                onChange={set('h3Color')}
                onClear={clear('h3Color')}
              />
            </div>
          </Gated>
          <Gated supported={templateSupports(templateId, 'text')}>
            <ColorRow
              label="P"
              value={design.bodyTextColor}
              fallback="#0f172a"
              onChange={set('bodyTextColor')}
              onClear={clear('bodyTextColor')}
              badge={badge('bodyTextColor')}
            />
          </Gated>
          <Gated supported={templateSupports(templateId, 'buttonText')}>
            <ColorRow
              label="BUTTON TEXT"
              value={design.buttonTextColor}
              fallback="#ffffff"
              onChange={set('buttonTextColor')}
              onClear={clear('buttonTextColor')}
              badge={badge('buttonTextColor')}
            />
          </Gated>
          <Gated supported={templateSupports(templateId, 'mutedText')}>
            <ColorRow
              label="Muted text"
              value={design.mutedTextColor}
              fallback="#64748b"
              onChange={set('mutedTextColor')}
              onClear={clear('mutedTextColor')}
              badge={badge('mutedTextColor')}
            />
          </Gated>

          <SectionLabel>Icons and links</SectionLabel>
          <Gated supported={templateSupports(templateId, 'icon')}>
            <ColorRow
              label="Icons"
              value={design.iconColor}
              fallback={design.primaryColor}
              onChange={set('iconColor')}
              onClear={clear('iconColor')}
              badge={badge('iconColor')}
            />
          </Gated>
          <Gated supported={templateSupports(templateId, 'link')}>
            <ColorRow
              label="Links"
              value={design.linkColor}
              fallback={design.primaryColor}
              onChange={set('linkColor')}
              onClear={clear('linkColor')}
              badge={badge('linkColor')}
            />
          </Gated>

          <TypePanel design={design} update={update} />

          <SectionLabel>Button style</SectionLabel>
          <ButtonPanel design={design} update={update} />
        </div>
      ) : null}
    </div>
  );
}
