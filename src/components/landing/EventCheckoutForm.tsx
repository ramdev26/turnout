import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Clock, Users } from 'lucide-react';
import { Event, OrderItem, AttendeeProfile, Ticket } from '../../types';
import { api } from '../../api/client';
import { useAuthStore } from '../../store/useAuthStore';
import { formatLKRWhole } from '../../utils/money';
import { CheckoutCustomFields } from './CheckoutCustomFields';
import { normalizeCheckoutFields, validateCustomFieldValues } from '../../utils/checkoutFields';
import { normalizeTicketQuestions } from '../../utils/ticketRegistration';
import {
  preloadPayHereScript,
  startPayHereCheckout,
  type PayHereInitiateResponse,
} from '../../lib/payhereCheckout';
import { formatApiError } from '../../utils/apiError';
import { resolveEventPolicyHtml } from '../../utils/eventPolicy';
import { currentEventPageUrl, personalizeLegalHtml } from '../../utils/legalHtml';
import { resolveOrganizerTermsHtml } from '../../utils/organizerTerms';
import { purchaseLimitsFromEvent, purchaseLimitsSummary } from '../../utils/purchaseLimits';
import { computeEventExtraFeeLkr, eventExtraFeeFromEvent } from '../../utils/eventExtraFee';
import { eventTicketSalesClosedMessage, eventTicketSalesOpen } from '../../utils/eventSales';
import { ticketWording } from '../../utils/ticketWording';
import { getTrackedLinkCode } from '../../lib/trackedLinkStorage';
import { EventPolicyViewerModal } from './EventPolicyViewer';
import { LiteraryCheckoutHeader } from './LiteraryCheckoutChrome';
import { SoldOutBadge } from './SoldOutBadge';
import { isTicketSoldOut } from './LandingShared';
import { LiteraryFooter, LiteraryTitle } from './LiteraryShared';
import { isLiteraryTemplate, rememberLiteraryOrder } from '../../utils/literaryTheme';
import { useEmailDeliverability } from '../../hooks/useEmailDeliverability';
import { checkEmailDeliverability } from '../../lib/plunkEmailVerify';

type TicketHolderInput = {
  key: string;
  ticketId: string;
  ticketName: string;
  label: string;
  fullName: string;
  email: string;
  phone: string;
  customFields: Record<string, string>;
};

