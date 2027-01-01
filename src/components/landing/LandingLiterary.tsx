import React, { useMemo, useState } from 'react';
import type { Event, Ticket as EventTicket } from '../../types';
import type { LandingTemplateProps } from '../../templates/templates';
import { TicketApprovalNote, isTicketSoldOut, ticketRemaining } from './LandingShared';
import { SoldOutBadge } from './SoldOutBadge';
import { ticketEffectivePrice } from '../../utils/ticketPricing';
import { resolveEventLocationLabel } from '../../utils/eventLocation';
import { safeStudentFormUrl } from '../../utils/studentForm';
import { BookCover, eventSchedule, LiteraryFooter, LiteraryTitle, venueLines } from './LiteraryShared';

const DISCLAIMER = 'An independent evening, separate from the Ceylon Literary and Arts Festival.';
const DEFAULT_ABOUT = [
  'Arundhati Roy on Mother Mary Comes to Me: a soaring account, both intimate and inspiring, of how Arundhati Roy became the person and the writer she is. Followed by questions from the audience.',
  '“In these pages my mother, my gangster shall live. She was my shelter and my storm.”',
  'Arundhati Roy is the author of The God of Small Things, which won the Booker Prize in 1997, and The Ministry of Utmost Happiness, which was longlisted for the Booker Prize in 2017. Her non-fiction includes My Seditious Heart, Azadi and her memoir, Mother Mary Comes to Me. She lives in Delhi.',
  DISCLAIMER,
].join('\n\n');

/** Titles are only set in italics in paragraphs naming the author, because "Azadi" is also an ordinary word. */
const AUTHOR = 'Arundhati Roy';
const BOOK_TITLES =
  /(The God of Small Things|The Ministry of Utmost Happiness|My Seditious Heart|Azadi|Mother Mary Comes to Me)/;

