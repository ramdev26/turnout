import React, { useMemo } from 'react';
import { format } from 'date-fns';
import {
  ArrowRight,
  Calendar,
  Check,
  Flame,
  MapPin,
  ShieldCheck,
  Sparkles,
  Ticket,
  Lock,
  TrendingUp,
  Video,
} from 'lucide-react';
import type { Event, Ticket as EventTicket } from '../../types';
import type { LandingTemplateProps } from '../../templates/templates';
import {
  EventBanner,
  LandingPageShell,
  pad2,
  resolveLandingOrganizerBrand,
  TicketApprovalNote,
  ticketRemaining,
  TicketPriceDisplay,
  useCountdown,
} from './LandingShared';
import { EventPolicyLink } from './EventPolicyViewer';
import { formatLKRWhole } from '../../utils/money';
import { ticketLineTotal } from '../../utils/ticketPricing';
import { isOnlineEvent, resolveEventLocationLabel } from '../../utils/eventLocation';

function splitHeroTitle(title: string): { accent: string; main: string } {
  const trimmed = title.trim();
  const colon = trimmed.indexOf(':');
  if (colon > 0 && colon < trimmed.length - 1) {
    return {
      accent: trimmed.slice(0, colon).trim(),
      main: trimmed.slice(colon + 1).trim(),
    };
  }
  const words = trimmed.split(/\s+/);
  if (words.length <= 2) return { accent: trimmed, main: '' };
  const accentWords = Math.min(2, Math.ceil(words.length / 3));
  return {
    accent: words.slice(0, accentWords).join(' '),
    main: words.slice(accentWords).join(' '),
  };
}

function ticketCopy(ticket: EventTicket): { summary: string; perks: string[] } {
  const raw = (ticket.description || 'Full event access').trim();
  const lines = raw.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  if (lines.length <= 1) return { summary: lines[0] || 'Full event access', perks: [] };
  return { summary: lines[0], perks: lines.slice(1) };
}

function sellingFast(tickets: EventTicket[]): boolean {
  return tickets.some((t) => {
    const r = ticketRemaining(t);
    return r > 0 && r <= 24;
  });
}

type TicketPulse = {
  totalCapacity: number;
  totalSold: number;
  totalRemaining: number;
  soldOutCount: number;
  soldOutNames: string[];
  lowStock: { name: string; remaining: number }[];
  percentSold: number;
  allSoldOut: boolean;
  hasTickets: boolean;
};

function computeTicketPulse(tickets: EventTicket[] | null | undefined): TicketPulse {
  const list = Array.isArray(tickets) ? tickets : [];
  let totalCapacity = 0;
  let totalSold = 0;
  const soldOutNames: string[] = [];
  const lowStock: { name: string; remaining: number }[] = [];

  for (const t of list) {
    const cap = Math.max(0, t.quantity);
    const sold = Math.min(cap, Math.max(0, t.sold));
    totalCapacity += cap;
    totalSold += sold;
    const remaining = Math.max(0, cap - sold);
    if (cap > 0 && remaining <= 0) soldOutNames.push(t.name);
    else if (remaining > 0 && remaining <= 15) lowStock.push({ name: t.name, remaining });
  }

  const totalRemaining = Math.max(0, totalCapacity - totalSold);

  return {
    totalCapacity,
    totalSold,
    totalRemaining,
    soldOutCount: soldOutNames.length,
    soldOutNames,
    lowStock: lowStock.sort((a, b) => a.remaining - b.remaining).slice(0, 3),
    percentSold: totalCapacity > 0 ? Math.min(100, Math.round((totalSold / totalCapacity) * 100)) : 0,
    allSoldOut: totalCapacity > 0 && totalRemaining <= 0,
    hasTickets: list.length > 0,
  };
}

