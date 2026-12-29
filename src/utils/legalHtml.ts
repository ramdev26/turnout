import { absoluteAppUrl } from '../lib/publicAppUrl';

const EVENT_POLICY_DISCLAIMER_RE =
  /<p>\s*<em>\s*This policy is a starting template[\s\S]*?<\/em>\s*<\/p>\s*/gi;

/** Canonical URL for the event page the attendee is on (no query/hash). */
export function currentEventPageUrl(fallbackPath = ''): string {
  if (typeof window !== 'undefined') {
    const { origin, pathname } = window.location;
    const path = pathname.replace(/\/+$/, '') || pathname;
    return `${origin}${path}`;
  }
  const fallback = (fallbackPath || '').trim();
  return fallback ? absoluteAppUrl(fallback) : '';
}

export function stripEventPolicyDisclaimer(html: string): string {
  return html.replace(EVENT_POLICY_DISCLAIMER_RE, '').trim();
}

/** Replace legacy hard-coded ticket URLs and drop the default policy disclaimer on public pages. */
export function personalizeLegalHtml(html: string, officialPageUrl: string): string {
  let out = stripEventPolicyDisclaimer(html);
  const page = officialPageUrl.trim().replace(/\/+$/, '');
  if (!page) return out;

  const link = `<a href="${page.replace(/"/g, '&quot;')}">${page.replace(/^https?:\/\//i, '')}</a>`;

  out = out.replace(/https?:\/\/tickets\.takemybass\.com[^\s<"']*/gi, link);
  out = out.replace(/tickets\.takemybass\.com(?:\/[a-z0-9_-]+)?/gi, link);

  return out;
}