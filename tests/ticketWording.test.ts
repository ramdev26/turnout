import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { EventCheckoutForm } from '../src/components/landing/EventCheckoutForm';
import type { Event } from '../src/types';
import { ticketWording } from '../src/utils/ticketWording';

function checkoutText(templateId: string, layout: 'page' | 'modal', quantity: number): string {
  const event = {
    id: '1',
    slug: 'event',
    title: 'Evening Talk',
    date: '2099-01-22T11:00:00.000Z',
    location: 'Town Hall',
    templateId,
    customization: { maxTicketsPerOrder: 4 },
  } as unknown as Event;
  const form = createElement(EventCheckoutForm, {
    event,
    tickets: [],
    orderItems: [{ ticketId: '1', name: 'General Admission', price: 3750, quantity }],
    totalAmount: 3750 * quantity,
    layout,
    onClose: () => {},
  });
  return renderToStaticMarkup(createElement(MemoryRouter, null, form))
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ');
}

describe('ticketWording', () => {
  it('swaps whole words and keeps case for Literary Evening', () => {
    expect(ticketWording('template-14', 'Tickets, tickets, Ticket, ticket, ticketed')).toBe(
      'Passes, passes, Pass, pass, ticketed'
    );
  });

  it.each(['template-2', 'template-13', undefined, null])('leaves %j unchanged', (templateId) => {
    expect(ticketWording(templateId, 'Your tickets')).toBe('Your tickets');
  });
});

describe.each(['page', 'modal'] as const)('checkout wording (%s)', (layout) => {
  it.each([1, 3])('says passes for Literary Evening with quantity %i', (quantity) => {
    const text = checkoutText('template-14', layout, quantity);
    expect(text).toContain('Your passes');
    expect(text).not.toMatch(/ticket/i);
  });

  it('still says tickets for other themes', () => {
    const text = checkoutText('template-2', layout, 1);
    expect(text).toContain('Your tickets');
    expect(text).toContain('Buying this ticket for someone else');
  });
});
