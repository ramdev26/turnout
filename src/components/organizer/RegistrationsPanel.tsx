import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Mail, MessageSquare, RefreshCw, X } from 'lucide-react';
import { api } from '../../api/client';
import type { Registration, RegistrationStatus } from '../../types';
import { formatApiError } from '../../utils/apiError';
import { formatEventWhen } from '../../utils/eventTime';
import type { CreateThemeUI } from '../../themes/eventThemes';
import { accentButtonStyleFor, cardMutedStyleFor } from '../../themes/flowUi';
import { FlowAlert } from '../flow/FlowPrimitives';
import { AttachedFileButton } from './AttachedFileButton';

type ListResponse = {
  registrations: Registration[];
  counts: Record<RegistrationStatus, number>;
  tickets: { id: string; name: string; quantity: number; sold: number }[];
  hasMore: boolean;
  canDecide: boolean;
};

type MessageResult = 'sent' | 'already_sent' | 'failed' | 'not_configured';
type DecisionResponse = { registration: Registration; email: MessageResult; sms?: MessageResult };

type Props = {
  eventId: string;
  ui: CreateThemeUI;
  onPendingCountChange?: (count: number) => void;
  onApproved?: () => void;
};

const FILTERS: { id: RegistrationStatus; label: string; empty: string }[] = [
  { id: 'pending', label: 'Pending', empty: 'No requests are waiting for you.' },
  { id: 'approved', label: 'Approved', empty: 'You have not approved any requests yet.' },
  { id: 'rejected', label: 'Rejected', empty: 'You have not rejected any requests.' },
];

const reached = (result: MessageResult | undefined) => result === 'sent' || result === 'already_sent';

function decisionNotice(action: 'approve' | 'reject', name: string, res: DecisionResponse) {
  if (action === 'reject') {
    return reached(res.email)
      ? { ok: true, text: `${name} was not approved and has been told by email.` }
      : { ok: false, text: `${name} was not approved, but the email did not go out. Try sending it again from Rejected.` };
  }
  if (reached(res.email) && reached(res.sms)) {
    return { ok: true, text: `${name} is approved. The ticket and QR code were sent by email and SMS.` };
  }
  const missed = [reached(res.email) ? '' : 'email', reached(res.sms) ? '' : 'SMS'].filter(Boolean).join(' and ');
  const next = res.sms === 'not_configured' && reached(res.email) ? 'SMS is not set up.' : 'Try sending again from Approved.';
  return { ok: false, text: `${name} is approved and the ticket is issued, but the ${missed} did not go out. ${next}` };
}

export function RegistrationsPanel({ eventId, ui, onPendingCountChange, onApproved }: Props) {
  const [status, setStatus] = useState<RegistrationStatus>('pending');
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(
    async (offset = 0) => {
      setLoading(true);
      try {
        const res = await api.get<ListResponse>(`/api/events/${eventId}/registrations?status=${status}&offset=${offset}`);
        setData((prev) =>
          offset > 0 && prev ? { ...res, registrations: [...prev.registrations, ...res.registrations] } : res
        );
        onPendingCountChange?.(res.counts.pending);
      } catch (e: unknown) {
        setNotice({ ok: false, text: formatApiError(e, 'Could not load registrations') });
      } finally {
        setLoading(false);
      }
    },
    [eventId, status, onPendingCountChange]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (registration: Registration, action: 'approve' | 'reject') => {
    const name = registration.buyerName || registration.buyerEmail;
    if (
      action === 'reject' &&
      registration.approvalStatus === 'pending' &&
      !window.confirm(`Reject ${name}? They will be told by email. This cannot be undone.`)
    ) {
      return;
    }
    setActingId(registration.id);
    setNotice(null);
    try {
      const res = await api.post<DecisionResponse>(`/api/orders/${registration.id}/${action}-registration`, {});
      setNotice(decisionNotice(action, name, res));
      if (action === 'approve') onApproved?.();
    } catch (e: unknown) {
      setNotice({ ok: false, text: formatApiError(e, 'Could not save your decision. Please try again.') });
    } finally {
      setActingId(null);
      await load();
    }
  };

  const filter = FILTERS.find((f) => f.id === status)!;
  const rows = data?.registrations ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter registrations">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={status === f.id}
              onClick={() => {
                if (status === f.id) return;
                setData((prev) => prev && { ...prev, registrations: [], hasMore: false });
                setNotice(null);
                setStatus(f.id);
              }}
              className="rounded-full px-3 py-1.5 text-xs font-bold"
              style={status === f.id ? accentButtonStyleFor(ui) : { background: ui.fieldBg, color: ui.textMuted }}
            >
              {f.label} <span className="tabular-nums opacity-75">{data?.counts[f.id] ?? 0}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
          style={{ borderColor: ui.borderColor, color: ui.text }}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {data?.tickets.length ? (
        <p className="text-xs" style={{ color: ui.textMuted }}>
          {data.tickets.map((t) => `${t.name}: ${t.sold} of ${t.quantity} places taken`).join(' · ')}. Pending requests do
          not hold a place.
        </p>
      ) : null}

      {notice ? <FlowAlert variant={notice.ok ? 'success' : 'error'}>{notice.text}</FlowAlert> : null}

      {!loading && data && rows.length === 0 ? <FlowAlert variant="info">{filter.empty}</FlowAlert> : null}

      {rows.map((registration) => (
        <RegistrationCard
          key={registration.id}
          registration={registration}
          ui={ui}
          canDecide={Boolean(data?.canDecide)}
          busy={actingId === registration.id}
          locked={actingId !== null}
          onDecide={(action) => void decide(registration, action)}
        />
      ))}

      {loading ? (
        <p className="flex items-center gap-2 text-sm" style={{ color: ui.textMuted }}>
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading registrations…
        </p>
      ) : data?.hasMore ? (
        <button
          type="button"
          onClick={() => void load(rows.length)}
          className="w-full rounded-xl border px-4 py-2.5 text-sm font-semibold"
          style={{ borderColor: ui.borderColor, color: ui.text }}
        >
          Show more
        </button>
      ) : null}
    </div>
  );
}

