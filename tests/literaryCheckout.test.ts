import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { EventCheckoutForm } from '../src/components/landing/EventCheckoutForm';
import type { Event } from '../src/types';

function checkout(
  templateId: string,
  layout: 'page' | 'modal',
  tickets: Array<{ id: string; eventId: string; name: string; price: number; quantity: number; sold: number }> = [],
  orderItems: Array<{ ticketId: string; name: string; price: number; quantity: number }> = [
    { ticketId: '1', name: 'General Admission', price: 3750, quantity: 1 },
  ],
): string {
  const event = {
    id: '1',
    slug: 'event',
    title: 'Evening Talk',
    date: '2099-01-22T11:00:00.000Z',
    location: 'Town Hall',
    templateId,
    customization: {},
  } as unknown as Event;
  const form = createElement(EventCheckoutForm, {
    event,
    tickets,
    orderItems,
    totalAmount: orderItems.reduce((sum, item) => sum + item.price * item.quantity, 0),
    layout,
    onClose: () => {},
  });
  return renderToStaticMarkup(createElement(MemoryRouter, null, form)).replace(/\u00a0/g, ' ');
}

describe('Literary Evening checkout', () => {
  it.each(['page', 'modal'] as const)('uses the theme palette in the %s layout', (layout) => {
    expect(checkout('template-14', layout)).toContain('literary-tokens');
  });

  it.each(['template-2', 'template-7', 'template-13'])('leaves %s checkout alone', (templateId) => {
    expect(checkout(templateId, 'page')).not.toContain('literary');
    expect(checkout(templateId, 'modal')).not.toContain('literary');
  });

  it('shows the event date, venue and price', () => {
    const html = checkout('template-14', 'page');
    expect(html).toContain('January 22, 2099 @ 4:30 pm - 6:00 pm');
    expect(html).toContain('Town Hall');
    expect(html).toContain('LKR 3,750');
  });

  it('links the checkout footer note to the Turnout home page', () => {
    const html = checkout('template-14', 'page');
    expect(html).toContain('Powered by Turnout');
    expect(html).toMatch(/<a[^>]*href="https:\/\/bigturnout\.co\/"[^>]*>Powered by Turnout<\/a>/);
  });

  it.each(['template-14', 'template-2'] as const)(
    'shows a sold out badge on %s checkout only for a listed tier with none left',
    (templateId) => {
      const html = checkout(
        templateId,
        'page',
        [
          { id: '40', eventId: '1', name: 'General Admission', price: 3750, quantity: 603, sold: 603 },
          { id: '42', eventId: '1', name: 'Free Student Pass', price: 0, quantity: 41, sold: 1 },
        ],
        [
          { ticketId: '40', name: 'General Admission', price: 3750, quantity: 1 },
          { ticketId: '42', name: 'Free Student Pass', price: 0, quantity: 1 },
        ],
      );
      const lines = [...html.matchAll(/<div class="checkout-order-line[\s\S]*?<\/div>/g)].map((match) => match[0]);
      const general = lines.find((line) => line.includes('General Admission')) ?? '';
      const student = lines.find((line) => line.includes('Free Student Pass')) ?? '';
      expect(general).toContain('sold-out-badge');
      expect(general).toContain('Sold out');
      expect(student).not.toContain('sold-out-badge');
      expect(student).not.toContain('Sold out');
    },
  );
});

it('has no gold left in the Literary Evening styles', () => {
  for (const file of ['landing-literary.css', 'landing-literary-checkout.css']) {
    const css = fs.readFileSync(new URL(`../src/styles/${file}`, import.meta.url), 'utf8');
    expect(css).not.toMatch(/201,\s*167,\s*92|c9a75c|\bgold/i);
  }
});
