import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { resolveLandingFontKey } from '../../../themes/landingFonts';
import { cn } from '../../../utils/cn';
import type { LandingDesignValue } from '../../../themes/landingDesign.types';
import { fontSupportsBold, fontSupportsItalic, resolveRoleFontKey, templateSupports } from './capabilities';
import { TEXT, TEXT_MUTED } from './constants';
import { Gated, RoleFontPicker, RoleTypeBlock, SectionLabel, TypeStyleRow, FontSizeRow, type TypeStylePatch } from './primitives';
import type { DesignUpdater } from './types';

type RoleConfig = {
  id: string;
  title: string;
  fontKey: 'h1FontFamily' | 'h2FontFamily' | 'h3FontFamily' | 'bodyFontFamily' | 'buttonFontFamily';
  bold: keyof LandingDesignValue;
  italic: keyof LandingDesignValue;
  underline: keyof LandingDesignValue;
  deskKey: keyof LandingDesignValue;
  mobileKey: keyof LandingDesignValue;
  deskFallback: number;
  deskMin: number;
  deskMax: number;
  mobileFallback: number;
  mobileMin: number;
  mobileMax: number;
  fontControl: 'displayFont' | 'bodyFont' | 'buttonFont';
  deskControl?: 'h1Size' | 'h2Size' | 'bodySize';
  mobileControl?: 'h1SizeMobile' | 'h2SizeMobile' | 'bodySizeMobile';
};

const ROLES: RoleConfig[] = [
  {
    id: 'h1', title: 'H1', fontKey: 'h1FontFamily', bold: 'h1Bold', italic: 'h1Italic', underline: 'h1Underline',
    deskKey: 'h1FontSize', mobileKey: 'h1FontSizeMobile', deskFallback: 40, deskMin: 22, deskMax: 72,
    mobileFallback: 28, mobileMin: 18, mobileMax: 56, fontControl: 'displayFont', deskControl: 'h1Size', mobileControl: 'h1SizeMobile',
  },
  {
    id: 'h2', title: 'H2', fontKey: 'h2FontFamily', bold: 'h2Bold', italic: 'h2Italic', underline: 'h2Underline',
    deskKey: 'h2FontSize', mobileKey: 'h2FontSizeMobile', deskFallback: 24, deskMin: 16, deskMax: 48,
    mobileFallback: 20, mobileMin: 14, mobileMax: 36, fontControl: 'displayFont', deskControl: 'h2Size', mobileControl: 'h2SizeMobile',
  },
  {
    id: 'h3', title: 'H3', fontKey: 'h3FontFamily', bold: 'h3Bold', italic: 'h3Italic', underline: 'h3Underline',
    deskKey: 'h3FontSize', mobileKey: 'h3FontSizeMobile', deskFallback: 18, deskMin: 14, deskMax: 36,
    mobileFallback: 16, mobileMin: 12, mobileMax: 28, fontControl: 'displayFont',
  },
  {
    id: 'p', title: 'P', fontKey: 'bodyFontFamily', bold: 'bodyBold', italic: 'bodyItalic', underline: 'bodyUnderline',
    deskKey: 'bodyFontSize', mobileKey: 'bodyFontSizeMobile', deskFallback: 16, deskMin: 12, deskMax: 24,
    mobileFallback: 15, mobileMin: 12, mobileMax: 20, fontControl: 'bodyFont', deskControl: 'bodySize', mobileControl: 'bodySizeMobile',
  },
  {
    id: 'button', title: 'BUTTON TEXT', fontKey: 'buttonFontFamily', bold: 'buttonTextBold', italic: 'buttonTextItalic', underline: 'buttonTextUnderline',
    deskKey: 'buttonFontSize', mobileKey: 'buttonFontSizeMobile', deskFallback: 14, deskMin: 11, deskMax: 24,
    mobileFallback: 13, mobileMin: 11, mobileMax: 20, fontControl: 'buttonFont',
  },
];

function stylePatch(role: Pick<RoleConfig, 'bold' | 'italic' | 'underline'>, patch: TypeStylePatch) {
  return {
    [role.bold]: patch.bold || undefined,
    [role.italic]: patch.italic || undefined,
    [role.underline]: patch.underline || undefined,
  } as Partial<LandingDesignValue>;
}

