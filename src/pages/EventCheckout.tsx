import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Event, OrderItem, Ticket } from '../types';
import { api } from '../api/client';
import { landingCssVars, resolveLandingDesign } from '../themes/eventThemes';
import { loadLandingFont } from '../themes/landingFonts';
import { EventCheckoutForm } from '../components/landing/EventCheckoutForm';
import { EventAccessGate } from '../components/landing/EventAccessGate';
import { useLandingDocumentHead } from '../components/landing/LandingShared';
import { loadCheckoutCart, clearCheckoutCart } from '../utils/checkoutCart';
import { ticketEffectivePrice, ticketLineTotal } from '../utils/ticketPricing';
import { computeEventExtraFeeLkr, eventExtraFeeFromEvent } from '../utils/eventExtraFee';
import {
  getEventAccessToken,
  setEventAccessToken,
  setPendingEventAccessContext,
} from '../lib/eventAccessToken';
import { trackOrganizerInitiateCheckout } from '../lib/organizerMarketingTags';
import { ensureOrganizerCustomHead } from '../lib/organizerCustomHead';
import { ticketWording } from '../utils/ticketWording';
import { isLiteraryTemplate, loadLiteraryFonts } from '../utils/literaryTheme';
import { LiteraryNotice } from '../components/landing/LiteraryCheckoutChrome';
import { eventTicketSalesClosedMessage, eventTicketSalesOpen } from '../utils/eventSales';

type LocationState = {
  selectedTickets?: Record<string, number>;
};

type EventFetchResult = {
  event: Event;
  accessRequired?: boolean;
  accessToken?: string | null;
};

type EventCheckoutProps = {
  /** Custom-domain checkout at `/checkout` — keep the bare domain URL. */
  forcedSlug?: string;
};

