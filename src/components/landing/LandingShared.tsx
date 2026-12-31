import React, { useEffect, useState } from 'react';
import { APPROVAL_TICKET_NOTE } from '../../utils/ticketRegistration';
import { format } from 'date-fns';
import {
  ArrowRight,
  Calendar,
  Lock,
  MapPin,
  ShieldCheck,
  Ticket,
  Video,
} from 'lucide-react';
import { Event, Ticket as EventTicket } from '../../types';
import { toApiUrl } from '../../api/client';
import { formatLKRWhole } from '../../utils/money';
import { formatEarlyBirdEndsLabel, ticketEffectivePrice, ticketHasEarlyBirdOffer, ticketLineTotal } from '../../utils/ticketPricing';
import { resolveEventTheme } from '../../themes/eventThemes';
import { useLandingDesign } from '../../themes/landingTokens';
import { EventPolicyLink } from './EventPolicyViewer';
import { isOnlineEvent, resolveEventLocationLabel } from '../../utils/eventLocation';

/** Absolute URL for organizer logo (favicon + header). */
export function resolveOrganizerLogoHref(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/api/') || trimmed.startsWith('data:')) {
    return trimmed;
  }
  return toApiUrl(trimmed.startsWith('/') ? trimmed : `/${trimmed}`);
}

export function resolveLandingOrganizerBrand(event: Event): { name: string; logoUrl: string | null } {
  const name = event.organizerName?.trim() || 'Organizer';
  return { name, logoUrl: resolveOrganizerLogoHref(event.organizerLogoUrl) };
}

const TURNOUT_FAVICON = '/turnout-favicon.svg';

function isCustomEventDocumentHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = (window.location.hostname || '').toLowerCase().replace(/^www\./, '');
  if (!host) return false;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === 'app.bigturnout.co' ||
    host === 'bigturnout.co' ||
    host === 'domains.bigturnout.co' ||
    host.endsWith('.vercel.app')
  ) {
    return false;
  }
  return true;
}

function faviconTypeForUrl(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes('image/svg') || lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.includes('image/jpeg') || lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.includes('image/webp') || lower.endsWith('.webp')) return 'image/webp';
  if (lower.includes('image/gif') || lower.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

function absoluteHref(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith('data:')) return pathOrUrl;
  return new URL(pathOrUrl, window.location.origin).href;
}

function removePageIconLinks(): HTMLLinkElement[] {
  const removed: HTMLLinkElement[] = [];
  document
    .querySelectorAll<HTMLLinkElement>(
      'link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"], link[data-turnout-dynamic-icon]'
    )
    .forEach((link) => {
      removed.push(link.cloneNode(true) as HTMLLinkElement);
      link.remove();
    });
  return removed;
}

function appendPageIconLink(href: string, type: string) {
  const link = document.createElement('link');
  link.rel = 'icon';
  link.setAttribute('data-turnout-dynamic-icon', 'true');
  link.setAttribute('sizes', '32x32');
  link.href = href;
  link.type = type;
  document.head.appendChild(link);
}

/** Rasterize remote logo so browsers reliably use it as a favicon. */
async function rasterizeLogoFavicon(imageUrl: string, size = 64): Promise<string> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.referrerPolicy = 'no-referrer';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('favicon_image_load_failed'));
    img.src = imageUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('favicon_canvas_unavailable');
  const w = img.naturalWidth || size;
  const h = img.naturalHeight || size;
  const scale = Math.min(size / w, size / h);
  const dw = w * scale;
  const dh = h * scale;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
  return canvas.toDataURL('image/png');
}