export function TypePanel({ design, update }: { design: LandingDesignValue; update: DesignUpdater }) {
  const [captionOpen, setCaptionOpen] = useState(false);
  const templateId = design.templateId;
  const pageFont = resolveLandingFontKey(design.fontFamily);
  const allowUnderline = templateSupports(templateId, 'underline');
  const captionFont = resolveRoleFontKey(design.bodyFontFamily, design.fontFamily);

  return (
    <div className="space-y-2">
      <SectionLabel>Fonts by role</SectionLabel>
      {ROLES.map((role) => {
        if (!templateSupports(templateId, role.fontControl)) return null;
        return (
          <div key={role.id}>
            <RoleFontPicker
              label={role.title}
              value={design[role.fontKey]}
              pageFont={pageFont}
              onChange={(next) => update({ [role.fontKey]: next } as Partial<LandingDesignValue>)}
            />
          </div>
        );
      })}

      <SectionLabel>Sizes and styles</SectionLabel>
      {ROLES.map((role) => {
        const roleFont = resolveRoleFontKey(design[role.fontKey], design.fontFamily);
        const supported =
          (!role.deskControl || templateSupports(templateId, role.deskControl)) &&
          (!role.mobileControl || templateSupports(templateId, role.mobileControl));
        if (!supported) return null;
        return (
          <div key={role.id}>
            <RoleTypeBlock
              title={role.title}
              bold={design[role.bold] as boolean | undefined}
              italic={design[role.italic] as boolean | undefined}
              underline={design[role.underline] as boolean | undefined}
              allowBold={fontSupportsBold(roleFont)}
              allowItalic={fontSupportsItalic(roleFont)}
              allowUnderline={allowUnderline}
              onStyleChange={(patch) => update(stylePatch(role, patch))}
              deskValue={design[role.deskKey] as number | undefined}
              deskFallback={role.deskFallback}
              deskMin={role.deskMin}
              deskMax={role.deskMax}
              onDeskChange={(px) => update({ [role.deskKey]: px } as Partial<LandingDesignValue>, role.deskKey)}
              onDeskClear={() => update({ [role.deskKey]: undefined } as Partial<LandingDesignValue>)}
              mobileValue={design[role.mobileKey] as number | undefined}
              mobileFallback={role.mobileFallback}
              mobileMin={role.mobileMin}
              mobileMax={role.mobileMax}
              onMobileChange={(px) => update({ [role.mobileKey]: px } as Partial<LandingDesignValue>, role.mobileKey)}
              onMobileClear={() => update({ [role.mobileKey]: undefined } as Partial<LandingDesignValue>)}
            />
          </div>
        );
      })}

      <div className="rounded-xl border" style={{ borderColor: 'rgba(255,255,255,0.10)' }}>
        <button
          type="button"
          onClick={() => setCaptionOpen((v) => !v)}
          className="flex w-full items-center justify-between px-2.5 py-2 text-left"
          aria-expanded={captionOpen}
        >
          <span className="text-xs font-semibold" style={{ color: TEXT }}>
            Caption / small
          </span>
          <ChevronDown className={cn('h-3.5 w-3.5 transition', captionOpen && 'rotate-180')} style={{ color: TEXT_MUTED }} />
        </button>
        {captionOpen ? (
          <div className="space-y-2 border-t px-2 pb-2 pt-2" style={{ borderColor: 'rgba(255,255,255,0.10)' }}>
            <TypeStyleRow
              label="Caption"
              bold={design.smallBold}
              italic={design.smallItalic}
              underline={design.smallUnderline}
              allowBold={fontSupportsBold(captionFont)}
              allowItalic={fontSupportsItalic(captionFont)}
              allowUnderline={allowUnderline}
              onChange={(patch) =>
                update({
                  smallBold: patch.bold || undefined,
                  smallItalic: patch.italic || undefined,
                  smallUnderline: patch.underline || undefined,
                })
              }
            />
            <FontSizeRow
              label="Size"
              value={design.smallFontSize}
              fallback={13}
              min={10}
              max={18}
              onChange={(px) => update({ smallFontSize: px }, 'smallFontSize')}
              onClear={() => update({ smallFontSize: undefined })}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