function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function formatRs(amount: number): string {
  if (amount <= 0) return 'Free';
  return `Rs. ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function aboutParagraphs(description: string): string[] {
  const trimmed = description.trim();
  const source =
    !trimmed || /^join us for /i.test(trimmed) ? DEFAULT_ABOUT : trimmed;
  return source
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function withItalicTitles(paragraph: string): React.ReactNode {
  if (!paragraph.includes(AUTHOR)) return paragraph;
  // split() with a capture group puts the matched titles at the odd positions.
  return paragraph.split(BOOK_TITLES).map((part, i) => (i % 2 ? <em key={i}>{part}</em> : part));
}

/** Buyers are never told how many passes exist, so an amount we can't fill is refused, not lowered to what is left. */
function availabilityNote(remaining: number, qty: number, refused: boolean): string {
  if (remaining <= 0) return 'Sold out';
  if (refused) return 'Not enough passes available. Please choose fewer.';
  return qty >= remaining ? 'No more passes available.' : '';
}

function calendarStamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function googleCalendarUrl(event: Event, startIso: string, endIso: string, location: string): string {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${calendarStamp(startIso)}/${calendarStamp(endIso)}`,
    details: event.description || '',
    location,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function downloadIcs(event: Event, startIso: string, endIso: string, location: string) {
  const stamp = calendarStamp(new Date().toISOString());
  const body = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Turnout//Literary Evening//EN',
    'BEGIN:VEVENT',
    `UID:${event.id}@turnout`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${calendarStamp(startIso)}`,
    `DTEND:${calendarStamp(endIso)}`,
    `SUMMARY:${event.title.replace(/\n/g, ' ')}`,
    `DESCRIPTION:${(event.description || '').replace(/\n/g, '\\n')}`,
    `LOCATION:${location.replace(/\n/g, ', ')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const blob = new Blob([body], { type: 'text/calendar;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = `${event.slug || 'event'}.ics`;
  link.click();
  URL.revokeObjectURL(href);
}

function lowestPrice(tickets: EventTicket[]): number | null {
  if (tickets.length === 0) return null;
  return Math.min(...tickets.map((ticket) => ticketEffectivePrice(ticket)));
}

/** Lowest paid pass, so a free tier does not make "Passes from" say Free while paid passes are on sale. */
function lowestPaidPrice(tickets: EventTicket[]): number | null {
  return lowestPrice(tickets.filter((ticket) => ticketEffectivePrice(ticket) > 0));
}

export const LandingLiteraryPage: React.FC<LandingTemplateProps> = ({
  event,
  tickets,
  selectedTickets,
  onTicketChange,
  onCheckout,
  isPurchasing,
  ticketSalesClosed,
}) => {
  const [refusedTicketId, setRefusedTicketId] = useState<string | null>(null);
  const { start, endIso, scheduleLine, timeRange } = eventSchedule(event.date);
  const location = resolveEventLocationLabel(event.customization, event.location);
  const venue = venueLines(location);
  const paragraphs = aboutParagraphs(event.description || '');
  const fromPrice = lowestPrice(tickets);
  const paidFrom = lowestPaidPrice(tickets);
  const studentFormUrl = safeStudentFormUrl(event.customization?.studentFormUrl);
  const selectedCount = tickets.reduce((sum, ticket) => sum + (selectedTickets[ticket.id] || 0), 0);
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`;

  const book = () => {
    if (ticketSalesClosed || isPurchasing) return;
    if (selectedCount < 1) {
      const first = tickets.find((ticket) => ticketRemaining(ticket) > 0);
      if (!first) return;
      onTicketChange(first.id, 1);
      return;
    }
    onCheckout();
  };

  const priceLabel = useMemo(() => (fromPrice == null ? '—' : formatRs(fromPrice)), [fromPrice]);
  const heroPriceLabel = paidFrom != null ? formatRs(paidFrom) : priceLabel;
  const priceRangeLabel = fromPrice === 0 && paidFrom != null ? `Free or from ${formatRs(paidFrom)}` : priceLabel;

  return (
    <div className="literary-page">
      <section className="literary-hero">
        <p className="literary-hero__note">{DISCLAIMER}</p>
        <div className="literary-wrap literary-hero__inner">
          <div className="literary-hero__text">
            <p className="literary-eyebrow">{start.monthYear}</p>
            <h1 className="literary-hero__title">
              <LiteraryTitle text={event.customization?.heroText || event.title} />
            </h1>
            <p className="literary-hero__sched">{scheduleLine}</p>
            <ul className="literary-hero__facts">
              <li>
                <span>Venue</span>
                <strong>{venue.name}</strong>
              </li>
              <li>
                <span>Passes from</span>
                <strong>{heroPriceLabel}</strong>
              </li>
            </ul>
            <div className="literary-hero__cta">
              <button type="button" className="literary-btn literary-btn--primary" onClick={() => scrollTo('literary-tickets')}>
                Get passes →
              </button>
              <button type="button" className="literary-btn literary-btn--ghost" onClick={() => scrollTo('literary-about')}>
                About this event →
              </button>
            </div>
          </div>
          <div className="literary-hero__media">
            <BookCover bannerUrl={event.bannerUrl} title={event.title} />
          </div>
        </div>
        <div className="literary-bands" aria-hidden="true" />
      </section>

      <div className="literary-strip">
        <div className="literary-wrap literary-strip__inner">
          <div className="literary-strip__item">
            <span>Date</span>
            <strong>{start.shortDate}</strong>
          </div>
          <div className="literary-strip__item">
            <span>Time</span>
            <strong>{timeRange}</strong>
          </div>
          <div className="literary-strip__item">
            <span>Venue</span>
            <strong>{venue.name}</strong>
          </div>
          <div className="literary-strip__item">
            <span>Passes</span>
            <strong>{priceRangeLabel}</strong>
          </div>
        </div>
      </div>

      <section className="literary-body" id="literary-about">
        <div className="literary-wrap literary-grid">
          <div className="literary-col-main">
            <p className="literary-eyebrow">About this event</p>
            <div className="literary-prose">
              {paragraphs.map((paragraph) => (
                <p key={paragraph}>{withItalicTitles(paragraph)}</p>
              ))}
            </div>
          </div>

          <aside className="literary-rail">
            <div className="literary-card literary-card--tickets" id="literary-tickets">
              <h2 className="literary-card__title">Passes</h2>
              <div className="literary-card__rule" />
              {tickets.length === 0 ? (
                <p className="literary-muted">Passes are not on sale yet.</p>
              ) : (
                tickets.map((ticket) => {
                  const remaining = ticketRemaining(ticket);
                  const qty = selectedTickets[ticket.id] || 0;
                  const soldOut = isTicketSoldOut(ticket);
                  const changeQty = (next: number) => {
                    const refused = next > remaining;
                    setRefusedTicketId(refused ? ticket.id : null);
                    if (!refused) onTicketChange(ticket.id, next);
                  };
                  return (
                    <div className={`literary-ticket${soldOut ? ' is-soldout' : ''}`} key={ticket.id}>
                      <SoldOutBadge soldOut={soldOut} />
                      <div className="literary-ticket__meta">
                        <strong>{ticket.name}</strong>
                        <span>{formatRs(ticketEffectivePrice(ticket))}</span>
                      </div>
                      <div className="literary-qty">
                        <button
                          type="button"
                          aria-label={`Decrease ${ticket.name}`}
                          disabled={ticketSalesClosed || soldOut || qty <= 0}
                          onClick={() => changeQty(qty - 1)}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={qty}
                          disabled={ticketSalesClosed || soldOut}
                          aria-label={`Quantity for ${ticket.name}`}
                          onChange={(e) => changeQty(Number(e.target.value) || 0)}
                        />
                        <button
                          type="button"
                          aria-label={`Increase ${ticket.name}`}
                          disabled={ticketSalesClosed || soldOut || qty >= remaining}
                          onClick={() => changeQty(qty + 1)}
                        >
                          +
                        </button>
                      </div>
                      <p className="literary-ticket__avail" role="status">
                        {availabilityNote(remaining, qty, refusedTicketId === ticket.id)}
                      </p>
                      <TicketApprovalNote ticket={ticket} className="literary-ticket__avail" />
                    </div>
                  );
                })
              )}
              <button
                type="button"
                className="literary-book"
                disabled={ticketSalesClosed || isPurchasing || tickets.length === 0}
                onClick={book}
              >
                {ticketSalesClosed ? 'Sales closed' : isPurchasing ? 'Processing…' : 'BOOK YOUR PASSES'}
              </button>
            </div>

            {studentFormUrl ? (
              <div className="literary-card">
                <h2 className="literary-card__title">Student passes</h2>
                <div className="literary-card__rule" />
                <p className="literary-card__text">Student passes are free. Fill in the form to request yours.</p>
                <a className="literary-chip" href={studentFormUrl} target="_blank" rel="noopener noreferrer">
                  Get student pass
                  <span className="sr-only"> (opens a form in a new tab)</span>
                </a>
              </div>
            ) : null}

            <div className="literary-card">
              <h2 className="literary-card__title">Venue</h2>
              <div className="literary-card__rule" />
              <address>
                <b>{venue.name}</b>
                {venue.lines.map((line) => (
                  <span key={line}>
                    {line}
                    <br />
                  </span>
                ))}
              </address>
              <a className="literary-chip" href={mapsUrl} target="_blank" rel="noreferrer noopener">
                + Google Map
              </a>
            </div>

            <div className="literary-card">
              <h2 className="literary-card__title">Add to calendar</h2>
              <div className="literary-card__rule" />
              <div className="literary-cal">
                <a
                  className="literary-chip"
                  href={googleCalendarUrl(event, event.date, endIso, location)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Google
                </a>
                <button type="button" className="literary-chip" onClick={() => downloadIcs(event, event.date, endIso, location)}>
                  ICAL
                </button>
              </div>
            </div>
          </aside>
        </div>
      </section>

      <LiteraryFooter event={event} />
    </div>
  );
};
