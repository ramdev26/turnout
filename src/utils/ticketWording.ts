import { isLiteraryTemplate } from './literaryTheme';

/**
 * Shared checkout and confirmation copy says "ticket"; Literary Evening events say "pass".
 * Pass fixed copy only, never names or text typed by organizers or buyers.
 */
export function ticketWording(templateId: string | null | undefined, copy: string): string {
  if (!isLiteraryTemplate(templateId)) return copy;
  return copy
    .replace(/\bTickets\b/g, 'Passes')
    .replace(/\btickets\b/g, 'passes')
    .replace(/\bTicket\b/g, 'Pass')
    .replace(/\bticket\b/g, 'pass');
}
