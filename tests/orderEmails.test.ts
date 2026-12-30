import { describe, expect, it } from 'vitest';
import { hasPhp, renderEmails, type RenderedEmails } from './helpers/emails';

const LIME = JSON.stringify({
  primaryColor: '#c0ff72',
  secondaryColor: '#0a2426',
  buttonColor: '#c0ff72',
  ticketPdfPrimaryColor: '#c0ff72',
});
const BUYER_EMAILS = ['buyer', 'attendee', 'vip', 'bankTransfer'] as const;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const s = parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.skipIf(!hasPhp)('order emails', () => {
  describe.each(['template-2', 'template-14'])('times for %s', (template_id) => {
    const emails = hasPhp ? renderEmails({ event: { template_id } }) : ({} as RenderedEmails);

    it.each([...BUYER_EMAILS, 'organizer'] as const)('shows Colombo time in the %s email', (name) => {
      expect(emails[name]).toContain('Fri, Jan 22, 2027 · 4:30 PM<');
      expect(emails[name]).not.toContain('UTC');
    });

    it('shows Colombo booking time, reminder time and SMS time', () => {
      expect(emails.buyer).toContain('2026-12-30 15:53:04');
      expect(emails.organizer).toContain('2026-12-30 15:53:04');
      expect(emails.reminder).toContain('Fri, Jan 22 · 16:30<');
      expect(emails.smsWhen).toBe('2027-01-22 16:30');
    });
  });

  it('moves to the next day when Colombo has passed midnight', () => {
    const { buyer, smsWhen } = renderEmails({ event: { event_date: '2026-12-31 20:00:00' } });
    expect(buyer).toContain('Fri, Jan 1, 2027 · 1:30 AM<');
    expect(smsWhen).toBe('2027-01-01 01:30');
  });

  it('keeps an unscheduled event out of the SMS', () => {
    const { smsWhen } = renderEmails({ event: { customization_json: '{"scheduleTba":true}' } });
    expect(smsWhen).toBe('date to be announced');
  });

  it('escapes labels once', () => {
    const emails = renderEmails({
      tickets: ['Balcony <A> & B'],
      order: { extra_fee_label: 'Tax & fee', extra_fee_cents: 100 },
    });
    expect(emails.buyer).toContain('>Booking Date &amp; Time<');
    expect(emails.buyer).toContain('>Tax &amp; fee<');
    for (const name of [...BUYER_EMAILS, 'organizer'] as const) {
      expect(emails[name]).toContain('Balcony &lt;A&gt; &amp; B');
      expect(emails[name]).not.toContain('&amp;amp;');
      expect(emails[name]).not.toContain('&amp;lt;');
    }
  });

  describe('independent evening line', () => {
    const LINE = 'An independent evening, separate from the Ceylon Literary and Arts Festival.';
    const ARUNDHATI_ROY = { id: 25, template_id: 'template-14' };

    it.each<[string, Record<string, string>]>([
      ['paid', { payment_method: 'payhere' }],
      ['bank transfer', { payment_method: 'bank_transfer' }],
      ['approved registration', { payment_method: 'free', approval_status: 'approved' }],
    ])('is in every email with a ticket for a %s order', (_, order) => {
      const emails = renderEmails({ event: ARUNDHATI_ROY, order });
      for (const name of BUYER_EMAILS) expect(emails[name].split(LINE), name).toHaveLength(2);
      for (const name of ['organizer', 'rejected', 'reminder', 'smsWhen'] as const) {
        expect(emails[name]).not.toContain('independent evening');
      }
      expect(emails.buyer).toContain(order.approval_status ? 'You’re approved' : 'Thank you for your booking');
    });

    it('is not in the emails of another Literary Evening event, even one with the same title', () => {
      const emails = renderEmails({
        event: { ...ARUNDHATI_ROY, id: 26, title: 'Arundhati Roy in Colombo' },
      });
      for (const html of Object.values(emails)) {
        expect(html).not.toBe('');
        expect(html).not.toContain('independent evening');
      }
    });

    it('follows the event when its title and theme change', () => {
      expect(renderEmails({ event: { id: 25, title: 'Renamed', template_id: 'template-2' } }).buyer).toContain(LINE);
    });
  });

  describe('pass wording', () => {
    const event = { template_id: 'template-14' };
    const words = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/\s(href|src|style)="[^"]*"/g, '');

    it.each<[string, string[], Record<string, string>]>([
      ['one pass', ['General Admission'], {}],
      ['several passes', ['Balcony', 'Stalls'], {}],
      ['unnamed passes', [''], {}],
      ['approved registration', ['General Admission'], { payment_method: 'free', approval_status: 'approved' }],
    ])('never says ticket to Literary Evening buyers: %s', (_, tickets, order) => {
      const emails = renderEmails({ event, tickets, order });
      for (const name of [...BUYER_EMAILS, 'rejected', 'buyerSubject', 'attendeeSubject'] as const) {
        expect(emails[name], name).not.toBe('');
        expect(words(emails[name]), name).not.toMatch(/ticket/i);
      }
      expect(emails.attendee).toContain(tickets.length > 1 ? 'Your passes are ready' : 'Your pass is ready');
    });

    it('keeps names as typed', () => {
      const emails = renderEmails({
        event: { ...event, title: 'Golden Ticket Night' },
        tickets: ['Student ticket'],
        organizer: 'Ticket House',
      });
      expect(emails.attendeeSubject).toBe('Your pass for Golden Ticket Night');
      for (const typed of ['Golden Ticket Night', 'Student ticket', 'Ticket House']) {
        expect(emails.buyer).toContain(typed);
      }
    });

    it('still says ticket for other themes and to the organizer', () => {
      const other = renderEmails();
      expect(other.buyer).toContain('DOWNLOAD DIGITAL TICKET');
      expect(other.buyerSubject).toBe('Ticket Booking Confirmation');
      expect(other.attendee).toContain('Your ticket is ready');
      expect(other.attendeeSubject).toBe('Your ticket for Evening Talk');
      expect(renderEmails({ event }).organizer).toContain('New ticket sale');
    });
  });

  describe('organizer in event sentences', () => {
    const text = (html: string) => html.replace(/<[^>]*>/g, '');
    const APPROVED = { payment_method: 'free', approval_status: 'approved' };
    const TWO = ['Balcony', 'Stalls'];

    it('is left out for Literary Evening', () => {
      const event = { template_id: 'template-14' };
      const paid = renderEmails({ event });
      expect(text(paid.buyer)).toContain(
        'Your seat booking for Evening Talk is confirmed. Download your digital pass using the button below.'
      );
      expect(paid.buyer).toContain('or contact Test Organizer.');
      expect(paid.bankTransfer).toContain('Passes are issued after Test Organizer confirms your transfer.');
      expect(text(paid.attendee)).toContain('Hi Test Guest, you have a pass for Evening Talk.');
      expect(text(renderEmails({ event, tickets: TWO }).attendee)).toContain(
        'Hi Test Guest, you have 2 passes for Evening Talk.'
      );
      expect(text(renderEmails({ event, order: APPROVED }).buyer)).toContain(
        'Your registration for Evening Talk was approved. Download your digital pass using the button below.'
      );
    });

    it('stays for other themes', () => {
      const paid = renderEmails();
      expect(text(paid.buyer)).toContain('Your seat booking for Evening Talk with Test Organizer is confirmed. Download');
      expect(text(paid.attendee)).toContain('you have a ticket for Evening Talk from Test Organizer.');
      expect(text(renderEmails({ tickets: TWO }).attendee)).toContain(
        'you have 2 tickets for Evening Talk from Test Organizer.'
      );
      expect(text(renderEmails({ order: APPROVED }).buyer)).toContain(
        'Your registration for Evening Talk was approved by Test Organizer. Download'
      );
    });
  });

  describe('Literary Evening colours', () => {
    // These names switch other themes to gold, pink or bright red.
    const tickets = ['Both Rooms', 'Take My Bass', 'Club Ctrl'];
    const emails = hasPhp
      ? renderEmails({ event: { id: 25, template_id: 'template-14', customization_json: LIME }, tickets })
      : ({} as RenderedEmails);
    const allowed = new Set([
      '#15292b', '#c4cbd1', '#b81e23', '#fffdf9', '#80898f', '#0a2423', '#f3eee4', '#4f6263', '#ffffff',
    ]);

    it.each(BUYER_EMAILS)('uses only theme colours in the %s email', (name) => {
      const used = new Set(emails[name].match(/#[0-9a-f]{6}\b/gi));
      expect([...used].filter((hex) => !allowed.has(hex))).toEqual([]);
      expect(emails[name]).toContain('background:#b81e23;color:#fffdf9');
      expect(emails[name]).not.toContain('passes are gold');
      expect(emails[name]).not.toContain('BOTH ROOMS PASS');
    });

    it('keeps text readable', () => {
      for (const text of ['#15292b', '#4f6263', '#b81e23']) {
        expect(contrast(text, '#fffdf9')).toBeGreaterThan(4.5);
        expect(contrast(text, '#f3eee4')).toBeGreaterThan(4.5);
      }
      expect(contrast('#f3eee4', '#0a2423')).toBeGreaterThan(4.5);
    });

    it('leaves other themes on their saved colours', () => {
      const { buyer } = renderEmails({ event: { template_id: 'template-2', customization_json: LIME } });
      expect(buyer).toContain('background:#c0ff72');
      expect(buyer).not.toMatch(/#(15292b|b81e23|f3eee4|fffdf9)/);
      const gold = renderEmails({ event: { template_id: 'template-2' }, tickets: ['Both Rooms'] });
      expect(gold.buyer).toContain('background:#d4af37');
    });
  });
});
