import React from 'react';
import { Check } from 'lucide-react';
import { LANDING_LAYOUT_TEMPLATES, type LandingDesignValue } from '../../../themes/landingDesign.types';
import { cn } from '../../../utils/cn';
import { DOCK_BG, TEXT, TEXT_MUTED } from './constants';

export const TemplateThumb: React.FC<{
  id: LandingDesignValue['templateId'];
  name: string;
  active: boolean;
  onClick: () => void;
}> = ({ id, name, active, onClick }) => {
  const wireframe = {
    'template-2': (
      <div className="grid h-full grid-cols-[1fr_0.55fr] gap-1 p-1.5">
        <div className="flex flex-col gap-1">
          <div className="h-1.5 rounded-sm bg-white/20" />
          <div className="h-4 rounded-sm bg-white/35" />
          <div className="flex-1 rounded-sm bg-white/15" />
        </div>
        <div className="rounded-sm bg-white/28" />
      </div>
    ),
    'template-6': (
      <div className="grid h-full grid-cols-[1.15fr_0.85fr] gap-1 p-1.5">
        <div className="flex flex-col gap-1">
          <div className="flex-1 rounded-sm bg-white/80" />
          <div className="flex justify-center gap-0.5">
            <div className="h-2 w-2 rounded-[2px] bg-white/55" />
            <div className="h-2 w-2 rounded-[2px] bg-white/35" />
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <div className="h-2 rounded-sm bg-white/45" />
          <div className="h-3 rounded-sm bg-white/70" />
          <div className="flex-1 rounded-sm border border-white/20 bg-white/25" />
        </div>
      </div>
    ),
    'template-10': (
      <div className="grid h-full grid-cols-[1.15fr_0.85fr] gap-1 p-1.5">
        <div className="flex flex-col gap-1">
          <div className="h-5 rounded-sm bg-white/85" />
          <div className="flex-1 rounded-sm bg-white/70" />
          <div className="h-2 rounded-sm bg-white/45" />
        </div>
        <div className="flex flex-col gap-1">
          <div className="h-2 rounded-sm bg-white/60" />
          <div className="h-3 rounded-sm bg-white/45" />
          <div className="h-6 rounded-sm border border-white/25 bg-white/30" />
          <div className="flex-1 rounded-sm border border-white/20 bg-white/20" />
        </div>
      </div>
    ),
    'template-7': (
      <div className="flex h-full flex-col gap-1 p-1.5">
        <div className="h-4 rounded-sm bg-white/80" />
        <div className="grid flex-1 grid-cols-[1.35fr_0.65fr] gap-1">
          <div className="flex flex-col gap-1">
            <div className="h-2 w-4/5 rounded-sm bg-white/50" />
            <div className="h-2 w-3/5 rounded-sm bg-white/30" />
            <div className="mt-auto h-3 rounded-sm border border-white/20 bg-white/20" />
          </div>
          <div className="rounded-sm bg-white/35 shadow-inner" />
        </div>
      </div>
    ),
    'template-8': (
      <div className="grid h-full grid-cols-[0.72fr_1.28fr] gap-1 p-1.5">
        <div className="flex flex-col gap-1">
          <div className="aspect-square rounded-sm bg-white/75" />
          <div className="h-1.5 w-3/4 rounded-sm bg-white/40" />
          <div className="h-1.5 w-1/2 rounded-sm bg-white/25" />
        </div>
        <div className="flex flex-col gap-1">
          <div className="h-3 w-4/5 rounded-sm bg-white/55" />
          <div className="h-2 w-3/5 rounded-sm bg-white/30" />
          <div className="mt-auto flex-1 rounded-sm border border-white/20 bg-white/20" />
        </div>
      </div>
    ),
    'template-5': (
      <div className="flex h-full flex-col items-center gap-1 p-1.5">
        <div className="h-3 w-3/4 rounded-sm bg-white/35" />
        <div className="h-1.5 w-1/2 rounded-sm bg-white/20" />
        <div className="w-2/3 flex-1 rounded-sm bg-white/15" />
      </div>
    ),
    'template-11': (
      <div className="flex h-full flex-col gap-1 p-1.5" style={{ background: '#050505' }}>
        <div className="flex justify-between gap-1">
          <div className="h-3 w-8 rounded-[2px] bg-white/80" />
          <div className="h-2 w-6 rounded-[2px] bg-[#ff2d8f]/80" />
        </div>
        <div className="h-5 w-4/5 rounded-[2px] bg-white/70" />
        <div className="h-2 w-1/2 rounded-[2px] bg-[#ff2d8f]/70" />
        <div className="mt-auto grid grid-cols-2 gap-1">
          <div className="h-4 rounded-[2px] border border-white/25 bg-black" />
          <div className="h-4 rounded-[2px] border border-[#ff2d8f]/50 bg-black" />
        </div>
      </div>
    ),
    'template-12': (
      <div className="flex h-full flex-col gap-1 p-1.5" style={{ background: '#050505' }}>
        <div className="flex justify-between gap-1">
          <div className="h-3 w-8 rounded-[2px] bg-white/80" />
          <div className="h-2 w-6 rounded-[2px] bg-[#e8342a]/80" />
        </div>
        <div className="h-5 w-4/5 rounded-[2px] bg-white/70" />
        <div className="h-2 w-1/2 rounded-[2px] bg-[#e8342a]/70" />
        <div className="mt-auto grid grid-cols-2 gap-1">
          <div className="h-4 rounded-[2px] border border-white/25 bg-black" />
          <div className="h-4 rounded-[2px] border border-[#e8342a]/50 bg-black" />
        </div>
      </div>
    ),
    'template-14': (
      <div className="flex h-full flex-col gap-1 p-1.5" style={{ background: '#05100f' }}>
        <div className="h-1 w-8 rounded-[1px] bg-[#db272c]/80" />
        <div className="h-3 w-4/5 rounded-[1px] bg-[#f3eee4]/80" />
        <div className="mt-auto h-5 rounded-[1px] bg-[#e10600]" />
      </div>
    ),
    'template-13': (
      <div className="flex h-full flex-col gap-1 p-1.5" style={{ background: '#121110' }}>
        <div className="flex justify-between gap-1">
          <div className="h-3 w-8 rounded-[2px] bg-[#ece4d8]/80" />
          <div className="h-2 w-6 rounded-[2px] bg-[#e0564b]/80" />
        </div>
        <div className="h-5 w-4/5 rounded-[2px] bg-[#ece4d8]/65" />
        <div className="h-2 w-1/2 rounded-[2px] bg-[#bc372d]/75" />
        <div className="mt-auto grid grid-cols-2 gap-1">
          <div className="h-4 rounded-[2px] border border-[#2b2422] bg-[#151312]" />
          <div className="h-4 rounded-[2px] border border-[#bc372d]/50 bg-[#151312]" />
        </div>
      </div>
    ),
  }[id];

  return (
    <button type="button" onClick={onClick} className="group flex shrink-0 flex-col items-center gap-1.5" title={name}>
      <span
        className={cn(
          'relative h-14 w-[4.5rem] overflow-hidden rounded-xl border transition',
          active ? 'ring-2 ring-offset-2' : 'opacity-85 hover:opacity-100',
        )}
        style={{
          background: 'linear-gradient(160deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.05) 100%)',
          borderColor: active ? 'rgba(192,255,114,0.55)' : 'rgba(255,255,255,0.14)',
          ['--tw-ring-color' as string]: '#c0ff72',
          ['--tw-ring-offset-color' as string]: DOCK_BG,
        }}
      >
        {wireframe}
        {active ? (
          <span className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-black/40">
            <Check className="h-2.5 w-2.5 text-white" />
          </span>
        ) : null}
      </span>
      <span className="max-w-[4.5rem] truncate text-[11px] font-medium" style={{ color: active ? TEXT : TEXT_MUTED }}>
        {name}
      </span>
    </button>
  );
};

export function TemplatePicker({
  templateId,
  onSelect,
}: {
  templateId: LandingDesignValue['templateId'];
  onSelect: (templateId: LandingDesignValue['templateId']) => void;
}) {
  return (
    <div className="mb-2 flex items-start gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {LANDING_LAYOUT_TEMPLATES.map((tpl) => (
        <TemplateThumb
          key={tpl.id}
          id={tpl.id}
          name={tpl.name}
          active={templateId === tpl.id}
          onClick={() => onSelect(tpl.id)}
        />
      ))}
    </div>
  );
}
