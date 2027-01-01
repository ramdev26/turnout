import React, { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Crown,
  MapPin,
  Navigation,
  Ticket,
  Users,
  Video,
} from 'lucide-react';
import type { Event, Ticket as EventTicket } from '../../types';
import type { LandingTemplateProps } from '../../templates/templates';
import { useLandingDesign } from '../../themes/landingTokens';
import {
  LandingFooter,
  landingShellStyle,
  pad2,
  resolveLandingOrganizerBrand,
  TicketApprovalNote,
  isTicketSoldOut,
  ticketRemaining,
  TicketPriceDisplay,
  useCountdown,
} from './LandingShared';
import { SoldOutBadge } from './SoldOutBadge';
import { formatLKRWhole } from '../../utils/money';
import {
  activeBulkOffers,
  bulkOfferSavings,
  ticketBulkSavingsForQty,
  ticketLineTotal,
} from '../../utils/ticketPricing';
import { resolveEventCategory } from '../../themes/eventCategories';
import { resolveArenaCarouselSlides } from './arenaGallery';
import { VenueMapEmbed } from './VenueMapEmbed';
import {
  isLocationTba,
  isOnlineEvent,
  onlinePlatformLabel,
  resolveEventLocationLabel,
  resolveOnlineJoinUrl,
  resolveOnlinePlatform,
} from '../../utils/eventLocation';

function ticketIcon(ticket: EventTicket) {
  const name = ticket.name.toLowerCase();
  if (name.includes('vip') || name.includes('private') || name.includes('premium')) return Crown;
  if (name.includes('table') || name.includes('pax') || name.includes('group')) return Users;
  return Ticket;
}

function popularTicketId(tickets: EventTicket[]): string | null {
  const available = tickets.filter((t) => ticketRemaining(t) > 0);
  if (available.length < 2) return null;
  const sorted = [...available].sort((a, b) => b.sold - a.sold);
  if (sorted[0].sold <= 0 && sorted[1].sold <= 0) return available[1]?.id ?? null;
  return sorted[0]?.id ?? null;
}

function ArenaNovaHeader({ event }: { event: Event }) {
  const brand = resolveLandingOrganizerBrand(event);
  const fullName = brand.name.trim() || 'Organizer';

  return (
    <header className="landing-arena-header">
      <div className="landing-arena-header-inner">
        <div className="landing-arena-header-brand">
          {brand.logoUrl ? (
            <img src={brand.logoUrl} alt="" className="landing-arena-header-logo" referrerPolicy="no-referrer" />
          ) : (
            <span className="landing-arena-header-mark landing-arena-header-mark--name" aria-hidden>
              {fullName.charAt(0).toUpperCase()}
            </span>
          )}
          <span className="landing-arena-header-divider" aria-hidden />
          <span className="landing-arena-header-label" title={brand.name}>
            {fullName}
          </span>
        </div>
      </div>
    </header>
  );
}

