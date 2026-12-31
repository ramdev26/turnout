import React, { useEffect, useMemo, useState } from 'react';
import { CanvasElement, CanvasDesign, Event, SectionBlock, SectionDesign, Ticket } from '../types';
import { api } from '../api/client';
import type { Speaker, Session } from '../types';
import { LandingShowcasePage } from '../components/landing/LandingShowcase';
import { LandingClassicPage } from '../components/landing/LandingClassic';
import { LandingArenaPage } from '../components/landing/LandingArena';
import { LandingArenaNovaPage } from '../components/landing/LandingArenaNova';
import { LandingSpotlightPage } from '../components/landing/LandingSpotlight';
import { LandingGatherPage } from '../components/landing/LandingGather';
import { LandingPulsePage } from '../components/landing/LandingPulse';
import { LandingLiteraryPage } from '../components/landing/LandingLiterary';
import {
  AboutBlock,
  CheckoutPanel,
  CountdownDisplay,
  EventBanner,
  HeroSubtitle,
  HeroTitle,
  LandingContentGrid,
  LandingPageShell,
  LandingTopBar,
  PremiumBadge,
  SectionHeading,
  TicketsList,
  TicketsSection,
} from '../components/landing/LandingShared';

export type TemplateId =
  | 'template-2'
  | 'template-5'
  | 'template-6'
  | 'template-7'
  | 'template-8'
  | 'template-10'
  | 'template-11'
  | 'template-12'
  | 'template-13'
  | 'template-14'
  | 'template-canvas';

/** January Club CTRL palette (Club CTRL Ember layout). */
export const CLUB_CTRL_EMBER_PALETTE = {
  pageBackgroundColor: '#121110',
  text: '#ECE4D8',
  buttonColor: '#BC372D',
  buttonTextColor: '#161211',
  accentRed: '#CF3A30',
  smallRedText: '#E0564B',
  mutedText: '#B5ACA0',
  lines: '#2B2422',
  surfaceColor: '#1A1816',
  surfaceMutedColor: '#151312',
} as const;

/** Accents from Showcase / Pulse / Ctrl that must not bleed into Ember landings. */
const STALE_CLUB_CTRL_EMBER_COLOR_HEX = new Set(
  [
    '#c0ff72',
    '#0d585b',
    '#b8f25a',
    '#059669',
    '#10b981',
    '#e8342a',
    '#ff2d8f',
    '#000000',
    '#ffffff',
  ].map((h) => h.toLowerCase()),
);

function normalizedHexColor(value?: string | null): string | null {
  const raw = (value || '').trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(raw)) return null;
  return raw.toLowerCase();
}

/** Deep colour fields saved on events using Club CTRL Ember — single source for dock + API. */
export function clubCtrlEmberCustomizationColors() {
  const p = CLUB_CTRL_EMBER_PALETTE;
  return {
    primaryColor: p.accentRed,
    secondaryColor: p.buttonColor,
    pageBackgroundColor: p.pageBackgroundColor,
    surfaceColor: p.surfaceColor,
    surfaceMutedColor: p.surfaceMutedColor,
    buttonColor: p.buttonColor,
    buttonTextColor: p.buttonTextColor,
    headingColor: p.text,
    bodyTextColor: p.text,
    mutedTextColor: p.mutedText,
    borderColor: p.lines,
    linkColor: p.smallRedText,
    iconColor: p.accentRed,
    displayMode: 'dark' as const,
    landingStyle: 'minimal' as const,
  };
}

/**
 * Merge stored customization onto Ember defaults. Stale Showcase/Pulse/Ctrl hex values
 * from duplicated events are replaced so the public page matches the Ember colour card.
 */
