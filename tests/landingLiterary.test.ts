import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LandingLiteraryPage } from '../src/components/landing/LandingLiterary';
import type { LandingTemplateProps } from '../src/templates/templates';

const ADDRESS = 'Colombo, Western Province 00200 Sri Lanka';

function render({ location = 'Town Hall', quantity = 600, sold = 0, onSale = true } = {}): string {
  const props = {
    event: {
      id: '1',
      slug: 'arundhati-roy-in-colombo',
      title: 'Arundhati Roy In Colombo',
      description: '',
      date: '2027-01-22T11:00:00.000Z',
      location,
      customization: { studentFormUrl: 'https://forms.gle/example' },
    },
    tickets: onSale ? [{ id: '1', eventId: '1', name: 'General Admission', price: 3750, quantity, sold }] : [],
    selectedTickets: {},
    onTicketChange: () => {},
    onCheckout: () => {},
    isPurchasing: false,
    ticketSalesClosed: false,
  } as unknown as LandingTemplateProps;
  return renderToStaticMarkup(createElement(LandingLiteraryPage, props));
}

const count = (html: string, text: string) => html.split(text).length - 1;

describe('LandingLiteraryPage venue', () => {
  it.each(['The Forum, Cinnamon Life at City of Dreams', 'Cinnamon Life at City of Dreams, Colombo'])(
    'shows %j as saved in the hero, strip and Venue card, with the address once',
    (location) => {
      const html = render({ location });
      expect(count(html, `<strong>${location}</strong>`)).toBe(2);
      expect(count(html, `<b>${location}</b>`)).toBe(1);
      expect(count(html, location)).toBe(3);
      expect(count(html, ADDRESS)).toBe(1);
    }
  );

  it('does not add the Cinnamon Life address to other venues', () => {
    const html = render({ location: 'Town Hall' });
    expect(count(html, 'Town Hall')).toBe(3);
    expect(html).not.toContain(ADDRESS);
  });
});

describe('LandingLiteraryPage seats', () => {
  it.each([
    [600, 0, '600 seats left'],
    [600, 25, '575 seats left'],
    [1200, 0, '1,200 seats left'],
    [600, 599, '1 seat left'],
    [600, 600, 'Sold out'],
  ])('with quantity %i and %i sold shows %j', (quantity, sold, label) => {
    const html = render({ quantity, sold });
    expect(html).toContain(`>${label}</p>`);
    expect(html).not.toContain('Unlimited');
  });
});

describe('LandingLiteraryPage wording', () => {
  it.each([true, false])('says passes, never tickets (on sale: %j)', (onSale) => {
    const text = render({ onSale }).replace(/<[^>]*>/g, ' ');
    expect(text).toContain('BOOK YOUR PASSES');
    expect(text).toContain('Student passes');
    expect(text).not.toMatch(/ticket/i);
  });
});
