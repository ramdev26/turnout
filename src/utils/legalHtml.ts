import { absoluteAppUrl } from '../lib/publicAppUrl';

const EVENT_POLICY_DISCLAIMER_RE =
  /<p>\s*<em>\s*This policy is a starting template[\s\S]*?<\/em>\s*<\/p>\s*/gi;

const LEGACY_TICKETS_HOST = 'tickets.takemybass.com';

/** Legacy ticket site reference — match host/path but not a trailing sentence period. */
const LEGACY_TICKETS_IN_TEXT_RE =
  /(?:https?:\/\/)?tickets\.takemybass\.com(?:\/[a-z0-9_-]+)?(?=[.,;:!?)\]"'\s<]|$)/gi;

export function eventLandingPathFromPathname(pathname: string): string {
  let path = (pathname || '/').trim();
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.endsWith('/checkout')) {
    path = path.slice(0, -'/checkout'.length) || '/';
  }
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path;
}

type LocationLike = { origin: string; pathname: string };

/** Event landing URL for the tab the attendee is on — never the checkout path. */
export function eventLandingPageUrlFromLocation(
  location: LocationLike,
  fallbackPath = ''
): string {
  const path = eventLandingPathFromPathname(location.pathname);
  const origin = location.origin.replace(/\/+$/, '');
  if (path === '/' && fallbackPath.trim()) {
    return absoluteAppUrl(fallbackPath);
  }
  return `${origin}${path === '/' ? '' : path}`;
}

/** Canonical URL for the event page the attendee is on (no query/hash, not checkout). */
export function currentEventPageUrl(fallbackPath = ''): string {
  if (typeof window !== 'undefined') {
    return eventLandingPageUrlFromLocation(window.location, fallbackPath);
  }
  const fallback = (fallbackPath || '').trim();
  return fallback ? absoluteAppUrl(fallback) : '';
}

export function stripEventPolicyDisclaimer(html: string): string {
  return html.replace(EVENT_POLICY_DISCLAIMER_RE, '').trim();
}

function isLegacyTicketsHref(href: string): boolean {
  const value = href.trim();
  if (!value) return false;
  try {
    const url = new URL(value, 'https://placeholder.invalid');
    return url.hostname.toLowerCase() === LEGACY_TICKETS_HOST;
  } catch {
    return value.toLowerCase().includes(LEGACY_TICKETS_HOST);
  }
}

function officialLinkLabel(officialPageUrl: string): string {
  return officialPageUrl.replace(/^https?:\/\//i, '');
}

function rewriteLegacyTicketLinks(root: ParentNode, officialPageUrl: string): void {
  root.querySelectorAll('a[href]').forEach((anchor) => {
    const href = anchor.getAttribute('href') || '';
    if (!isLegacyTicketsHref(href)) return;
    anchor.setAttribute('href', officialPageUrl);
    const label = officialLinkLabel(officialPageUrl);
    const text = (anchor.textContent || '').trim();
    if (!text || text.toLowerCase().includes(LEGACY_TICKETS_HOST)) {
      anchor.textContent = label;
    }
  });
}

function replaceLegacyTicketUrlsInTextNode(
  textNode: Text,
  officialPageUrl: string,
  doc: Document
): void {
  const text = textNode.nodeValue || '';
  LEGACY_TICKETS_IN_TEXT_RE.lastIndex = 0;
  if (!LEGACY_TICKETS_IN_TEXT_RE.test(text)) return;
  LEGACY_TICKETS_IN_TEXT_RE.lastIndex = 0;

  const parent = textNode.parentNode;
  if (!parent) return;

  const frag = doc.createDocumentFragment();
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const label = officialLinkLabel(officialPageUrl);

  while ((match = LEGACY_TICKETS_IN_TEXT_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      frag.appendChild(doc.createTextNode(text.slice(lastIndex, match.index)));
    }
    const link = doc.createElement('a');
    link.setAttribute('href', officialPageUrl);
    link.textContent = label;
    frag.appendChild(link);
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    frag.appendChild(doc.createTextNode(text.slice(lastIndex)));
  }

  parent.replaceChild(frag, textNode);
}

function replaceLegacyTicketUrlsInText(root: ParentNode, officialPageUrl: string, doc: Document): void {
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    if (!(current.parentElement && current.parentElement.closest('a'))) {
      textNodes.push(current as Text);
    }
    current = walker.nextNode();
  }
  textNodes.forEach((node) => replaceLegacyTicketUrlsInTextNode(node, officialPageUrl, doc));
}

/** Replace legacy hard-coded ticket URLs and drop the default policy disclaimer on public pages. */
export function personalizeLegalHtml(html: string, officialPageUrl: string): string {
  const stripped = stripEventPolicyDisclaimer(html);
  const page = officialPageUrl.trim().replace(/\/+$/, '');
  if (!page || !stripped.trim()) return stripped;

  if (typeof DOMParser === 'undefined') {
    return stripped;
  }

  const doc = new DOMParser().parseFromString(`<body>${stripped}</body>`, 'text/html');
  const body = doc.body;
  if (!body) return stripped;

  rewriteLegacyTicketLinks(body, page);
  replaceLegacyTicketUrlsInText(body, page, doc);

  return body.innerHTML.trim();
}