function ShowcaseHeader({
  event,
  onTickets,
  ticketsAvailable,
}: {
  event: Event;
  onTickets: () => void;
  ticketsAvailable: boolean;
}) {
  const brand = resolveLandingOrganizerBrand(event);
  const scroll = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <header className="landing-showcase-header sticky top-0 z-40">
      <div className="landing-showcase-header-inner mx-auto flex h-14 items-center justify-between gap-3 px-4 sm:h-16 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2.5">
          {brand.logoUrl ? (
            <img src={brand.logoUrl} alt="" className="h-9 w-9 rounded-lg object-contain" referrerPolicy="no-referrer" />
          ) : (
            <span className="landing-showcase-mark">{brand.name.charAt(0).toUpperCase()}</span>
          )}
          <div className="min-w-0 text-left leading-tight">
            <p className="landing-type-h2 truncate text-xs font-bold uppercase tracking-wide">
              {brand.name}
            </p>
            <p className="truncate text-[10px] font-medium" style={{ color: 'var(--landing-text-muted)' }}>
              {event.title}
            </p>
          </div>
        </div>

        <nav className="landing-showcase-nav" aria-label="Event sections">
          <a href="#landing-tickets" className="is-active" onClick={(e) => { e.preventDefault(); scroll('landing-tickets'); }}>
            <Ticket className="landing-icon h-3.5 w-3.5" />
            Reserve passes
          </a>
          <a href="#landing-about" onClick={(e) => { e.preventDefault(); scroll('landing-about'); }}>
            <Sparkles className="landing-icon h-3.5 w-3.5" />
            Experience
          </a>
          <a href="#landing-venue" onClick={(e) => { e.preventDefault(); scroll('landing-venue'); }}>
            <MapPin className="landing-icon h-3.5 w-3.5" />
            Venue
          </a>
        </nav>

        <button
          type="button"
          onClick={onTickets}
          disabled={!ticketsAvailable}
          className="landing-showcase-btn-cta landing-type-btn shrink-0 disabled:opacity-45"
        >
          {ticketsAvailable ? 'Get tickets' : 'Unavailable'}
        </button>
      </div>
    </header>
  );
}

function ShowcaseHero({ event }: { event: Event }) {
  const heroText = event.customization?.heroText?.trim() || event.title;
  const { accent, main } = splitHeroTitle(heroText);
  const subtitle =
    (event.customization?.heroSubtext || event.description || '').trim().slice(0, 320) ||
    'Join us for an unforgettable live experience. Reserve your passes online.';
  const dateStr = event.customization?.scheduleTba
    ? 'Date to be announced'
    : format(new Date(event.date), 'EEEE, MMMM d · h:mm a');

  return (
    <section className="landing-showcase-hero">
      {event.bannerUrl?.trim() ? (
        <div className="landing-showcase-hero-banner">
          <div className="landing-poster-frame landing-poster-frame--hero landing-poster-frame--showcase mx-auto w-full">
            <EventBanner event={event} overlay="none" fullWidth imageClassName="landing-poster-img" />
          </div>
        </div>
      ) : null}

      <span className="landing-showcase-hero-badge mt-6">
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--showcase-accent)' }} />
        {event.status === 'published' ? 'Now booking passes online' : event.status}
      </span>

      {accent ? <p className="landing-showcase-hero-accent landing-type-h1 mt-6">{accent}</p> : null}
      <h1 className={`landing-showcase-hero-title landing-type-h1 ${accent ? 'mt-1' : 'mt-6'}`}>{main || heroText}</h1>
      <p className="landing-showcase-hero-lead landing-type-p">{subtitle}</p>

      <div id="landing-venue" className="landing-showcase-info-grid scroll-mt-28">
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
    </section>
  );
}