export function mergeClubCtrlEmberStoredColors(
  stored: Record<string, string | undefined | null>,
): ReturnType<typeof clubCtrlEmberCustomizationColors> {
  const base = clubCtrlEmberCustomizationColors();
  const pick = (storedKey: keyof typeof base, baseline: string): string => {
    const hex = normalizedHexColor(stored[storedKey] as string | undefined);
    if (!hex || STALE_CLUB_CTRL_EMBER_COLOR_HEX.has(hex)) return baseline;
    if (storedKey === 'pageBackgroundColor' && hex === '#121110') return hex;
    return hex;
  };
  return {
    ...base,
    primaryColor: pick('primaryColor', base.primaryColor),
    secondaryColor: pick('secondaryColor', base.secondaryColor),
    pageBackgroundColor: pick('pageBackgroundColor', base.pageBackgroundColor),
    surfaceColor: pick('surfaceColor', base.surfaceColor),
    surfaceMutedColor: pick('surfaceMutedColor', base.surfaceMutedColor),
    buttonColor: pick('buttonColor', base.buttonColor),
    buttonTextColor: pick('buttonTextColor', base.buttonTextColor),
    headingColor: pick('headingColor', base.headingColor),
    bodyTextColor: pick('bodyTextColor', base.bodyTextColor),
    mutedTextColor: pick('mutedTextColor', base.mutedTextColor),
    borderColor: pick('borderColor', base.borderColor),
    linkColor: pick('linkColor', base.linkColor),
    iconColor: pick('iconColor', base.iconColor),
    displayMode: 'dark',
    landingStyle: 'minimal',
  };
}

/** Layout templates organizers can pick in the design console (excludes custom canvas). */
export type LayoutTemplateId = Exclude<TemplateId, 'template-canvas'>;

/** Canonical list of layout template IDs (single source of truth). */
export const LAYOUT_TEMPLATE_IDS: readonly LayoutTemplateId[] = [
  'template-2',
  'template-5',
  'template-6',
  'template-7',
  'template-8',
  'template-10',
  'template-11',
  'template-12',
  'template-13',
  'template-14',
] as const;

export function isLayoutTemplateId(id?: string | null): id is LayoutTemplateId {
  return !!id && (LAYOUT_TEMPLATE_IDS as readonly string[]).includes(id);
}

/** Pulse (pink) + Club Ctrl layouts share the same poster landing layout. */
export function isPulseFamilyTemplate(id?: string | null): boolean {
  return id === 'template-11' || id === 'template-12' || id === 'template-13';
}

/** Ctrl and Club CTRL Ember use Club Ctrl copy / ticket filtering (not Take My Bass). */
export function isClubCtrlLayoutTemplate(id?: string | null): boolean {
  return id === 'template-12' || id === 'template-13';
}

export function isClubCtrlEmberTemplate(id?: string | null): boolean {
  return id === 'template-13';
}

export function isLiteraryTemplate(id?: string | null): boolean {
  return id === 'template-14';
}

/** Ember never shows the Pulse header cross-link (duplicate events may still have legacy fields). */
export function shouldShowPulseHeaderLink(id?: string | null): boolean {
  return id !== 'template-13';
}

/** Default Pulse header link values when creating or previewing (Ember omits link fields). */
export function pulseHeaderLinkDefaultsForTemplate(
  id?: string | null,
): { pulseHeaderLinkLabel?: string; pulseHeaderLink?: string } {
  if (!isPulseFamilyTemplate(id) || id === 'template-13') return {};
  if (id === 'template-12') {
    return { pulseHeaderLinkLabel: 'Access Take My Bass', pulseHeaderLink: '/tmb' };
  }
  return { pulseHeaderLinkLabel: 'Access Club Ctrl', pulseHeaderLink: '/cc' };
}

export const LANDING_LAYOUT_TEMPLATES: {
  id: LayoutTemplateId;
  name: string;
  description: string;
}[] = [
  { id: 'template-2', name: 'Showcase', description: 'Editorial hero with sidebar checkout' },
  { id: 'template-8', name: 'Gather', description: 'Soft hosted-event card with split layout' },
  { id: 'template-6', name: 'Arena', description: 'Venue carousel with seating picker' },
  { id: 'template-10', name: 'Arena Nova', description: 'Refined arena layout with immersive media and polished mobile UX' },
  { id: 'template-7', name: 'Spotlight', description: 'Featured banner with sticky booking card' },
  { id: 'template-5', name: 'Classic', description: 'Clean single-column stack' },
  { id: 'template-11', name: 'Pulse', description: 'Dark club-poster layout with rooms and price table' },
  { id: 'template-12', name: 'Ctrl', description: 'Same club-poster layout in Club Ctrl red (#e8342a)' },
  {
    id: 'template-13',
    name: 'Club CTRL Ember',
    description: 'Club Ctrl poster layout with warm January ember palette (#121110 / #BC372D)',
  },
  {
    id: 'template-14',
    name: 'Literary Evening',
    description: 'Dark hero, cream event notes, and a passes rail for a ticketed talk',
  },
];