function buildTicketHolders(items: OrderItem[], unitLabel: string): TicketHolderInput[] {
  return items.flatMap((it) =>
    Array.from({ length: it.quantity }, (_, i) => ({
      key: `${it.ticketId}-${i}`,
      ticketId: it.ticketId,
      ticketName: it.name,
      label:
        it.quantity > 1
          ? `${it.name} · ${unitLabel} ${i + 1} of ${it.quantity}`
          : it.name,
      fullName: '',
      email: '',
      phone: '',
      customFields: {},
    }))
  );
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

type Props = {
  event: Event;
  tickets: Ticket[];
  orderItems: OrderItem[];
  totalAmount: number;
  layout: 'modal' | 'page';
  onClose: () => void;
  onPurchasingChange?: (purchasing: boolean) => void;
  /** Optional back path for page layout (e.g. /e/slug or /events/id) */
  backHref?: string;
};

export const EventCheckoutForm: React.FC<Props> = ({
  event,
  tickets,
  orderItems,
  totalAmount,
  layout,
  onClose,
  onPurchasingChange,
  backHref,
}) => {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const say = (copy: string) => ticketWording(event.templateId, copy);
  const unitLabel = say('Ticket');
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [prefillReady, setPrefillReady] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payherePopupOpen, setPayherePopupOpen] = useState(false);
  const [buyingForSomeoneElse, setBuyingForSomeoneElse] = useState(false);
  const [assignEachTicket, setAssignEachTicket] = useState(false);
  const [ticketHolders, setTicketHolders] = useState<TicketHolderInput[]>([]);
  const [perAttendeeCustomFields, setPerAttendeeCustomFields] = useState<Record<string, string>[]>([]);
  const [acceptedOrganizerTerms, setAcceptedOrganizerTerms] = useState(false);
  const [acceptedEventPolicy, setAcceptedEventPolicy] = useState(false);
  const [policyViewer, setPolicyViewer] = useState<{ title: string; html: string } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'payhere' | 'bank_transfer'>('payhere');
  const [couponInput, setCouponInput] = useState('');
  const [couponApplying, setCouponApplying] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountAmount: number;
    subtotal: number;
    total: number;
    extraFeeAmount?: number;
    extraFeeLabel?: string;
  } | null>(null);

  const extraFeeConfig = useMemo(() => eventExtraFeeFromEvent(event), [event]);
  const ticketSubtotal = appliedCoupon ? appliedCoupon.subtotal : totalAmount;
  const discountAmount = appliedCoupon ? appliedCoupon.discountAmount : 0;
  const afterDiscount = Math.max(0, ticketSubtotal - discountAmount);
  const extraFeeAmount = appliedCoupon
    ? Number(appliedCoupon.extraFeeAmount ?? 0)
    : computeEventExtraFeeLkr(afterDiscount, extraFeeConfig);
  const extraFeeLabel = appliedCoupon?.extraFeeLabel || extraFeeConfig.label || 'Fee';
  const payableTotal = appliedCoupon
    ? appliedCoupon.total
    : Math.round((afterDiscount + extraFeeAmount) * 100) / 100;

  const { register, handleSubmit, reset, watch, setValue } = useForm<{
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string;
    attendeeName: string;
    attendeeEmail: string;
    attendeePhone: string;
  }>({
    defaultValues: {
      buyerName: '',
      buyerEmail: '',
      buyerPhone: '',
      attendeeName: '',
      attendeeEmail: '',
      attendeePhone: '',
    },
  });
  const buyerName = watch('buyerName');
  const buyerEmail = watch('buyerEmail');
  const buyerPhone = watch('buyerPhone');
  const buyerEmailCheck = useEmailDeliverability(buyerEmail);

  const hasSelectedTickets = orderItems.length > 0;

  useEffect(() => {
    setAppliedCoupon(null);
    setCouponError(null);
    setCouponInput('');
  }, [totalAmount, orderItems]);

  const applyCoupon = async () => {
    const code = couponInput.trim();
    if (!code) {
      setCouponError('Enter a coupon code.');
      return;
    }
    if (!hasSelectedTickets) {
      setCouponError(say('Select tickets before applying a coupon.'));
      return;
    }
    setCouponApplying(true);
    setCouponError(null);
    try {
      const res = await api.post<{
        code: string;
        discountAmount: number;
        subtotal: number;
        total: number;
        extraFeeAmount?: number;
        extraFeeLabel?: string;
      }>(`/api/events/${event.id}/coupons/apply`, {
        code,
        tickets: orderItems.map((it) => ({ ticketId: it.ticketId, quantity: it.quantity })),
      });
      setAppliedCoupon({
        code: res.code,
        discountAmount: res.discountAmount,
        subtotal: res.subtotal,
        total: res.total,
        extraFeeAmount: res.extraFeeAmount ?? 0,
        extraFeeLabel: res.extraFeeLabel,
      });
      setCouponInput(res.code);
    } catch (e) {
      setAppliedCoupon(null);
      setCouponError(formatApiError(e, 'Could not apply coupon'));
    } finally {
      setCouponApplying(false);
    }
  };

  const clearCoupon = () => {
    setAppliedCoupon(null);
    setCouponError(null);
    setCouponInput('');
  };

  const orderLines = useMemo(
    () =>
      orderItems.map((it) => ({
        ticketId: it.ticketId,
        name: it.name,
        qty: it.quantity,
        total: it.lineTotal ?? it.price * it.quantity,
      })),
    [orderItems]
  );

  const totalTicketQuantity = useMemo(
    () => orderItems.reduce((sum, it) => sum + it.quantity, 0),
    [orderItems]
  );

  const canAssignEachTicket = totalTicketQuantity > 1;

  const checkoutFields = useMemo(
    () => normalizeCheckoutFields(event.customization?.checkoutFields),
    [event.customization?.checkoutFields]
  );

  /** Event-level fields plus the ticket's own questions, for each ticket in this order. */
  const fieldsByTicket = useMemo(
    () =>
      new Map(
        orderItems.map((item) => {
          const ticket = tickets.find((t) => t.id === item.ticketId);
          return [item.ticketId, [...checkoutFields, ...normalizeTicketQuestions(ticket?.checkoutQuestions)]];
        })
      ),
    [checkoutFields, orderItems, tickets]
  );
  const fieldsFor = (ticketId: string) => fieldsByTicket.get(ticketId) ?? checkoutFields;
  const hasQuestions = [...fieldsByTicket.values()].some((fields) => fields.length > 0);
  const needsApproval = orderItems.some((item) => tickets.find((t) => t.id === item.ticketId)?.requiresApproval);

  const officialPageUrl = useMemo(() => {
    const fallback = event.slug
      ? `/e/${event.slug}`
      : event.id
        ? `/events/${event.id}`
        : '';
    return currentEventPageUrl(fallback);
  }, [event.id, event.slug]);

  const organizerTermsHtml = useMemo(
    () =>
      personalizeLegalHtml(
        resolveOrganizerTermsHtml(event.organizerTermsHtml),
        officialPageUrl
      ),
    [event.organizerTermsHtml, officialPageUrl]
  );
  const eventPolicyHtml = useMemo(
    () =>
      personalizeLegalHtml(
        resolveEventPolicyHtml(event.customization?.eventPolicyHtml),
        officialPageUrl
      ),
    [event.customization?.eventPolicyHtml, officialPageUrl]
  );

  // Reset policies / payment defaults when the form mounts (parent remounts modal via key).
  useEffect(() => {
    setAcceptedOrganizerTerms(false);
    setAcceptedEventPolicy(false);
    setBuyingForSomeoneElse(false);
    setAssignEachTicket(false);
    setPayError(null);
    const payhereOn = event.allowPayhere !== false;
    const bankOn = !!event.allowBankTransfer;
    if (bankOn && !payhereOn) setPaymentMethod('bank_transfer');
    else setPaymentMethod('payhere');
    if (totalAmount > 0 && payhereOn) {
      void preloadPayHereScript(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only reset
  }, []);

  useEffect(() => {
    onPurchasingChange?.(isPurchasing);
  }, [isPurchasing, onPurchasingChange]);

  useEffect(() => {
    if (!canAssignEachTicket) setAssignEachTicket(false);
  }, [canAssignEachTicket]);

  useEffect(() => {
    if (layout !== 'modal') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [layout]);

  useEffect(() => {
    if (!assignEachTicket) return;
    setTicketHolders((prev) => {
      const next = buildTicketHolders(orderItems, unitLabel);
      const prevByKey = Object.fromEntries(prev.map((row) => [row.key, row]));
      return next.map((row) => ({
        ...row,
        fullName: prevByKey[row.key]?.fullName ?? row.fullName,
        email: prevByKey[row.key]?.email ?? row.email,
        phone: prevByKey[row.key]?.phone ?? row.phone,
        customFields: prevByKey[row.key]?.customFields ?? row.customFields,
      }));
    });
  }, [orderItems, assignEachTicket, unitLabel]);

  useEffect(() => {
    if (!hasQuestions) return;
    const count = buildTicketHolders(orderItems, unitLabel).length;
    setPerAttendeeCustomFields((prev) =>
      Array.from({ length: count }, (_, index) => prev[index] ?? {})
    );
  }, [orderItems, hasQuestions, unitLabel]);

  useEffect(() => {
    const prefillCheckout = async () => {
      if (!user || user.role !== 'attendee') {
        setPrefillReady(true);
        return;
      }
      try {
        const res = await api.get<{ profile: AttendeeProfile }>('/api/me/profile');
        reset({
          buyerName: res.profile.displayName || user.displayName,
          buyerEmail: res.profile.email || user.email,
          buyerPhone: res.profile.phone || '',
        });
      } catch {
        reset({
          buyerName: user.displayName || '',
          buyerEmail: user.email || '',
          buyerPhone: '',
        });
      } finally {
        setPrefillReady(true);
      }
    };
    void prefillCheckout();
  }, [reset, user]);

  const waitForPaidOrder = async (orderId: string, accessToken?: string) => {
    if (!accessToken) {
      throw new Error('Checkout session expired. Close this window and try checkout again.');
    }
    const tokenQs = `?token=${encodeURIComponent(accessToken)}`;
    let lastHint: string | null = null;

    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        const res = await api.get<{ order: { status: string } }>(`/api/payhere/status/${orderId}${tokenQs}`);
        if (res.order.status === 'paid') return;
        if (res.order.status === 'failed') {
          throw new Error('Payment failed. Please try again.');
        }
        lastHint = say('Payment received — confirming your tickets…');
      } catch (e: unknown) {
        const err = e as { error?: string; message?: string };
        if (err?.error === 'forbidden' || err?.error === 'missing_token') {
          throw new Error(formatApiError(e, 'Could not verify this order. Close checkout and try again.'));
        }
        lastHint = formatApiError(e, 'Waiting for payment confirmation…');
      }
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
    }
    throw new Error(
      lastHint ||
        'Payment is still confirming. Check your email shortly, or open the confirmation link from PayHere.'
    );
  };

  const submitCheckout = async (values: {
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string;
    attendeeName: string;
    attendeeEmail: string;
    attendeePhone: string;
  }) => {
    if (!hasSelectedTickets) return;
    if (!eventTicketSalesOpen(event)) {
      setPayError(say(eventTicketSalesClosedMessage()));
      return;
    }
    const limits = purchaseLimitsFromEvent(event);
    if (limits.maxTicketsPerOrder != null && totalTicketQuantity > limits.maxTicketsPerOrder) {
      setPayError(
        say(
          limits.maxTicketsPerOrder === 1
            ? 'This event allows only 1 ticket per order.'
            : `This event allows at most ${limits.maxTicketsPerOrder} tickets per order.`
        )
      );
      return;
    }
    setIsPurchasing(true);
    setPayError(null);
    try {
      if (!acceptedOrganizerTerms || !acceptedEventPolicy) {
        setPayError('Please accept the organizer Terms & Conditions and the Event policy to continue.');
        setIsPurchasing(false);
        return;
      }
      if (!values.buyerPhone.trim()) {
        setPayError(
          needsApproval ? say('Enter your mobile number so we can text you your ticket.') : 'Enter your mobile number for SMS order confirmation.'
        );
        setIsPurchasing(false);
        return;
      }
      let attendees: {
        ticketId: string;
        fullName: string;
        email: string;
        phone: string;
        customFields?: Record<string, string>;
      }[];

      const buyerCheck = await checkEmailDeliverability(values.buyerEmail);
      if (!buyerCheck.deliverable) {
        setPayError(buyerCheck.message || 'Enter a deliverable buyer email.');
        setIsPurchasing(false);
        return;
      }

      if (assignEachTicket && canAssignEachTicket) {
        for (const row of ticketHolders) {
          if (!row.fullName.trim()) {
            setPayError(`Enter a full name for ${row.label}.`);
            setIsPurchasing(false);
            return;
          }
          if (!isValidEmail(row.email)) {
            setPayError(`Enter a valid email for ${row.label}.`);
            setIsPurchasing(false);
            return;
          }
          const holderCheck = await checkEmailDeliverability(row.email);
          if (!holderCheck.deliverable) {
            setPayError(
              holderCheck.suggestedEmail
                ? `${row.label}: ${holderCheck.message || 'Email looks incorrect.'}`
                : `Enter a deliverable email for ${row.label}.`
            );
            setIsPurchasing(false);
            return;
          }
        }
        attendees = ticketHolders.map((row) => ({
          ticketId: row.ticketId,
          fullName: row.fullName.trim(),
          email: row.email.trim().toLowerCase(),
          phone: row.phone.trim(),
          customFields: row.customFields,
        }));
      } else if (buyingForSomeoneElse) {
        if (!values.attendeeName.trim() || !isValidEmail(values.attendeeEmail)) {
          setPayError('Enter the attendee name and a valid email.');
          setIsPurchasing(false);
          return;
        }
        const attendeeCheck = await checkEmailDeliverability(values.attendeeEmail);
        if (!attendeeCheck.deliverable) {
          setPayError(attendeeCheck.message || 'Enter a deliverable attendee email.');
          setIsPurchasing(false);
          return;
        }
        attendees = orderItems.flatMap((it) =>
          Array.from({ length: it.quantity }).map(() => ({
            ticketId: it.ticketId,
            fullName: values.attendeeName.trim(),
            email: values.attendeeEmail.trim().toLowerCase(),
            phone: values.attendeePhone.trim(),
          }))
        );
      } else {
        attendees = orderItems.flatMap((it) =>
          Array.from({ length: it.quantity }).map(() => ({
            ticketId: it.ticketId,
            fullName: values.buyerName.trim() || 'Attendee',
            email: values.buyerEmail.trim().toLowerCase(),
            phone: values.buyerPhone.trim(),
          }))
        );
      }

      if (hasQuestions) {
        const fieldSources =
          assignEachTicket && canAssignEachTicket
            ? ticketHolders.map((row) => row.customFields)
            : perAttendeeCustomFields;
        for (let i = 0; i < attendees.length; i += 1) {
          const label =
            assignEachTicket && canAssignEachTicket
              ? ticketHolders[i]?.label
              : buildTicketHolders(orderItems, unitLabel)[i]?.label ?? `${unitLabel} ${i + 1}`;
          const fieldErr = validateCustomFieldValues(fieldsFor(attendees[i].ticketId), fieldSources[i] ?? {}, label);
          if (fieldErr) {
            setPayError(fieldErr);
            setIsPurchasing(false);
            return;
          }
          attendees[i] = { ...attendees[i], customFields: fieldSources[i] ?? {} };
        }
      }

      if (payableTotal <= 0) {
        const res = await api.post<{ orderId: string; accessToken?: string }>('/api/orders', {
          eventId: event.id,
          buyerName: values.buyerName,
          buyerEmail: values.buyerEmail,
          buyerPhone: values.buyerPhone,
          tickets: orderItems,
          attendees,
          couponCode: appliedCoupon?.code || undefined,
          trackedLinkCode: getTrackedLinkCode(event.id) || undefined,
          acceptedOrganizerTerms: true,
          acceptedEventPolicy: true,
        });
        rememberLiteraryOrder(res.orderId, event.templateId);
        const tokenQs = res.accessToken ? `?token=${encodeURIComponent(res.accessToken)}` : '';
        navigate(`/orders/${res.orderId}/success${tokenQs}`);
      } else if (paymentMethod === 'bank_transfer' && event.allowBankTransfer) {
        const res = await api.post<{
          orderId: string;
          accessToken?: string;
        }>('/api/orders/bank-transfer', {
          eventId: event.id,
          buyerName: values.buyerName,
          buyerEmail: values.buyerEmail,
          buyerPhone: values.buyerPhone,
          tickets: orderItems,
          attendees,
          couponCode: appliedCoupon?.code || undefined,
          trackedLinkCode: getTrackedLinkCode(event.id) || undefined,
          acceptedOrganizerTerms: true,
          acceptedEventPolicy: true,
        });
        rememberLiteraryOrder(res.orderId, event.templateId);
        const tokenQs = res.accessToken ? `?token=${encodeURIComponent(res.accessToken)}` : '';
        navigate(`/orders/${res.orderId}/success${tokenQs}`);
      } else if (event.allowPayhere === false) {
        setPayError('Online payment is not enabled for this event. Choose bank transfer or contact the organizer.');
        setIsPurchasing(false);
        return;
      } else {
        const res = await api.post<PayHereInitiateResponse>('/api/payhere/initiate', {
          eventId: event.id,
          buyerName: values.buyerName,
          buyerEmail: values.buyerEmail,
          buyerPhone: values.buyerPhone,
          tickets: orderItems,
          attendees,
          couponCode: appliedCoupon?.code || undefined,
          trackedLinkCode: getTrackedLinkCode(event.id) || undefined,
          acceptedOrganizerTerms: true,
          acceptedEventPolicy: true,
        });
        rememberLiteraryOrder(res.orderId, event.templateId);

        // PayHere merchant secrets are domain-bound. Custom event domains must hop to the
        // approved SPA origin (app.bigturnout.co) or PayHere returns PH-0013 Unauthorized.
        // Never launch on apex bigturnout.co — that host is the marketing Apache site.
        if (res.requiresDomainHop && res.launchUrl) {
          let launchUrl = res.launchUrl;
          try {
            const launch = new URL(launchUrl);
            if (
              launch.hostname === 'bigturnout.co' ||
              launch.hostname === 'www.bigturnout.co'
            ) {
              launch.protocol = 'https:';
              launch.hostname = 'app.bigturnout.co';
              launchUrl = launch.toString();
            }
          } catch {
            // keep server URL
          }
          window.location.assign(launchUrl);
          return;
        }

        await preloadPayHereScript(res.sandbox !== false);
        setPayError(null);
        setPayherePopupOpen(true);

        await startPayHereCheckout(res, {
          allowSameTabFallback: true,
          onCompleted: async (orderId) => {
            setPayherePopupOpen(false);
            const resolvedId = orderId || res.orderId;
            try {
              await waitForPaidOrder(resolvedId, res.accessToken);
              const tokenQs = res.accessToken ? `?token=${encodeURIComponent(res.accessToken)}` : '';
              navigate(`/orders/${res.orderId}/success${tokenQs}`);
            } catch (confirmErr: unknown) {
              const returnUrl =
                typeof res.fields?.return_url === 'string'
                  ? res.fields.return_url
                  : typeof res.sdkPayment?.return_url === 'string'
                    ? (res.sdkPayment.return_url as string)
                    : '';
              if (returnUrl && res.accessToken) {
                window.location.assign(returnUrl);
                return;
              }
              throw confirmErr;
            }
          },
          onDismissed: () => {
            setPayherePopupOpen(false);
            setPayError('Payment cancelled. You can try again when ready.');
          },
          onError: (message) => {
            setPayherePopupOpen(false);
            setPayError(message);
          },
        });
      }
    } catch (error: unknown) {
      setPayError(formatApiError(error, 'Could not complete checkout. Please try again.'));
      setPayherePopupOpen(false);
    } finally {
      setIsPurchasing(false);
    }
  };

  const isPulse =
    event.templateId === 'template-11' ||
    event.templateId === 'template-12' ||
    event.templateId === 'template-13';
  const isLiterary = isLiteraryTemplate(event.templateId);
  const customFieldSelectTone = isLiterary ? 'literary' : 'light';

  const inputStyle: React.CSSProperties = {
    borderColor: 'var(--landing-border)',
    background: 'var(--landing-surface-muted)',
    color: 'var(--landing-text)',
  };

  const limitsNote = purchaseLimitsSummary(purchaseLimitsFromEvent(event));

  const orderSummaryCard = (
    <div className="landing-card-premium rounded-2xl p-4 sm:p-5">
      {limitsNote ? (
        <p
          className="mb-3 rounded-xl px-3 py-2 text-xs font-semibold sm:text-sm"
          style={{
            background: 'color-mix(in srgb, var(--primary) 12%, transparent)',
            color: 'var(--landing-text)',
          }}
        >
          {say(`Ticket limit · ${limitsNote}`)}
        </p>
      ) : null}
      {orderLines.map((line) => {
        const listedTicket = tickets.find((ticket) => ticket.id === line.ticketId);
        const soldOut = listedTicket ? isTicketSoldOut(listedTicket) : false;
        return (
        <div key={`${line.ticketId}-${line.qty}`} className="checkout-order-line flex justify-between py-1 text-sm" style={{ color: 'var(--landing-text-muted)' }}>
          <span className="checkout-order-line__name">
            {line.name} × {line.qty}
            <SoldOutBadge soldOut={soldOut} />
          </span>
          <span className="font-semibold" style={{ color: 'var(--landing-text)' }}>
            {line.total <= 0 ? 'Free' : formatLKRWhole(line.total)}
          </span>
        </div>
        );
      })}

      {totalAmount > 0 ? (
        <div className="mt-3 space-y-2 border-t pt-3" style={{ borderColor: 'var(--landing-border)' }}>
          <label className="block text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
            Coupon code
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
              placeholder="Enter code"
              disabled={!!appliedCoupon || couponApplying}
              className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm font-mono uppercase tracking-wide outline-none"
              style={inputStyle}
            />
            {appliedCoupon ? (
              <button
                type="button"
                onClick={clearCoupon}
                className="shrink-0 rounded-xl border px-3 py-2 text-xs font-bold"
                style={{ borderColor: 'var(--landing-border)', color: 'var(--landing-text)' }}
              >
                Remove
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void applyCoupon()}
                disabled={couponApplying || !couponInput.trim()}
                className="shrink-0 rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-50"
                style={{
                  background: 'var(--landing-accent-readable, var(--primary))',
                  color: 'var(--landing-accent-ink, #0a2426)',
                }}
              >
                {couponApplying ? '…' : 'Apply'}
              </button>
            )}
          </div>
          {couponError ? (
            <p className="text-xs font-medium" style={{ color: 'var(--landing-danger, #dc2626)' }}>
              {couponError}
            </p>
          ) : null}
          {appliedCoupon ? (
            <p className="text-xs font-medium" style={{ color: 'var(--landing-accent-text, var(--primary))' }}>
              {appliedCoupon.code} applied · −{formatLKRWhole(appliedCoupon.discountAmount)}
            </p>
          ) : null}
        </div>
      ) : null}

      {appliedCoupon || extraFeeAmount > 0 ? (
        <div className="mt-2 flex justify-between text-sm" style={{ color: 'var(--landing-text-muted)' }}>
          <span>Subtotal</span>
          <span>{formatLKRWhole(ticketSubtotal)}</span>
        </div>
      ) : null}
      {discountAmount > 0 ? (
        <div className="flex justify-between text-sm" style={{ color: 'var(--landing-text-muted)' }}>
          <span>Discount{appliedCoupon?.code ? ` (${appliedCoupon.code})` : ''}</span>
          <span>−{formatLKRWhole(discountAmount)}</span>
        </div>
      ) : null}
      {extraFeeAmount > 0 ? (
        <div className="flex justify-between text-sm" style={{ color: 'var(--landing-text-muted)' }}>
          <span>
            {extraFeeLabel}
            {extraFeeConfig.enabled && extraFeeConfig.type === 'percent' && !appliedCoupon
              ? ` (${extraFeeConfig.value}%)`
              : ''}
          </span>
          <span>{formatLKRWhole(extraFeeAmount)}</span>
        </div>
      ) : null}

      <div className="mt-2 flex justify-between border-t pt-2 font-semibold" style={{ borderColor: 'var(--landing-border)' }}>
        <span>Total</span>
        <span style={{ color: 'var(--landing-accent-text, var(--primary))' }}>
          {payableTotal <= 0 ? 'Free' : formatLKRWhole(payableTotal)}
        </span>
      </div>
    </div>
  );

  const termsBlock = (
    <div className="space-y-1.5">
      <label className="flex items-start gap-2 text-xs leading-snug sm:text-sm" style={{ color: 'var(--landing-text)' }}>
        <input
          type="checkbox"
          checked={acceptedOrganizerTerms}
          onChange={(e) => setAcceptedOrganizerTerms(e.target.checked)}
          className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border sm:h-4 sm:w-4"
          style={{ accentColor: 'var(--landing-accent-readable, var(--primary))' }}
        />
        <span>
          I agree to the organizer{' '}
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            style={{ color: 'var(--landing-accent-text, var(--primary))' }}
            onClick={() =>
              setPolicyViewer({
                title: 'Terms & Conditions',
                html: organizerTermsHtml,
              })
            }
          >
            Terms &amp; Conditions
          </button>
        </span>
      </label>
      <label className="flex items-start gap-2 text-xs leading-snug sm:text-sm" style={{ color: 'var(--landing-text)' }}>
        <input
          type="checkbox"
          checked={acceptedEventPolicy}
          onChange={(e) => setAcceptedEventPolicy(e.target.checked)}
          className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border sm:h-4 sm:w-4"
          style={{ accentColor: 'var(--landing-accent-readable, var(--primary))' }}
        />
        <span>
          I agree to this event&apos;s{' '}
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            style={{ color: 'var(--landing-accent-text, var(--primary))' }}
            onClick={() =>
              setPolicyViewer({
                title: 'Event policy',
                html: eventPolicyHtml,
              })
            }
          >
            Event policy
          </button>
        </span>
      </label>
    </div>
  );

  const submitLabel = isPurchasing
    ? 'Processing…'
    : !prefillReady
      ? 'Preparing…'
      : needsApproval
        ? 'Send request'
        : payableTotal <= 0
          ? 'Confirm registration'
          : paymentMethod === 'bank_transfer' && event.allowBankTransfer
            ? 'Continue · bank transfer'
            : `Pay ${formatLKRWhole(payableTotal)}`;

  const submitButton = (
    <button
      type="submit"
      disabled={isPurchasing || !prefillReady || !acceptedOrganizerTerms || !acceptedEventPolicy}
      className="landing-btn-primary landing-checkout-confirm h-12 w-full rounded-2xl text-base font-bold disabled:opacity-50"
    >
      {submitLabel}
    </button>
  );

  const paymentMethodBlock =
    payableTotal > 0 && (event.allowPayhere !== false || event.allowBankTransfer) ? (
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-accent-text, var(--primary))' }}>
          How will you pay?
        </p>
        {event.allowPayhere !== false && event.allowBankTransfer ? (
          <div
            className="grid grid-cols-2 gap-1 rounded-xl border p-1"
            style={{ borderColor: 'var(--landing-border)', background: 'var(--landing-surface-muted)' }}
            role="radiogroup"
            aria-label="Payment method"
          >
            <button
              type="button"
              role="radio"
              aria-checked={paymentMethod === 'payhere'}
              onClick={() => setPaymentMethod('payhere')}
              className="rounded-lg px-3 py-2.5 text-center text-sm font-semibold transition"
              style={
                paymentMethod === 'payhere'
                  ? {
                      background: 'var(--landing-surface)',
                      color: 'var(--landing-text)',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.12)',
                    }
                  : { color: 'var(--landing-text-muted)' }
              }
            >
              Card / online
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={paymentMethod === 'bank_transfer'}
              onClick={() => setPaymentMethod('bank_transfer')}
              className="rounded-lg px-3 py-2.5 text-center text-sm font-semibold transition"
              style={
                paymentMethod === 'bank_transfer'
                  ? {
                      background: 'var(--landing-surface)',
                      color: 'var(--landing-text)',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.12)',
                    }
                  : { color: 'var(--landing-text-muted)' }
              }
            >
              Bank transfer
            </button>
          </div>
        ) : (
          <p className="text-sm" style={{ color: 'var(--landing-text-muted)' }}>
            {event.allowBankTransfer && event.allowPayhere === false
              ? 'Paying by bank transfer'
              : 'Paying by card / online'}
          </p>
        )}
        {paymentMethod === 'bank_transfer' && event.allowBankTransfer ? (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--landing-text-muted)' }}>
            Next step: you&apos;ll see the account details and upload your transfer slip. {say('Tickets')} unlock after
            the organizer confirms.
          </p>
        ) : null}
      </div>
    ) : null;

  const formFields = (
    <div className="flex flex-col gap-3.5 sm:gap-4">
      {needsApproval ? (
        <div
          className="flex items-start gap-3 rounded-xl border p-3.5"
          style={{ borderColor: 'var(--landing-border)', background: 'var(--landing-surface-muted)' }}
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--landing-accent-text, var(--primary))' }} />
          <div>
            <p className="text-sm font-semibold" style={{ color: 'var(--landing-text)' }}>
              The organizer approves each request
            </p>
            <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--landing-text-muted)' }}>
              {say('Send your request now. If it is approved, your ticket and QR code will arrive by email and SMS.')}
            </p>
          </div>
        </div>
      ) : null}

      {user?.role === 'attendee' && (
        <div
          className="rounded-xl border p-3 text-xs font-medium"
          style={{
            borderColor: 'var(--landing-border)',
            background: 'var(--landing-surface-muted)',
            color: 'var(--landing-text-muted)',
          }}
        >
          Pre-filled from your attendee profile.
        </div>
      )}

      <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-accent-text, var(--primary))' }}>
        {needsApproval ? 'Your details' : 'Purchaser (you)'}
      </p>
      <p className="-mt-2 text-xs" style={{ color: 'var(--landing-text-muted)' }}>
        {needsApproval
          ? 'We use these details to tell you about your request.'
          : 'Payment and order confirmation go here.'}
        {assignEachTicket
          ? say(' Each ticket holder also receives their pass by email.')
          : buyingForSomeoneElse
            ? say(' The ticket holder receives their pass by email.')
            : canAssignEachTicket
              ? say(' All tickets will be issued under this name unless you assign them below.')
              : needsApproval
                ? ''
                : say(' Your ticket will be issued to this email.')}
      </p>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
          Full name
        </span>
        <input
          {...register('buyerName', { required: true })}
          className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
          style={inputStyle}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
          Email
        </span>
        <input
          type="email"
          {...register('buyerEmail', { required: true })}
          className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
          style={inputStyle}
          autoComplete="email"
        />
        {buyerEmailCheck.checking ? (
          <span className="text-[11px]" style={{ color: 'var(--landing-text-muted)' }}>
            Checking email…
          </span>
        ) : null}
        {!buyerEmailCheck.checking && buyerEmailCheck.message ? (
          <span className="text-[11px] font-medium" style={{ color: 'var(--landing-danger)' }}>{buyerEmailCheck.message}</span>
        ) : null}
        {!buyerEmailCheck.checking && buyerEmailCheck.suggestedEmail ? (
          <button
            type="button"
            className="self-start text-[11px] font-semibold underline-offset-2 hover:underline"
            style={{ color: 'var(--landing-accent-text, var(--primary))' }}
            onClick={() =>
              setValue('buyerEmail', buyerEmailCheck.suggestedEmail!, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          >
            Use {buyerEmailCheck.suggestedEmail}
          </button>
        ) : null}
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
          Phone
        </span>
        <input
          {...register('buyerPhone', { required: true })}
          placeholder="07X XXX XXXX"
          className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
          style={inputStyle}
        />
        <span className="text-[11px]" style={{ color: 'var(--landing-text-muted)' }}>
          {needsApproval ? say('Required to text you your ticket') : 'Required for SMS order confirmation'}
        </span>
      </label>

      {canAssignEachTicket && !assignEachTicket && (
        <label
          className="flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm"
          style={{ borderColor: 'var(--landing-border)' }}
        >
          <input
            type="checkbox"
            checked={assignEachTicket}
            onChange={(e) => {
              const next = e.target.checked;
              setAssignEachTicket(next);
              if (next) setBuyingForSomeoneElse(false);
            }}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span>
            <span className="font-semibold text-[var(--landing-text)]">{say('Assign each ticket to a different person')}</span>
            <span className="mt-0.5 block text-xs" style={{ color: 'var(--landing-text-muted)' }}>
              Optional — each pass gets its own name, email, and QR code.
            </span>
          </span>
        </label>
      )}

      {assignEachTicket && canAssignEachTicket ? (
        <div className="space-y-4 rounded-xl border p-4" style={{ borderColor: 'var(--landing-border)' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <Users className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--landing-accent-text, var(--primary))' }} />
              <div>
                <p className="text-sm font-semibold text-[var(--landing-text)]">{say('Assign each ticket')}</p>
                <p className="mt-1 text-xs" style={{ color: 'var(--landing-text-muted)' }}>
                  {totalTicketQuantity} {say('tickets')} — enter who each pass is for.
                </p>
              </div>
            </div>
            <button
              type="button"
              className="shrink-0 text-xs font-semibold underline-offset-2 hover:underline"
              style={{ color: 'var(--landing-text-muted)' }}
              onClick={() => setAssignEachTicket(false)}
            >
              Turn off
            </button>
          </div>
          <button
            type="button"
            className="text-xs font-semibold underline-offset-2 hover:underline"
            style={{ color: 'var(--landing-accent-text, var(--primary))' }}
            onClick={() => {
              const name = buyerName.trim();
              const email = buyerEmail.trim();
              const phone = buyerPhone.trim();
              setTicketHolders((rows) =>
                rows.map((row, index) =>
                  index === 0
                    ? { ...row, fullName: name, email, phone }
                    : row
                )
              );
            }}
          >
            {say('Use my details for the first ticket')}
          </button>
          <div className="flex flex-col gap-4">
            {ticketHolders.map((row) => (
              <div
                key={row.key}
                className="space-y-3 rounded-xl border p-3"
                style={{
                  borderColor: 'var(--landing-border)',
                  background: 'var(--landing-surface-muted)',
                }}
              >
                <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--landing-accent-text, var(--primary))' }}>
                  {row.label}
                </p>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
                    Full name
                  </span>
                  <input
                    required
                    value={row.fullName}
                    onChange={(e) =>
                      setTicketHolders((rows) =>
                        rows.map((r) => (r.key === row.key ? { ...r, fullName: e.target.value } : r))
                      )
                    }
                    className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
                    style={{
                      borderColor: 'var(--landing-border)',
                      background: 'var(--landing-surface)',
                      color: 'var(--landing-text)',
                    }}
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
                    Email
                  </span>
                  <input
                    type="email"
                    required
                    value={row.email}
                    onChange={(e) =>
                      setTicketHolders((rows) =>
                        rows.map((r) => (r.key === row.key ? { ...r, email: e.target.value } : r))
                      )
                    }
                    className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
                    style={{
                      borderColor: 'var(--landing-border)',
                      background: 'var(--landing-surface)',
                      color: 'var(--landing-text)',
                    }}
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
                    Phone (optional)
                  </span>
                  <input
                    value={row.phone}
                    onChange={(e) =>
                      setTicketHolders((rows) =>
                        rows.map((r) => (r.key === row.key ? { ...r, phone: e.target.value } : r))
                      )
                    }
                    className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
                    style={{
                      borderColor: 'var(--landing-border)',
                      background: 'var(--landing-surface)',
                      color: 'var(--landing-text)',
                    }}
                  />
                </label>
                {fieldsFor(row.ticketId).length > 0 ? (
                  <CheckoutCustomFields
                    eventId={event.id}
                    fields={fieldsFor(row.ticketId)}
                    values={row.customFields}
                    onChange={(key, value) => {
                      setPayError(null);
                      setTicketHolders((rows) =>
                        rows.map((r) =>
                          r.key === row.key ? { ...r, customFields: { ...r.customFields, [key]: value } } : r
                        )
                      );
                    }}
                    idPrefix={`holder-${row.key}`}
                    selectTone={customFieldSelectTone}
                  />
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          <label className="flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm" style={{ borderColor: 'var(--landing-border)' }}>
            <input
              type="checkbox"
              checked={buyingForSomeoneElse}
              onChange={(e) => {
                const next = e.target.checked;
                setBuyingForSomeoneElse(next);
                if (next) setAssignEachTicket(false);
              }}
              className="h-4 w-4"
            />
            <span>
              {canAssignEachTicket
                ? say('Buying all tickets for someone else')
                : say('Buying this ticket for someone else')}
            </span>
          </label>

          {buyingForSomeoneElse && (
            <div className="space-y-3 rounded-xl border p-3" style={{ borderColor: 'var(--landing-border)' }}>
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
                {say('Ticket holder')}
              </p>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
                  Full name
                </span>
                <input
                  {...register('attendeeName', { required: buyingForSomeoneElse })}
                  className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
                  style={inputStyle}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
                  Email
                </span>
                <input
                  type="email"
                  {...register('attendeeEmail', { required: buyingForSomeoneElse })}
                  className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
                  style={inputStyle}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-text-muted)' }}>
                  Phone (optional)
                </span>
                <input
                  {...register('attendeePhone')}
                  className="landing-checkout-input rounded-xl border px-4 py-3 outline-none focus:ring-2"
                  style={inputStyle}
                />
              </label>
            </div>
          )}

          {!buyingForSomeoneElse && (
            <p className="text-xs" style={{ color: 'var(--landing-text-muted)' }}>
              {canAssignEachTicket
                ? `${say(`All ${totalTicketQuantity} tickets`)} will be issued to ${buyerName || 'you'} (${buyerEmail || 'your email'})`
                : `${say('Your ticket')} will be issued to ${buyerName || 'you'} (${buyerEmail || 'your email'})`}
              {buyerPhone ? ` · ${buyerPhone}` : ''}
              {needsApproval ? ' if approved' : ''}.
            </p>
          )}

          {hasQuestions ? (
            <div className="space-y-4">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-accent-text, var(--primary))' }}>
                {totalTicketQuantity > 1 ? say('Additional info per ticket holder') : 'Additional information'}
              </p>
              {buildTicketHolders(orderItems, unitLabel).map((holder, index) => fieldsFor(holder.ticketId).length < 1 ? null : (
                <div
                  key={holder.key}
                  className="space-y-3 rounded-xl border p-3"
                  style={{
                    borderColor: 'var(--landing-border)',
                    background: 'var(--landing-surface-muted)',
                  }}
                >
                  {totalTicketQuantity > 1 ? (
                    <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--landing-accent-text, var(--primary))' }}>
                      {holder.label}
                    </p>
                  ) : null}
                  <CheckoutCustomFields
                    eventId={event.id}
                    fields={fieldsFor(holder.ticketId)}
                    values={perAttendeeCustomFields[index] ?? {}}
                    onChange={(key, value) => {
                      setPayError(null);
                      setPerAttendeeCustomFields((prev) => {
                        const next = [...prev];
                        next[index] = { ...next[index], [key]: value };
                        return next;
                      });
                    }}
                    idPrefix={`checkout-${holder.key}`}
                    selectTone={customFieldSelectTone}
                  />
                </div>
              ))}
            </div>
          ) : null}
        </>
      )}

      {paymentMethodBlock}
    </div>
  );

  const payhereOverlay = payherePopupOpen ? (
    <div
      className={`fixed inset-0 z-[80] flex items-center justify-center bg-black/65 p-4 ${
        isLiterary ? 'literary-tokens' : ''
      }`}
    >
      <div
        className="w-full max-w-sm rounded-2xl border p-6 text-center shadow-2xl"
        style={{
          borderColor: 'var(--landing-border)',
          background: 'var(--landing-page-bg, #ffffff)',
          color: 'var(--landing-text)',
        }}
      >
        <div
          className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-t-transparent"
          style={{ borderColor: 'var(--landing-accent-readable, var(--primary))', borderTopColor: 'transparent' }}
        />
        <p className="mt-4 text-sm font-semibold">Complete your payment</p>
        <p className="mt-2 text-xs" style={{ color: 'var(--landing-text-muted)' }}>
          Use the secure PayHere window on this page. {say('Your tickets')} will be confirmed automatically when payment succeeds.
        </p>
      </div>
    </div>
  ) : null;

  const policyModal = (
    <EventPolicyViewerModal
      open={!!policyViewer}
      title={policyViewer?.title}
      html={policyViewer?.html}
      onClose={() => setPolicyViewer(null)}
      className={isLiterary ? 'literary-tokens' : ''}
    />
  );

  if (layout === 'page' && isLiterary) {
    const summary = (
      <div className="literary-card literary-card--tickets">
        <h2 className="literary-card__title">Order summary</h2>
        <div className="literary-card__rule" />
        {orderSummaryCard}
      </div>
    );
    const errorMessage = payError ? (
      <p className="literary-checkout__error" role="alert">
        {payError}
      </p>
    ) : null;

    return (
      <>
        {payhereOverlay}
        <div className="literary-tokens literary-checkout">
          <LiteraryCheckoutHeader event={event} title={say('Your tickets')} backHref={backHref} onClose={onClose} />
          <form onSubmit={handleSubmit(submitCheckout)} className="literary-wrap literary-checkout__grid">
            <div className="literary-checkout__main">
              <div className="lg:hidden">{summary}</div>
              <div className="literary-card">
                <h2 className="literary-card__title">Your details</h2>
                <div className="literary-card__rule" />
                {formFields}
                <div className="literary-checkout__terms">{termsBlock}</div>
                <div className="literary-checkout__actions lg:hidden">
                  {errorMessage}
                  {submitButton}
                </div>
              </div>
            </div>
            <aside className="literary-checkout__aside hidden lg:block">
              {summary}
              <div className="literary-checkout__actions">
                {errorMessage}
                {submitButton}
              </div>
            </aside>
          </form>
          <LiteraryFooter event={event} />
        </div>
        {policyModal}
      </>
    );
  }

  if (layout === 'page') {
    // Same checkout layout/style for every theme — Pulse only remaps color tokens.
    const pageSurfaceStyle: React.CSSProperties = isPulse
      ? {
          background: 'var(--landing-page-bg, #000000)',
          color: 'var(--landing-text, #ffffff)',
        }
      : {
          background: 'var(--landing-page-bg, #ffffff)',
          color: 'var(--landing-text, #18181b)',
          // Keep event accent (--primary) from parent; force a clean white checkout canvas.
          ['--landing-page-bg' as string]: 'var(--checkout-canvas-bg, #ffffff)',
          ['--landing-surface' as string]: 'var(--checkout-canvas-surface, #ffffff)',
          ['--landing-surface-muted' as string]: 'var(--checkout-canvas-muted, #f4f4f5)',
          ['--landing-text' as string]: 'var(--checkout-canvas-text, #18181b)',
          ['--landing-text-muted' as string]: 'var(--checkout-canvas-text-muted, #71717a)',
          ['--landing-border' as string]: 'var(--checkout-canvas-border, #e4e4e7)',
          ['--landing-shadow-hover' as string]: '0 10px 30px rgba(24, 24, 27, 0.08)',
        };

    return (
      <>
        {payhereOverlay}
        <div
          className={`min-h-dvh w-full ${isPulse ? 'landing-pulse-checkout' : ''}`}
          style={pageSurfaceStyle}
        >
          <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10">
            {backHref ? (
              <Link
                to={backHref}
                className="inline-flex text-sm font-semibold underline-offset-2 hover:underline"
                style={{ color: 'var(--landing-text-muted)' }}
              >
                ← Back to event
              </Link>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex text-sm font-semibold underline-offset-2 hover:underline"
                style={{ color: 'var(--landing-text-muted)' }}
              >
                ← Back to event
              </button>
            )}

            <div className="mt-4 sm:mt-6">
              <p className="landing-eyebrow" style={{ color: 'var(--landing-accent-text, var(--primary))' }}>
                Checkout
              </p>
              <h1 className="landing-display mt-1 text-2xl sm:text-3xl" style={{ color: 'var(--landing-text)' }}>
                {say('Your tickets')}
              </h1>
              <p className="mt-1 text-sm" style={{ color: 'var(--landing-text-muted)' }}>
                {event.title}
              </p>
            </div>

            <form
              onSubmit={handleSubmit(submitCheckout)}
              className="mt-6 grid gap-8 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_22rem]"
            >
              <div className="min-w-0 space-y-5">
                <div className="lg:hidden">{orderSummaryCard}</div>
                {formFields}
                {termsBlock}
                {payError && (
                  <div
                    className={`p-2.5 text-xs font-medium lg:hidden ${
                      isPulse ? 'pulse-checkout-error rounded-xl' : 'rounded-xl border'
                    }`}
                    style={
                      isPulse
                        ? undefined
                        : {
                            borderColor: 'color-mix(in srgb, var(--landing-danger) 35%, var(--landing-border))',
                            background: 'color-mix(in srgb, var(--landing-danger) 12%, var(--landing-surface))',
                            color: 'var(--landing-danger)',
                          }
                    }
                  >
                    {payError}
                  </div>
                )}
                <div className="lg:hidden">{submitButton}</div>
              </div>

              <aside className="hidden lg:block">
                <div
                  className="sticky top-6 space-y-4 rounded-2xl border p-5"
                  style={{
                    borderColor: 'var(--landing-border)',
                    background: 'var(--landing-surface, #ffffff)',
                    boxShadow: 'var(--landing-shadow-hover)',
                  }}
                >
                  <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--landing-accent-text, var(--primary))' }}>
                    Order summary
                  </p>
                  {orderSummaryCard}
                  {payError && (
                    <div
                      className={`p-2.5 text-xs font-medium ${
                        isPulse ? 'pulse-checkout-error rounded-xl' : 'rounded-xl border'
                      }`}
                      style={
                        isPulse
                          ? undefined
                          : {
                              borderColor: 'color-mix(in srgb, var(--landing-danger) 35%, var(--landing-border))',
                              background: 'color-mix(in srgb, var(--landing-danger) 12%, var(--landing-surface))',
                              color: 'var(--landing-danger)',
                            }
                      }
                    >
                      {payError}
                    </div>
                  )}
                  {submitButton}
                </div>
              </aside>
            </form>
          </div>
        </div>
        {policyModal}
      </>
    );
  }

  return (
    <>
      {payhereOverlay}
      <div
        className={`fixed inset-0 z-[70] flex flex-col justify-end bg-black/60 sm:items-center sm:justify-center sm:p-6 lg:p-8 ${
          isPulse ? 'landing-pulse-checkout' : isLiterary ? 'literary-tokens' : ''
        }`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="landing-checkout-title"
      >
        <div
          className={`landing-checkout-modal flex w-full max-h-[min(92dvh,100%)] flex-col overflow-hidden rounded-t-[1.75rem] border shadow-2xl sm:max-h-[min(88vh,920px)] sm:rounded-3xl ${
            assignEachTicket ? 'landing-checkout-modal--wide' : ''
          }`}
          style={{
            borderColor: 'var(--landing-border)',
            background: 'var(--landing-page-bg, #ffffff)',
            color: 'var(--landing-text)',
            boxShadow: '0 24px 48px rgba(0,0,0,0.35)',
          }}
        >
          <div
            className={`sticky top-0 z-10 flex shrink-0 items-start justify-between gap-4 border-b px-5 py-4 sm:px-7 ${
              isLiterary ? 'literary-checkout__sheet-head' : ''
            }`}
            style={{ borderColor: 'var(--landing-border)', background: 'var(--landing-page-bg, #ffffff)' }}
          >
            <div className="min-w-0 pr-2">
              <p className="landing-eyebrow" style={{ color: 'var(--landing-accent-text, var(--primary))' }}>
                Checkout
              </p>
              <div id="landing-checkout-title" className="landing-display mt-1 text-xl sm:text-2xl">
                {isLiterary ? <LiteraryTitle text={say('Your tickets')} /> : say('Your tickets')}
              </div>
              <div className="mt-1 truncate text-sm" style={{ color: 'var(--landing-text-muted)' }}>
                {event.title}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="-mr-1 shrink-0 rounded-lg px-3 py-2 text-sm font-medium"
              style={{ color: 'var(--landing-text-muted)' }}
            >
              Close
            </button>
          </div>

          <form onSubmit={handleSubmit(submitCheckout)} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-7 sm:py-6">
              {orderSummaryCard}
              <div className="mt-5 sm:mt-6">{formFields}</div>
            </div>

            <div
              className="landing-checkout-footer shrink-0 border-t px-5 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] sm:px-7 sm:pb-4"
              style={{
                borderColor: 'var(--landing-border)',
                background: 'var(--landing-surface)',
              }}
            >
              <div className="mb-2.5">{termsBlock}</div>
              {payError && (
                <div
                  className={`mb-2.5 p-2.5 text-xs font-medium ${
                    isPulse ? 'pulse-checkout-error rounded-xl' : 'rounded-xl border'
                  }`}
                  style={
                    isPulse
                      ? undefined
                      : {
                          borderColor: 'color-mix(in srgb, var(--landing-danger) 35%, var(--landing-border))',
                          background: 'color-mix(in srgb, var(--landing-danger) 12%, var(--landing-surface))',
                          color: 'var(--landing-danger)',
                        }
                  }
                >
                  {payError}
                </div>
              )}
              {submitButton}
            </div>
          </form>
        </div>
      </div>
      {policyModal}
    </>
  );
};
