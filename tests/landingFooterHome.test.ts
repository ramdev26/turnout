import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LandingFooter } from '../src/components/landing/LandingShared';
import { LandingShowcasePage } from '../src/components/landing/LandingShowcase';
import type { LandingTemplateProps } from '../src/templates/templates';
import type { Event } from '../src/types';

const event = {
  id: '1',
  slug: 'club-ctrl',
  title: 'Club CTRL',
  description: 'Down into the bunker.',
  date: '2099-12-05T17:30:00.000Z',
  location: 'LEVELS, Colombo',
  organizerName: 'By Wired',
  templateId: 'template-12',
  customization: {},
} as unknown as Event;

describe('event landing footer home link', () => {
  it('links the Club CTRL style footer note to the Turnout home page', () => {
    const html = renderToStaticMarkup(createElement(LandingFooter, { event }));
    expect(html).toContain('Powered by');
    expect(html).toContain('By Wired');
    expect(html).toMatch(/<a[^>]*href="https:\/\/bigturnout\.co\/"[^>]*>[\s\S]*Powered by[\s\S]*By Wired[\s\S]*<\/a>/);
  });

  it('links the Showcase footer note to the Turnout home page', () => {
    const props = {
      event: { ...event, templateId: 'template-2', organizerName: 'Turnout' },
      tickets: [],
      selectedTickets: {},
      onTicketChange: () => {},
      onCheckout: () => {},
      isPurchasing: false,
      ticketSalesClosed: false,
    } as unknown as LandingTemplateProps;
    const html = renderToStaticMarkup(createElement(LandingShowcasePage, props));
    expect(html).toMatch(/<a[^>]*href="https:\/\/bigturnout\.co\/"[^>]*>[\s\S]*Powered by[\s\S]*<\/a>/);
  });
});
