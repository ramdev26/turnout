import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { Event, Ticket, OrderItem } from '../types';
import { api } from '../api/client';
import { getLandingTemplateForEvent } from '../templates/templates';
import { landingCssVars, resolveLandingDesign } from '../themes/eventThemes';
import { loadLandingFont, preloadLandingDisplayFont } from '../themes/landingFonts';
import { formatLKRWhole } from '../utils/money';
import { ticketRemaining, useLandingDocumentHead } from '../components/landing/LandingShared';
import { ticketEffectivePrice, ticketLineTotal } from '../utils/ticketPricing';
import { computeEventExtraFeeLkr, eventExtraFeeFromEvent } from '../utils/eventExtraFee';
import { EventCheckoutForm } from '../components/landing/EventCheckoutForm';
import { EventAccessGate } from '../components/landing/EventAccessGate';
import { saveCheckoutCart } from '../utils/checkoutCart';
import {
  getEventAccessToken,
  setEventAccessToken,
  setPendingEventAccessContext,
} from '../lib/eventAccessToken';
import {
  getTrackedLinkCode,
  markTrackedLinkClickRecorded,
  readTrackedLinkCodeFromSearch,
  setTrackedLinkCode,
  shouldRecordTrackedLinkClick,
} from '../lib/trackedLinkStorage';
import { clearConflictingTickets } from '../utils/ticketRegistration';
import { purchaseLimitsFromEvent, purchaseLimitsSummary } from '../utils/purchaseLimits';
import { eventTicketSalesClosedMessage, eventTicketSalesOpen } from '../utils/eventSales';
import {
  trackOrganizerInitiateCheckout,
  trackOrganizerViewContent,
} from '../lib/organizerMarketingTags';
import { ensureOrganizerCustomHead } from '../lib/organizerCustomHead';
import { ticketWording } from '../utils/ticketWording';
import { isLiteraryTemplate, loadLiteraryFonts } from '../utils/literaryTheme';
import { LiteraryNotice } from '../components/landing/LiteraryCheckoutChrome';

type EventFetchResult = {
  event: Event;
  accessRequired?: boolean;
  accessToken?: string | null;
};

type EventLandingProps = {
  /** When set (custom domain root), load by slug without putting `/e/:slug` in the URL. */
  forcedSlug?: string;
};