const RegistrationCard: React.FC<{
  registration: Registration;
  ui: CreateThemeUI;
  canDecide: boolean;
  busy: boolean;
  locked: boolean;
  onDecide: (action: 'approve' | 'reject') => void;
}> = ({ registration, ui, canDecide, busy, locked, onDecide }) => {
  const { approvalStatus, attendees } = registration;
  const unsent =
    (approvalStatus !== 'pending' && !registration.emailSent) || (approvalStatus === 'approved' && !registration.smsSent);

  return (
    <article className="rounded-xl border p-4" style={cardMutedStyleFor(ui)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold" style={{ color: ui.text }}>
            {registration.buyerName || registration.buyerEmail}
          </h3>
          <p className="mt-0.5 break-words text-sm" style={{ color: ui.textMuted }}>
            {registration.buyerEmail}
            {registration.buyerPhone ? ` · ${registration.buyerPhone}` : ''}
          </p>
          <p className="mt-1 text-xs" style={{ color: ui.textMuted }}>
            {registration.ticketName} × {registration.quantity} · Request #{registration.id}
            {registration.createdAt ? ` · ${formatEventWhen(registration.createdAt)}` : ''}
          </p>
          {registration.decidedAt ? (
            <p className="mt-1 text-xs" style={{ color: ui.textMuted }}>
              {approvalStatus === 'approved' ? 'Approved' : 'Rejected'} {formatEventWhen(registration.decidedAt)}
            </p>
          ) : null}
        </div>

        {approvalStatus === 'pending' && canDecide ? (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={locked}
              onClick={() => onDecide('approve')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
              style={accentButtonStyleFor(ui)}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              Approve
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => onDecide('reject')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300/60 px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
              style={{ color: ui.isDark ? '#fecdd3' : '#be123c' }}
            >
              <X className="h-3.5 w-3.5" />
              Reject
            </button>
          </div>
        ) : null}
      </div>

      {attendees.map((attendee, index) => (
        <div key={index} className="mt-4 border-t pt-3" style={{ borderColor: ui.borderColor }}>
          {attendees.length > 1 || attendee.email !== registration.buyerEmail || attendee.fullName !== registration.buyerName ? (
            <p className="mb-2 text-xs font-semibold" style={{ color: ui.text }}>
              For {attendee.fullName} · {attendee.email}
            </p>
          ) : null}
          {attendee.answers.length > 0 ? (
            <dl className="space-y-2.5">
              {attendee.answers.map((answer) => (
                <div key={answer.key}>
                  <dt className="text-xs" style={{ color: ui.textMuted }}>
                    {answer.label}
                  </dt>
                  <dd className="mt-0.5 whitespace-pre-line break-words text-sm font-medium" style={{ color: ui.text }}>
                    {answer.file ? (
                      <AttachedFileButton eventId={registration.eventId} file={answer.file} ui={ui} />
                    ) : (
                      answer.answer ?? 'Not answered'
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-xs" style={{ color: ui.textMuted }}>
              No questions were asked.
            </p>
          )}
        </div>
      ))}

      {approvalStatus !== 'pending' ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs" style={{ color: ui.textMuted }}>
          <span className="inline-flex items-center gap-1.5">
            <Mail className="h-3.5 w-3.5" />
            {registration.emailSent ? 'Email sent' : 'Email not sent'}
          </span>
          {approvalStatus === 'approved' ? (
            <span className="inline-flex items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5" />
              {registration.smsSent ? 'SMS sent' : 'SMS not sent'}
            </span>
          ) : null}
          {unsent && canDecide ? (
            <button
              type="button"
              disabled={locked}
              onClick={() => onDecide(approvalStatus === 'approved' ? 'approve' : 'reject')}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold disabled:opacity-50"
              style={{ borderColor: ui.borderColor, color: ui.text }}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Send again
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
};
