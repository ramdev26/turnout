import React, { useMemo } from 'react';
import { format } from 'date-fns';
import type { Event, Ticket as EventTicket } from '../../types';
import {
  isClubCtrlLayoutTemplate,
  isClubCtrlEmberTemplate,
  shouldShowPulseHeaderLink,
  type LandingTemplateProps,
} from '../../templates/templates';
import { LandingFooter, LandingPageShell, TicketApprovalNote, isTicketSoldOut, ticketRemaining } from './LandingShared';
import { SoldOutBadge } from './SoldOutBadge';
import { formatLKRWhole } from '../../utils/money';
import { ticketEffectivePrice } from '../../utils/ticketPricing';
import {
  isLocationTba,
  resolveEventLocationLabel,
} from '../../utils/eventLocation';

type PulseRoom = {
  kicker: string;
  title: string;
  body: string;
  tags: string;
  emphasis?: boolean;
};

type PulseScheduleLine = {
  label: string;
  time: string;
};

function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function stackBrand(title: string): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [title.trim() || 'Event'];
  if (words.length === 2) return words;
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
}

function splitHeadlineAccent(text: string): { lead: string; accent: string } {
  const trimmed = text.trim();
  if (!trimmed) return { lead: 'TICKETS OPEN', accent: 'NOW.' };
  const words = trimmed.split(/\s+/);
  if (words.length === 1) return { lead: '', accent: words[0] };
  return { lead: words.slice(0, -1).join(' '), accent: words[words.length - 1] };
}

function money(n: number): string {
  if (n <= 0) return 'Free';
  return formatLKRWhole(n);
}

function parseRoomsFromDescription(description: string): PulseRoom[] {
  const chunks = description
    .split(/\n\s*---\s*\n|\n{2,}/)
    .map((c) => c.trim())
    .filter(Boolean);
  if (chunks.length < 2) return [];

  return chunks.slice(0, 2).map((chunk, index) => {
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    const kicker = lines[0] || (index === 0 ? 'ROOM ONE' : 'ROOM TWO');
    const title = lines[1] || (index === 0 ? 'Main room' : 'Second room');
    const tagsLine = lines.find((l, i) => i > 1 && /^[A-Z0-9][A-Z0-9\s|/·•-]+$/.test(l) && l.length < 80);
    const bodyLines = lines.slice(2).filter((l) => l !== tagsLine);
    return {
      kicker,
      title,
      body: bodyLines.join(' ') || 'Details coming soon.',
      tags: (tagsLine || '').replace(/[|/·•]+/g, '  ').replace(/\s+/g, ' ').trim(),
      emphasis: index === 1,
    };
  });
}

function isClubCtrlCopy(text: string): boolean {
  return /club\s*ctrl/i.test(text);
}

function isTakeMyBassCopy(text: string): boolean {
  return /take\s*my\s*bass/i.test(text);
}

/** Pulse (TMB) hides Club Ctrl room copy; Ctrl theme hides Take My Bass room copy. */
function shouldHideSiblingBrand(event: Event, text: string): boolean {
  return isClubCtrlLayoutTemplate(event.templateId)
    ? isTakeMyBassCopy(text)
    : isClubCtrlCopy(text);
}

/** Club CTRL Ember (January) runs 9 PM–5 AM; classic Ctrl stays 11 PM till very late. */
function clubCtrlWindowKicker(templateId?: string | null): string {
  return isClubCtrlEmberTemplate(templateId) ? '9 PM – 5 AM' : '11 PM TILL VERY LATE';
}

function clubCtrlScheduleTime(templateId?: string | null): string {
  return isClubCtrlEmberTemplate(templateId) ? '9 PM – 5 AM' : '11 PM till very late';
}

/** Duplicated Ctrl events often keep pulseSchedule/pulseRooms with the classic 11 PM window. */
function isLegacyClubCtrlWindowCopy(text: string): boolean {
  return /11\s*pm/i.test(text) || /very\s*late/i.test(text);
}

function emberClubCtrlWindowText(templateId: string | null | undefined, text: string, kind: 'kicker' | 'time'): string {
  const trimmed = text.trim();
  if (!isClubCtrlEmberTemplate(templateId) || !isLegacyClubCtrlWindowCopy(trimmed)) {
    return trimmed;
  }
  return kind === 'kicker' ? clubCtrlWindowKicker(templateId) : clubCtrlScheduleTime(templateId);
}