function ArenaNovaCarousel({ event }: { event: Event }) {
  const slides = useMemo(() => resolveArenaCarouselSlides(event), [event.bannerUrl, event.customization?.arenaGalleryImages]);
  const [index, setIndex] = useState(0);
  const hasMultiple = slides.length > 1;
  const current = slides[index] ?? null;

  useEffect(() => {
    setIndex((i) => (slides.length === 0 ? 0 : Math.min(i, slides.length - 1)));
  }, [slides.length]);

  const go = (dir: -1 | 1) => {
    if (!hasMultiple) return;
    setIndex((i) => (i + dir + slides.length) % slides.length);
  };

  return (
    <section className="landing-arena-carousel" aria-label="Venue preview">
      <div className="landing-arena-carousel-stage">
        {current ? (
          <img src={current} alt="" className="landing-arena-carousel-img" referrerPolicy="no-referrer" />
        ) : (
          <div className="landing-arena-carousel-placeholder" />
        )}
        {hasMultiple ? (
          <>
            <button type="button" className="landing-arena-carousel-nav landing-arena-carousel-nav--prev" onClick={() => go(-1)} aria-label="Previous image">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button type="button" className="landing-arena-carousel-nav landing-arena-carousel-nav--next" onClick={() => go(1)} aria-label="Next image">
              <ChevronRight className="h-5 w-5" />
            </button>
            <div className="landing-arena-carousel-dots">
              {slides.map((url, i) => (
                <button
                  key={url}
                  type="button"
                  className={`landing-arena-carousel-dot${i === index ? ' is-active' : ''}`}
                  onClick={() => setIndex(i)}
                  aria-label={`Slide ${i + 1}`}
                />
              ))}
            </div>
          </>
        ) : null}
      </div>
      {hasMultiple ? (
        <div className="landing-arena-carousel-thumbs">
          {slides.map((url, i) => (
            <button
              key={url}
              type="button"
              className={`landing-arena-carousel-thumb${i === index ? ' is-active' : ''}`}
              onClick={() => setIndex(i)}
            >
              <img src={url} alt="" referrerPolicy="no-referrer" />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function ArenaNovaEventIntro({ event }: { event: Event }) {
  const brand = resolveLandingOrganizerBrand(event);
  const title = event.customization?.heroText?.trim() || event.title;
  const lead = (event.customization?.heroSubtext || '').trim();

  return (
    <div className="landing-arena-intro">
      <p className="landing-arena-organizer">{brand.name.toUpperCase()}</p>
      <h1 className="landing-arena-title landing-type-h1">{title}</h1>
      {lead ? <p className="landing-arena-lead">{lead}</p> : null}
    </div>
  );
}

const ARENA_ABOUT_READ_MORE_MIN = 160;

function ArenaNovaAbout({ event }: { event: Event }) {
  const desc = event.description?.trim();
  const [expanded, setExpanded] = useState(false);
  if (!desc) return null;

  const canExpand = desc.length > ARENA_ABOUT_READ_MORE_MIN;

  return (
    <section className="landing-arena-about" id="landing-about">
      <h2 className="landing-arena-about-title landing-type-h2">About this event</h2>
      <div className="landing-arena-about-card">
        <p
          className={`landing-arena-about-text${canExpand && !expanded ? ' is-clamped' : ''}`}
        >
          {desc}
        </p>
        {canExpand ? (
          <button
            type="button"
            className="landing-arena-about-toggle"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? 'Show less' : 'Read more'}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function ArenaNovaEventDetailsCard({ event }: { event: Event }) {
  const tba = !!event.customization?.scheduleTba;
  const locationTba = isLocationTba(event.customization, event.location);
  const eventDate = new Date(event.date);
  const { days, hours, mins, secs, done } = useCountdown(event.date, !tba);
  const category = resolveEventCategory(event.customization?.eventCategory);
  const online = isOnlineEvent(event.customization, event.location);
  const joinUrl = resolveOnlineJoinUrl(event.customization);
  const platformLabel = onlinePlatformLabel(resolveOnlinePlatform(event.customization));
  const locationLabel = resolveEventLocationLabel(event.customization, event.location);
  const mapsUrl =
    !online && !locationTba && event.location?.trim()
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`
      : null;
  const LocationIcon = online ? Video : MapPin;

  return (
    <div className="landing-arena-event-card">
      <div className="landing-arena-date-row">
        <div>
          {tba ? (
            <p className="landing-arena-date-day">TBA</p>
          ) : (
            <div className="landing-arena-date-block">
              <span className="landing-arena-date-day">{format(eventDate, 'd')}</span>
              <span className="landing-arena-date-month">{format(eventDate, 'MMM').toUpperCase()}</span>
            </div>
          )}
          <p className="landing-arena-date-sub">
            {tba ? 'Date to be announced' : `${format(eventDate, 'EEEE')} · ${format(eventDate, 'h:mm a')} onwards`}
          </p>
        </div>
      </div>

      <div className="landing-arena-location-row">
        <div className="landing-arena-location-text">
          <LocationIcon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--arena-muted)' }} />
          <span>{locationLabel}</span>
        </div>
        {joinUrl ? (
          <a href={joinUrl} target="_blank" rel="noopener noreferrer" className="landing-arena-navigate-btn">
            <Video className="h-3.5 w-3.5" />
            Join {platformLabel}
          </a>
        ) : mapsUrl ? (
          <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="landing-arena-navigate-btn">
            <Navigation className="h-3.5 w-3.5" />
            Navigate
          </a>
        ) : null}
      </div>

      {!online && !locationTba ? (
        <div className="landing-arena-nova-map-wrap">
          <VenueMapEmbed
            query={event.location}
            title={`${event.title} venue map`}
            emptyLabel="Venue to be announced"
            className="landing-arena-nova-map"
          />
        </div>
      ) : null}

      {category.name ? (
        <div className="landing-arena-tags">
          <span className="landing-arena-tag">{category.name}</span>
          <span className="landing-arena-tag">{online ? 'Online event' : 'Live event'}</span>
        </div>
      ) : null}

      {!tba ? (
        <div className="landing-arena-countdown">
          <p className="landing-arena-countdown-label">{done ? 'Doors open' : 'Doors open in'}</p>
          {done ? (
            <p className="landing-arena-countdown-live">The event is live — reserve your seats below.</p>
          ) : (
            <div className="landing-arena-countdown-grid" aria-live="polite">
              {[
                { lbl: 'Days', val: days },
                { lbl: 'Hrs', val: hours },
                { lbl: 'Min', val: mins },
                { lbl: 'Sec', val: secs },
              ].map((u) => (
                <div key={u.lbl} className="landing-arena-countdown-unit">
                  <span className="num">{pad2(u.val)}</span>
                  <span className="lbl">{u.lbl}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function ArenaNovaTicketCard({
  ticket,
  qty,
  popular,
  onChange,
}: {
  ticket: EventTicket;
  qty: number;
  popular: boolean;
  onChange: (qty: number) => void;
}) {
  const remaining = ticketRemaining(ticket);
  const soldOut = isTicketSoldOut(ticket);
  const Icon = ticketIcon(ticket);
  const desc = (ticket.description || 'Full event access').split('\n')[0]?.trim() || 'Full event access';
  const bulkOffers = useMemo(() => activeBulkOffers(ticket), [ticket.bulkOffers]);
  const appliedSavings = ticketBulkSavingsForQty(ticket, qty);

  const addOne = () => {
    if (soldOut || qty >= remaining) return;
    onChange(qty + 1);
  };

  const selectBulk = (packQty: number) => {
    if (soldOut) return;
    onChange(Math.min(packQty, remaining));
  };

  return (
    <div className={`landing-arena-ticket${popular ? ' is-popular' : ''}${bulkOffers.length ? ' has-bulk' : ''}${soldOut ? ' is-soldout' : ''}`}>
      {popular ? <span className="landing-arena-popular-badge">Most popular</span> : null}
      <SoldOutBadge soldOut={soldOut} />
      <div className="landing-arena-ticket-top">
        <div className="landing-arena-ticket-icon">
          <Icon className="h-4 w-4" />
        </div>
        <div className="landing-arena-ticket-body">
          <h3 className="landing-arena-ticket-name">{ticket.name}</h3>
          <p className="landing-arena-ticket-desc">{desc}</p>
          <p className="landing-arena-ticket-price">
            <TicketPriceDisplay ticket={ticket} />
          </p>
          <TicketApprovalNote ticket={ticket} />
        </div>
      </div>

      {bulkOffers.length > 0 ? (
        <div className="landing-arena-nova-bulk" aria-label="Bulk offers">
          <div className="landing-arena-nova-bulk-head">
            <span className="landing-arena-nova-bulk-kicker">Bundle &amp; save</span>
            <span className="landing-arena-nova-bulk-hint">Tap a pack to select</span>
          </div>
          <ul className="landing-arena-nova-bulk-list">
            {bulkOffers.map((offer) => {
              const save = bulkOfferSavings(ticket, offer);
              const selected = qty === offer.qty;
              const unavailable = soldOut || offer.qty > remaining;
              return (
                <li key={`${ticket.id}-bulk-${offer.qty}-${offer.price}`}>
                  <button
                    type="button"
                    className={`landing-arena-nova-bulk-offer${selected ? ' is-selected' : ''}`}
                    disabled={unavailable}
                    onClick={() => selectBulk(offer.qty)}
                    aria-pressed={selected}
                  >
                    <span className="landing-arena-nova-bulk-qty">Buy {offer.qty}</span>
                    <span className="landing-arena-nova-bulk-price">{formatLKRWhole(offer.price)}</span>
                    {save > 0 ? (
                      <span className="landing-arena-nova-bulk-save">Save {formatLKRWhole(save)}</span>
                    ) : (
                      <span className="landing-arena-nova-bulk-save landing-arena-nova-bulk-save--muted">Pack price</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {appliedSavings > 0 ? (
            <p className="landing-arena-nova-bulk-applied">
              Bundle applied · you save {formatLKRWhole(appliedSavings)} on this selection
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="landing-arena-ticket-bar">
        <button type="button" className="landing-arena-qty-btn" disabled={soldOut || qty <= 0} onClick={() => onChange(qty - 1)} aria-label="Decrease">
          −
        </button>
        <span className={`landing-arena-qty-value${soldOut ? ' sold-out-qty' : ''}`}>{qty}</span>
        <button type="button" className="landing-arena-qty-btn" disabled={soldOut || qty >= remaining} onClick={() => onChange(qty + 1)} aria-label="Increase">
          +
        </button>
        <button type="button" className="landing-arena-add-btn" disabled={soldOut || qty >= remaining} onClick={addOne}>
          Add
        </button>
      </div>
    </div>
  );
}

function ArenaNovaSummary({
  tickets,
  selectedTickets,
  totalAmount,
  onCheckout,
  isPurchasing,
}: {
  tickets: EventTicket[];
  selectedTickets: Record<string, number>;
  totalAmount: number;
  onCheckout: () => void;
  isPurchasing: boolean;
}) {
  const hasSelection = tickets.some((t) => (selectedTickets[t.id] || 0) > 0);
  const lines = tickets.filter((t) => (selectedTickets[t.id] || 0) > 0);

  if (!hasSelection) return null;

  return (
    <div className="landing-arena-summary">
      <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--arena-muted)' }}>
        Your order
      </p>
      <div className="mt-2 space-y-1.5">
        {lines.map((t) => {
          const lineQty = selectedTickets[t.id];
          const lineTotal = ticketLineTotal(t, lineQty);
          const lineSave = ticketBulkSavingsForQty(t, lineQty);
          return (
            <div key={t.id} className="flex justify-between gap-2 text-sm">
              <span style={{ color: 'var(--arena-muted)' }}>
                {t.name} ×{lineQty}
                {lineSave > 0 ? (
                  <span className="landing-arena-nova-summary-save"> · saved {formatLKRWhole(lineSave)}</span>
                ) : null}
              </span>
              <span className="font-bold tabular-nums">{formatLKRWhole(lineTotal)}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex items-baseline justify-between border-t pt-2" style={{ borderColor: 'var(--arena-border)' }}>
        <span className="font-bold">Total</span>
        <span className="text-lg font-extrabold tabular-nums">{totalAmount <= 0 ? 'Free' : formatLKRWhole(totalAmount)}</span>
      </div>
      <button type="button" className="landing-arena-checkout-btn landing-type-button" onClick={onCheckout} disabled={isPurchasing}>
        {isPurchasing ? 'Processing…' : totalAmount <= 0 ? 'Complete registration' : 'Proceed to payment'}
        {!isPurchasing ? <ArrowRight className="h-4 w-4" /> : null}
      </button>
    </div>
  );
}

export function LandingArenaNovaPage({
  event,
  tickets,
  selectedTickets,
  onTicketChange,
  totalAmount,
  onCheckout,
  isPurchasing,
  ticketSalesClosed,
}: LandingTemplateProps) {
  const popularId = useMemo(() => popularTicketId(tickets), [tickets]);
  const design = useLandingDesign(event);
  const tone = design.isDark ? 'dark' : 'light';

  return (
    <div
      className="landing-page landing-showcase landing-arena landing-arena-nova relative isolate"
      data-landing-tone={tone}
      style={{ ...design.cssVars, ...landingShellStyle() }}
    >
      <ArenaNovaHeader event={event} />

      <div className="landing-arena-shell">
        <div className="landing-arena-layout">
          <div className="landing-arena-gallery-col">
            <ArenaNovaCarousel event={event} />
          </div>

          <main className="landing-arena-content-col" id="landing-tickets">
            <ArenaNovaEventIntro event={event} />
            <ArenaNovaEventDetailsCard event={event} />
            <ArenaNovaAbout event={event} />

            <div className="landing-arena-section-head">
              <h2 className="landing-arena-section-title landing-type-h2">Choose your tickets</h2>
              <span className="landing-arena-currency">Pay in LKR</span>
            </div>

            {ticketSalesClosed ? (
              <div className="landing-arena-ticket">
                <p className="text-sm" style={{ color: 'var(--arena-muted)' }}>
                  Ticket sales closed when this event started. New purchases are no longer available.
                </p>
              </div>
            ) : tickets.length === 0 ? (
              <div className="landing-arena-ticket">
                <p className="text-sm" style={{ color: 'var(--arena-muted)' }}>
                  Registration opens soon.
                </p>
              </div>
            ) : (
              tickets.map((ticket) => (
                <ArenaNovaTicketCard
                  key={ticket.id}
                  ticket={ticket}
                  qty={selectedTickets[ticket.id] || 0}
                  popular={ticket.id === popularId}
                  onChange={(q) => onTicketChange(ticket.id, q)}
                />
              ))
            )}

            {!ticketSalesClosed ? (
              <ArenaNovaSummary
                tickets={tickets}
                selectedTickets={selectedTickets}
                totalAmount={totalAmount}
                onCheckout={onCheckout}
                isPurchasing={isPurchasing}
              />
            ) : null}
          </main>
        </div>
      </div>

      <LandingFooter event={event} />
    </div>
  );
}