async function applyLandingFavicon(logoUrl: string | null, cancelled?: () => boolean) {
  if (cancelled?.()) return;
  removePageIconLinks();
  const customHost = isCustomEventDocumentHost();
  if (!logoUrl) {
    // Never put the Turnout favicon on organizer custom domains.
    appendPageIconLink(customHost ? 'data:,' : absoluteHref(TURNOUT_FAVICON), customHost ? 'image/x-icon' : 'image/svg+xml');
    return;
  }
  const busted = `${logoUrl}${logoUrl.includes('?') ? '&' : '?'}v=favicon`;
  try {
    const dataUrl = await rasterizeLogoFavicon(busted);
    if (cancelled?.()) return;
    appendPageIconLink(dataUrl, 'image/png');
  } catch {
    if (cancelled?.()) return;
    appendPageIconLink(busted, faviconTypeForUrl(busted));
  }
}

/** Event landing tab title + favicon: organizer logo when set; no Turnout chrome on custom domains. */
export function useLandingDocumentHead(event: Event | null) {
  useEffect(() => {
    if (!event) return;
    const previousTitle = document.title;
    document.title = event.title;

    const { logoUrl } = resolveLandingOrganizerBrand(event);
    const removedStaticIcons = removePageIconLinks();
    let cancelled = false;

    void applyLandingFavicon(logoUrl, () => cancelled);

    return () => {
      cancelled = true;
      document.title = previousTitle;
      removePageIconLinks();
      const customHost = isCustomEventDocumentHost();
      if (customHost) {
        appendPageIconLink('data:,', 'image/x-icon');
        return;
      }
      if (removedStaticIcons.length > 0) {
        removedStaticIcons.forEach((link) => document.head.appendChild(link));
      } else {
        appendPageIconLink(absoluteHref(TURNOUT_FAVICON), 'image/svg+xml');
      }
    };
  }, [event?.id, event?.title, event?.organizerLogoUrl, event?.organizerName]);
}
export function useCountdown(targetIso: string, active = true) {
  const [parts, setParts] = useState({ days: 0, hours: 0, mins: 0, secs: 0, done: false });

  useEffect(() => {
    if (!active) return;
    const tick = () => {
      const diff = Math.max(0, new Date(targetIso).getTime() - Date.now());
      if (diff <= 0) {
        setParts({ days: 0, hours: 0, mins: 0, secs: 0, done: true });
        return;
      }
      setParts({
        days: Math.floor(diff / 86_400_000),
        hours: Math.floor((diff % 86_400_000) / 3_600_000),
        mins: Math.floor((diff % 3_600_000) / 60_000),
        secs: Math.floor((diff % 60_000) / 1000),
        done: false,
      });
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [active, targetIso]);

  return parts;
}

export function pad2(n: number) {
  return String(n).padStart(2, '0');
}

export function themeDisplayName(event: Event): string {
  return resolveEventTheme(event.customization).name;
}

export function ticketRemaining(ticket: EventTicket): number {
  return Math.max(0, ticket.quantity - ticket.sold);
}

export function isTicketSoldOut(ticket: EventTicket): boolean {
  return ticketRemaining(ticket) <= 0;
}

/** Tells buyers that a ticket is only issued once the organizer approves it. */
export function TicketApprovalNote({ ticket, className }: { ticket: EventTicket; className?: string }) {
  if (!ticket.requiresApproval) return null;
  return (
    <span
      className={className ?? 'mt-1 block text-[11px] font-medium leading-snug'}
      style={className ? undefined : { color: 'var(--landing-text-muted)', letterSpacing: 'normal', textTransform: 'none' }}
    >
      {APPROVAL_TICKET_NOTE}
    </span>
  );
}

export function TicketPriceDisplay({
  ticket,
  size = 'md',
}: {
  ticket: EventTicket;
  size?: 'sm' | 'md' | 'lg';
}) {
  const active = Boolean(ticket.earlyBird?.active);
  const sizeClass = size === 'lg' ? 'text-lg sm:text-xl' : size === 'sm' ? 'text-sm' : 'text-base';
  if (ticket.price <= 0 && !active) {
    return <span className={`landing-display ${sizeClass}`}>Complimentary</span>;
  }
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-2">
        <span
          className={`landing-display ${sizeClass}`}
          style={{ color: 'var(--landing-accent-text)' }}
        >
          {formatLKRWhole(ticketEffectivePrice(ticket))}
        </span>
        {active && ticketHasEarlyBirdOffer(ticket) ? (
          <span className="text-sm line-through opacity-60">{formatLKRWhole(ticket.price)}</span>
        ) : null}
      </div>
      {active && ticket.earlyBird ? (
        <p
          className="mt-1 text-[11px] font-medium uppercase tracking-wide"
          style={{ color: 'var(--landing-success)' }}
        >
          Early bird · {ticket.earlyBird.remaining} left
          {ticket.earlyBird.endAt ? ` · ends ${formatEarlyBirdEndsLabel(ticket.earlyBird.endAt)}` : ''}
        </p>
      ) : null}
    </div>
  );
}

export const landingShellStyle = (): React.CSSProperties => ({
  background: 'var(--landing-page-bg)',
  minHeight: '100vh',
  color: 'var(--landing-text)',
});

/** Full-width event banner at the very top of the landing page (before nav/header). */
export function LandingTopBanner({ event, className = '' }: { event: Event; className?: string }) {
  if (!event.bannerUrl?.trim()) return null;
  return (
    <div className={`landing-top-banner ${className}`.trim()}>
      <img
        src={event.bannerUrl}
        alt=""
        className="landing-top-banner-img"
        referrerPolicy="no-referrer"
      />
    </div>
  );
}

export function LandingPageShell({
  event,
  children,
  showcase = false,
}: {
  event: Event;
  children: React.ReactNode;
  /** Premium showcase layout (custom header/footer, no default top bar). */
  showcase?: boolean;
}) {
  const design = useLandingDesign(event);
  const tone = design.isDark ? 'dark' : 'light';

  return (
    <div
      className={`landing-page landing-showcase relative isolate`}
      data-landing-tone={tone}
      style={{ ...design.cssVars, ...landingShellStyle() }}
    >
      {children}
      {!showcase ? <LandingFooter event={event} /> : null}
    </div>
  );
}

export function LandingTopBar({
  event,
  onGetTickets,
  ticketsAvailable = true,
}: {
  event: Event;
  onGetTickets?: () => void;
  ticketsAvailable?: boolean;
}) {
  const scrollToTickets = () => {
    if (onGetTickets) {
      onGetTickets();
      return;
    }
    document.getElementById('landing-tickets')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const brand = resolveLandingOrganizerBrand(event);

  return (
    <header className="landing-showcase-header sticky top-0 z-40">
      <div className="landing-showcase-header-inner mx-auto flex h-14 items-center justify-between gap-3 px-4 sm:h-16 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2.5">
          {brand.logoUrl ? (
            <img
              src={brand.logoUrl}
              alt=""
              className="h-9 w-9 rounded-lg object-contain"
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="landing-showcase-mark">{brand.name.charAt(0).toUpperCase()}</span>
          )}
          <div className="min-w-0 text-left leading-tight">
            <p className="landing-type-h2 truncate text-xs font-bold uppercase tracking-wide">
              {brand.name}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={scrollToTickets}
          disabled={!ticketsAvailable}
          className="landing-showcase-btn-cta landing-type-btn shrink-0 disabled:opacity-45"
        >
          {ticketsAvailable ? 'Get tickets' : 'Unavailable'}
        </button>
      </div>
    </header>
  );
}

export function PremiumBadge({
  children,
  className = '',
}: {
  children: React.ReactNode;
  tone?: 'glass' | 'solid' | 'hero';
  className?: string;
}) {
  return (
    <span className={`landing-showcase-hero-badge ${className}`.trim()}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--showcase-accent)' }} />
      {children}
    </span>
  );
}

type BannerProps = {
  event: Event;
  className?: string;
  overlay?: 'cinematic' | 'light' | 'none';
  /** Max height for the banner image (never cropped). Ignored when imageClassName is set. */
  maxHeightClass?: string;
  /** Optional extra classes on the <img> (e.g. landing-poster-img for responsive hero sizing). */
  imageClassName?: string;
  /** Full-bleed width; default false so the frame hugs the image (portrait posters, etc.). */
  fullWidth?: boolean;
};

export function EventBanner({
  event,
  className = '',
  overlay = 'cinematic',
  maxHeightClass = 'max-h-[min(72vh,720px)]',
  imageClassName = '',
  fullWidth = false,
}: BannerProps) {
  const hasBanner = !!event.bannerUrl?.trim();
  const widthClass = fullWidth || !hasBanner ? 'w-full' : 'mx-auto w-fit max-w-full';

  return (
    <div className={`landing-grain relative flex items-center justify-center overflow-hidden ${widthClass} ${className}`}>
      {hasBanner ? (
        <img
          src={event.bannerUrl}
          alt=""
          className={
            imageClassName
              ? `block object-center ${imageClassName}`
              : `block h-auto object-contain object-center ${maxHeightClass} ${
                  fullWidth ? 'mx-auto w-full' : 'w-auto max-w-full'
                }`
          }
          referrerPolicy="no-referrer"
        />
      ) : (
        <div
          className="min-h-[240px] w-full h-[min(50vh,420px)]"
          style={{
            background: `radial-gradient(ellipse 80% 60% at 50% 0%, var(--primary) 0%, transparent 55%), linear-gradient(160deg, var(--secondary) 0%, var(--landing-page-bg) 70%)`,
          }}
        />
      )}
      {overlay === 'cinematic' && (
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-black/10" />
          <div className="absolute inset-0 bg-gradient-to-r from-black/50 via-transparent to-transparent" />
        </div>
      )}
      {overlay === 'light' && (
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[var(--landing-page-bg)] via-transparent to-transparent"
          aria-hidden
        />
      )}
    </div>
  );
}

export function HeroTitle({ children, className = '' }: { children: React.ReactNode; className?: string; light?: boolean }) {
  return (
    <h1 className={`landing-showcase-hero-title landing-type-h1 landing-fade-in landing-fade-in-delay-1 ${className}`.trim()}>
      {children}
    </h1>
  );
}

export function HeroSubtitle({ children, className = '' }: { children: React.ReactNode; className?: string; light?: boolean }) {
  return (
    <p className={`landing-showcase-hero-lead landing-type-p landing-fade-in landing-fade-in-delay-2 ${className}`.trim()}>
      {children}
    </p>
  );
}

export function EventMeta({
  event,
  className = '',
}: {
  event: Event;
  tone?: 'dark' | 'light';
  className?: string;
}) {
  const dateStr = event.customization?.scheduleTba
    ? 'Date to be announced'
    : format(new Date(event.date), 'EEEE, MMMM d · h:mm a');

  return (
    <div id="landing-venue" className={`landing-showcase-info-grid scroll-mt-28 ${className}`.trim()}>
      <div className="landing-showcase-info-card">
        <Calendar className="landing-icon mb-2 h-4 w-4" />
        <p className="label">Event date &amp; time</p>
        <p className="value landing-type-h3">{dateStr}</p>
      </div>
      <div className="landing-showcase-info-card">
        {isOnlineEvent(event.customization, event.location) ? (
          <Video className="landing-icon mb-2 h-4 w-4" />
        ) : (
          <MapPin className="landing-icon mb-2 h-4 w-4" />
        )}
        <p className="label">{isOnlineEvent(event.customization, event.location) ? 'Online' : 'Venue'}</p>
        <p className="value landing-type-h3">{resolveEventLocationLabel(event.customization, event.location)}</p>
      </div>
    </div>
  );
}

export function CountdownDisplay({
  targetIso,
  title = 'Countdown to opening',
  compact = false,
  tba = false,
}: {
  targetIso: string;
  title?: string;
  compact?: boolean;
  tba?: boolean;
}) {
  const { days, hours, mins, secs, done } = useCountdown(targetIso, !tba);

  if (tba) {
    return (
      <div className={`landing-showcase-card ${compact ? 'p-5' : 'p-6 sm:p-7'}`}>
        <p className="landing-eyebrow landing-type-h2" style={{ color: 'var(--landing-text-muted)' }}>
          When
        </p>
        <div className="landing-type-h3 mt-2 text-2xl sm:text-3xl">Date to be announced</div>
        <p className="landing-type-p mt-2 text-sm" style={{ color: 'var(--landing-text-muted)' }}>
          Reserve your spot now — we’ll share the date &amp; time soon.
        </p>
      </div>
    );
  }

  const units = [
    { label: 'Days', value: days },
    { label: 'Hours', value: hours },
    { label: 'Min', value: mins },
    { label: 'Sec', value: secs },
  ];

  return (
    <div className={`landing-showcase-card ${compact ? 'p-5' : 'p-5 sm:p-6'}`}>
      <div className="landing-showcase-countdown-head">
        <p className="landing-eyebrow landing-type-h2" style={{ color: 'var(--landing-text-muted)' }}>
          {done ? 'Now live' : title}
        </p>
      </div>
      {done ? (
        <p className="landing-type-p text-sm font-semibold" style={{ color: 'var(--landing-text)' }}>
          The event is live — reserve your passes below.
        </p>
      ) : (
        <div className="landing-showcase-countdown-grid">
          {units.map((u) => (
            <div key={u.label} className="landing-showcase-countdown-cell">
              <div className="num landing-type-h2">{pad2(u.value)}</div>
              <div className="unit">{u.label}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SectionHeading({
  children,
  subtitle,
  id,
}: {
  children: React.ReactNode;
  subtitle?: string;
  id?: string;
}) {
  return (
    <div id={id} className="mb-7 scroll-mt-28 sm:mb-8">
      <h2 className="landing-showcase-section-title landing-type-h2">{children}</h2>
      {subtitle ? (
        <p className="landing-type-p mt-2 text-sm" style={{ color: 'var(--landing-text-muted)' }}>
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

const ABOUT_READ_MORE_MIN_CHARS = 160;

export function AboutBlock({ event }: { event: Event }) {
  const desc = event.description?.trim();
  const [expanded, setExpanded] = useState(false);
  if (!desc) return null;

  const canExpand = desc.length > ABOUT_READ_MORE_MIN_CHARS;

  return (
    <section id="landing-about" className="scroll-mt-28">
      <SectionHeading subtitle="Curated details for your visit.">The experience</SectionHeading>
      <div className="landing-showcase-card mt-5 p-5 sm:p-7">
        <p
          className={`landing-type-p whitespace-pre-wrap text-sm leading-relaxed sm:text-base ${
            canExpand && !expanded ? 'line-clamp-4 sm:line-clamp-none' : ''
          }`}
          style={{ color: 'var(--landing-text-muted)' }}
        >
          {desc}
        </p>
        {canExpand ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="mt-3 text-sm font-semibold underline-offset-2 hover:underline sm:hidden"
            style={{ color: 'var(--landing-link, var(--landing-accent-text, var(--primary)))' }}
            aria-expanded={expanded}
          >
            {expanded ? 'Show less' : 'Read more'}
          </button>
        ) : null}
      </div>
    </section>
  );
}

export function TicketsSection({
  children,
  subtitle = 'Choose your pass. Secure checkout powered by PayHere.',
}: {
  children: React.ReactNode;
  subtitle?: string;
}) {
  return (
    <section id="landing-tickets" className="scroll-mt-28">
      <SectionHeading subtitle={subtitle}>Tickets &amp; registration</SectionHeading>
      {children}
    </section>
  );
}

export function TicketsList({
  tickets,
  selectedTickets,
  onTicketChange,
  ticketSalesClosed = false,
}: {
  tickets: EventTicket[];
  selectedTickets: Record<string, number>;
  onTicketChange: (ticketId: string, quantity: number) => void;
  accent?: string;
  variant?: 'default' | 'dark';
  ticketSalesClosed?: boolean;
}) {
  if (ticketSalesClosed) {
    return (
      <div className="landing-showcase-card p-8 text-center text-sm" style={{ color: 'var(--landing-text-muted)' }}>
        Ticket sales closed when this event started. New purchases are no longer available.
      </div>
    );
  }

  if (tickets.length === 0) {
    return (
      <div className="landing-showcase-card p-8 text-center text-sm" style={{ color: 'var(--landing-text-muted)' }}>
        Registration opens soon.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {tickets.map((ticket) => {
        const remaining = ticketRemaining(ticket);
        const soldOut = remaining <= 0;
        const qty = selectedTickets[ticket.id] || 0;
        const selected = qty > 0;

        return (
          <div key={ticket.id} className={`landing-showcase-ticket ${selected ? 'is-selected' : ''}`}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 flex-1 gap-3">
                <div
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-lg"
                  style={{
                    background: 'var(--showcase-accent-soft)',
                    color: 'var(--landing-icon, var(--landing-accent-text))',
                  }}
                >
                  <Ticket className="landing-icon h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="landing-type-h2 text-sm font-bold sm:text-base">
                      {ticket.name}
                    </h3>
                    {soldOut ? (
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                        style={{ background: 'var(--landing-text)', color: 'var(--landing-surface)' }}
                      >
                        Sold out
                      </span>
                    ) : remaining <= 12 ? (
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                        style={{ background: 'var(--showcase-card-muted)', color: 'var(--landing-text-muted)' }}
                      >
                        {remaining} left
                      </span>
                    ) : null}
                  </div>
                  <p className="landing-type-p mt-0.5 text-xs sm:text-sm" style={{ color: 'var(--landing-text-muted)' }}>
                    {ticket.description || 'Full event access'}
                  </p>
                  <div className="landing-type-h3 mt-2">
                    <TicketPriceDisplay ticket={ticket} size="lg" />
                  </div>
                  <TicketApprovalNote ticket={ticket} />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 sm:pt-1">
                <QtyButton disabled={soldOut || qty <= 0} onClick={() => onTicketChange(ticket.id, qty - 1)}>
                  −
                </QtyButton>
                <span className="w-8 text-center text-lg font-bold tabular-nums" style={{ color: 'var(--landing-text)' }}>
                  {qty}
                </span>
                <QtyButton disabled={soldOut || qty >= remaining} onClick={() => onTicketChange(ticket.id, qty + 1)}>
                  +
                </QtyButton>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function QtyButton({
  children,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-lg border text-lg font-bold transition disabled:opacity-35"
      style={{ borderColor: 'var(--showcase-border)', background: 'var(--showcase-card-muted)', color: 'var(--landing-text)' }}
    >
      {children}
    </button>
  );
}

export function CheckoutPanel({
  tickets,
  selectedTickets,
  totalAmount,
  onCheckout,
  isPurchasing,
  ticketSalesClosed = false,
}: {
  tickets: EventTicket[];
  selectedTickets: Record<string, number>;
  totalAmount: number;
  onCheckout: () => void;
  isPurchasing: boolean;
  ticketSalesClosed?: boolean;
}) {
  const hasSelection = !ticketSalesClosed && tickets.some((t) => (selectedTickets[t.id] || 0) > 0);
  const lines = tickets.filter((t) => (selectedTickets[t.id] || 0) > 0);

  return (
    <div className="landing-showcase-card overflow-hidden">
      <div className="h-1" style={{ background: 'linear-gradient(90deg, var(--showcase-accent), var(--secondary))' }} />
      <div className="p-5 sm:p-6">
        <p className="landing-eyebrow landing-type-h2" style={{ color: 'var(--landing-text-muted)' }}>
          Your order
        </p>
        <h3 className="landing-type-h2 mt-1 text-2xl">
          Summary
        </h3>

        {ticketSalesClosed ? (
          <div className="landing-showcase-cart-empty">
            <Ticket className="landing-icon mx-auto h-9 w-9 opacity-35" />
            <p className="landing-type-p mt-3 text-sm leading-relaxed" style={{ color: 'var(--landing-text-muted)' }}>
              Ticket sales closed when this event started. New purchases are no longer available.
            </p>
          </div>
        ) : !hasSelection ? (
          <div className="landing-showcase-cart-empty">
            <Ticket className="landing-icon mx-auto h-9 w-9 opacity-35" />
            <p className="landing-type-p mt-3 text-sm leading-relaxed" style={{ color: 'var(--landing-text-muted)' }}>
              Your cart is empty. Select one or more pass levels below to see your total.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-2.5">
            {lines.map((t) => (
              <div key={t.id} className="flex justify-between gap-3 text-sm">
                <span className="landing-type-p" style={{ color: 'var(--landing-text-muted)' }}>
                  {t.name} ×{selectedTickets[t.id]}
                </span>
                <span className="landing-type-h3 font-semibold tabular-nums" style={{ color: 'var(--landing-text)' }}>
                  {formatLKRWhole(ticketLineTotal(t, selectedTickets[t.id]))}
                </span>
              </div>
            ))}
            <div className="landing-divider-glow my-3" />
            <div className="flex items-baseline justify-between">
              <span className="landing-type-h2 font-semibold">
                Total
              </span>
              <span className="landing-type-h3 text-2xl">
                {totalAmount <= 0 ? 'Free' : formatLKRWhole(totalAmount)}
              </span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onCheckout}
          disabled={ticketSalesClosed || !hasSelection || isPurchasing}
          className="landing-showcase-btn-cta landing-type-btn mt-6 flex w-full min-h-[48px] items-center justify-center gap-2 disabled:opacity-45"
        >
          {ticketSalesClosed
            ? 'Sales closed'
            : isPurchasing
              ? 'Processing…'
              : hasSelection
                ? totalAmount <= 0
                  ? 'Complete registration'
                  : 'Proceed to payment'
                : 'Select passes'}
          {hasSelection && !isPurchasing && !ticketSalesClosed ? <ArrowRight className="h-4 w-4" /> : null}
        </button>

        <div className="mt-5 flex flex-col gap-2 border-t pt-4" style={{ borderColor: 'var(--showcase-border)' }}>
          <TrustRow icon={<ShieldCheck className="landing-icon h-4 w-4" />} text="Verified secure checkout" />
          <TrustRow icon={<Lock className="landing-icon h-4 w-4" />} text="PayHere · LKR · Instant confirmation" />
        </div>
      </div>
    </div>
  );
}

function TrustRow({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <p className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--landing-text-muted)' }}>
      <span style={{ color: 'var(--landing-icon, var(--landing-accent-text))' }}>{icon}</span>
      {text}
    </p>
  );
}

export function LandingFooter({ event }: { event: Event }) {
  const brand = resolveLandingOrganizerBrand(event);
  const year = new Date().getFullYear();

  return (
    <footer className="landing-showcase-footer relative z-10">
      <div className="landing-showcase-footer-inner">
        <p className="text-xs sm:text-sm" style={{ color: 'var(--landing-text-muted)' }}>
          <a
            href="https://bigturnout.co/"
            className="landing-powered-by"
            style={{ color: 'inherit', textDecoration: 'none' }}
          >
            Powered by{' '}
            <span className="font-semibold" style={{ color: 'var(--landing-accent-text)' }}>
              {brand.name}
            </span>{' '}
            © {year}
          </a>
        </p>
        <nav className="landing-showcase-footer-links" aria-label="Event links">
          <EventPolicyLink html={event.customization?.eventPolicyHtml} className="text-xs font-semibold underline-offset-2 hover:underline sm:text-sm" />
        </nav>
      </div>
    </footer>
  );
}

/** Two-column content + sticky checkout layout used by most templates */
export function LandingContentGrid({
  main,
  aside,
}: {
  main: React.ReactNode;
  aside: React.ReactNode;
}) {
  return (
    <div className="landing-content-grid relative z-10 mx-auto max-w-[80rem] gap-10 px-4 py-12 sm:gap-12 sm:px-6 sm:py-16 lg:gap-14 lg:px-8 lg:py-20">
      <div className="min-w-0">{main}</div>
      <div className="landing-content-aside min-w-0 max-lg:order-last">{aside}</div>
    </div>
  );
}
