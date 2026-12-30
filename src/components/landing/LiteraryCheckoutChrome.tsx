import React from 'react';
import { Link } from 'react-router-dom';
import type { Event } from '../../types';
import { resolveEventLocationLabel } from '../../utils/eventLocation';
import { BookCover, eventSchedule, LiteraryTitle, venueLines } from './LiteraryShared';

export function LiteraryCheckoutHeader({
  event,
  title,
  backHref,
  onClose,
}: {
  event: Event;
  title: string;
  backHref?: string;
  onClose: () => void;
}) {
  const venue = venueLines(resolveEventLocationLabel(event.customization, event.location));
  return (
    <header className="literary-hero literary-checkout__hero">
      <div className="literary-wrap literary-checkout__hero-inner">
        <div className="literary-checkout__hero-text">
          {backHref ? (
            <Link to={backHref} className="literary-checkout__back">
              ← Back to event
            </Link>
          ) : (
            <button type="button" onClick={onClose} className="literary-checkout__back">
              ← Back to event
            </button>
          )}
          <p className="literary-eyebrow">Checkout</p>
          <h1 className="literary-hero__title">
            <LiteraryTitle text={title} />
          </h1>
          <p className="literary-checkout__event">{event.title}</p>
          <p className="literary-checkout__when">
            {eventSchedule(event.date).scheduleLine}
            <br />
            {venue.name}
          </p>
        </div>
        <div className="literary-checkout__cover">
          <BookCover bannerUrl={event.bannerUrl} title={event.title} />
        </div>
      </div>
      <div className="literary-bands" aria-hidden="true" />
    </header>
  );
}

/** Full-page message, for example when sales are closed. */
export function LiteraryNotice({
  title,
  message,
  backHref,
}: {
  title: string;
  message: string;
  backHref?: string;
}) {
  return (
    <div className="literary-tokens literary-checkout literary-notice">
      <div className="literary-card literary-card--tickets">
        <h2 className="literary-card__title">{title}</h2>
        <div className="literary-card__rule" />
        <p className="literary-card__text">{message}</p>
        {backHref ? (
          <Link to={backHref} className="literary-chip">
            ← Back to event
          </Link>
        ) : null}
      </div>
    </div>
  );
}
