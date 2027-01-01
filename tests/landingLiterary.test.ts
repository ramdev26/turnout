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
      expect(html).not.toContain('sold-out-badge');
    }
  );

  it('still says when a pass is sold out and blocks choosing it', () => {
    const html = render({ quantity: 613, sold: 613 });
    expect(html).toContain('sold-out-badge');
    expect(html).toContain('>Sold out</span>');
    expect(html).toContain('>Sold out</p>');
    expect(html).toContain('aria-label="Increase General Admission" disabled=""');
    expect(html).toContain('aria-label="Decrease General Admission" disabled=""');
    expect(html).toContain('disabled="" aria-label="Quantity for General Admission"');
    expect(html).not.toContain('613');
  });

  it('keeps quantity controls working on a tier that still has passes', () => {
    const html = render({ quantity: 613, sold: 612 });
    expect(html).toContain('aria-label="Increase General Admission">');
    expect(html).toContain('aria-label="Quantity for General Admission"');
    expect(html).not.toContain('disabled="" aria-label="Quantity for General Admission"');
    expect(html).not.toContain('sold-out-badge');
  });

  it('shows the sold out badge only on the tier with no passes left', () => {
    const html = renderPasses([
      { id: '40', eventId: '25', name: 'General Admission', price: 3750, quantity: 603, sold: 603 },
      { id: '42', eventId: '25', name: 'Free Student Pass', price: 0, quantity: 41, sold: 1, requiresApproval: true },
    ]);
    const general = html.slice(html.indexOf('literary-ticket is-soldout'), html.indexOf('Free Student Pass'));
    const student = html.slice(html.indexOf('Free Student Pass'));
    expect(general).toContain('sold-out-badge');
    expect(general).toContain('Sold out');
    expect(general).toContain('aria-label="Decrease General Admission" disabled=""');
    expect(general).toContain('disabled="" aria-label="Quantity for General Admission"');
    expect(student).not.toContain('sold-out-badge');
    expect(student).not.toContain('Sold out');
    expect(student).toContain('aria-label="Increase Free Student Pass">');
    expect(student).not.toContain('disabled="" aria-label="Quantity for Free Student Pass"');
    expect(html).not.toContain('603');
    expect(html).not.toContain('41');
  });

  it('stops at the last pass without saying how many there were', () => {
    const html = render({ quantity: 613, sold: 610, selected: 3 });
    expect(html).toContain('>No more passes available.</p>');
    expect(html).toContain('aria-label="Increase General Admission" disabled=""');
  });
});

describe('LandingLiteraryPage footer', () => {
  it('links Powered by Turnout to the Turnout home page', () => {
    const html = render();
    expect(html).toContain('Powered by Turnout');
    expect(html).toContain('href="https://bigturnout.co/"');
    expect(html).toMatch(/<a[^>]*href="https:\/\/bigturnout\.co\/"[^>]*>Powered by Turnout<\/a>/);
  });
});

const STUDENT_PASS = {
  id: '42',
  eventId: '1',
  name: 'Free Student Pass',
  price: 0,
  quantity: 40,
  sold: 1,
  requiresApproval: true,
};

function renderPasses(tickets: Array<Record<string, unknown>>): string {
  const props = {
    event: {
      id: '25',
      slug: 'arundhati-roy-in-colombo-a19529',
      title: 'Arundhati Roy in Colombo',
      description: '',
      date: '2027-01-22T11:00:00.000Z',
      location: 'The Forum, Cinnamon Life at City of Dreams',
      customization: {},
    },
    tickets,
    selectedTickets: {},
    onTicketChange: () => {},
    onCheckout: () => {},
    isPurchasing: false,
    ticketSalesClosed: false,
  } as unknown as LandingTemplateProps;
  return renderToStaticMarkup(createElement(LandingLiteraryPage, props));
}

function heroPassesFrom(html: string): string {
  const match = /<span>Passes from<\/span><strong>([^<]*)<\/strong>/.exec(html);
  return match?.[1] ?? '';
}

describe('LandingLiteraryPage passes from', () => {
  it('shows the lowest paid pass in the hero while the free student pass stays listed', () => {
    const html = renderPasses([
      { id: '40', eventId: '1', name: 'General Admission', price: 3750, quantity: 600, sold: 3 },
      STUDENT_PASS,
    ]);
    expect(heroPassesFrom(html)).toBe('Rs. 3,750.00');
    expect(html).toContain('Free Student Pass');
    expect(html).toContain('>Free</span>');
  });

  it('still says Free when every active pass is free', () => {
    const html = renderPasses([STUDENT_PASS]);
    expect(heroPassesFrom(html)).toBe('Free');
  });

  it('keeps showing the paid amount when there is no free pass', () => {
    const html = renderPasses([
      { id: '40', eventId: '1', name: 'General Admission', price: 3750, quantity: 600, sold: 3 },
    ]);
    expect(heroPassesFrom(html)).toBe('Rs. 3,750.00');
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
  const BUILT_IN_OPENING = 'Arundhati Roy on <em>Mother Mary Comes to Me</em>: a soaring account';
  const SAVED_OPENING = 'Arundhati Roy in conversation with Manasi Subramaniam on <em>Mother Mary Comes to Me</em>: a soaring account';
  const plain = (html: string) => html.replace(/<\/?em>/g, '');
  const saved = `${plain(SAVED_OPENING)}.\n \n${plain(AUTHOR)} \n\nAzadi means freedom.`;
  const prose = (description: string) => {
    const html = render({ description });
    return html.slice(html.indexOf('literary-prose'), html.indexOf('<aside'));
  };

  it.each([['built-in text', '', BUILT_IN_OPENING], ['saved description', saved, SAVED_OPENING]])(
    'are italic in the opening and author paragraphs of the %s',
    (_, description, opening) => {
      const html = prose(description);
      expect(html).toContain(`<p>${opening}`);
      expect(html).toContain(`<p>${AUTHOR}</p>`);
      expect(count(html, '<em>')).toBe(6);
    }
  );

  it('stay upright in a paragraph that does not name the author', () => {
    expect(prose(saved)).toContain('<p>Azadi means freedom.</p>');
  });

  it('stay plain in the calendar link', () => {
    const href = /href="(https:\/\/calendar\.google\.com[^"]*)"/.exec(render({ description: saved }))![1];
    expect(new URL(href.replace(/&amp;/g, '&')).searchParams.get('details')).toBe(saved);
  });
});
