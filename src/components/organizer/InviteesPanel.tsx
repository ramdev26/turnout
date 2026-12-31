import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { format } from 'date-fns';
import { api, toApiUrl } from '../../api/client';
import type { Ticket } from '../../types';
import type { CreateThemeUI } from '../../themes/eventThemes';
import {
  accentButtonStyleFor,
  cardMutedStyleFor,
  cardStyleFor,
  fieldClassFor,
  fieldStyleFor,
} from '../../themes/flowUi';
import { FlowAlert, FlowButton, FlowInput, FlowLabel } from '../flow/FlowPrimitives';
import { TurnoutSelect } from '../ui/TurnoutSelect';
import { formatApiError } from '../../utils/apiError';
import { cn } from '../../utils/cn';
import { absoluteAppUrl } from '../../lib/publicAppUrl';
import { TURNOUT_BRAND } from '../../themes/brandColors';
import { buildZipStore, dataUrlToUint8Array } from '../../utils/zipStore';
import { createPortal } from 'react-dom';

const SAMPLE_INVITEE_CSV = `id,name,email,phone,quantity,passReason
TMBCC0001,Jane Perera,jane@example.com,+94771234567,1,DJ guest list
TMBCC0002,Kasun Fernando,,,2,Guest
TMBCC0003,Nimali Silva,nimali@example.com,,1,Influencer
`;