const LEGACY_TEMPLATE_IDS = new Set(['template-1', 'template-3', 'template-4']);

export function resolveLayoutTemplateId(id?: string | null): LayoutTemplateId {
  if (isLayoutTemplateId(id)) return id;
  if (id && LEGACY_TEMPLATE_IDS.has(id)) return 'template-2';
  return 'template-2';
}

/** Respect stored layout template; canvas layouts are preserved. Legacy templates map to Showcase. */
export function resolveTemplateId(event: Pick<Event, 'templateId' | 'customization'>): TemplateId {
  if (event.templateId === 'template-canvas') return 'template-canvas';
  return resolveLayoutTemplateId(event.templateId);
}

export type LandingTemplate = {
  id: TemplateId;
  name: string;
  description: string;
  previewSeed: string;
  render: (props: LandingTemplateProps) => React.ReactElement;
};

export type LandingTemplateProps = {
  event: Event;
  tickets: Ticket[];
  selectedTickets: Record<string, number>;
  onTicketChange: (ticketId: string, quantity: number) => void;
  totalAmount: number;
  onCheckout: () => void;
  isPurchasing: boolean;
  /** When true, public ticket sales are closed because the event start time has passed. */
  ticketSalesClosed?: boolean;
};

function checkoutAside(props: LandingTemplateProps) {
  return (
    <CheckoutPanel
      tickets={props.tickets}
      selectedTickets={props.selectedTickets}
      totalAmount={props.totalAmount}
      onCheckout={props.onCheckout}
      isPurchasing={props.isPurchasing}
      ticketSalesClosed={props.ticketSalesClosed}
    />
  );
}

function ticketsMain(props: LandingTemplateProps) {
  return (
    <TicketsSection
      subtitle={
        props.ticketSalesClosed
          ? 'Ticket sales closed when this event started.'
          : 'Choose your pass. Secure checkout powered by PayHere.'
      }
    >
      <TicketsList
        tickets={props.tickets}
        selectedTickets={props.selectedTickets}
        onTicketChange={props.onTicketChange}
        ticketSalesClosed={props.ticketSalesClosed}
      />
    </TicketsSection>
  );
}

function landingHeroSubtitle(event: Event, override?: string): string {
  const custom = (override ?? '').trim();
  if (custom) return custom;
  return (event.customization?.heroSubtext || '').trim();
}

function safeCanvas(design: CanvasDesign | undefined): CanvasDesign | null {
  if (!design || design.version !== 1 || !design.canvas || !Array.isArray(design.elements)) return null;
  const width = Math.max(600, Math.min(1600, design.canvas.width || 1100));
  const height = Math.max(600, Math.min(2400, design.canvas.height || 900));
  return {
    version: 1,
    canvas: { width, height, background: design.canvas.background || '#111714' },
    elements: design.elements.filter((e) => e && typeof e.id === 'string' && typeof e.type === 'string') as CanvasElement[],
  };
}

function safeSections(design: SectionDesign | undefined): SectionDesign | null {
  if (!design || design.version !== 1 || !design.theme || !Array.isArray(design.blocks)) return null;
  return {
    version: 1,
    theme: {
      contentBackground: design.theme.contentBackground || 'var(--landing-surface)',
      border: design.theme.border || 'var(--landing-border)',
    },
    blocks: design.blocks.filter((b) => b && typeof b.id === 'string' && typeof b.type === 'string') as SectionBlock[],
  };
}

