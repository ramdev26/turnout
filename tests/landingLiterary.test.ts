import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LandingLiteraryPage } from '../src/components/landing/LandingLiterary';
import type { LandingTemplateProps } from '../src/templates/templates';

const ADDRESS = 'Colombo, Western Province 00200 Sri Lanka';

function render({ location = 'Town Hall', quantity = 600, sold = 0, onSale = true, selected = 0, description = '' } = {}): string {
  const props = {
    event: {
      id: '1',
      slug: 'arundhati-roy-in-colombo',
      title: 'Arundhati Roy In Colombo',
      description,
      date: '2027-01-22T11:00:00.000Z',
      location,
      customization: { studentFormUrl: 'https://forms.gle/example' },
    },
    tickets: onSale ? [{ id: '1', eventId: '1', name: 'General Admission', price: 3750, quantity, sold }] : [],
    selectedTickets: { 1: selected },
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
  it.each([[613, 0], [613, 287], [1213, 0], [613, 612]])(
    'never puts a count in the page with quantity %i and %i sold',
    (quantity, sold) => {
      const html = render({ quantity, sold });
      const left = quantity - sold;
      for (const n of [quantity, left, sold].filter((n) => n > 1)) {
        expect(html).not.toContain(String(n));
        expect(html).not.toContain(n.toLocaleString('en-US'));
      }
      expect(html).not.toMatch(/\bleft\b|remaining|Unlimited|\bmax=|Sold out/i);
      expect(html).toContain('aria-label="Increase General Admission">');
    }
  );

  it('still says when a pass is sold out and blocks choosing it', () => {
    const html = render({ quantity: 613, sold: 613 });
    expect(html).toContain('>Sold out</p>');
    expect(html).toContain('aria-label="Increase General Admission" disabled=""');
    expect(html).not.toContain('613');
  });

  it('stops at the last pass without saying how many there were', () => {
    const html = render({ quantity: 613, sold: 610, selected: 3 });
    expect(html).toContain('>No more passes available.</p>');
    expect(html).toContain('aria-label="Increase General Admission" disabled=""');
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

describe('LandingLiteraryPage book titles', () => {
  const AUTHOR =
    'Arundhati Roy is the author of <em>The God of Small Things</em>, which won the Booker Prize in 1997, and <em>The Ministry of Utmost Happiness</em>, which was longlisted for the Booker Prize in 2017. Her non-fiction includes <em>My Seditious Heart</em>, <em>Azadi</em> and her memoir, <em>Mother Mary Comes to Me</em>. She lives in Delhi.';
  const saved = `An evening on Mother Mary Comes to Me.\n \n${AUTHOR.replace(/<\/?em>/g, '')} \n\nSee you there.`;

  it.each([['built-in text', ''], ['saved description', saved]])('are italic in the author paragraph of the %s', (_, description) => {
    const html = render({ description });
    const prose = html.slice(html.indexOf('literary-prose'), html.indexOf('<aside'));
    expect(prose).toContain(`<p>${AUTHOR}</p>`);
    expect(count(prose, '<em>')).toBe(5);
  });

  it('stay plain in the calendar link', () => {
    const href = /href="(https:\/\/calendar\.google\.com[^"]*)"/.exec(render({ description: saved }))![1];
    expect(new URL(href.replace(/&amp;/g, '&')).searchParams.get('details')).toBe(saved);
  });
});
