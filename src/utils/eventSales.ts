import type { Event } from '../types';

/** True while public ticket sales are still open for this event. */
export function eventTicketSalesOpen(event: Pick<Event, 'date' | 'customization'> | null | undefined): boolean {
  if (!event) return false;
  if (event.customization?.scheduleTba) return true;
  const startsAt = new Date(event.date).getTime();
  if (!Number.isFinite(startsAt)) return true;
  return Date.now() < startsAt;
}

export function eventTicketSalesClosedMessage(): string {
  return 'Ticket sales closed when this event started. New purchases are no longer available.';
}
