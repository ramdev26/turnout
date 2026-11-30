import type { LandingDesignValue } from '../../../themes/landingDesign.types';
import { templateSupports } from './capabilities';
import { ACTIVE_BG, ACTIVE_BORDER, ACTIVE_TEXT, BUTTON_SHADOWS, ROW_BORDER, TEXT, TEXT_MUTED, TEXT_SUBTLE } from './constants';
import { ColorRow, FontSizeRow, Gated } from './primitives';
import type { DesignUpdater } from './types';

export function ButtonPanel({ design, update }: { design: LandingDesignValue; update: DesignUpdater }) {
  const templateId = design.templateId;
  return (
    <div className="space-y-2">
      <Gated supported={templateSupports(templateId, 'buttonRadius')}>
        <div className="space-y-1">
          <FontSizeRow
            label="Edges"
            value={design.buttonRadius}
            fallback={12}
            min={0}
            max={48}
            onChange={(px) => update({ buttonRadius: px }, 'buttonRadius')}
            onClear={() => update({ buttonRadius: undefined })}
          />
          <p className="px-0.5 text-[10px]" style={{ color: TEXT_SUBTLE }}>
            Tip: 48px is fully rounded; use Auto for template default.
          </p>
        </div>
      </Gated>
      <Gated supported={templateSupports(templateId, 'buttonOutline')}>
        <div className="space-y-2">
          <FontSizeRow
            label="Outline weight"
            value={design.buttonOutlineWidth}
            fallback={0}
            min={0}
            max={8}
            onChange={(px) => update({ buttonOutlineWidth: px }, 'buttonOutlineWidth')}
            onClear={() => update({ buttonOutlineWidth: undefined })}
          />
          <ColorRow
            label="Outline color"
            value={design.buttonOutlineColor}
            fallback={design.borderColor || design.primaryColor}
            onChange={(hex) => update({ buttonOutlineColor: hex }, 'buttonOutlineColor')}
            onClear={() => update({ buttonOutlineColor: undefined })}
          />
        </div>
      </Gated>
      <Gated supported={templateSupports(templateId, 'buttonShadow')}>
        <div className="rounded-lg border px-2.5 py-2" style={{ borderColor: ROW_BORDER }}>
          <p className="mb-2 text-xs font-semibold" style={{ color: TEXT }}>
            Shadow
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            {BUTTON_SHADOWS.map((opt) => {
              const active = design.buttonShadow === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => update({ buttonShadow: opt.id })}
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
          {design.buttonShadow ? (
            <button
              type="button"
              onClick={() => update({ buttonShadow: undefined })}
              className="mt-1.5 rounded px-1.5 py-1 text-[10px] font-semibold"
              style={{ color: TEXT_MUTED }}
            >
              Auto
            </button>
          ) : null}
        </div>
      </Gated>
    </div>
  );
}
