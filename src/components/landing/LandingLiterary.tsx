import React, { useMemo } from 'react';
import type { Event, Ticket as EventTicket } from '../../types';
import type { LandingTemplateProps } from '../../templates/templates';
import { ticketRemaining } from './LandingShared';
import { ticketEffectivePrice } from '../../utils/ticketPricing';
import { resolveEventLocationLabel } from '../../utils/eventLocation';
import { safeStudentFormUrl } from '../../utils/studentForm';

const EVENT_MINUTES = 90;
const DISCLAIMER = 'An independent evening, separate from the Ceylon Literary and Arts Festival.';
const DEFAULT_ABOUT = [
  'Arundhati Roy on Mother Mary Comes to Me: a soaring account, both intimate and inspiring, of how Arundhati Roy became the person and the writer she is. Followed by questions from the audience.',
  '“In these pages my mother, my gangster shall live. She was my shelter and my storm.”',
  'Arundhati Roy is the author of The God of Small Things, which won the Booker Prize in 1997, and The Ministry of Utmost Happiness, which was longlisted for the Booker Prize in 2017. Her non-fiction includes My Seditious Heart, Azadi and her memoir, Mother Mary Comes to Me. She lives in Delhi.',
  DISCLAIMER,
].join('\n\n');

const COLOMBO = 'Asia/Colombo';

