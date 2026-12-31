import React from 'react';
import type { Event } from '../../types';

const EVENT_MINUTES = 90;
const COLOMBO = 'Asia/Colombo';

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

export function eventSchedule(startIso: string) {
  const start = partsInColombo(startIso);
  const endIso = addMinutes(startIso, EVENT_MINUTES);
  const end = partsInColombo(endIso);
  return {
    start,
    endIso,
    scheduleLine: `${start.longDate} @ ${start.time} - ${end.time}`,
    timeRange: `${start.time} – ${end.time}`,
  };
}

export function splitTitle(title: string): { lead: string; accent: string } {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { lead: title.trim() || 'Event', accent: '' };
  return { lead: words.slice(0, -1).join(' '), accent: words[words.length - 1] };
}

export function venueLines(location: string): { name: string; lines: string[] } {
  const raw = location.trim();
  const chunks = raw.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const name = chunks[0] || raw || 'Venue to be announced';
  if (chunks.length > 1) return { name, lines: chunks.slice(1) };
  if (/cinnamon life at city of dreams/i.test(raw)) {
    return { name, lines: ['Colombo, Western Province 00200 Sri Lanka'] };
  }
  return { name, lines: [] };
}

function usesDefaultCover(bannerUrl: string | undefined): boolean {
  const url = (bannerUrl || '').trim();
  if (!url) return true;
  return /picsum\.photos/i.test(url);
}

const DEFAULT_COVER_SRC = '/literary/mother-mary-comes-to-me.png';

export function BookCover({ bannerUrl, title }: { bannerUrl?: string; title: string }) {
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

export function LiteraryTitle({ text }: { text: string }) {
  const { lead, accent } = splitTitle(text);
  return (
    <>
      {lead}
      {accent ? (
        <>
          {' '}
          <em>{accent}</em>
        </>
      ) : null}
    </>
  );
}

export function LiteraryFooter({ event }: { event: Event }) {
  return (
    <footer className="literary-footer">
      <div className="literary-wrap literary-footer__inner">
        <p>© {new Date().getFullYear()} {event.organizerName || event.title}</p>
        <p>
          <a href="https://bigturnout.co/" className="literary-powered-by">
            Powered by Turnout
          </a>
        </p>
      </div>
    </footer>
  );
}