export const EventCheckout: React.FC<EventCheckoutProps> = ({ forcedSlug }) => {
  const { eventId, slug: paramSlug } = useParams<{ eventId?: string; slug?: string }>();
  const slug = forcedSlug || paramSlug;
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = (location.state as LocationState | null) ?? null;

  const [event, setEvent] = useState<Event | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selectedTickets, setSelectedTickets] = useState<Record<string, number> | null>(null);
  const [accessRequired, setAccessRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const checkoutTracked = useRef(false);

  const backHref = (() => {
    if (eventId) return `/events/${eventId}`;
    if (forcedSlug) {
      const parts = location.pathname.split('/').filter(Boolean);
      if (parts.length >= 1 && parts[parts.length - 1] === 'checkout') {
        const base = parts.slice(0, -1).join('/');
        return base ? `/${base}` : '/';
      }
      return '/';
    }
    if (!slug) return '/';
    return `/e/${slug}`;
  })();

  const finishLoad = async (nextEvent: Event) => {
    setPendingEventAccessContext(nextEvent.id);
    const ticketRes = await api.get<{ tickets: Ticket[] }>(`/api/events/${nextEvent.id}/tickets`);
    setEvent(nextEvent);
    setTickets((ticketRes.tickets || []).filter((ticket) => ticket.isActive !== false));
    setAccessRequired(false);

    const fromState = locationState?.selectedTickets;
    const fromCart = loadCheckoutCart(nextEvent.id)?.selectedTickets;
    const selected = fromState && Object.keys(fromState).length > 0 ? fromState : fromCart ?? null;

    if (!selected || !Object.values(selected).some((qty) => qty > 0)) {
      navigate(backHref, { replace: true });
      return;
    }

    const offered = new Set((ticketRes.tickets || []).map((ticket) => ticket.id));
    const kept = Object.fromEntries(
      Object.entries(selected).filter(([id, qty]) => offered.has(id) && Number(qty) > 0)
    );
    if (!Object.values(kept).some((qty) => Number(qty) > 0)) {
      navigate(backHref, { replace: true });
      return;
    }

    setSelectedTickets(kept);
  };

  useEffect(() => {
    const fetchEventData = async () => {
      if (!eventId && !slug) return;
      try {
        if (eventId && getEventAccessToken(eventId)) {
          setPendingEventAccessContext(eventId);
        }
        const eventRes = eventId
          ? await api.get<EventFetchResult>(`/api/events/${eventId}`)
          : await api.get<EventFetchResult>(`/api/events/slug/${slug}`);

        if (eventRes.accessToken) {
          setEventAccessToken(eventRes.event.id, eventRes.accessToken);
        }

        if (eventRes.accessRequired || eventRes.event.accessRequired) {
          setEvent(eventRes.event);
          setAccessRequired(true);
          return;
        }

        await finishLoad(eventRes.event);
      } catch (error) {
        console.error('Error fetching event for checkout:', error);
        setEvent(null);
      } finally {
        setLoading(false);
      }
    };

    void fetchEventData();
    // Intentionally run once per route params; location.state is read on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, slug]);

  useLandingDocumentHead(event);

  useEffect(() => {
    if (!event) return;
    document.title = `Checkout · ${event.title}`;
    if (isLiteraryTemplate(event.templateId)) {
      loadLiteraryFonts();
      return;
    }
    const design = resolveLandingDesign(event.customization, event.templateId);
    loadLandingFont(design.fonts.pairingKey);
    for (const key of Object.values(design.fonts.roleKeys)) {
      if (key && key !== design.fonts.pairingKey) loadLandingFont(key);
    }
  }, [event]);

  useEffect(() => {
    if (!event || event.status !== 'published') return;
    ensureOrganizerCustomHead({
      organizationCustomHeadHtml: event.organizationCustomHeadHtml,
      eventCustomHeadHtml: event.eventCustomHeadHtml,
    });
  }, [event]);

  const orderItems = useMemo<OrderItem[]>(() => {
    if (!selectedTickets) return [];
    return tickets
      .filter((t) => (selectedTickets[t.id] || 0) > 0)
      .map((t) => ({
        ticketId: t.id,
        name: t.name,
        quantity: selectedTickets[t.id],
        price: ticketEffectivePrice(t),
        lineTotal: ticketLineTotal(t, selectedTickets[t.id]),
      }));
  }, [selectedTickets, tickets]);

  const totalAmount = useMemo(
    () =>
      tickets.reduce(
        (sum, ticket) => sum + ticketLineTotal(ticket, selectedTickets?.[ticket.id] || 0),
        0
      ),
    [selectedTickets, tickets]
  );
  const payableTotal = useMemo(
    () =>
      Math.round(
        (totalAmount + computeEventExtraFeeLkr(totalAmount, eventExtraFeeFromEvent(event))) * 100
      ) / 100,
    [totalAmount, event]
  );

  useEffect(() => {
    if (!event || accessRequired || event.status !== 'published' || orderItems.length < 1 || checkoutTracked.current) {
      return;
    }
    checkoutTracked.current = true;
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
  }, [event, accessRequired, orderItems, payableTotal]);

  const themeVars = event
    ? landingCssVars(event.customization, event.templateId)
    : landingCssVars(undefined);

  const isPulse =
    event?.templateId === 'template-11' ||
    event?.templateId === 'template-12' ||
    event?.templateId === 'template-13';

  if (loading || (event && !accessRequired && selectedTickets === null)) {
    return (
      <div
        className={`flex min-h-screen items-center justify-center ${isPulse || forcedSlug ? 'landing-pulse-checkout' : 'bg-white'}`}
        style={{
          ...themeVars,
          ...(forcedSlug && !event ? { background: '#000' } : null),
        }}
      >
        <div
          className="h-10 w-10 animate-spin rounded-full border-2 border-white/15 border-t-white/70"
          aria-label="Loading"
          style={
            !forcedSlug && !isPulse
              ? { borderColor: '#e4e4e7', borderTopColor: 'var(--primary)' }
              : undefined
          }
        />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-4">
        <div className="w-full max-w-md rounded-3xl border border-zinc-200 bg-white p-8 text-center text-zinc-900">
          <h2 className="text-2xl font-semibold tracking-tight">Event not found</h2>
          <p className="mt-2 text-sm text-zinc-500">This event may have been removed or the link is incorrect.</p>
          <Link to="/" className="mt-6 inline-flex text-sm font-semibold text-zinc-900 underline-offset-2 hover:underline">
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
        onUnlocked={async (unlocked, token) => {
          setLoading(true);
          try {
            if (token) setEventAccessToken(unlocked.id, token);
            await finishLoad(unlocked);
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
          backHref={backHref}
        />
      );
    }
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-4">
        <div className="w-full max-w-md rounded-3xl border border-zinc-200 bg-white p-8 text-center text-zinc-900">
          <h2 className="text-2xl font-semibold tracking-tight">{event.title}</h2>
          <p className="mt-2 text-sm text-zinc-500">This event is not published yet. Check back when {ticketWording(event.templateId, 'tickets')} go live.</p>
          <Link to={backHref} className="mt-6 inline-flex text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--primary)', ...landingCssVars(event.customization, event.templateId) }}>
            Back to event
          </Link>
        </div>
      </div>
    );
  }

  if (!eventTicketSalesOpen(event)) {
    if (isLiterary) {
      return (
        <LiteraryNotice
          title={event.title}
          message={ticketWording(event.templateId, eventTicketSalesClosedMessage())}
          backHref={backHref}
        />
      );
    }
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-4">
        <div className="w-full max-w-md rounded-3xl border border-zinc-200 bg-white p-8 text-center text-zinc-900">
          <h2 className="text-2xl font-semibold tracking-tight">{event.title}</h2>
          <p className="mt-2 text-sm text-zinc-500">{ticketWording(event.templateId, eventTicketSalesClosedMessage())}</p>
          <Link
            to={backHref}
            className="mt-6 inline-flex text-sm font-semibold underline-offset-2 hover:underline"
            style={{ color: 'var(--primary)', ...landingCssVars(event.customization, event.templateId) }}
          >
            Back to event
          </Link>
        </div>
      </div>
    );
  }

  if (orderItems.length < 1) {
    return null;
  }

  return (
    <div
      className={`min-h-dvh ${isPulse ? 'bg-black' : 'bg-white'}`}
      style={landingCssVars(event.customization, event.templateId)}
    >
      <EventCheckoutForm
        event={event}
        tickets={tickets}
        orderItems={orderItems}
        totalAmount={totalAmount}
        layout="page"
        backHref={backHref}
        onClose={() => {
          clearCheckoutCart(event.id);
          navigate(backHref);
        }}
      />
    </div>
  );
};