function isPreferredRoomTicket(event: Event, ticket: EventTicket): boolean {
  if (/both|combo|bundle/i.test(ticket.name)) return false;
  if (isClubCtrlLayoutTemplate(event.templateId)) {
    return isClubCtrlCopy(ticket.name);
  }
  return isTakeMyBassCopy(ticket.name);
}

function isBothRoomsTicket(ticket: EventTicket): boolean {
  return /both|combo|bundle|pair/i.test(ticket.name);
}

/** Tickets shown on this landing — hide the sibling room’s solo pass; Both Rooms first. */
function ticketsForTheme(event: Event, tickets: EventTicket[]): EventTicket[] {
  return tickets
    .filter((t) => {
      if (isBothRoomsTicket(t)) return true;
      return !shouldHideSiblingBrand(event, t.name);
    })
    .sort((a, b) => Number(isBothRoomsTicket(b)) - Number(isBothRoomsTicket(a)));
}

function roomsFromTickets(event: Event, tickets: EventTicket[]): PulseRoom[] {
  const ctrl = isClubCtrlLayoutTemplate(event.templateId);
  const named = tickets.filter(
    (t) => !/both|combo|bundle/i.test(t.name) && !shouldHideSiblingBrand(event, t.name)
  );
  const preferred = named.filter((t) => isPreferredRoomTicket(event, t));
  const source = (preferred.length > 0 ? preferred : named).slice(0, 1);
  if (source.length === 0) return [];
  return source.map((ticket) => {
    const lines = (ticket.description || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const tagsLine = lines.find((l) => /^[A-Z0-9][A-Z0-9\s|/·•-]+$/.test(l) && l.length < 80);
    if (ctrl) {
      const body =
        lines.filter((l) => l !== tagsLine).join(' ') ||
        (event.customization?.heroSubtext || '').trim() ||
        (event.description || '').trim() ||
        'Darker, harder and heavier — late-night club energy until close.';
      return {
        kicker: clubCtrlWindowKicker(event.templateId),
        title: ticket.name,
        body,
        tags: (tagsLine || 'DARK  INDUSTRIAL  HEAVY').replace(/[|/·•]+/g, '  ').trim(),
        emphasis: true,
      };
    }
    const body =
      lines.filter((l) => l !== tagsLine).join(' ') ||
      'Groovy, bouncy, bassy — tech house, house and indie dance from 6 PM to 1 AM.';
    return {
      kicker: 'ROOM ONE · 6 PM – 1 AM',
      title: ticket.name,
      body,
      tags: (tagsLine || 'TECH HOUSE  HOUSE  INDIE DANCE').replace(/[|/·•]+/g, '  ').trim(),
      emphasis: true,
    };
  });
}

function resolveRooms(event: Event, tickets: EventTicket[]): PulseRoom[] {
  const ctrl = isClubCtrlLayoutTemplate(event.templateId);
  const custom = event.customization?.pulseRooms;
  if (Array.isArray(custom) && custom.length > 0) {
    const cleaned = custom
      .filter(
        (room) => !shouldHideSiblingBrand(event, `${room.kicker || ''} ${room.title || ''} ${room.body || ''}`)
      )
      .slice(0, 1)
      .map((room) => ({
        kicker: emberClubCtrlWindowText(
          event.templateId,
          (room.kicker || '').trim() ||
            (ctrl ? clubCtrlWindowKicker(event.templateId) : 'ROOM ONE · 6 PM – 1 AM'),
          'kicker'
        ),
        title: (room.title || '').trim() || event.title || (ctrl ? 'Club Ctrl' : 'Take My Bass'),
        body: (room.body || '').trim() || 'Details coming soon.',
        tags:
          (room.tags || '').trim() ||
          (ctrl ? 'DARK  INDUSTRIAL  HEAVY' : 'TECH HOUSE  HOUSE  INDIE DANCE'),
        emphasis: true,
      }));
    if (cleaned.length > 0) return cleaned;
  }

  const fromDesc = parseRoomsFromDescription(event.description || '').filter(
    (room) => !shouldHideSiblingBrand(event, `${room.kicker} ${room.title} ${room.body}`)
  );
  if (fromDesc.length > 0) return [fromDesc[0]];

  const fromTickets = roomsFromTickets(event, tickets);
  if (fromTickets.length > 0) return fromTickets;

  if (ctrl) {
    return [
      {
        kicker: clubCtrlWindowKicker(event.templateId),
        title: event.title || 'Club Ctrl',
        body:
          (event.description || '').trim() ||
          (event.customization?.heroSubtext || '').trim() ||
          'Darker, harder and heavier — a dedicated late room until close.',
        tags: 'DARK  INDUSTRIAL  HEAVY',
        emphasis: true,
      },
    ];
  }

  return [
    {
      kicker: 'ROOM ONE · 6 PM – 1 AM',
      title: event.title || 'Take My Bass',
      body:
        (event.description || '').trim() ||
        'Our open-air club night energy — tech house, house and indie dance across one dancefloor. Built to move.',
      tags: 'TECH HOUSE  HOUSE  INDIE DANCE',
      emphasis: true,
    },
  ];
}

function resolveSchedule(event: Event, _tickets: EventTicket[]): PulseScheduleLine[] {
  const custom = event.customization?.pulseSchedule;
  if (Array.isArray(custom) && custom.length > 0) {
    return custom
      .filter((line) => !shouldHideSiblingBrand(event, `${line.label || ''} ${line.time || ''}`))
      .slice(0, 2)
      .map((line) => ({
        label: (line.label || '').trim() || 'Session',
        time: emberClubCtrlWindowText(
          event.templateId,
          (line.time || '').trim() || 'TBA',
          'time'
        ),
      }));
  }

  const tba = !!event.customization?.scheduleTba;
  const title = event.title || 'Doors';
  if (tba) {
    return [{ label: title, time: 'TBA' }];
  }

  // Pulse (TMB) keeps the fixed open-air window; Ctrl is the late room.
  if (isClubCtrlLayoutTemplate(event.templateId)) {
    return [{ label: title, time: clubCtrlScheduleTime(event.templateId) }];
  }
  return [{ label: title, time: '6 PM – 1 AM' }];
}

function isFeaturedTicket(ticket: EventTicket, index: number, total: number): boolean {
  if (isBothRoomsTicket(ticket)) return true;
  return total >= 3 && index === total - 1;
}

function PulseQty({
  qty,
  max,
  disabled = false,
  onChange,
}: {
  qty: number;
  max: number;
  disabled?: boolean;
  onChange: (next: number) => void;
}) {
  return (
    <div className={`pulse-qty${disabled ? ' is-soldout' : ''}`} onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label="Decrease" disabled={disabled || qty <= 0} onClick={() => onChange(Math.max(0, qty - 1))}>
        −
      </button>
      <span className={disabled ? 'sold-out-qty' : undefined}>{qty}</span>
      <button
        type="button"
        aria-label="Increase"
        disabled={disabled || qty >= max}
        onClick={() => onChange(Math.min(max, qty + 1))}
      >
        +
      </button>
    </div>
  );
}

export function LandingPulsePage({
  event,
  tickets,
  selectedTickets,
  onTicketChange,
  totalAmount,
  onCheckout,
  isPurchasing,
  ticketSalesClosed,
}: LandingTemplateProps) {
  const ctrlTheme = isClubCtrlLayoutTemplate(event.templateId);
  const emberTheme = isClubCtrlEmberTemplate(event.templateId);
  const showHeaderLink = shouldShowPulseHeaderLink(event.templateId);
  const brandLines = stackBrand(event.title || 'Event');
  const headerLinkLabel =
    (event.customization?.pulseHeaderLinkLabel || '').trim() ||
    (event.customization?.pulseEyebrow || '').trim() ||
    (ctrlTheme && !emberTheme ? 'Access Take My Bass' : 'Access Club Ctrl');
  const headerLinkUrl =
    (event.customization?.pulseHeaderLink || '').trim() ||
    (ctrlTheme && !emberTheme ? '/tmb' : '/cc');
  const storedHeadline = (event.customization?.pulseHeadline || '').trim();
  // Prefer event title over the old template default “TICKETS OPEN NOW.”
  const headlineRaw =
    (storedHeadline && storedHeadline.toUpperCase() !== 'TICKETS OPEN NOW.'
      ? storedHeadline
      : '') ||
    (event.title || '').trim() ||
    'TICKETS OPEN NOW.';
  const { lead, accent } = splitHeadlineAccent(headlineRaw);
  const shortDescription = (event.customization?.heroSubtext || '').trim();
  const storedTagline = (event.customization?.pulseTagline || '').trim();
  // Pulse keeps its poster tagline; Ctrl uses short description from settings.
  const tagline = ctrlTheme
    ? shortDescription ||
      (storedTagline &&
      !['TWO ROOMS. ONE NIGHT.', 'GROOVY. BOUNCY. BASSY.'].includes(storedTagline.toUpperCase())
        ? storedTagline
        : '') ||
      'DARK. INDUSTRIAL. HEAVY.'
    : storedTagline || 'GROOVY. BOUNCY. BASSY.';

  const tba = !!event.customization?.scheduleTba;
  const eventDate = new Date(event.date);
  const weekday = tba || Number.isNaN(eventDate.getTime()) ? 'DATE TBA' : format(eventDate, 'EEEE').toUpperCase();
  const dateLabel = tba || Number.isNaN(eventDate.getTime()) ? 'TBA' : format(eventDate, 'dd.MM.yy');

  const venueTba = isLocationTba(event.customization, event.location);
  // Only show a venue line when we have a real place, or an organizer-written note.
  // Do not fall back to “Announced to ticket holders” — that added noise without converting.
  const venueNote = (event.customization?.pulseVenueNote || '').trim();
  const venueValue = venueTba
    ? venueNote
    : resolveEventLocationLabel(event.customization, event.location);
  const showVenue = venueValue.trim() !== '';
  // Optional extra city line; do not repeat the venue name (was duplicated as uppercase city).
  const cityLine = (event.customization?.pulseCityLine || '').trim();

  const visibleTickets = useMemo(() => ticketsForTheme(event, tickets), [event, tickets]);
  const rooms = useMemo(() => resolveRooms(event, visibleTickets), [event, visibleTickets]);
  const schedule = useMemo(() => resolveSchedule(event, visibleTickets), [event, visibleTickets]);
  // Ctrl/Pulse default to second release; Ember (January Club CTRL) uses early bird.
  const releaseLabel = emberTheme ? 'Early bird' : 'Second release';
  const earlyBirdOnSale = visibleTickets.some((t) => Boolean(t.earlyBird?.active));
  const priceNote =
    (event.customization?.pulsePriceNote || '').trim() ||
    (emberTheme
      ? earlyBirdOnSale
        ? 'Early bird is limited. Select your tickets above, then continue to checkout.'
        : 'Early bird — select your tickets above, then continue to checkout.'
      : earlyBirdOnSale
        ? 'Second release is limited. Select your tickets above, then continue to checkout.'
        : 'Second release — select your tickets above, then continue to checkout.');

  const hasSelection = useMemo(
    () => !ticketSalesClosed && visibleTickets.some((t) => (selectedTickets[t.id] || 0) > 0),
    [visibleTickets, selectedTickets, ticketSalesClosed]
  );

  const handleGetTickets = () => {
    if (ticketSalesClosed) {
      scrollTo('landing-tickets');
      return;
    }
    if (hasSelection) onCheckout();
    else scrollTo('landing-tickets');
  };

  const bannerUrl = event.bannerUrl?.trim() || '';

  const fromPriceLabel = useMemo(() => {
    const priced = visibleTickets.map((t) => ticketEffectivePrice(t)).filter((n) => Number.isFinite(n));
    if (priced.length === 0) return '—';
    const lowest = Math.min(...priced);
    return lowest <= 0 ? 'Free' : formatLKRWhole(lowest);
  }, [visibleTickets]);

  return (
    <LandingPageShell event={event} showcase>
      <div
        className={
          ctrlTheme
            ? `landing-pulse landing-pulse--ctrl${emberTheme ? ' landing-pulse--ember' : ''}`
            : 'landing-pulse'
        }
      >
        <div className="pulse-shell">
          <header className={showHeaderLink ? 'pulse-header' : 'pulse-header pulse-header--solo'}>
            <h1 className="pulse-brand" aria-label={event.title}>
              {brandLines.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </h1>
            {showHeaderLink && headerLinkUrl ? (
              <a
                className="pulse-eyebrow pulse-eyebrow-link"
                href={headerLinkUrl}
                target={/^https?:\/\//i.test(headerLinkUrl) ? '_blank' : undefined}
                rel={/^https?:\/\//i.test(headerLinkUrl) ? 'noopener noreferrer' : undefined}
              >
                <span>{headerLinkLabel}</span>
                <span className="pulse-eyebrow-arrow" aria-hidden>
                  →
                </span>
              </a>
            ) : showHeaderLink ? (
              <p className="pulse-eyebrow pulse-eyebrow-link">
                <span>{headerLinkLabel}</span>
                <span className="pulse-eyebrow-arrow" aria-hidden>
                  →
                </span>
              </p>
            ) : null}
          </header>

          <section className="pulse-hero" aria-label="Event overview">
            <div className="pulse-hero-poster">
              {bannerUrl ? (
                <div className="pulse-poster" aria-label="Event cover">
                  <img
                    src={bannerUrl}
                    alt=""
                    className="pulse-poster-img"
                    referrerPolicy="no-referrer"
                  />
                </div>
              ) : (
                <div className="pulse-poster pulse-poster--empty" aria-hidden>
                  <p className="pulse-poster-fallback">{event.title || 'Event'}</p>
                </div>
              )}
            </div>

            <div className="pulse-hero-rail">
              <div className="pulse-hero-copy">
                <p className="pulse-headline landing-type-h1">
                  {lead ? (
                    <>
                      {lead}{' '}
                      <span className="pulse-headline-accent">{accent}</span>
                    </>
                  ) : (
                    <span className="pulse-headline-accent">{accent}</span>
                  )}
                </p>
                <p className="pulse-tagline">{tagline}</p>
              </div>

              <div className="pulse-meta">
                <div>
                  <p className="pulse-weekday">{weekday}</p>
                  <p className="pulse-date">
                    {dateLabel}
                    {!tba && dateLabel.includes('.') ? <span className="pulse-date-mark" aria-hidden /> : null}
                  </p>
                </div>

                <hr className="pulse-rule" />

                <div className="pulse-schedule">
                  {schedule.map((line) => (
                    <div key={`${line.label}-${line.time}`}>
                      <p className="pulse-schedule-label">{line.label}</p>
                      <p className="pulse-schedule-time">{line.time}</p>
                    </div>
                  ))}
                </div>

                {showVenue || cityLine ? <hr className="pulse-rule" /> : null}

                {showVenue ? (
                  <div>
                    <p className="pulse-venue-label">Venue</p>
                    <p className="pulse-venue-value">{venueValue}</p>
                  </div>
                ) : null}

                {cityLine ? <p className="pulse-city">{cityLine}</p> : null}
              </div>

              <div className="pulse-hero-actions">
                <button
                  type="button"
                  className="pulse-cta pulse-cta--inline landing-type-button"
                  onClick={handleGetTickets}
                  disabled={Boolean(ticketSalesClosed) || visibleTickets.length === 0}
                >
                  {ticketSalesClosed || visibleTickets.length === 0 ? 'Unavailable' : hasSelection ? 'Checkout →' : 'Get tickets →'}
                </button>
                {visibleTickets.length > 0 ? (
                  <p className="pulse-hero-from">
                    {hasSelection ? (
                      <>
                        Total <strong>{totalAmount <= 0 ? 'Free' : formatLKRWhole(totalAmount)}</strong>
                      </>
                    ) : (
                      <>
                        From <strong>{fromPriceLabel}</strong>
                      </>
                    )}
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          <section id="landing-tickets" className="pulse-prices scroll-mt-24" aria-label="Prices">
            <div className="pulse-prices-head">
              <h2 className="pulse-prices-title">Prices</h2>
              <p className="pulse-prices-currency">LKR · Per person</p>
            </div>

            {ticketSalesClosed ? (
              <div className="pulse-empty">
                Ticket sales closed when this event started. New purchases are no longer available.
              </div>
            ) : visibleTickets.length === 0 ? (
              <div className="pulse-empty">Tickets will appear here when sales open.</div>
            ) : (
              <table className="pulse-table">
                <thead>
                  <tr>
                    <th scope="col">Room</th>
                    <th scope="col">
                      {earlyBirdOnSale ? (
                        <span className="pulse-th-sale">
                          <span className="pulse-onsale">On sale</span>
                          <span>{releaseLabel}</span>
                        </span>
                      ) : (
                        releaseLabel
                      )}
                    </th>
                    <th scope="col">Select</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTickets.map((ticket, index) => {
                    const qty = selectedTickets[ticket.id] || 0;
                    const remaining = ticketRemaining(ticket);
                    const soldOut = isTicketSoldOut(ticket);
                    const featured = isFeaturedTicket(ticket, index, visibleTickets.length);
                    const ticketEarlyActive = Boolean(ticket.earlyBird?.active);
                    const displayPrice = ticketEarlyActive
                      ? ticketEffectivePrice(ticket)
                      : ticket.price;
                    const priceLabel = releaseLabel;
                    return (
                      <tr
                        key={ticket.id}
                        className={[
                          featured ? 'pulse-row--featured' : '',
                          qty > 0 ? 'pulse-row--active' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <td data-label="Room">
                          <div className="pulse-row-name-block">
                            <div className="pulse-row-heading">
                              <div className="pulse-row-name">{ticket.name}</div>
                              <SoldOutBadge soldOut={soldOut} />
                              {featured ? <span className="pulse-best-value">Best value</span> : null}
                            </div>
                            {featured ? (
                              <div className="pulse-row-sub">
                                {ctrlTheme ? '(Club Ctrl + Take My Bass)' : '(Take My Bass + Club Ctrl)'}
                              </div>
                            ) : null}
                          </div>
                          {remaining <= 0 ? (
                            <div className="pulse-schedule-time">Sold out</div>
                          ) : null}
                          <TicketApprovalNote ticket={ticket} className="pulse-schedule-time block" />
                        </td>
                        <td data-label={priceLabel}>
                          <span className="pulse-price">{money(displayPrice)}</span>
                        </td>
                        <td data-label="Select">
                          <PulseQty
                            qty={qty}
                            max={remaining}
                            disabled={soldOut}
                            onChange={(next) => onTicketChange(ticket.id, next)}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            <p className="pulse-prices-note">{priceNote}</p>

            <div className="pulse-cta-row pulse-cta-row--after-prices">
              <button
                type="button"
                className="pulse-cta landing-type-button"
                onClick={handleGetTickets}
                disabled={isPurchasing || Boolean(ticketSalesClosed) || visibleTickets.length === 0}
              >
                {ticketSalesClosed
                  ? 'Sales closed'
                  : visibleTickets.length === 0
                    ? 'Unavailable'
                    : isPurchasing
                      ? 'Processing…'
                      : hasSelection
                        ? 'Checkout →'
                        : 'Get tickets →'}
              </button>
              {hasSelection ? (
                <p className="pulse-total">
                  Total <strong>{totalAmount <= 0 ? 'Free' : formatLKRWhole(totalAmount)}</strong>
                </p>
              ) : null}
            </div>
          </section>

          {rooms.length > 0 ? (
            <section className="pulse-rooms-wrap" aria-label="The session">
              <div className="pulse-rooms pulse-rooms--single">
                {rooms.map((room) => (
                  <article
                    key={`${room.kicker}-${room.title}`}
                    className={room.emphasis ? 'pulse-room pulse-room--accent' : 'pulse-room'}
                  >
                    <p className="pulse-room-kicker">{room.kicker}</p>
                    <h2 className="pulse-room-title landing-type-h2">{room.title}</h2>
                    <p className="pulse-room-body">{room.body}</p>
                    {room.tags ? (
                      <>
                        <hr className="pulse-room-rule" />
                        <p className="pulse-room-tags">{room.tags}</p>
                      </>
                    ) : null}
                  </article>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <div
          className={hasSelection ? 'pulse-stickybar pulse-stickybar--ready' : 'pulse-stickybar'}
          role="region"
          aria-label="Ticket checkout"
        >
          <div className="pulse-stickybar-inner">
            <div className="pulse-stickybar-meta">
              <p className="pulse-stickybar-label">{hasSelection ? 'Total' : 'From'}</p>
              <p className="pulse-stickybar-price">
                {hasSelection
                  ? totalAmount <= 0
                    ? 'Free'
                    : formatLKRWhole(totalAmount)
                  : fromPriceLabel}
              </p>
            </div>
            <button
              type="button"
              className="pulse-cta pulse-cta--bar landing-type-button"
              onClick={handleGetTickets}
              disabled={isPurchasing || Boolean(ticketSalesClosed) || visibleTickets.length === 0}
            >
              {ticketSalesClosed
                ? 'Sales closed'
                : visibleTickets.length === 0
                  ? 'Unavailable'
                  : isPurchasing
                    ? 'Processing…'
                    : hasSelection
                      ? 'Checkout →'
                      : 'Get tickets →'}
            </button>
          </div>
        </div>
      </div>
      <LandingFooter event={event} />
      <div className="pulse-stickybar-spacer" aria-hidden />
    </LandingPageShell>
  );
}