function ShowcaseCountdown({ event, urgent }: { event: Event; urgent?: boolean }) {
  const tba = !!event.customization?.scheduleTba;
  const { days, hours, mins, secs, done } = useCountdown(event.date, !tba);

  if (tba) return null;

  return (
    <div className="landing-showcase-card p-5 sm:p-6">
      <div className="landing-showcase-countdown-head">
        <p className="landing-eyebrow" style={{ color: 'var(--landing-text-muted)' }}>
          Countdown to opening
        </p>
        {!done && urgent ? <span className="landing-showcase-urgency">● Selling fast</span> : null}
      </div>
      {done ? (
        <p className="text-sm font-semibold" style={{ color: 'var(--landing-text)' }}>
          The event is live — reserve your passes below.
        </p>
      ) : (
        <div className="landing-showcase-countdown-grid">
          {[
            { label: 'Days', value: days },
            { label: 'Hours', value: hours },
            { label: 'Mins', value: mins },
            { label: 'Secs', value: secs },
          ].map((u) => (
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

function ShowcaseAbout({ event }: { event: Event }) {
  const desc = event.description?.trim();
  if (!desc) return null;

  const tags = [
    { icon: MapPin, text: resolveEventLocationLabel(event.customization, event.location) },
    event.customization?.scheduleTba
      ? { icon: Calendar, text: 'Date to be announced' }
      : { icon: Calendar, text: format(new Date(event.date), 'MMM d, yyyy') },
  ].filter(Boolean) as { icon: typeof MapPin; text: string }[];

  return (
    <section id="landing-about" className="scroll-mt-28">
      <h2 className="landing-showcase-section-title landing-type-h2">The experience</h2>
      <div className="landing-showcase-card mt-5 p-5 sm:p-7">
        <p className="landing-type-p whitespace-pre-wrap text-sm leading-relaxed sm:text-base" style={{ color: 'var(--landing-text-muted)' }}>
          {desc}
        </p>
        {tags.length > 0 ? (
          <div className="mt-5 flex flex-wrap gap-2">
            {tags.map((t) => (
              <span
                key={t.text}
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: 'var(--showcase-border)', color: 'var(--landing-text)' }}
              >
                <t.icon className="landing-icon h-3.5 w-3.5" />
                {t.text}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ShowcaseTickets({
  tickets,
  selectedTickets,
  onTicketChange,
  ticketSalesClosed = false,
}: {
  tickets: EventTicket[];
  selectedTickets: Record<string, number>;
  onTicketChange: (id: string, qty: number) => void;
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
        const { summary, perks } = ticketCopy(ticket);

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
                  <Ticket className="h-4 w-4" />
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
                    {summary}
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
            {perks.length > 0 ? (
              <ul className="mt-3 space-y-1 border-t pt-3" style={{ borderColor: 'var(--showcase-border)' }}>
                {perks.map((p) => (
                  <li key={p} className="landing-showcase-ticket-perk">
                    <Check className="landing-icon mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {p}
                  </li>
                ))}
              </ul>
            ) : null}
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

function ShowcaseCheckout({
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
        <p className="landing-eyebrow" style={{ color: 'var(--landing-text-muted)' }}>
          Your order
        </p>
        <h3 className="landing-type-h2 mt-1 text-2xl" style={{ color: 'var(--landing-text)' }}>
          Summary
        </h3>

        {ticketSalesClosed ? (
          <div className="landing-showcase-cart-empty">
            <Ticket className="mx-auto h-9 w-9 opacity-35" style={{ color: 'var(--landing-text-muted)' }} />
            <p className="mt-3 text-sm leading-relaxed" style={{ color: 'var(--landing-text-muted)' }}>
              Ticket sales closed when this event started. New purchases are no longer available.
            </p>
          </div>
        ) : !hasSelection ? (
          <div className="landing-showcase-cart-empty">
            <Ticket className="mx-auto h-9 w-9 opacity-35" style={{ color: 'var(--landing-text-muted)' }} />
            <p className="mt-3 text-sm leading-relaxed" style={{ color: 'var(--landing-text-muted)' }}>
              Your cart is empty. Select one or more pass levels below to see your total.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-2.5">
            {lines.map((t) => (
              <div key={t.id} className="flex justify-between gap-3 text-sm">
                <span style={{ color: 'var(--landing-text-muted)' }}>
                  {t.name} ×{selectedTickets[t.id]}
                </span>
                <span className="font-semibold tabular-nums" style={{ color: 'var(--landing-text)' }}>
                  {formatLKRWhole(ticketLineTotal(t, selectedTickets[t.id]))}
                </span>
              </div>
            ))}
            <div className="landing-divider-glow my-3" />
            <div className="flex justify-between items-baseline">
              <span className="font-semibold" style={{ color: 'var(--landing-text)' }}>
                Total
              </span>
              <span className="landing-display text-2xl" style={{ color: 'var(--landing-accent-text)' }}>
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
          <p className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--landing-text-muted)' }}>
            <ShieldCheck className="landing-icon h-4 w-4" />
            Verified secure checkout
          </p>
          <p className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--landing-text-muted)' }}>
            <Lock className="landing-icon h-4 w-4" />
            PayHere · LKR · Instant confirmation
          </p>
        </div>
      </div>
    </div>
  );
}

function ShowcaseTicketPulse({ tickets, onReserve }: { tickets: EventTicket[]; onReserve: () => void }) {
  const pulse = useMemo(() => computeTicketPulse(tickets), [tickets]);

  if (!pulse.hasTickets) {
    return (
      <div className="landing-showcase-promo">
        <p className="text-sm font-semibold" style={{ color: 'var(--landing-text)' }}>
          Passes opening soon
        </p>
        <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--landing-text-muted)' }}>
          Ticket tiers are not on sale yet. Check back shortly.
        </p>
      </div>
    );
  }

  if (pulse.allSoldOut) {
    return (
      <div className="landing-showcase-promo landing-showcase-promo--soldout">
        <span className="landing-showcase-promo-badge">Fully booked</span>
        <p className="mt-2 text-sm font-semibold" style={{ color: 'var(--landing-text)' }}>
          Every pass tier has sold out
        </p>
        <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--landing-text-muted)' }}>
          {pulse.totalSold.toLocaleString()} passes were claimed for this event.
        </p>
      </div>
    );
  }

  const headline =
    pulse.soldOutCount > 0
      ? `${pulse.soldOutCount} tier${pulse.soldOutCount === 1 ? '' : 's'} already sold out`
      : pulse.percentSold >= 60
        ? 'Selling faster than expected'
        : 'Passes are going quickly';

  return (
    <div className="landing-showcase-promo">
      <div className="flex items-start justify-between gap-2">
        <span className="landing-showcase-promo-badge">
          <Flame className="h-3 w-3" />
          Live availability
        </span>
        <span className="text-xs font-bold tabular-nums" style={{ color: 'var(--landing-accent-text)' }}>
          {pulse.percentSold}% claimed
        </span>
      </div>

      <p className="mt-3 text-sm font-semibold leading-snug" style={{ color: 'var(--landing-text)' }}>
        {headline}
      </p>

      <div className="landing-showcase-promo-meter mt-3" aria-hidden>
        <div className="landing-showcase-promo-meter-fill" style={{ width: `${pulse.percentSold}%` }} />
      </div>

      <div className="landing-showcase-promo-stats mt-4">
        <div className="landing-showcase-promo-stat">
          <span className="num tabular-nums">{pulse.totalSold.toLocaleString()}</span>
          <span className="lbl">Sold</span>
        </div>
        <div className="landing-showcase-promo-stat">
          <span className="num tabular-nums">{pulse.totalRemaining.toLocaleString()}</span>
          <span className="lbl">Left</span>
        </div>
        <div className="landing-showcase-promo-stat">
          <span className="num tabular-nums">{pulse.soldOutCount}</span>
          <span className="lbl">Sold out</span>
        </div>
      </div>

      {pulse.soldOutNames.length > 0 ? (
        <div className="mt-4">
          <p className="landing-eyebrow mb-1.5" style={{ color: 'var(--landing-text-muted)' }}>
            No longer available
          </p>
          <ul className="space-y-1">
            {pulse.soldOutNames.slice(0, 4).map((name) => (
              <li key={name} className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--landing-text-muted)' }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--landing-danger)' }} />
                <span className="line-through opacity-80">{name}</span>
              </li>
            ))}
            {pulse.soldOutNames.length > 4 ? (
              <li className="text-[11px]" style={{ color: 'var(--landing-text-muted)' }}>
                +{pulse.soldOutNames.length - 4} more sold out
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {pulse.lowStock.length > 0 ? (
        <div className="mt-4 rounded-lg border px-3 py-2.5" style={{ borderColor: 'var(--showcase-border)', background: 'var(--showcase-card-muted)' }}>
          <p className="flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--landing-accent-text)' }}>
            <TrendingUp className="h-3.5 w-3.5" />
            Almost gone
          </p>
          <ul className="mt-2 space-y-1">
            {pulse.lowStock.map((t) => (
              <li key={t.name} className="flex justify-between gap-2 text-xs" style={{ color: 'var(--landing-text)' }}>
                <span className="truncate">{t.name}</span>
                <span className="shrink-0 font-bold tabular-nums">{t.remaining} left</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="mt-4 text-xs leading-relaxed" style={{ color: 'var(--landing-text-muted)' }}>
        {pulse.totalRemaining <= 30
          ? `Only ${pulse.totalRemaining} passes remain across all tiers — secure yours before they're gone.`
          : pulse.soldOutCount > 0
            ? 'Popular tiers sell out first. Grab your pass while your preferred level is still available.'
            : `${pulse.totalRemaining.toLocaleString()} passes still available — don't wait until the best seats are taken.`}
      </p>

      <button
        type="button"
        onClick={onReserve}
        className="landing-showcase-btn-cta landing-type-btn mt-4 flex w-full items-center justify-center gap-1.5 py-2.5 text-[11px]"
      >
        Reserve your passes
        <ArrowRight className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function ShowcaseFooter({ event }: { event: Event }) {
  const brand = resolveLandingOrganizerBrand(event);
  const year = new Date().getFullYear();
  const scroll = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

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
        <nav className="landing-showcase-footer-links" aria-label="Footer">
          <a href="#landing-tickets" onClick={(e) => { e.preventDefault(); scroll('landing-tickets'); }}>
            Passes
          </a>
          <a href="#landing-about" onClick={(e) => { e.preventDefault(); scroll('landing-about'); }}>
            Experience
          </a>
          <a href="#landing-venue" onClick={(e) => { e.preventDefault(); scroll('landing-venue'); }}>
            Venue
          </a>
          <EventPolicyLink html={event.customization?.eventPolicyHtml} />
        </nav>
      </div>
    </footer>
  );
}

export function LandingShowcasePage(props: LandingTemplateProps) {
  const {
    event,
    tickets,
    selectedTickets,
    onTicketChange,
    totalAmount,
    onCheckout,
    isPurchasing,
    ticketSalesClosed,
  } = props;
  const fast = useMemo(() => sellingFast(tickets), [tickets]);
  const scrollTickets = () => document.getElementById('landing-tickets')?.scrollIntoView({ behavior: 'smooth' });

  return (
    <LandingPageShell event={event} showcase>
      <ShowcaseHeader event={event} onTickets={scrollTickets} ticketsAvailable={tickets.length > 0 && !ticketSalesClosed} />
      <ShowcaseHero event={event} />

      <div className="landing-showcase-grid">
        <div className="flex flex-col gap-8 sm:gap-10">
          <ShowcaseCountdown event={event} urgent={fast} />
          <ShowcaseAbout event={event} />
          <section id="landing-tickets" className="scroll-mt-28">
            <h2 className="landing-showcase-section-title">Passes &amp; registration</h2>
            <p className="mt-2 text-sm" style={{ color: 'var(--landing-text-muted)' }}>
              {ticketSalesClosed
                ? 'Ticket sales closed when this event started.'
                : 'Choose your pass level. Secure checkout powered by PayHere.'}
            </p>
            <div className="mt-5">
              <ShowcaseTickets
                tickets={tickets}
                selectedTickets={selectedTickets}
                onTicketChange={onTicketChange}
                ticketSalesClosed={ticketSalesClosed}
              />
            </div>
          </section>
        </div>

        <aside className="landing-showcase-sidebar" aria-label="Order summary">
          <ShowcaseCheckout
            tickets={tickets}
            selectedTickets={selectedTickets}
            totalAmount={totalAmount}
            onCheckout={onCheckout}
            isPurchasing={isPurchasing}
            ticketSalesClosed={ticketSalesClosed}
          />
          {!ticketSalesClosed && tickets.length > 0 ? <ShowcaseTicketPulse tickets={tickets} onReserve={scrollTickets} /> : null}
        </aside>
      </div>

      <ShowcaseFooter event={event} />
    </LandingPageShell>
  );
}