function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function formatRs(amount: number): string {
  return `Rs. ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function partsInColombo(iso: string) {
  const date = new Date(iso);
  const fmt = (locale: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: COLOMBO, ...options }).format(date);
  return {
    date,
    monthYear: fmt('en-US', { month: 'long', year: 'numeric' }).toUpperCase(),
    longDate: fmt('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
    shortDate: fmt('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    time: fmt('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\u202f/g, ' ').toLowerCase(),
  };
}

function addMinutes(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
}

function splitTitle(title: string): { lead: string; accent: string } {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { lead: title.trim() || 'Event', accent: '' };
  return { lead: words.slice(0, -1).join(' '), accent: words[words.length - 1] };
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

function usesDefaultCover(bannerUrl: string | undefined): boolean {
  const url = (bannerUrl || '').trim();
  if (!url) return true;
  return /picsum\.photos/i.test(url);
}

function venueLines(location: string): { name: string; lines: string[] } {
  const raw = location.trim();
  const chunks = raw.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const name = chunks[0] || raw || 'Venue to be announced';
  if (chunks.length > 1) return { name, lines: chunks.slice(1) };
  if (/cinnamon life at city of dreams/i.test(raw)) {
    return { name, lines: ['Colombo, Western Province 00200 Sri Lanka'] };
  }
  return { name, lines: [] };
}

function seatsLeftLabel(remaining: number): string {
  if (remaining <= 0) return 'Sold out';
  return `${remaining.toLocaleString('en-US')} ${remaining === 1 ? 'seat' : 'seats'} left`;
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

const DEFAULT_COVER_SRC = '/literary/mother-mary-comes-to-me.png';

function BookCover({ bannerUrl, title }: { bannerUrl?: string; title: string }) {
  const custom = !usesDefaultCover(bannerUrl);
  return (
    <div className="literary-cover literary-cover--photo">
      <img
        src={custom ? bannerUrl : DEFAULT_COVER_SRC}
        alt={custom ? title : 'Mother Mary Comes To Me by Arundhati Roy'}
      />
    </div>
  );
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
  const start = partsInColombo(event.date);
  const endIso = addMinutes(event.date, EVENT_MINUTES);
  const end = partsInColombo(endIso);
  const title = splitTitle(event.customization?.heroText || event.title);
  const location = resolveEventLocationLabel(event.customization, event.location);
  const venue = venueLines(location);
  const paragraphs = aboutParagraphs(event.description || '');
  const fromPrice = lowestPrice(tickets);
  const studentFormUrl = safeStudentFormUrl(event.customization?.studentFormUrl);
  const selectedCount = tickets.reduce((sum, ticket) => sum + (selectedTickets[ticket.id] || 0), 0);
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`;

  const scheduleLine = `${start.longDate} @ ${start.time} - ${end.time}`;
  const timeRange = `${start.time} – ${end.time}`;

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

  return (
    <div className="literary-page">
      <section className="literary-hero">
        <p className="literary-hero__note">{DISCLAIMER}</p>
        <div className="literary-wrap literary-hero__inner">
          <div className="literary-hero__text">
            <p className="literary-eyebrow">{start.monthYear}</p>
            <h1 className="literary-hero__title">
              {title.lead}
              {title.accent ? (
                <>
                  {' '}
                  <em>{title.accent}</em>
                </>
              ) : null}
            </h1>
            <p className="literary-hero__sched">{scheduleLine}</p>
            <ul className="literary-hero__facts">
              <li>
                <span>Venue</span>
                <strong>{venue.name}</strong>
              </li>
              <li>
                <span>Tickets from</span>
                <strong>{priceLabel}</strong>
              </li>
            </ul>
            <div className="literary-hero__cta">
              <button type="button" className="literary-btn literary-btn--primary" onClick={() => scrollTo('literary-tickets')}>
                Get tickets →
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
            <span>Tickets</span>
            <strong>{priceLabel}</strong>
          </div>
        </div>
      </div>

      <section className="literary-body" id="literary-about">
        <div className="literary-wrap literary-grid">
          <div className="literary-col-main">
            <p className="literary-eyebrow">About this event</p>
            <div className="literary-prose">
              {paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </div>

          <aside className="literary-rail">
            <div className="literary-card literary-card--tickets" id="literary-tickets">
              <h2 className="literary-card__title">Tickets</h2>
              <div className="literary-card__rule" />
              {tickets.length === 0 ? (
                <p className="literary-muted">Tickets are not on sale yet.</p>
              ) : (
                tickets.map((ticket) => {
                  const remaining = ticketRemaining(ticket);
                  const qty = selectedTickets[ticket.id] || 0;
                  const soldOut = remaining <= 0;
                  return (
                    <div className="literary-ticket" key={ticket.id}>
                      <div className="literary-ticket__meta">
                        <strong>{ticket.name}</strong>
                        <span>{formatRs(ticketEffectivePrice(ticket))}</span>
                      </div>
                      <div className="literary-qty">
                        <button
                          type="button"
                          aria-label={`Decrease ${ticket.name}`}
                          disabled={ticketSalesClosed || qty <= 0}
                          onClick={() => onTicketChange(ticket.id, qty - 1)}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={remaining}
                          value={qty}
                          disabled={ticketSalesClosed || soldOut}
                          aria-label={`Quantity for ${ticket.name}`}
                          onChange={(e) => onTicketChange(ticket.id, Number(e.target.value) || 0)}
                        />
                        <button
                          type="button"
                          aria-label={`Increase ${ticket.name}`}
                          disabled={ticketSalesClosed || soldOut || qty >= remaining}
                          onClick={() => onTicketChange(ticket.id, qty + 1)}
                        >
                          +
                        </button>
                      </div>
                      <p className="literary-ticket__avail">{seatsLeftLabel(remaining)}</p>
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
                {ticketSalesClosed ? 'Sales closed' : isPurchasing ? 'Processing…' : 'BOOK YOUR TICKETS'}
              </button>
            </div>

            {studentFormUrl ? (
              <div className="literary-card">
                <h2 className="literary-card__title">Student tickets</h2>
                <div className="literary-card__rule" />
                <p className="literary-card__text">Student tickets are free. Fill in the form to request yours.</p>
                <a className="literary-chip" href={studentFormUrl} target="_blank" rel="noopener noreferrer">
                  Get student ticket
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

      <footer className="literary-footer">
        <div className="literary-wrap literary-footer__inner">
          <p>© {new Date().getFullYear()} {event.organizerName || event.title}</p>
          <p>Powered by Turnout</p>
        </div>
      </footer>
    </div>
  );
};