function downloadSampleInviteeCsv() {
  const blob = new Blob([SAMPLE_INVITEE_CSV], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'vip-invitees-sample.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function safePassFileName(passId: string | null | undefined, fallback: string): string {
  const raw = (passId || fallback || 'pass').trim().toUpperCase();
  const cleaned = raw.replace(/[^A-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return `${cleaned || 'pass'}.png`;
}

type PassLinkPayload = {
  url: string;
  shortUrl: string;
  invitee: {
    id: string;
    fullName: string;
    email: string;
    qrToken: string;
    passId?: string | null;
    ticketName: string;
  };
  event: {
    title: string;
    date?: string | null;
    location: string;
    bannerUrl?: string;
  };
};
export type VipInvitee = {
  id: string;
  orderId: string;
  ticketId: string;
  ticketName: string;
  fullName: string;
  email: string;
  phone?: string | null;
  qrToken: string;
  passId?: string | null;
  checkedInAt?: string | null;
  createdAt: string;
};

type BulkRow = {
  fullName: string;
  email?: string;
  phone?: string;
  passId?: string;
  quantity?: number;
  passReason?: string;
};

type BulkResultRow = {
  fullName: string;
  email: string;
  passId?: string | null;
  ok: boolean;
  error?: string;
  attendeeId?: string;
  qrToken?: string | null;
  emailSent?: boolean;
};

type Props = {
  eventId: string;
  ui: CreateThemeUI;
  onFeedback?: (msg: string) => void;
  onError?: (msg: string) => void;
};

function parseInviteCsv(text: string): { rows: BulkRow[]; errors: string[] } {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { rows: [], errors: ['File is empty.'] };

  const split = (line: string) => {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
        continue;
      }
      if (ch === ',' && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  };

  const headerCells = split(lines[0]).map((c) => c.toLowerCase().trim());
  const looksLikeHeader =
    headerCells.some((c) => c.includes('name')) ||
    headerCells.some((c) => c === 'id' || c.includes('pass'));

  const start = looksLikeHeader ? 1 : 0;
  const findIdx = (...preds: Array<(c: string) => boolean>) =>
    looksLikeHeader ? headerCells.findIndex((c) => preds.some((p) => p(c))) : -1;

  const idIdx = looksLikeHeader
    ? findIdx((c) => c === 'id' || c === 'pass id' || c === 'passid' || c === 'code')
    : -1;
  const nameIdx = looksLikeHeader
    ? Math.max(
        0,
        findIdx(
          (c) => c === 'name' || c === 'full name' || c === 'fullname' || c === 'first name',
          (c) => c.includes('name') && !c.includes('file')
        )
      )
    : 0;
  const emailIdx = looksLikeHeader
    ? findIdx((c) => c === 'email' || c === 'e-mail', (c) => c.includes('mail'))
    : 1;
  const phoneIdx = looksLikeHeader
    ? findIdx((c) => c === 'phone' || c === 'mobile' || c === 'phone number', (c) => c.includes('phone') || c.includes('mobile'))
    : 2;
  const qtyIdx = looksLikeHeader
    ? findIdx(
        (c) => c === 'quantity' || c === 'qty' || c === 'tickets' || c === 'number of tickets',
        (c) => c.includes('ticket') && c.includes('number')
      )
    : -1;
  const reasonIdx = looksLikeHeader
    ? findIdx((c) => c === 'pass reason' || c === 'reason' || c === 'passreason', (c) => c.includes('reason'))
    : -1;

  const rows: BulkRow[] = [];
  const errors: string[] = [];
  const seenEmails = new Set<string>();
  const seenIds = new Set<string>();

  for (let i = start; i < lines.length; i++) {
    const cells = split(lines[i]);
    const fullName = (cells[nameIdx] || '').trim();
    const email = emailIdx >= 0 ? (cells[emailIdx] || '').trim().toLowerCase() : '';
    const phone = phoneIdx >= 0 ? (cells[phoneIdx] || '').trim() : '';
    const passId = idIdx >= 0 ? (cells[idIdx] || '').trim().toUpperCase().replace(/\s+/g, '') : '';
    const qtyRaw = qtyIdx >= 0 ? (cells[qtyIdx] || '').trim() : '';
    const quantity = qtyRaw ? Math.max(1, Math.min(20, Number(qtyRaw) || 1)) : 1;
    const passReason = reasonIdx >= 0 ? (cells[reasonIdx] || '').trim() : '';

    if (!fullName && !email && !passId) continue;
    if (!fullName) {
      errors.push(`Row ${i + 1}: name is required.`);
      continue;
    }
    if (!email && !passId) {
      errors.push(`Row ${i + 1}: provide an email or pass ID.`);
      continue;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push(`Row ${i + 1}: invalid email (${email}).`);
      continue;
    }
    if (email && seenEmails.has(email)) {
      errors.push(`Row ${i + 1}: duplicate email (${email}).`);
      continue;
    }
    if (passId) {
      if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(passId)) {
        errors.push(`Row ${i + 1}: invalid pass ID (${passId}).`);
        continue;
      }
      if (seenIds.has(passId)) {
        errors.push(`Row ${i + 1}: duplicate pass ID (${passId}).`);
        continue;
      }
      seenIds.add(passId);
    }
    if (email) seenEmails.add(email);
    rows.push({
      fullName,
      email: email || undefined,
      phone: phone || undefined,
      passId: passId || undefined,
      quantity,
      passReason: passReason || undefined,
    });
  }

  return { rows, errors };
}

export function InviteesPanel({ eventId, ui, onFeedback, onError }: Props) {
  const cardStyle = cardStyleFor(ui);
  const cardMutedStyle = cardMutedStyleFor(ui);
  const fieldClass = fieldClassFor(ui);
  const fieldStyle = fieldStyleFor(ui);
  const accentBtn = accentButtonStyleFor(ui);
  const solidPanelBg = ui.isDark ? TURNOUT_BRAND.teal900 : '#ffffff';
  const solidMutedBg = ui.isDark ? TURNOUT_BRAND.teal800 : '#f4f4f5';
  const solidPanelStyle: React.CSSProperties = {
    backgroundColor: solidPanelBg,
    borderColor: ui.borderColor,
    color: ui.text,
  };
  const solidMutedStyle: React.CSSProperties = {
    backgroundColor: solidMutedBg,
    borderColor: ui.borderColor,
  };

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ticketId, setTicketId] = useState('');
  const [invitees, setInvitees] = useState<VipInvitee[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [passBusyId, setPassBusyId] = useState<string | null>(null);
  const [passCard, setPassCard] = useState<PassLinkPayload | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [passId, setPassId] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  const [downloadingQr, setDownloadingQr] = useState(false);

  const [pendingRows, setPendingRows] = useState<BulkRow[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [lastResults, setLastResults] = useState<BulkResultRow[] | null>(null);
  const [fileLabel, setFileLabel] = useState<string | null>(null);

  const ticketOptions = useMemo(
    () =>
      tickets.map((t) => ({
        value: t.id,
        label: `${t.name} · ${Math.max(0, t.quantity - t.sold)} left`,
      })),
    [tickets]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ticketsRes, inviteesRes] = await Promise.all([
        api.get<{ tickets: Ticket[] }>(`/api/events/${eventId}/tickets?includeInactive=1`),
        api.get<{ invitees: VipInvitee[] }>(`/api/events/${eventId}/invitees`),
      ]);
      const list = ticketsRes.tickets || [];
      setTickets(list);
      setInvitees(inviteesRes.invitees || []);
      setTicketId((prev) => {
        if (prev && list.some((t) => t.id === prev)) return prev;
        const available = list.find((t) => t.quantity - t.sold > 0) || list[0];
        return available?.id || '';
      });
    } catch (e) {
      onError?.(formatApiError(e, 'Could not load invitees'));
    } finally {
      setLoading(false);
    }
  }, [eventId, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const onFile = async (file: File | null) => {
    if (!file) return;
    setFileLabel(file.name);
    setLastResults(null);
    try {
      const text = await file.text();
      const { rows, errors } = parseInviteCsv(text);
      setPendingRows(rows);
      setParseErrors(errors);
      if (rows.length === 0 && errors.length === 0) {
        onError?.('No invitee rows found in that file.');
      }
    } catch {
      onError?.('Could not read that CSV file.');
    }
  };

  const addSingleToQueue = () => {
    const name = fullName.trim();
    const em = email.trim().toLowerCase();
    const id = passId.trim().toUpperCase().replace(/\s+/g, '');
    if (!name) {
      onError?.('Name is required.');
      return;
    }
    if (!em && !id) {
      onError?.('Provide an email or a pass ID (e.g. TMBCC0001).');
      return;
    }
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      onError?.('Enter a valid email address, or leave email blank for QR-only.');
      return;
    }
    if (id && !/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(id)) {
      onError?.('Pass ID must be 2–32 characters (letters, numbers, _ or -).');
      return;
    }
    if (em && pendingRows.some((r) => r.email === em)) {
      onError?.('That email is already in the queue.');
      return;
    }
    if (id && pendingRows.some((r) => (r.passId || '').toUpperCase() === id)) {
      onError?.('That pass ID is already in the queue.');
      return;
    }
    setPendingRows((prev) => [
      ...prev,
      {
        fullName: name,
        email: em || undefined,
        phone: phone.trim() || undefined,
        passId: id || undefined,
        quantity: 1,
      },
    ]);
    setFullName('');
    setEmail('');
    setPhone('');
    setPassId('');
    setLastResults(null);
  };

  const issuePasses = async () => {
    if (!ticketId) {
      onError?.('Select a ticket type for VIP passes.');
      return;
    }
    if (pendingRows.length === 0) {
      onError?.('Add at least one invitee or upload a CSV.');
      return;
    }
    setSending(true);
    setLastResults(null);
    try {
      const res = await api.post<{
        created: number;
        failed: number;
        emailed: number;
        results: BulkResultRow[];
      }>(`/api/events/${eventId}/invitees/bulk`, {
        ticketId,
        sendEmail,
        invitees: pendingRows,
      });
      setLastResults(res.results || []);
      const created = res.created || 0;
      const emailed = res.emailed || 0;
      const failed = res.failed || 0;
      if (created > 0) {
        onFeedback?.(
          `Issued ${created} VIP pass${created === 1 ? '' : 'es'}` +
            (sendEmail ? ` · ${emailed} email${emailed === 1 ? '' : 's'} sent` : '') +
            (failed ? ` · ${failed} failed` : '')
        );
        setPendingRows([]);
        setParseErrors([]);
        setFileLabel(null);
        await load();
      } else {
        onError?.(failed ? `Could not issue passes (${failed} failed).` : 'No passes were created.');
      }
    } catch (e) {
      onError?.(formatApiError(e, 'Could not issue VIP passes'));
    } finally {
      setSending(false);
    }
  };

  const resend = async (invitee: VipInvitee) => {
    setResendingId(invitee.id);
    try {
      await api.post(`/api/events/${eventId}/invitees/${invitee.id}/resend`, {});
      onFeedback?.(`VIP pass re-sent to ${invitee.email}`);
    } catch (e) {
      onError?.(formatApiError(e, 'Could not resend VIP pass'));
    } finally {
      setResendingId(null);
    }
  };

  const cancelInvitation = async (invitee: VipInvitee) => {
    const ok = window.confirm(
      `Cancel invitation for ${invitee.fullName} (${invitee.email})?\n\nThis removes their VIP pass and deletes them from the attendee list.`
    );
    if (!ok) return;
    setCancellingId(invitee.id);
    try {
      // Prefer POST /cancel — more reliable than DELETE across proxies.
      await api.post(`/api/events/${eventId}/invitees/${invitee.id}/cancel`, {});
      setInvitees((prev) => prev.filter((i) => i.id !== invitee.id));
      if (passCard?.invitee.id === invitee.id) setPassCard(null);
      onFeedback?.(`Cancelled invitation for ${invitee.fullName}. Removed from attendee list.`);
      try {
        await load();
      } catch {
        // List already updated locally; ticket refresh is best-effort.
      }
    } catch (e) {
      onError?.(formatApiError(e, 'Could not cancel invitation'));
    } finally {
      setCancellingId(null);
    }
  };

  const fetchPassLink = async (invitee: VipInvitee): Promise<PassLinkPayload> => {
    const res = await api.get<PassLinkPayload>(`/api/events/${eventId}/invitees/${invitee.id}/pass-link`);
    return {
      ...res,
      url: absoluteAppUrl(res.url),
      shortUrl: absoluteAppUrl(res.shortUrl || res.url),
    };
  };

  const viewPassCard = async (invitee: VipInvitee) => {
    setPassBusyId(invitee.id);
    try {
      const payload = await fetchPassLink(invitee);
      setPassCard(payload);
    } catch (e) {
      onError?.(formatApiError(e, 'Could not load VIP pass card'));
    } finally {
      setPassBusyId(null);
    }
  };

  const copyPassLink = async (invitee: VipInvitee) => {
    setPassBusyId(invitee.id);
    try {
      const payload = await fetchPassLink(invitee);
      const link = payload.shortUrl || payload.url;
      await navigator.clipboard.writeText(link);
      onFeedback?.(`Pass link copied for ${invitee.fullName}`);
    } catch (e) {
      onError?.(formatApiError(e, 'Could not copy pass link'));
    } finally {
      setPassBusyId(null);
    }
  };

  const downloadQrZip = async () => {
    if (invitees.length < 1) {
      onError?.('No VIP passes to download yet.');
      return;
    }
    setDownloadingQr(true);
    try {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const files: { name: string; data: Uint8Array }[] = [];
      const usedNames = new Set<string>();
      for (const inv of invitees) {
        const canvas = document.getElementById(`vip-qr-${inv.id}`) as HTMLCanvasElement | null;
        if (!canvas) continue;
        const dataUrl = canvas.toDataURL('image/png');
        const data = await dataUrlToUint8Array(dataUrl);
        let name = safePassFileName(inv.passId, inv.id);
        if (usedNames.has(name)) {
          name = safePassFileName(`${inv.passId || inv.id}-${inv.id.slice(-4)}`, inv.id);
        }
        usedNames.add(name);
        files.push({ name, data });
      }
      if (files.length < 1) {
        onError?.('Could not render QR images. Refresh and try again.');
        return;
      }
      const zip = buildZipStore(files);
      const url = URL.createObjectURL(zip);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vip-pass-qr-event-${eventId}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onFeedback?.(`Downloaded ${files.length} QR file${files.length === 1 ? '' : 's'} named by pass ID`);
    } catch (e) {
      onError?.(formatApiError(e, 'Could not download QR zip'));
    } finally {
      setDownloadingQr(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm" style={{ color: ui.textMuted }}>
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading invitees…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border p-4 sm:p-5" style={cardMutedStyle}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold" style={{ color: ui.text }}>
              <Sparkles className="h-4 w-4" style={{ color: ui.accent }} />
              VIP pass generator
            </h3>
            <p className="mt-1 max-w-2xl text-sm" style={{ color: ui.textMuted }}>
              Bulk-upload guests from a pass list (with sheet IDs like TMBCC0001), generate complimentary check-in QR
              passes, download QR PNGs named by ID, and optionally email a VIP card.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <FlowButton variant="secondary" onClick={() => void load()} className="shrink-0">
              <RefreshCw className="h-4 w-4" />
              Refresh
            </FlowButton>
            {invitees.length > 0 ? (
              <FlowButton
                variant="secondary"
                onClick={() => void downloadQrZip()}
                disabled={downloadingQr}
                className="shrink-0"
              >
                {downloadingQr ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Download QR zip
              </FlowButton>
            ) : null}
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <FlowLabel>Pass ticket type</FlowLabel>
            <TurnoutSelect
              value={ticketId}
              onChange={setTicketId}
              options={ticketOptions}
              placeholder={tickets.length ? 'Select ticket' : 'No tickets yet'}
              disabled={!tickets.length}
              tone={ui.isDark ? 'dark' : 'light'}
            />
            <p className="mt-1 text-xs" style={{ color: ui.textSubtle }}>
              Uses a complimentary seat from this ticket type.
            </p>
          </div>
          <label className="mt-6 flex cursor-pointer items-center gap-2 text-sm font-medium" style={{ color: ui.text }}>
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(e) => setSendEmail(e.target.checked)}
              className="h-4 w-4 rounded border"
            />
            Email VIP card with check-in QR after generating
          </label>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border p-4 sm:p-5" style={cardStyle}>
          <h4 className="flex items-center gap-2 text-sm font-bold" style={{ color: ui.text }}>
            <UserPlus className="h-4 w-4" />
            Add one invitee
          </h4>
          <div className="mt-3 space-y-3">
            <div>
              <FlowLabel>Pass ID (optional)</FlowLabel>
              <FlowInput
                value={passId}
                onChange={(e) => setPassId(e.target.value.toUpperCase())}
                placeholder="TMBCC0001"
                className={cn(fieldClass, 'font-mono tracking-wide')}
                style={fieldStyle}
              />
              <p className="mt-1 text-[11px]" style={{ color: ui.textSubtle }}>
                Used as the QR download filename. Email can be blank for QR-only passes.
              </p>
            </div>
            <div>
              <FlowLabel>Full name</FlowLabel>
              <FlowInput
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Guest name"
                className={fieldClass}
                style={fieldStyle}
              />
            </div>
            <div>
              <FlowLabel>Email (optional if Pass ID set)</FlowLabel>
              <FlowInput
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="guest@email.com"
                className={fieldClass}
                style={fieldStyle}
              />
            </div>
            <div>
              <FlowLabel>Phone (optional)</FlowLabel>
              <FlowInput
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+94…"
                className={fieldClass}
                style={fieldStyle}
              />
            </div>
            <FlowButton variant="secondary" onClick={addSingleToQueue} className="w-full">
              Add to queue
            </FlowButton>
          </div>
        </div>

        <div className="rounded-2xl border p-4 sm:p-5" style={cardStyle}>
          <h4 className="flex items-center gap-2 text-sm font-bold" style={{ color: ui.text }}>
            <Upload className="h-4 w-4" />
            Bulk CSV upload
          </h4>
          <p className="mt-1 text-xs" style={{ color: ui.textMuted }}>
            Columns:{' '}
            <span className="font-mono">id, name, email, phone, quantity, passReason</span>. Email optional when{' '}
            <span className="font-mono">id</span> is set. Matches pass-list sheets (e.g. TMBCC0001).
          </p>
          <button
            type="button"
            onClick={downloadSampleInviteeCsv}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold"
            style={{ borderColor: ui.borderColor, color: ui.text }}
          >
            <Download className="h-3.5 w-3.5" />
            Download sample CSV
          </button>
          <label
            className="mt-3 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center transition hover:opacity-90"
            style={{ ...cardMutedStyle, color: ui.textMuted }}
          >
            <Upload className="h-6 w-6" style={{ color: ui.accent }} />
            <span className="text-sm font-semibold" style={{ color: ui.text }}>
              {fileLabel || 'Choose CSV file'}
            </span>
            <span className="text-xs">or click to browse</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void onFile(e.target.files?.[0] || null)}
            />
          </label>
          {parseErrors.length > 0 ? (
            <div className="mt-3 max-h-28 overflow-y-auto rounded-lg border p-2 text-xs" style={cardMutedStyle}>
              {parseErrors.slice(0, 8).map((err) => (
                <p key={err} style={{ color: '#b45309' }}>
                  {err}
                </p>
              ))}
              {parseErrors.length > 8 ? (
                <p style={{ color: ui.textMuted }}>…and {parseErrors.length - 8} more</p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="rounded-2xl border p-4 sm:p-5" style={cardStyle}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="flex items-center gap-2 text-sm font-bold" style={{ color: ui.text }}>
              <Users className="h-4 w-4" />
              Queue · {pendingRows.length} guest{pendingRows.length === 1 ? '' : 's'}
            </h4>
            <p className="mt-0.5 text-xs" style={{ color: ui.textMuted }}>
              Review the list, then generate QR passes{sendEmail ? ' and send VIP cards' : ''}.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingRows.length > 0 ? (
              <FlowButton
                variant="secondary"
                onClick={() => {
                  setPendingRows([]);
                  setParseErrors([]);
                  setFileLabel(null);
                }}
                disabled={sending}
              >
                Clear
              </FlowButton>
            ) : null}
            <button
              type="button"
              disabled={sending || pendingRows.length === 0 || !ticketId}
              onClick={() => void issuePasses()}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold disabled:opacity-50"
              style={accentBtn}
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {sending ? 'Issuing…' : `Generate${sendEmail ? ' & send' : ''} VIP passes`}
            </button>
          </div>
        </div>

        {pendingRows.length > 0 ? (
          <div className="mt-3 max-h-48 overflow-y-auto rounded-xl border" style={cardMutedStyle}>
            <table className="w-full text-left text-sm">
              <thead>
                <tr style={{ color: ui.textSubtle }}>
                  <th className="px-3 py-2 font-semibold">ID</th>
                  <th className="px-3 py-2 font-semibold">Name</th>
                  <th className="px-3 py-2 font-semibold">Email</th>
                  <th className="px-3 py-2 font-semibold">Qty</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {pendingRows.map((row, idx) => (
                  <tr
                    key={`${row.passId || row.email || row.fullName}-${idx}`}
                    className="border-t"
                    style={{ borderColor: ui.borderColor, color: ui.text }}
                  >
                    <td className="px-3 py-2 font-mono text-xs font-semibold">{row.passId || '—'}</td>
                    <td className="px-3 py-2 font-medium">{row.fullName}</td>
                    <td className="px-3 py-2" style={{ color: ui.textMuted }}>
                      {row.email || 'QR only'}
                    </td>
                    <td className="px-3 py-2">{row.quantity && row.quantity > 1 ? row.quantity : 1}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        className="text-xs font-semibold"
                        style={{ color: ui.textMuted }}
                        onClick={() => setPendingRows((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 text-sm" style={{ color: ui.textMuted }}>
            Queue is empty. Add guests manually or upload a CSV.
          </p>
        )}

        {lastResults ? (
          <div className="mt-3 space-y-1.5">
            {lastResults.map((r) => (
              <div
                key={`${r.email}-${r.ok ? 'ok' : 'fail'}`}
                className="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
                style={cardMutedStyle}
              >
                {r.ok ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                ) : (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                )}
                <div>
                  <span className="font-semibold" style={{ color: ui.text }}>
                    {r.passId ? `${r.passId} · ` : ''}
                    {r.fullName}
                  </span>{' '}
                  <span style={{ color: ui.textMuted }}>({r.email || 'QR only'})</span>
                  <div style={{ color: r.ok ? ui.textMuted : '#b91c1c' }}>
                    {r.ok ? (r.emailSent ? 'Pass created · email sent' : 'Pass created') : r.error || 'Failed'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Off-screen QR canvases for zip download (filenames use pass ID). */}
      <div className="pointer-events-none fixed -left-[9999px] top-0 h-0 w-0 overflow-hidden opacity-0" aria-hidden>
        {invitees.map((inv) => (
          <QRCodeCanvas key={`vip-qr-${inv.id}`} id={`vip-qr-${inv.id}`} value={inv.qrToken} size={512} includeMargin />
        ))}
      </div>

      <div className="rounded-2xl border p-4 sm:p-5" style={cardStyle}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="flex items-center gap-2 text-sm font-bold" style={{ color: ui.text }}>
            <Mail className="h-4 w-4" />
            Issued VIP invitees · {invitees.length}
          </h4>
          {invitees.length > 0 ? (
            <button
              type="button"
              disabled={downloadingQr}
              onClick={() => void downloadQrZip()}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50"
              style={{ ...cardMutedStyle, color: ui.text }}
            >
              {downloadingQr ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              Download QR zip by ID
            </button>
          ) : null}
        </div>
        {invitees.length === 0 ? (
          <div className="mt-3">
            <FlowAlert variant="info">No VIP invitees yet. Generate passes above to see them here.</FlowAlert>
          </div>
        ) : (
          <div className="mt-3 divide-y rounded-xl border" style={{ ...cardMutedStyle, borderColor: ui.borderColor }}>
            {invitees.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold" style={{ color: ui.text }}>
                    {inv.passId ? (
                      <span className="mr-2 font-mono text-xs font-bold" style={{ color: ui.accent }}>
                        {inv.passId}
                      </span>
                    ) : null}
                    {inv.fullName}
                  </p>
                  <p className="truncate text-xs" style={{ color: ui.textMuted }}>
                    {inv.email?.endsWith('@pass.turnout.local') ? 'QR only' : inv.email}
                    {inv.ticketName ? ` · ${inv.ticketName}` : ''}
                    {inv.checkedInAt ? ' · Checked in' : ''}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={passBusyId === inv.id || cancellingId === inv.id}
                    onClick={() => void viewPassCard(inv)}
                    className={cn(
                      'inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50'
                    )}
                    style={{ ...cardStyle, color: ui.text }}
                  >
                    {passBusyId === inv.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="h-3.5 w-3.5" />
                    )}
                    View card
                  </button>
                  <button
                    type="button"
                    disabled={passBusyId === inv.id || cancellingId === inv.id}
                    onClick={() => void copyPassLink(inv)}
                    className={cn(
                      'inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50'
                    )}
                    style={{ ...cardStyle, color: ui.text }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy link
                  </button>
                  <button
                    type="button"
                    disabled={resendingId === inv.id || cancellingId === inv.id}
                    onClick={() => void resend(inv)}
                    className={cn(
                      'inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50'
                    )}
                    style={{ ...cardStyle, color: ui.text }}
                  >
                    {resendingId === inv.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Resend card
                  </button>
                  <button
                    type="button"
                    disabled={cancellingId === inv.id || resendingId === inv.id}
                    onClick={() => void cancelInvitation(inv)}
                    className={cn(
                      'inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50'
                    )}
                    style={{ borderColor: 'rgba(185,28,28,0.35)', color: '#b91c1c', background: 'rgba(254,226,226,0.35)' }}
                  >
                    {cancellingId === inv.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    Cancel invitation
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {passCard
        ? createPortal(
            <div className="fixed inset-0 z-[80] flex items-end justify-center p-0 sm:items-center sm:p-4">
              <button
                type="button"
                aria-label="Close VIP pass card"
                className="absolute inset-0 bg-black/60"
                onClick={() => setPassCard(null)}
              />
              <div
                role="dialog"
                aria-modal="true"
                aria-label="VIP pass card"
                className="relative z-10 max-h-[min(92vh,800px)] w-full max-w-md overflow-y-auto rounded-t-2xl border shadow-2xl sm:rounded-2xl"
                style={solidPanelStyle}
              >
                {passCard.event.bannerUrl ? (
                  <img
                    src={
                      passCard.event.bannerUrl.startsWith('http')
                        ? passCard.event.bannerUrl
                        : toApiUrl(passCard.event.bannerUrl)
                    }
                    alt=""
                    className="h-28 w-full object-cover"
                  />
                ) : null}
                <div className="space-y-4 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p
                        className="text-[11px] font-bold uppercase tracking-[0.14em]"
                        style={{ color: ui.accent }}
                      >
                        VIP Invite
                      </p>
                      <h3 className="mt-1 text-lg font-bold" style={{ color: ui.text }}>
                        {passCard.event.title || 'Event pass'}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPassCard(null)}
                      className="rounded-lg p-1.5"
                      style={{ color: ui.textMuted }}
                      aria-label="Close"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="rounded-xl border p-4 text-center" style={solidMutedStyle}>
                    <p className="text-sm font-bold" style={{ color: ui.text }}>
                      {passCard.invitee.fullName}
                    </p>
                    <p className="text-xs" style={{ color: ui.textMuted }}>
                      {passCard.invitee.ticketName || 'VIP Pass'} · {passCard.invitee.email}
                    </p>
                    <div className="mx-auto mt-4 inline-flex rounded-xl bg-white p-3">
                      <QRCodeCanvas
                        value={passCard.invitee.qrToken}
                        size={168}
                        bgColor="#ffffff"
                        fgColor="#0c1f24"
                        level="H"
                        includeMargin={false}
                      />
                    </div>
                    <p
                      className="mt-2 text-[11px] font-semibold uppercase tracking-wide"
                      style={{ color: ui.textSubtle }}
                    >
                      Show this code at the door
                    </p>
                  </div>

                  <div className="space-y-1.5 text-sm" style={{ color: ui.textMuted }}>
                    {passCard.event.date ? (
                      <p>
                        <span className="font-semibold" style={{ color: ui.text }}>
                          When ·{' '}
                        </span>
                        {format(new Date(passCard.event.date), 'EEE, d MMM yyyy · h:mm a')}
                      </p>
                    ) : null}
                    {passCard.event.location ? (
                      <p>
                        <span className="font-semibold" style={{ color: ui.text }}>
                          Where ·{' '}
                        </span>
                        {passCard.event.location}
                      </p>
                    ) : null}
                  </div>

                  <div className="rounded-xl border p-3" style={solidMutedStyle}>
                    <p
                      className="text-[11px] font-semibold uppercase tracking-wide"
                      style={{ color: ui.textSubtle }}
                    >
                      Shareable link
                    </p>
                    <p className="mt-1 break-all text-xs" style={{ color: ui.text }}>
                      {passCard.shortUrl || passCard.url}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(passCard.shortUrl || passCard.url).then(
                          () => onFeedback?.('Pass link copied'),
                          () => onError?.('Could not copy link')
                        );
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold"
                      style={{ ...solidMutedStyle, color: ui.text }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy link
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const link = passCard.shortUrl || passCard.url;
                        const text = `Your VIP pass for ${passCard.event.title || 'the event'}: ${link}`;
                        window.open(
                          `https://wa.me/?text=${encodeURIComponent(text)}`,
                          '_blank',
                          'noopener,noreferrer'
                        );
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold"
                      style={accentBtn}
                    >
                      Share on WhatsApp
                    </button>
                    <a
                      href={passCard.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold"
                      style={{ ...solidMutedStyle, color: ui.text }}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open guest pass page
                    </a>
                  </div>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