export const EventLanding: React.FC<EventLandingProps> = ({ forcedSlug }) => {
  const { eventId, slug: paramSlug } = useParams<{ eventId?: string; slug?: string }>();
  const slug = forcedSlug || paramSlug;
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const codeFromUrl = (searchParams.get('code') || '').trim();
  const customDomainRoot = Boolean(forcedSlug);
  const trackedFromUrl = readTrackedLinkCodeFromSearch(searchParams);

  const [event, setEvent] = useState<Event | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [accessRequired, setAccessRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedTickets, setSelectedTickets] = useState<Record<string, number>>({});
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const viewContentTracked = useRef(false);
  const mobileCheckoutTracked = useRef(false);

  const orderItems = useMemo<OrderItem[]>(
    () =>
      tickets
        .filter((t) => (selectedTickets[t.id] || 0) > 0)
        .map((t) => ({
          ticketId: t.id,
          name: t.name,
          quantity: selectedTickets[t.id],
          price: ticketEffectivePrice(t),
          lineTotal: ticketLineTotal(t, selectedTickets[t.id]),
        })),
    [selectedTickets, tickets]
  );

  const loadTickets = async (id: string) => {
    const ticketRes = await api.get<{ tickets: Ticket[] }>(`/api/events/${id}/tickets`);
    setTickets((ticketRes.tickets || []).filter((ticket) => ticket.isActive !== false));
  };

  const applyUnlockedEvent = async (next: Event, accessToken?: string | null) => {
    if (accessToken) {
      setEventAccessToken(next.id, accessToken);
    }
    setPendingEventAccessContext(next.id);
    setEvent(next);
    setAccessRequired(false);
    await loadTickets(next.id);
  };

  useEffect(() => {
    const fetchEventData = async () => {
      if (!eventId && !slug) return;
      setLoading(true);
      try {
        const query = codeFromUrl ? `?code=${encodeURIComponent(codeFromUrl)}` : '';
        // If we already have a stored token for a known event id, attach context early.
        if (eventId && getEventAccessToken(eventId)) {
          setPendingEventAccessContext(eventId);
        }

        const eventRes = eventId
          ? await api.get<EventFetchResult>(`/api/events/${eventId}${query}`)
          : await api.get<EventFetchResult>(`/api/events/slug/${slug}${query}`);

        const nextEvent = eventRes.event;
        if (eventRes.accessToken) {
          setEventAccessToken(nextEvent.id, eventRes.accessToken);
          setPendingEventAccessContext(nextEvent.id);
        } else if (getEventAccessToken(nextEvent.id)) {
          setPendingEventAccessContext(nextEvent.id);
        }

        if (eventRes.accessRequired || nextEvent.accessRequired) {
          setEvent(nextEvent);
          setAccessRequired(true);
          setTickets([]);
          return;
        }

        setEvent(nextEvent);
        setAccessRequired(false);
        await loadTickets(nextEvent.id);

        // Affiliate cookie (30 days): capture ?ref= / ?via= / ?aff= on first touch,
        // then attribute later direct visits + checkout from the same browser.
        if (trackedFromUrl) {
          setTrackedLinkCode(nextEvent.id, trackedFromUrl);
        }
        const affiliateCode = trackedFromUrl || getTrackedLinkCode(nextEvent.id);
        if (affiliateCode && shouldRecordTrackedLinkClick(nextEvent.id, affiliateCode)) {
          try {
            await api.post(`/api/events/${nextEvent.id}/tracked-links/click`, {
              code: affiliateCode,
              source: trackedFromUrl ? 'ref' : 'return',
            });
            markTrackedLinkClickRecorded(nextEvent.id, affiliateCode);
          } catch {
            // Attribution visit is best-effort; never block the landing.
          }
        }

        if (codeFromUrl || trackedFromUrl) {
          const next = new URLSearchParams(searchParams);
          next.delete('code');
          next.delete('ref');
          next.delete('via');
          next.delete('aff');
          setSearchParams(next, { replace: true });
        }
      } catch (error) {
        console.error('Error fetching event:', error);
        setEvent(null);
      } finally {
        setLoading(false);
      }
    };

    void fetchEventData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, slug]);

  useLandingDocumentHead(event);

  useEffect(() => {
    if (!event) return;
    if (isLiteraryTemplate(event.templateId)) {
      loadLiteraryFonts();
      return;
    }
    const design = resolveLandingDesign(event.customization, event.templateId);
    const needItalic = !!(
      event.customization?.h1Italic ||
      event.customization?.h2Italic ||
      event.customization?.h3Italic ||
      event.customization?.bodyItalic ||
      event.customization?.smallItalic ||
      event.customization?.buttonTextItalic
    );
    preloadLandingDisplayFont(design.fonts.pairingKey, { italic: needItalic });
    const roleKeys = Object.values(design.fonts.roleKeys);
    for (const key of roleKeys) {
      if (key && key !== design.fonts.pairingKey) {
        loadLandingFont(key, { italic: needItalic });
      }
    }
  }, [event]);

  useEffect(() => {
    if (!event || event.status !== 'published') return;
    ensureOrganizerCustomHead({
      organizationCustomHeadHtml: event.organizationCustomHeadHtml,
      eventCustomHeadHtml: event.eventCustomHeadHtml,
    });
  }, [event]);

  useEffect(() => {
    if (!event || accessRequired || event.status !== 'published' || viewContentTracked.current) return;
    viewContentTracked.current = true;
    trackOrganizerViewContent(
      {
        metaPixelId: event.metaPixelId,
        gaMeasurementId: event.gaMeasurementId,
        tiktokPixelId: event.tiktokPixelId,
        googleAdsId: event.googleAdsId,
        googleAdsConversionLabel: event.googleAdsConversionLabel,
      },
      {
        eventId: event.id,
        eventTitle: event.title,
        eventSlug: event.slug,
      }
    );
  }, [event, accessRequired]);

  const limitsSummary = useMemo(
    () => (event ? purchaseLimitsSummary(purchaseLimitsFromEvent(event)) : null),
    [event]
  );

  const ticketSalesOpen = eventTicketSalesOpen(event);
  const ticketSalesClosed = Boolean(event) && !ticketSalesOpen;

  const handleTicketChange = (ticketId: string, quantity: number) => {
    if (!eventTicketSalesOpen(event)) return;
    const ticket = tickets.find((t) => t.id === ticketId);
    const inventoryMax = ticket ? ticketRemaining(ticket) : 0;
    const limits = purchaseLimitsFromEvent(event);
    const orderCap =
      limits.maxTicketsPerOrder != null || limits.maxTicketsPerCustomer != null
        ? Math.min(
            limits.maxTicketsPerOrder ?? Number.POSITIVE_INFINITY,
            limits.maxTicketsPerCustomer ?? Number.POSITIVE_INFINITY
          )
        : null;

    setSelectedTickets((current) => {
      const prev = quantity > 0 ? clearConflictingTickets(current, ticketId, tickets) : current;
      const others = Object.entries(prev).reduce((sum, [id, qty]) => {
        if (id === ticketId) return sum;
        return sum + (typeof qty === 'number' ? qty : Number(qty) || 0);
      }, 0);
      let maxForThis = inventoryMax;
      if (orderCap != null && Number.isFinite(orderCap)) {
        maxForThis = Math.min(maxForThis, Math.max(0, orderCap - others));
      }
      return {
        ...prev,
        [ticketId]: Math.max(0, Math.min(quantity, maxForThis)),
      };
    });
  };

  const totalAmount = tickets.reduce(
    (sum, ticket) => sum + ticketLineTotal(ticket, selectedTickets[ticket.id] || 0),
    0
  );
  const payableTotal =
    Math.round(
      (totalAmount + computeEventExtraFeeLkr(totalAmount, eventExtraFeeFromEvent(event))) * 100
    ) / 100;

  useEffect(() => {
    if (!event || !checkoutOpen || orderItems.length < 1 || mobileCheckoutTracked.current) return;
    mobileCheckoutTracked.current = true;
    const numItems = orderItems.reduce((sum, item) => sum + (item.quantity || 0), 0);
    trackOrganizerInitiateCheckout(
      {
        metaPixelId: event.metaPixelId,
        gaMeasurementId: event.gaMeasurementId,
        tiktokPixelId: event.tiktokPixelId,
        googleAdsId: event.googleAdsId,
        googleAdsConversionLabel: event.googleAdsConversionLabel,
      },
      {
        eventId: event.id,
        eventTitle: event.title,
        eventSlug: event.slug,
        value: payableTotal,
        currency: 'LKR',
        numItems,
        contents: orderItems.map((item) => ({
          id: item.ticketId,
          quantity: item.quantity,
          item_price: item.price,
          name: item.name,
        })),
      }
    );
  }, [checkoutOpen, event, orderItems, payableTotal]);

  const needsApproval = tickets.some((t) => t.requiresApproval && (selectedTickets[t.id] || 0) > 0);
  const hasSelectedTickets = tickets.some((t) => (selectedTickets[t.id] || 0) > 0);

  const handlePurchase = () => {
    if (!event || !hasSelectedTickets || !eventTicketSalesOpen(event)) return;

    const isDesktop = window.matchMedia('(min-width: 768px)').matches;
    if (isDesktop) {
      saveCheckoutCart({
        eventId: event.id,
        selectedTickets,
        savedAt: Date.now(),
      });
      const brandedBase = location.pathname.replace(/\/$/, '') || '';
      const checkoutPath = eventId
        ? `/events/${eventId}/checkout`
        : customDomainRoot
          ? !brandedBase || brandedBase === '/'
            ? '/checkout'
            : `${brandedBase}/checkout`
          : `/e/${slug}/checkout`;
      navigate(checkoutPath, { state: { selectedTickets } });
      return;
    }

    setCheckoutOpen(true);
  };

  const themeVars = event
    ? landingCssVars(event.customization, event.templateId)
    : landingCssVars(undefined);

  if (loading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center"
        style={{ background: customDomainRoot ? '#000' : undefined }}
      >
        <div
          className="h-10 w-10 animate-spin rounded-full border-2 border-white/15 border-t-white/70"
          aria-label="Loading"
        />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4" style={{ ...themeVars, background: 'var(--landing-page-bg)' }}>
        <div
          className="w-full max-w-md rounded-3xl border p-8 text-center"
          style={{ borderColor: 'var(--landing-border)', background: 'var(--landing-surface)', color: 'var(--landing-text)' }}
        >
          <h2 className="text-2xl font-semibold tracking-tight">Event not found</h2>
          <p className="mt-2 text-sm" style={{ color: 'var(--landing-text-muted)' }}>
            This event may have been removed or the link is incorrect.
          </p>
          <Link
            to="/"
            className="turnout-btn-accent mt-6 inline-flex rounded-xl px-6 py-3 text-sm font-semibold"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-on)' }}
          >
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  if (accessRequired) {
    return (
      <EventAccessGate
        event={event}
        initialCode={codeFromUrl}
        onUnlocked={async (unlocked, token) => {
          setLoading(true);
          try {
            await applyUnlockedEvent(unlocked, token);
            if (codeFromUrl) {
              const next = new URLSearchParams(searchParams);
              next.delete('code');
              setSearchParams(next, { replace: true });
            }
          } finally {
            setLoading(false);
          }
        }}
      />
    );
  }

  const isLiterary = isLiteraryTemplate(event.templateId);

  if (event.status !== 'published') {
    if (isLiterary) {
      return (
        <LiteraryNotice
          title={event.title}
          message="This event is not published yet. Check back when passes go live."
        />
      );
    }
    return (
      <div className="flex min-h-screen items-center justify-center px-4" style={{ ...landingCssVars(event.customization, event.templateId), background: 'var(--landing-page-bg)' }}>
        <div
          className="w-full max-w-md rounded-3xl border p-8 text-center"
          style={{ borderColor: 'var(--landing-border)', background: 'var(--landing-surface)', color: 'var(--landing-text)' }}
        >
          <h2 className="text-2xl font-semibold tracking-tight">{event.title}</h2>
          <p className="mt-2 text-sm" style={{ color: 'var(--landing-text-muted)' }}>
            This event is not published yet. Check back when tickets go live.
          </p>
        </div>
      </div>
    );
  }

  const template = getLandingTemplateForEvent(event);

  return (
    <div style={landingCssVars(event.customization, event.templateId)} className="min-h-dvh transition-[background] duration-700">
      {ticketSalesClosed ? (
        <div
          className={`relative z-20 border-b px-4 py-2.5 text-center text-xs font-semibold sm:text-sm ${
            isLiterary ? 'literary-tokens' : ''
          }`}
          style={{
            borderColor: 'var(--landing-border)',
            background: isLiterary
              ? 'color-mix(in srgb, var(--primary) 10%, var(--landing-surface))'
              : 'color-mix(in srgb, #b45309 16%, var(--landing-surface))',
            color: 'var(--landing-text)',
          }}
        >
          {ticketWording(event.templateId, eventTicketSalesClosedMessage())}
        </div>
      ) : limitsSummary ? (
        <div
          className={`relative z-20 border-b px-4 py-2.5 text-center text-xs font-semibold sm:text-sm ${
            isLiterary ? 'literary-tokens' : ''
          }`}
          style={{
            borderColor: 'var(--landing-border)',
            background: 'color-mix(in srgb, var(--primary) 12%, var(--landing-surface))',
            color: 'var(--landing-text)',
          }}
        >
          {ticketWording(event.templateId, `Ticket limit · ${limitsSummary}`)}
        </div>
      ) : null}
      {template.render({
        event,
        tickets,
        selectedTickets: ticketSalesClosed ? {} : selectedTickets,
        onTicketChange: handleTicketChange,
        totalAmount: ticketSalesClosed ? 0 : payableTotal,
        onCheckout: handlePurchase,
        isPurchasing,
        ticketSalesClosed,
      })}

      {hasSelectedTickets && !checkoutOpen && !ticketSalesClosed && (
        <div
          className={`landing-glass fixed inset-x-0 bottom-0 z-[60] border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden ${
            isLiterary ? 'literary-tokens literary-paybar' : ''
          }`}
          style={{ borderColor: 'var(--landing-border)' }}
        >
          <button
            type="button"
            onClick={handlePurchase}
            disabled={isPurchasing}
            className="landing-btn-primary flex w-full items-center justify-center rounded-2xl py-3.5 text-base font-bold disabled:opacity-50"
          >
            {isPurchasing ? 'Processing…' : needsApproval ? 'Request approval' : payableTotal <= 0 ? 'Complete registration' : `Pay ${formatLKRWhole(payableTotal)}`}
          </button>
        </div>
      )}

      {checkoutOpen && !ticketSalesClosed && (
        <EventCheckoutForm
          key={`checkout-${event.id}-${orderItems.map((i) => `${i.ticketId}:${i.quantity}`).join('|')}`}
          event={event}
          tickets={tickets}
          orderItems={orderItems}
          totalAmount={totalAmount}
          layout="modal"
          onClose={() => setCheckoutOpen(false)}
          onPurchasingChange={setIsPurchasing}
        />
      )}

      {hasSelectedTickets && !checkoutOpen && !ticketSalesClosed ? (
        <div className="h-[calc(4.5rem+env(safe-area-inset-bottom))] md:hidden" aria-hidden />
      ) : null}
    </div>
  );
};
