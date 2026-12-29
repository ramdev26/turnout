// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  currentEventPageUrl,
  eventLandingPageUrlFromLocation,
  eventLandingPathFromPathname,
  personalizeLegalHtml,
} from '../src/utils/legalHtml';

const OFFICIAL = 'https://tickets.takemybass.com/cc';

describe('eventLandingPathFromPathname', () => {
  it('strips /checkout from slug, event id, root, and custom domain paths', () => {
    expect(eventLandingPathFromPathname('/e/club-ctrl/checkout')).toBe('/e/club-ctrl');
    expect(eventLandingPathFromPathname('/events/42/checkout')).toBe('/events/42');
    expect(eventLandingPathFromPathname('/checkout')).toBe('/');
    expect(eventLandingPathFromPathname('/cc/checkout')).toBe('/cc');
    expect(eventLandingPathFromPathname('/cc')).toBe('/cc');
  });
});

describe('eventLandingPageUrlFromLocation', () => {
  const origin = 'https://tickets.takemybass.com';

  it('returns landing URL on each checkout route', () => {
    expect(eventLandingPageUrlFromLocation({ origin, pathname: '/e/club-ctrl/checkout' })).toBe(
      `${origin}/e/club-ctrl`
    );
    expect(eventLandingPageUrlFromLocation({ origin, pathname: '/events/42/checkout' })).toBe(
      `${origin}/events/42`
    );
    expect(eventLandingPageUrlFromLocation({ origin, pathname: '/checkout' })).toBe(origin);
    expect(eventLandingPageUrlFromLocation({ origin, pathname: '/cc/checkout' })).toBe(
      `${origin}/cc`
    );
  });

  it('uses fallback when checkout is only /checkout on a host without a path alias', () => {
    expect(
      eventLandingPageUrlFromLocation({ origin, pathname: '/checkout' }, '/e/january-ember')
    ).toBe('https://app.bigturnout.co/e/january-ember');
  });
});

describe('personalizeLegalHtml', () => {
  it('replaces plain legacy host in text with a single link', () => {
    const html = '<p>Tickets are sold only at tickets.takemybass.com.</p>';
    const out = personalizeLegalHtml(html, OFFICIAL);
    expect(out).toContain(`<a href="${OFFICIAL}">tickets.takemybass.com/cc</a>.`);
    expect(out).not.toContain('href="<a');
  });

  it('keeps a trailing full stop outside the link for full URLs', () => {
    const html = '<p>Buy at https://tickets.takemybass.com/cc only.</p>';
    const out = personalizeLegalHtml(html, OFFICIAL);
    expect(out).toContain(`<a href="${OFFICIAL}">tickets.takemybass.com/cc</a> only.`);
  });

  it('updates an existing anchor without nesting links', () => {
    const html =
      '<p>Sold only at <a href="https://tickets.takemybass.com">tickets.takemybass.com</a>.</p>';
    const out = personalizeLegalHtml(html, OFFICIAL);
    expect(out).toBe(
      `<p>Sold only at <a href="${OFFICIAL}">tickets.takemybass.com/cc</a>.</p>`
    );
    expect(out.match(/<a /g)?.length).toBe(1);
  });

  it('replaces legacy URLs when the page itself is on tickets.takemybass.com', () => {
    const html = '<p>Official sales: https://tickets.takemybass.com and nowhere else.</p>';
    const out = personalizeLegalHtml(html, OFFICIAL);
    expect(out).toContain(`<a href="${OFFICIAL}">tickets.takemybass.com/cc</a> and nowhere else.`);
    expect(out).not.toMatch(/<a href="[^"]*<a /);
  });
});

describe('currentEventPageUrl', () => {
  it('reads the landing path from window.location on checkout', () => {
    const original = window.location;
    // happy-dom cannot cross-origin pushState; stub location for this assertion.
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...original,
        origin: 'https://tickets.takemybass.com',
        pathname: '/cc/checkout',
      },
    });
    expect(currentEventPageUrl()).toBe('https://tickets.takemybass.com/cc');
    Object.defineProperty(window, 'location', { configurable: true, value: original });
  });
});