function SectionsRenderer(props: LandingTemplateProps & { design: SectionDesign }) {
  const { event, design } = props;
  const [speakers, setSpeakers] = useState<Speaker[] | null>(null);
  const [sessions, setSessions] = useState<Session[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [sp, se] = await Promise.all([
          api.get<{ speakers: Speaker[] }>(`/api/public/events/${event.id}/speakers`),
          api.get<{ sessions: Session[] }>(`/api/public/events/${event.id}/sessions`),
        ]);
        if (!cancelled) {
          setSpeakers(sp.speakers);
          setSessions(se.sessions);
        }
      } catch {
        if (!cancelled) {
          setSpeakers([]);
          setSessions([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [event.id]);

  const speakerById = useMemo(() => Object.fromEntries((speakers || []).map((s) => [s.id, s])), [speakers]);

  const renderBlock = (b: SectionBlock) => {
    if (b.type === 'hero') {
      return (
        <div className="text-center sm:text-left">
          <div className="landing-poster-frame landing-poster-frame--hero landing-poster-frame--showcase mx-auto mb-8">
            <EventBanner event={event} overlay="none" imageClassName="landing-poster-img" />
          </div>
          <PremiumBadge>{b.props?.eyebrow || 'Featured event'}</PremiumBadge>
          <HeroTitle className="mt-6">{b.props?.title || event.title}</HeroTitle>
          {landingHeroSubtitle(event, b.props?.subtitle) ? <HeroSubtitle>{landingHeroSubtitle(event, b.props?.subtitle)}</HeroSubtitle> : null}
        </div>
      );
    }
    if (b.type === 'tickets') {
      return ticketsMain(props);
    }
    if (b.type === 'countdown') {
      return <CountdownDisplay targetIso={event.date} title={b.props?.title} tba={!!event.customization?.scheduleTba} />;
    }
    if (b.type === 'button') {
      return (
        <button type="button" onClick={props.onCheckout} className="landing-showcase-btn-cta w-full min-h-[48px]">
          {b.props?.text || 'Get tickets'}
        </button>
      );
    }
    if (b.type === 'speakers' && speakers?.length) {
      return (
        <div>
          <SectionHeading>{b.props?.title || 'Speakers'}</SectionHeading>
          <div className="grid gap-4 sm:grid-cols-2">
            {speakers.map((s) => (
              <div key={s.id} className="landing-showcase-card p-5">
                <p className="font-bold">{s.name}</p>
                <p className="text-sm" style={{ color: 'var(--landing-text-muted)' }}>
                  {[s.title, s.company].filter(Boolean).join(' · ')}
                </p>
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (b.type === 'agenda' && sessions?.length) {
      return (
        <div>
          <SectionHeading>{b.props?.title || 'Schedule'}</SectionHeading>
          <div className="space-y-3">
            {sessions.map((s) => (
              <div key={s.id} className="landing-showcase-card p-5">
                <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
                  {new Date(s.startsAt).toLocaleString()}
                </p>
                <p className="mt-2 font-semibold">{s.title}</p>
                {s.speakerIds?.length ? (
                  <p className="mt-1 text-sm" style={{ color: 'var(--landing-text-muted)' }}>
                    {s.speakerIds.map((id) => speakerById[id]?.name).filter(Boolean).join(', ')}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (b.type === 'richText') {
      return <AboutBlock event={{ ...event, description: b.props?.text || event.description }} />;
    }
    if (b.type === 'image' && b.props?.imageUrl) {
      return (
        <div className="landing-showcase-card overflow-hidden">
          <img
            src={b.props.imageUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="block h-auto max-h-[min(70vh,560px)] w-full object-contain object-center"
            style={{ background: 'var(--showcase-card-muted)' }}
          />
        </div>
      );
    }
    return null;
  };

  return (
    <LandingPageShell event={event}>
      <LandingTopBar event={event} onGetTickets={props.onCheckout} ticketsAvailable={props.tickets.length > 0 && !props.ticketSalesClosed} />
      <LandingContentGrid
        main={<div className="space-y-12">{design.blocks.map((b) => <div key={b.id}>{renderBlock(b)}</div>)}</div>}
        aside={checkoutAside(props)}
      />
    </LandingPageShell>
  );
}

function CanvasRenderer(props: LandingTemplateProps) {
  const design = safeCanvas(props.event.customization?.canvas);
  if (!design) return TemplateShowcase.render(props);
  return (
    <LandingPageShell event={props.event}>
      <LandingTopBar event={props.event} ticketsAvailable={props.tickets.length > 0 && !props.ticketSalesClosed} />
      <div className="relative z-10 mx-auto max-w-7xl px-4 py-10">
        <div className="landing-showcase-card overflow-hidden" style={{ width: design.canvas.width, height: design.canvas.height, background: design.canvas.background }} />
      </div>
    </LandingPageShell>
  );
}

const TemplateShowcase: LandingTemplate = {
  id: 'template-2',
  name: 'Showcase',
  description: 'Premium two-column layout with hero, passes, and live order summary.',
  previewSeed: 'centered-minimal',
  render: (props) => <LandingShowcasePage {...props} />,
};

const TemplateClassic: LandingTemplate = {
  id: 'template-5',
  name: 'Classic',
  description: 'Clean centered single-column layout for any screen size.',
  previewSeed: 'classic-stack',
  render: (props) => <LandingClassicPage {...props} />,
};

const TemplateArena: LandingTemplate = {
  id: 'template-6',
  name: 'Arena',
  description: 'Mobile-first venue layout with carousel, seating cards, and inline checkout.',
  previewSeed: 'arena-venue',
  render: (props) => <LandingArenaPage {...props} />,
};

const TemplateArenaNova: LandingTemplate = {
  id: 'template-10',
  name: 'Arena Nova',
  description: 'Arena-inspired layout with full-width media, venue map, and premium mobile UX.',
  previewSeed: 'arena-nova',
  render: (props) => <LandingArenaNovaPage {...props} />,
};

const TemplateSpotlight: LandingTemplate = {
  id: 'template-7',
  name: 'Spotlight',
  description: 'Featured banner layout with sticky booking card and mobile checkout bar.',
  previewSeed: 'spotlight-concert',
  render: (props) => <LandingSpotlightPage {...props} />,
};

const TemplateGather: LandingTemplate = {
  id: 'template-8',
  name: 'Gather',
  description: 'Soft hosted-event layout with rounded poster, registration card, and split sidebar.',
  previewSeed: 'gather-hosted',
  render: (props) => <LandingGatherPage {...props} />,
};

const TemplatePulse: LandingTemplate = {
  id: 'template-11',
  name: 'Pulse',
  description: 'Dark club-poster layout with stacked brand, room cards, and release price table.',
  previewSeed: 'pulse-club',
  render: (props) => <LandingPulsePage {...props} />,
};

const TemplateCtrl: LandingTemplate = {
  id: 'template-12',
  name: 'Ctrl',
  description: 'Club Ctrl red club-poster layout — same Pulse structure with #e8342a accent.',
  previewSeed: 'ctrl-club',
  render: (props) => <LandingPulsePage {...props} />,
};

const TemplateClubCtrlEmber: LandingTemplate = {
  id: 'template-13',
  name: 'Club CTRL Ember',
  description: 'Club Ctrl poster layout with January ember palette — same structure as Ctrl.',
  previewSeed: 'ctrl-ember-club',
  render: (props) => <LandingPulsePage {...props} />,
};

const TemplateLiteraryEvening: LandingTemplate = {
  id: 'template-14',
  name: 'Literary Evening',
  description: 'Dark hero, cream event notes, and a passes rail for a ticketed talk.',
  previewSeed: 'literary-evening',
  render: (props) => <LandingLiteraryPage {...props} />,
};

export const landingTemplates: LandingTemplate[] = [
  TemplateShowcase,
  TemplateGather,
  TemplateArena,
  TemplateArenaNova,
  TemplateSpotlight,
  TemplateClassic,
  TemplatePulse,
  TemplateCtrl,
  TemplateClubCtrlEmber,
  TemplateLiteraryEvening,
];

export function getLandingTemplate(id: string | undefined): LandingTemplate {
  const resolved = resolveLayoutTemplateId(id);
  return landingTemplates.find((t) => t.id === resolved) || TemplateShowcase;
}

const CanvasTemplate: LandingTemplate = {
  id: 'template-canvas',
  name: 'Custom',
  description: 'Designer-built layout.',
  previewSeed: 'blank-canvas',
  render: (props) => {
    const sections = safeSections(props.event.customization?.sections);
    if (sections) return <SectionsRenderer {...props} design={sections} />;
    return <CanvasRenderer {...props} />;
  },
};

export const landingTemplatesAll: LandingTemplate[] = [...landingTemplates, CanvasTemplate];

export function getLandingTemplateAll(id: string | undefined): LandingTemplate {
  if (id === 'template-canvas') return CanvasTemplate;
  return getLandingTemplate(id);
}

export function getLandingTemplateForEvent(event: Event): LandingTemplate {
  return getLandingTemplateAll(resolveTemplateId(event));
}
