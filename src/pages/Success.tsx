import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { Order, Event } from '../types';
import { Check, Calendar, Clock, MapPin, Download, UploadCloud, Landmark, Ticket, RefreshCw } from 'lucide-react';
import { motion } from 'motion/react';
import { api, toApiUrl } from '../api/client';
import { QRCodeCanvas } from 'qrcode.react';
import { jsPDF } from 'jspdf';
import { formatApiError } from '../utils/apiError';
import { formatLKRWhole } from '../utils/money';
import { trackOrganizerPurchase } from '../lib/organizerMarketingTags';
import { ensureOrganizerCustomHead } from '../lib/organizerCustomHead';
import { formatEventWhen, formatEventWhenLong } from '../utils/eventTime';
import { isLiteraryOrder, isLiteraryTemplate, LITERARY_TEMPLATE_ID, loadLiteraryFonts } from '../utils/literaryTheme';
import { ticketWording } from '../utils/ticketWording';
import '../styles/order-confirmation.css';

/** Saving the PDF settings stores this default too, so a saved copy of it is still fixed copy. */
const DEFAULT_PDF_FOOTER = 'Please bring this ticket and a valid ID.';

type TicketPdfTemplate = 'classic' | 'midnight' | 'sunset';

const hexToRgb = (hex: string, fallback: [number, number, number]): [number, number, number] => {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '';
  if (!safeHex) return fallback;
  const n = parseInt(safeHex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const normalizeHex = (value: string | undefined | null, fallback: string): string => {
  const raw = (value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toLowerCase()}`;
  return fallback;
};

const relativeLuminance = (hex: string): number => {
  const [r, g, b] = hexToRgb(hex, [0, 0, 0]).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const BOTH_ROOMS_RE = /both|combo|bundle|pair/i;
const TAKE_MY_BASS_RE = /take\s*my\s*bass|\btmb\b/i;
const CLUB_CTRL_RE = /club\s*ctrl|\bctrl\b/i;

const isBothRoomsLabel = (label?: string | null) => BOTH_ROOMS_RE.test(label || '');
const isTakeMyBassLabel = (label?: string | null) => TAKE_MY_BASS_RE.test(label || '');
const isClubCtrlLabel = (label?: string | null) => CLUB_CTRL_RE.test(label || '');

/** Gold “best value” brand for Both Rooms / combo passes. */
const BOTH_ROOMS_THEME = {
  primary: '#d4af37',
  secondary: '#8b6914',
  button: '#d4af37',
  buttonText: '#111827',
  qrFg: '#5c4813',
  lime: '#f0d78c',
};

const TAKE_MY_BASS_THEME = {
  primary: '#ff2d8f',
  secondary: '#c4185c',
  button: '#ff2d8f',
  buttonText: '#000000',
  qrFg: '#ff2d8f',
  lime: '#fda4cf',
};

const CLUB_CTRL_THEME = {
  primary: '#e8342a',
  secondary: '#b91c1c',
  button: '#e8342a',
  buttonText: '#000000',
  qrFg: '#e8342a',
  lime: '#fca5a5',
};

const CLUB_CTRL_EMBER_THEME = {
  primary: '#cf3a30',
  secondary: '#bc372d',
  button: '#bc372d',
  buttonText: '#161211',
  qrFg: '#cf3a30',
  lime: '#e0564b',
};

const LITERARY_THEME = {
  primary: '#0a2423',
  secondary: '#b81e23',
  button: '#b81e23',
  buttonText: '#f3eee4',
  qrFg: '#15292b',
  lime: '#c4cbd1',
};

/** Page tones for the Literary Evening PDF pass. */
const LITERARY_PDF = {
  text: [21, 41, 43],
  muted: [79, 98, 99],
  label: [184, 30, 35],
  frame: [128, 137, 144],
  panel: [243, 238, 228],
  page: [255, 253, 249],
} satisfies Record<string, [number, number, number]>;

type PassThemeColors = {
  primary: string;
  secondary: string;
  button: string;
  buttonText: string;
  qrFg: string;
  lime: string;
};

const withPassPageVars = (colors: PassThemeColors, bothRooms: boolean) => ({
  ...colors,
  bothRooms,
  pageVars: {
    ['--confirm-accent' as string]: colors.primary,
    ['--confirm-lime' as string]: colors.lime,
    ['--confirm-accent-on' as string]: colors.buttonText,
    ['--confirm-soft' as string]: `${colors.primary}${bothRooms ? '22' : '14'}`,
  } as React.CSSProperties,
});

/** Prefer the ticket tier name on PDFs; fall back to the event title. */
const resolvePassHeading = (event: Event | null, ticketName?: string | null) => {
  const tier = (ticketName || '').trim();
  if (tier) return tier.slice(0, 48);
  return (event?.title || 'Event pass').slice(0, 48);
};

const resolvePassTheme = (event: Event | null, ticketName?: string | null) => {
  // Literary Evening has one fixed palette, whatever the pass is called or the event has saved.
  if (isLiteraryTemplate(event?.templateId)) {
    return withPassPageVars(LITERARY_THEME, false);
  }
  if (isBothRoomsLabel(ticketName)) {
    return withPassPageVars(BOTH_ROOMS_THEME, true);
  }

  // Color by room brand when the ticket name clearly says Take My Bass / Club Ctrl.
  if (isTakeMyBassLabel(ticketName)) {
    return withPassPageVars(TAKE_MY_BASS_THEME, false);
  }
  if (isClubCtrlLabel(ticketName)) {
    return withPassPageVars(CLUB_CTRL_THEME, false);
  }

  const c = event?.customization;
  const templateId = event?.templateId || '';
  const defaults =
    templateId === 'template-13'
      ? CLUB_CTRL_EMBER_THEME
      : templateId === 'template-12'
        ? CLUB_CTRL_THEME
        : templateId === 'template-11'
          ? TAKE_MY_BASS_THEME
          : {
              primary: '#0d585b',
              secondary: '#b8f25a',
              button: '#0d585b',
              buttonText: '#f3ffe4',
              qrFg: '#0d585b',
              lime: '#b8f25a',
            };

  const primary = normalizeHex(
    c?.ticketPdfPrimaryColor || c?.buttonColor || c?.primaryColor,
    defaults.primary
  );
  const secondary = normalizeHex(
    c?.ticketPdfAccentColor || c?.secondaryColor,
    defaults.secondary
  );
  const button = normalizeHex(c?.buttonColor || c?.primaryColor, primary);
  const buttonText = normalizeHex(
    c?.buttonTextColor,
    relativeLuminance(button) >= 0.55 ? '#111827' : '#ffffff'
  );
  const qrFg = relativeLuminance(primary) <= 0.48 ? primary : '#111111';

  return withPassPageVars(
    {
      primary,
      secondary,
      button,
      buttonText,
      qrFg,
      lime: secondary || defaults.lime,
    },
    false
  );
};

export const Success: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const [searchParams] = useSearchParams();
  const accessToken = searchParams.get('token') || '';
  const passId = searchParams.get('pass') || '';
  const [order, setOrder] = useState<Order | null>(null);
  const [event, setEvent] = useState<Event | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploadingSlip, setUploadingSlip] = useState(false);
  const [slipError, setSlipError] = useState<string | null>(null);
  const [slipFeedback, setSlipFeedback] = useState<string | null>(null);
  const slipInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const fetchOrderData = async () => {
      if (!orderId) return;
      setLoadError(null);
      try {
        const qs = new URLSearchParams();
        if (accessToken) qs.set('token', accessToken);
        if (passId) qs.set('pass', passId);
        const query = qs.toString();

        if (accessToken) {
          try {
            await api.get<{ order: { status: string } }>(`/api/payhere/status/${orderId}?token=${encodeURIComponent(accessToken)}`);
          } catch {
            // Non-fatal — GET order also syncs pending payments.
          }
        }

        const orderRes = await api.get<{ order: Order; event?: Event }>(
          `/api/orders/${orderId}${query ? `?${query}` : ''}`
        );
        let loaded = orderRes.order;
        if (passId && loaded.attendees?.length) {
          const mine = loaded.attendees.filter((a) => a.id === passId);
          if (mine.length > 0) {
            loaded = { ...loaded, attendees: mine, viewScope: 'attendee', tickets: [] };
          }
        }
        setOrder(loaded);

        if (orderRes.event) {
          setEvent(orderRes.event);
        } else {
          const eventRes = await api.get<{ event: Event }>(`/api/events/${orderRes.order.eventId}`);
          setEvent(eventRes.event);
        }
      } catch (error) {
        console.error('Error fetching order:', error);
        const err = error as { error?: string; message?: string };
        if (err?.error === 'forbidden' || err?.error === 'missing_token') {
          setLoadError(
            'This confirmation link is invalid or expired. Open the latest link from your SMS or email.'
          );
        } else if (err?.error === 'order_not_found') {
          setLoadError('We could not find an order with that number.');
        } else {
          setLoadError(formatApiError(error, 'We could not load your order. Check the link and try again.'));
        }
      } finally {
        setLoading(false);
      }
    };

    fetchOrderData();
  }, [orderId, accessToken, passId]);

  useEffect(() => {
    if (!event) return;
    ensureOrganizerCustomHead({
      organizationCustomHeadHtml: event.organizationCustomHeadHtml,
      eventCustomHeadHtml: event.eventCustomHeadHtml,
    });
  }, [event]);

  useEffect(() => {
    if (!order || !event || order.status !== 'paid') return;
    const tickets = order.tickets || [];
    const numItems = tickets.reduce((sum, item) => sum + (item.quantity || 0), 0);
    trackOrganizerPurchase(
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
        orderId: order.id,
        value: order.totalAmount,
        currency: 'LKR',
        numItems,
        contents: tickets.map((item) => ({
          id: item.ticketId,
          quantity: item.quantity,
          item_price: item.price,
          name: item.name,
        })),
      }
    );
  }, [order, event]);

  const uploadSlip = async (file: File) => {
    if (!orderId || !order) return;
    setUploadingSlip(true);
    setSlipError(null);
    setSlipFeedback(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const qs = accessToken ? `?token=${encodeURIComponent(accessToken)}` : '';
      const res = await fetch(toApiUrl(`/api/orders/${orderId}/bank-transfer-slip${qs}`), {
        method: 'POST',
        body: form,
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw Object.assign(new Error(data.message || data.error || 'Upload failed'), data);
      }
      setOrder((prev) =>
        prev
          ? {
              ...prev,
              bankTransferSlipUrl: data.bankTransferSlipUrl || prev.bankTransferSlipUrl,
              bankTransferSlipUploadedAt: new Date().toISOString(),
            }
          : prev
      );
      setSlipFeedback('Transfer slip uploaded. The organizer will confirm your payment soon.');
    } catch (e: unknown) {
      setSlipError(formatApiError(e, 'Could not upload transfer slip. Try again.'));
    } finally {
      setUploadingSlip(false);
      if (slipInputRef.current) slipInputRef.current.value = '';
    }
  };

  /** Page chrome is gold only for pure Both Rooms orders; mixed carts keep the event brand. */
  const orderPassMix = useMemo(() => {
    const labels: string[] = [];
    order?.attendees?.forEach((a) => {
      if (a.ticketName) labels.push(a.ticketName);
    });
    order?.tickets?.forEach((t) => {
      if (t.name && (t.quantity || 0) > 0) labels.push(t.name);
    });
    const hasBoth = labels.some((n) => isBothRoomsLabel(n));
    const hasSolo = labels.some((n) => n && !isBothRoomsLabel(n));
    return {
      hasBoth,
      hasSolo,
      exclusivelyBoth: hasBoth && !hasSolo,
      mixed: hasBoth && hasSolo,
    };
  }, [order]);

  const passTheme = useMemo(
    () => resolvePassTheme(event, orderPassMix.exclusivelyBoth ? 'Both Rooms' : null),
    [event, orderPassMix.exclusivelyBoth]
  );

  const isLiterary = event ? isLiteraryTemplate(event.templateId) : isLiteraryOrder(orderId);
  const say = (copy: string) => ticketWording(isLiterary ? LITERARY_TEMPLATE_ID : undefined, copy);
  const pageClass = isLiterary ? 'confirm-page confirm-page--literary' : 'confirm-page';
  const pageVars = isLiterary ? undefined : passTheme.pageVars;

  useEffect(() => {
    if (isLiterary) loadLiteraryFonts();
  }, [isLiterary]);

  const downloadAttendeeTicket = (attendee: {
    id: string;
    fullName: string;
    email: string;
    qrToken: string;
    ticketName?: string;
  }) => {
    if (!order || !event) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 36;
    const eventDate = formatEventWhenLong(event.date) || 'Date to be announced';
    const template = (event.customization?.ticketPdfTemplateId || 'classic') as TicketPdfTemplate;
    const theme = resolvePassTheme(event, attendee.ticketName);
    const primaryRgb = hexToRgb(theme.primary, [13, 88, 91]);
    const accentRgb = hexToRgb(theme.secondary, [184, 242, 90]);
    const heading = resolvePassHeading(event, attendee.ticketName);
    const eventTitle = (event.title || '').trim();
    const showEventSubtitle =
      eventTitle !== '' && eventTitle.toLowerCase() !== heading.toLowerCase();
    const badgeText = theme.bothRooms
      ? 'BOTH ROOMS'
      : (attendee.ticketName || event.customization?.ticketPdfBadgeText || 'EVENT PASS')
          .trim()
          .toUpperCase()
          .slice(0, 28) || 'EVENT PASS';
    const savedFooter = event.customization?.ticketPdfFooterNote || DEFAULT_PDF_FOOTER;
    const footerNote = savedFooter === DEFAULT_PDF_FOOTER ? say(DEFAULT_PDF_FOOTER) : savedFooter;
    const literary = isLiterary ? LITERARY_PDF : null;
    const darkText: [number, number, number] = literary?.text ?? (template === 'midnight' ? [229, 231, 235] : [17, 24, 39]);
    const bodyBg: [number, number, number] = literary?.page ?? (template === 'midnight' ? [17, 24, 39] : [255, 255, 255]);
    const panelBg: [number, number, number] = literary?.panel ?? (template === 'midnight' ? [31, 41, 55] : [249, 250, 251]);
    const mutedText: [number, number, number] = literary?.muted ?? [107, 114, 128];
    const labelRgb = literary?.label ?? primaryRgb;
    const frameRgb = literary?.frame ?? primaryRgb;
    const onPrimaryText: [number, number, number] = hexToRgb(
      theme.buttonText,
      relativeLuminance(theme.primary) >= 0.55 ? [17, 24, 39] : [255, 255, 255]
    );

    if (template === 'sunset' && !literary) {
      doc.setFillColor(255, 247, 237);
      doc.rect(0, 0, pageWidth, doc.internal.pageSize.getHeight(), 'F');
    } else {
      doc.setFillColor(bodyBg[0], bodyBg[1], bodyBg[2]);
      doc.rect(0, 0, pageWidth, doc.internal.pageSize.getHeight(), 'F');
    }

    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.roundedRect(margin, margin, pageWidth - margin * 2, showEventSubtitle ? 102 : 88, 14, 14, 'F');
    doc.setTextColor(onPrimaryText[0], onPrimaryText[1], onPrimaryText[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(badgeText, margin + 18, margin + 28);
    doc.setFontSize(20);
    doc.text(heading, margin + 18, margin + 56, { maxWidth: pageWidth - margin * 2 - 36 });
    if (showEventSubtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.text(eventTitle.slice(0, 56), margin + 18, margin + 78, {
        maxWidth: pageWidth - margin * 2 - 36,
      });
    }

    const bodyTop = margin + (showEventSubtitle ? 132 : 118);
    doc.setTextColor(darkText[0], darkText[1], darkText[2]);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'normal');
    doc.text(`Order #${order.id}`, margin + 18, bodyTop);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(attendee.fullName, margin + 18, bodyTop + 24);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(mutedText[0], mutedText[1], mutedText[2]);
    doc.text(attendee.email, margin + 18, bodyTop + 42);
    doc.text(eventDate, margin + 18, bodyTop + 64);
    doc.text(event.location, margin + 18, bodyTop + 82, { maxWidth: 280 });

    const panelTop = bodyTop + 102;
    doc.setDrawColor(frameRgb[0], frameRgb[1], frameRgb[2]);
    doc.setFillColor(panelBg[0], panelBg[1], panelBg[2]);
    doc.roundedRect(margin, panelTop, pageWidth - margin * 2 - 200, 120, 12, 12, 'FD');
    doc.setTextColor(labelRgb[0], labelRgb[1], labelRgb[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('ENTRY CODE', margin + 18, panelTop + 25);
    doc.setFont('courier', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(darkText[0], darkText[1], darkText[2]);
    const entryCode = (attendee.qrToken || '').trim() || `order:${order.id}:pass:${attendee.id}`;
    doc.text(entryCode, margin + 18, panelTop + 45, { maxWidth: 280 });

    const qrCanvas = document.getElementById(`ticket-qr-${attendee.id}`) as HTMLCanvasElement | null;
    if (qrCanvas) {
      const qrData = qrCanvas.toDataURL('image/png');
      doc.setFillColor(panelBg[0], panelBg[1], panelBg[2]);
      doc.setDrawColor(frameRgb[0], frameRgb[1], frameRgb[2]);
      doc.roundedRect(pageWidth - margin - 190, panelTop, 170, 200, 12, 12, 'FD');
      doc.addImage(qrData, 'PNG', pageWidth - margin - 170, panelTop + 20, 130, 130);
      doc.setTextColor(labelRgb[0], labelRgb[1], labelRgb[2]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text('Scan at check-in', pageWidth - margin - 105, panelTop + 170, { align: 'center' });
    }

    doc.setTextColor(mutedText[0], mutedText[1], mutedText[2]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(footerNote, margin, panelTop + 240, { maxWidth: pageWidth - margin * 2 });
    doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    doc.rect(margin, doc.internal.pageSize.getHeight() - 28, pageWidth - margin * 2, 4, 'F');

    const safeName = attendee.fullName.replace(/[^a-zA-Z0-9-_]+/g, '_');
    const safeTier = heading.replace(/[^a-zA-Z0-9-_]+/g, '_').slice(0, 32);
    doc.save(`${say('ticket')}_${order.id}_${safeTier || 'pass'}_${safeName || 'attendee'}.pdf`);
  };

  const downloadAll = () => {
    order?.attendees?.forEach((a) => downloadAttendeeTicket(a));
  };

  const eventWhen = event ? formatEventWhen(event.date) : '';

  if (loading) {
    return (
      <div className={`${pageClass} confirm-loading`}>
        <div>
          <div className="confirm-spinner" style={{ margin: '0 auto' }} />
          <p className="confirm-sub" style={{ marginTop: '1rem' }}>
            {say('Loading your tickets…')}
          </p>
        </div>
      </div>
    );
  }

  if (!order || !event) {
    return (
      <div className={`${pageClass} confirm-empty`}>
        <div style={{ maxWidth: 360 }}>
          <h1 className="confirm-title">Link unavailable</h1>
          <p className="confirm-sub">{loadError || 'We could not find your order details.'}</p>
          {!accessToken ? (
            <p className="confirm-hint">Open the full link from your SMS or confirmation email.</p>
          ) : null}
          <div style={{ marginTop: '1.25rem', display: 'grid', gap: '0.5rem' }}>
            <button type="button" className="confirm-btn confirm-btn-primary" onClick={() => window.location.reload()}>
              <RefreshCw className="h-4 w-4" /> Try again
            </button>
            <Link to="/" className="confirm-btn confirm-btn-secondary">
              Go home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (order.approvalStatus === 'pending' || order.approvalStatus === 'rejected') {
    const waiting = order.approvalStatus === 'pending';
    return (
      <div className={pageClass} style={pageVars}>
        <div className="confirm-shell">
          <div className="confirm-hero">
            <span className="confirm-badge">
              {waiting ? (
                <>
                  <Clock className="h-3 w-3" /> Waiting for approval
                </>
              ) : (
                'Not approved'
              )}
            </span>
            <h1 className="confirm-title" style={{ marginTop: '0.85rem' }}>
              {waiting ? 'Request received' : 'Your registration was not approved'}
            </h1>
            <p className="confirm-sub">
              {waiting
                ? say('The organizer will review your request. This is not a ticket yet.')
                : say('The organizer could not approve this request, so no ticket was issued.')}
            </p>
          </div>

          <div className="confirm-card">
            <div className="confirm-card-body">
              <h2 className="confirm-event-name">{event.title}</h2>
              <div className="confirm-meta">
                <div className="confirm-line-item">
                  <span>Request</span>
                  <strong>#{order.id}</strong>
                </div>
                {(order.tickets || []).map((t) => (
                  <div key={t.ticketId} className="confirm-line-item">
                    <span>{say('Ticket')}</span>
                    <strong>
                      {t.name} ×{t.quantity}
                    </strong>
                  </div>
                ))}
                <div className="confirm-line-item">
                  <span>When</span>
                  <strong>{eventWhen || 'Date to be announced'}</strong>
                </div>
                <div className="confirm-line-item">
                  <span>Venue</span>
                  <strong>{event.location}</strong>
                </div>
              </div>

              {waiting ? (
                <div className="confirm-section">
                  <p className="confirm-section-label">What happens next</p>
                  <p className="confirm-sub" style={{ margin: 0, textAlign: 'left' }}>
                    {say('If you are approved, we will send your ticket and QR code to')} <strong>{order.buyerEmail}</strong>
                    {order.buyerPhone ? (
                      <>
                        {' '}
                        and text <strong>{order.buyerPhone}</strong>
                      </>
                    ) : null}
                    . If not, we will let you know by email.
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <div style={{ marginTop: '1.25rem', display: 'grid', gap: '0.5rem' }}>
            {waiting ? (
              <button type="button" className="confirm-btn confirm-btn-primary" onClick={() => window.location.reload()}>
                <RefreshCw className="h-4 w-4" /> Check status
              </button>
            ) : null}
            <Link to={`/e/${event.slug}`} className="confirm-btn confirm-btn-secondary">
              View event page
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (order.status === 'pending' && order.paymentMethod === 'bank_transfer') {
    const bank = order.bankTransfer || event.bankTransfer;
    const slipUrl = order.bankTransferSlipUrl
      ? order.bankTransferSlipUrl.startsWith('http')
        ? order.bankTransferSlipUrl
        : toApiUrl(order.bankTransferSlipUrl)
      : null;

    return (
      <div className={pageClass} style={pageVars}>
        <div className="confirm-shell">
          <div className="confirm-hero">
            <span className="confirm-badge">
              <Landmark className="h-3 w-3" /> Awaiting transfer
            </span>
            <h1 className="confirm-title" style={{ marginTop: '0.85rem' }}>
              Complete your payment
            </h1>
            <p className="confirm-sub">
              Order #{order.id} · {formatLKRWhole(order.totalAmount)}. Transfer the exact amount, then upload your slip.
            </p>
          </div>

          <div className="confirm-card">
            <div className="confirm-card-body">
              {bank ? (
                <>
                  <p className="confirm-section-label">Bank details</p>
                  <div className="confirm-meta">
                    {[
                      ['Account name', bank.accountHolderName],
                      ['Account number', bank.accountNumber],
                      ['Bank', bank.bankName],
                      ['Branch', bank.bankBranch],
                    ].map(([label, value]) => (
                      <div key={label} className="confirm-line-item">
                        <span>{label}</span>
                        <strong>{value}</strong>
                      </div>
                    ))}
                    {bank.accountNote ? (
                      <div className="confirm-line-item confirm-line-item--note">
                        <span>Account note</span>
                        <strong>{bank.accountNote}</strong>
                      </div>
                    ) : null}
                    <div className="confirm-line-item">
                      <span>Amount</span>
                      <strong>{formatLKRWhole(order.totalAmount)}</strong>
                    </div>
                  </div>
                </>
              ) : null}

              <div className="confirm-section">
                <p className="confirm-section-label">Transfer slip</p>
                {slipUrl ? (
                  <div style={{ display: 'grid', gap: '0.55rem' }}>
                    <p className="confirm-sub" style={{ margin: 0, textAlign: 'left' }}>
                      Slip uploaded · awaiting organizer confirmation
                    </p>
                    <a href={slipUrl} target="_blank" rel="noreferrer" className="confirm-btn confirm-btn-secondary">
                      View uploaded slip
                    </a>
                    <button type="button" className="confirm-btn confirm-btn-primary" disabled={uploadingSlip} onClick={() => slipInputRef.current?.click()}>
                      Replace slip
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="confirm-btn confirm-btn-primary"
                    disabled={uploadingSlip}
                    onClick={() => slipInputRef.current?.click()}
                  >
                    <UploadCloud className="h-4 w-4" />
                    {uploadingSlip ? 'Uploading…' : 'Upload transfer slip'}
                  </button>
                )}
                <input
                  ref={slipInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void uploadSlip(file);
                  }}
                />
                {slipError ? <p className="confirm-hint" style={{ color: '#b91c1c' }}>{slipError}</p> : null}
                {slipFeedback ? <p className="confirm-hint" style={{ color: 'var(--confirm-accent)' }}>{slipFeedback}</p> : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (order.status === 'pending') {
    return (
      <div className={`${pageClass} confirm-loading`}>
        <div>
          <div className="confirm-spinner" style={{ margin: '0 auto' }} />
          <h1 className="confirm-title" style={{ marginTop: '1rem' }}>
            Confirming payment…
          </h1>
          <p className="confirm-sub">This usually takes a few seconds. Keep this page open.</p>
          <button type="button" className="confirm-btn confirm-btn-primary" style={{ marginTop: '1.25rem' }} onClick={() => window.location.reload()}>
            Refresh status
          </button>
        </div>
      </div>
    );
  }

  if (order.status === 'failed') {
    return (
      <div className={`${pageClass} confirm-empty`}>
        <div style={{ maxWidth: 360 }}>
          <h1 className="confirm-title">Payment not completed</h1>
          <p className="confirm-sub">This order was cancelled or rejected. Contact the organizer if you already paid.</p>
          <Link to="/" className="confirm-btn confirm-btn-primary" style={{ marginTop: '1.25rem' }}>
            Go home
          </Link>
        </div>
      </div>
    );
  }

  const isHolderView = order.viewScope === 'attendee';
  const passCount = order.attendees?.length ?? 0;
  const organizerName = event.organizerName?.trim() || '';
  const bannerUrl = event.bannerUrl
    ? event.bannerUrl.startsWith('http') || event.bannerUrl.startsWith('/api/')
      ? event.bannerUrl
      : toApiUrl(event.bannerUrl)
    : '';

  return (
    <div className={pageClass} style={pageVars}>
      <div className="confirm-shell">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
          <div className="confirm-hero">
            <span className="confirm-badge">Booking confirmed</span>
            <div className="confirm-check" aria-hidden>
              <Check className="h-8 w-8" strokeWidth={2.75} />
            </div>
            <h1 className="confirm-title">{isHolderView ? say(passCount > 1 ? 'Your tickets are ready' : 'Your ticket is ready') : "You're all set"}</h1>
            <p className="confirm-sub">
              {isHolderView
                ? 'Show your QR code at the entrance for check-in.'
                : say('Your e-tickets are below. Save them or download a PDF for offline entry.')}
            </p>
          </div>

          <div className="confirm-card">
            {bannerUrl ? <img className="confirm-banner" src={bannerUrl} alt="" /> : null}
            <div className="confirm-card-body">
              <h2 className="confirm-event-name">{event.title}</h2>
              {organizerName && !isLiterary ? <p className="confirm-organizer">Presented by {organizerName}</p> : null}

              <div className="confirm-meta">
                <div className="confirm-meta-row">
                  <span className="confirm-meta-icon">
                    <Calendar className="h-4 w-4" />
                  </span>
                  <div>
                    <strong>{eventWhen || 'Date to be announced'}</strong>
                    When
                  </div>
                </div>
                <div className="confirm-meta-row">
                  <span className="confirm-meta-icon">
                    <MapPin className="h-4 w-4" />
                  </span>
                  <div>
                    <strong>{event.location}</strong>
                    Venue
                  </div>
                </div>
              </div>

              <div className="confirm-stats">
                <div className="confirm-stat">
                  <span>Booking ID</span>
                  <strong>#{order.id}</strong>
                </div>
                <div className="confirm-stat">
                  <span>Total</span>
                  <strong>{order.totalAmount <= 0 ? 'Free' : formatLKRWhole(order.totalAmount)}</strong>
                </div>
              </div>

              {!isHolderView && (order.tickets?.length ?? 0) > 0 ? (
                <div className="confirm-section">
                  <p className="confirm-section-label">Order summary</p>
                  {(order.tickets || []).map((t, i) => {
                    const lineTheme = resolvePassTheme(event, t.name);
                    return (
                    <div key={`${t.name}-${i}`} className="confirm-line-item">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                        <Ticket
                          className="h-3.5 w-3.5"
                          style={{ color: isLiterary ? 'var(--confirm-accent)' : lineTheme.primary }}
                        />
                        {t.name} ×{t.quantity}
                      </span>
                      <strong>{t.price <= 0 ? 'Free' : formatLKRWhole(t.price * t.quantity)}</strong>
                    </div>
                    );
                  })}
                  {(order.discountAmount || 0) > 0 ? (
                    <div className="confirm-line-item">
                      <span>Discount{order.couponCode ? ` (${order.couponCode})` : ''}</span>
                      <strong>−{formatLKRWhole(order.discountAmount || 0)}</strong>
                    </div>
                  ) : null}
                  {(order.extraFeeAmount || 0) > 0 ? (
                    <div className="confirm-line-item">
                      <span>{order.extraFeeLabel || 'Fee'}</span>
                      <strong>{formatLKRWhole(order.extraFeeAmount || 0)}</strong>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {order.attendees && order.attendees.length > 0 ? (
            <div className="confirm-section">
              <p className="confirm-section-label">{isHolderView ? 'Your pass' : `Your passes (${passCount})`}</p>
              {orderPassMix.mixed && !isLiterary ? (
                <p className="confirm-hint" style={{ marginTop: 0, marginBottom: '0.75rem', textAlign: 'left' }}>
                  Mixed ticket types: solo-room QRs use the event color; Both Rooms QRs are gold.
                </p>
              ) : null}
              {(order.attendees || []).map((a) => {
                const ticketTheme = resolvePassTheme(event, a.ticketName);
                const qrValue = (a.qrToken || '').trim() || `order:${order.id}:pass:${a.id}`;
                return (
                <div key={a.id} className="confirm-pass">
                  {a.ticketName ? (
                    <div className="confirm-pass-tier" style={isLiterary ? undefined : { color: ticketTheme.primary }}>
                      {a.ticketName}
                      {ticketTheme.bothRooms ? ' · Best value' : ''}
                    </div>
                  ) : null}
                  <h3 className="confirm-pass-name">{a.fullName}</h3>
                  <p className="confirm-pass-email">{a.email}</p>
                  <div
                    className="confirm-qr-wrap"
                    style={
                      isLiterary
                        ? undefined
                        : { borderColor: ticketTheme.primary, boxShadow: `inset 0 0 0 1px ${ticketTheme.primary}22` }
                    }
                  >
                    <QRCodeCanvas
                      id={`ticket-qr-${a.id}`}
                      value={qrValue}
                      size={168}
                      bgColor="#ffffff"
                      fgColor={ticketTheme.qrFg}
                      level="H"
                      includeMargin={false}
                    />
                  </div>
                  <span className={`confirm-status ${a.checkedInAt ? 'is-done' : 'is-ready'}`}>
                    {a.checkedInAt ? 'Checked in' : 'Ready for check-in'}
                  </span>
                  <div className="confirm-pass-actions">
                    <button
                      type="button"
                      className="confirm-btn confirm-btn-primary"
                      style={
                        isLiterary
                          ? undefined
                          : { background: ticketTheme.primary, color: ticketTheme.buttonText }
                      }
                      onClick={() => downloadAttendeeTicket(a)}
                    >
                      <Download className="h-4 w-4" />
                      {say('Download PDF ticket')}
                    </button>
                  </div>
                </div>
              );
              })}
              <p className="confirm-hint">Keep this page bookmarked. Staff will scan your QR at the door.</p>
            </div>
          ) : null}

          <div className="confirm-desktop-actions">
            {passCount > 0 ? (
              <button type="button" className="confirm-btn confirm-btn-primary" onClick={downloadAll}>
                <Download className="h-4 w-4" />
                {say(passCount > 1 ? 'Download all tickets' : 'Download ticket PDF')}
              </button>
            ) : null}
            <Link to={`/e/${event.slug}`} className="confirm-btn confirm-btn-secondary">
              View event page
            </Link>
          </div>
        </motion.div>
      </div>

      {passCount > 0 ? (
        <div className="confirm-dock">
          <div className="confirm-dock-inner">
            <button type="button" className="confirm-btn confirm-btn-primary" onClick={downloadAll}>
              <Download className="h-4 w-4" />
              {say(passCount > 1 ? 'Download all tickets' : 'Download ticket PDF')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};
