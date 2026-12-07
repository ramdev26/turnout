import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Filter,
  Info,
  Search,
  X,
} from 'lucide-react';
import { api, toApiUrl } from '../api/client';
import { getAuthToken } from '../api/authToken';
import { formatLKR } from '../utils/money';
import { formatApiError } from '../utils/apiError';
import { OrganizerFlowShell } from '../components/organizer/OrganizerFlowShell';
import { APP_FLOW_UI, FlowAlert, FlowCard, FlowPage } from '../components/flow/FlowPrimitives';
import { organizerMainNav } from '../utils/organizerNav';
import { accentButtonStyleFor, cardMutedStyleFor, fieldClassFor, fieldStyleFor } from '../themes/flowUi';
import { Skeleton } from '../components/ui/Feedback';
import { cn } from '../utils/cn';
import { defaultEarningsDateRange } from '../utils/organizerEarningsMath';

type EventOption = { id: string; title: string; slug: string; date: string | null };

type StatementLine = {
  orderId: string;
  createdAt: string;
  eventId: string;
  eventTitle: string;
  ticketTypes: string;
  ticketCount: number;
  buyerName: string;
  buyerEmail: string;
  couponCode: string | null;
  gross: number;
  platformFee: number;
  payout: number;
};

type StatementPayload = {
  rate: number;
  ratePercent: number;
  organizerName?: string;
  organizerSlug?: string;
  hasCoupons?: boolean;
  filters: {
    from: string | null;
    to: string | null;
    eventIds: string[];
    ticketTypes: string[];
    couponCodes: string[];
    minOrderValue: number;
    q?: string | null;
  };
  totals: {
    qualifyingOrders: number;
    ticketsSold: number;
    gross: number;
    platformFee: number;
    payout: number;
  };
  byEvent: {
    eventId: string;
    eventTitle: string;
    eventDate?: string | null;
    orders: number;
    tickets: number;
    gross: number;
    platformFee: number;
    payout: number;
  }[];
  lines: StatementLine[];
  roundingAdjustment: number | null;
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    sort: string;
    dir: string;
  };
};

type DatePreset = 'today' | 'week' | 'month' | 'lastMonth' | '30' | 'event' | 'custom';

type FilterState = {
  from: string;
  to: string;
  eventIds: string[];
  ticketTypes: string[];
  couponCodes: string[];
  minOrderValue: string;
  q: string;
  sort: string;
  dir: 'asc' | 'desc';
  page: number;
  datePreset: DatePreset;
};

function colomboDateLabel(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Colombo',
      dateStyle: 'medium',
      timeStyle: 'short',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function shortDate(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Colombo',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(`${ymd}T12:00:00+05:30`));
  } catch {
    return ymd;
  }
}

function eventDateLabel(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Colombo',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function buildQuery(filters: FilterState): string {
  const params = new URLSearchParams();
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.eventIds.length) params.set('eventIds', filters.eventIds.join(','));
  if (filters.ticketTypes.length) params.set('ticketTypes', filters.ticketTypes.join(','));
  if (filters.couponCodes.length) params.set('couponCodes', filters.couponCodes.join(','));
  if (filters.minOrderValue.trim() !== '' && filters.minOrderValue !== '0') {
    params.set('minOrderValue', filters.minOrderValue);
  }
  if (filters.q.trim()) params.set('q', filters.q.trim());
  params.set('sort', filters.sort);
  params.set('dir', filters.dir);
  params.set('page', String(filters.page));
  params.set('pageSize', '50');
  return params.toString();
}

const defaultRange = defaultEarningsDateRange();

const initialFilters: FilterState = {
  from: defaultRange.from,
  to: defaultRange.to,
  eventIds: [],
  ticketTypes: [],
  couponCodes: [],
  minOrderValue: '0',
  q: '',
  sort: 'createdAt',
  dir: 'asc',
  page: 1,
  datePreset: '30',
};

type MultiSelectProps = {
  label: string;
  summary: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
  ui: typeof APP_FLOW_UI;
};

function MultiSelectPill({ label, summary, options, selected, onChange, ui }: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const filtered = options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()));

  const toggle = (value: string) => {
    if (selected.includes(value)) onChange(selected.filter((v) => v !== value));
    else onChange([...selected, value]);
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold"
        style={{ borderColor: ui.borderColor, color: ui.text, background: ui.cardBg }}
      >
        {summary}
        <ChevronDown className={cn('h-3.5 w-3.5 transition', open && 'rotate-180')} style={{ color: ui.textMuted }} />
      </button>
      {open ? (
        <div
          className="absolute left-0 z-30 mt-2 w-72 overflow-hidden rounded-xl border shadow-xl"
          style={{ borderColor: ui.borderColor, background: ui.cardBg }}
        >
          <div className="border-b p-2" style={{ borderColor: ui.borderColor }}>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: ui.textMuted }} />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${label.toLowerCase()}…`}
                className="w-full rounded-lg border py-1.5 pl-8 pr-2 text-xs"
                style={{ ...fieldStyleFor(ui), borderColor: ui.borderColor }}
              />
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <p className="px-2 py-3 text-xs" style={{ color: ui.textMuted }}>
                No matches
              </p>
            ) : (
              filtered.map((o) => {
                const on = selected.includes(o.value);
                return (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => toggle(o.value)}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs font-medium hover:opacity-90"
                    style={{ color: ui.text, background: on ? ui.accentSoft : 'transparent' }}
                  >
                    <span
                      className="flex h-4 w-4 items-center justify-center rounded border"
                      style={{ borderColor: on ? ui.accent : ui.borderColor, background: on ? ui.accent : 'transparent' }}
                    >
                      {on ? <Check className="h-3 w-3" style={{ color: ui.accentOn }} /> : null}
                    </span>
                    <span className="min-w-0 truncate">{o.label}</span>
                  </button>
                );
              })
            )}
          </div>
          {selected.length > 0 ? (
            <div className="border-t p-2" style={{ borderColor: ui.borderColor }}>
              <button
                type="button"
                className="text-xs font-semibold"
                style={{ color: ui.textMuted }}
                onClick={() => onChange([])}
              >
                Clear {label.toLowerCase()}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export const OrganizerEarnings: React.FC = () => {
  const ui = APP_FLOW_UI;
  const fieldClass = fieldClassFor(ui);
  const fieldStyle = fieldStyleFor(ui);
  const searchRef = useRef<HTMLInputElement>(null);
  const exportBtnRef = useRef<HTMLButtonElement>(null);

  const [filters, setFilters] = useState<FilterState>(initialFilters);
  const [searchDraft, setSearchDraft] = useState('');
  const [options, setOptions] = useState<{
    events: EventOption[];
    ticketTypes: string[];
    couponCodes: string[];
  } | null>(null);
  const [statement, setStatement] = useState<StatementPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [feeInfoOpen, setFeeInfoOpen] = useState(false);

  const query = useMemo(() => buildQuery(filters), [filters]);

  const loadOptions = useCallback(async () => {
    try {
      const res = await api.get<{
        events: EventOption[];
        ticketTypes: string[];
        couponCodes: string[];
      }>('/api/organizer/earnings/statement/options');
      setOptions({
        events: res.events || [],
        ticketTypes: res.ticketTypes || [],
        couponCodes: res.couponCodes || [],
      });
    } catch (e) {
      console.error(e);
    }
  }, []);

  const loadStatement = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ statement: StatementPayload }>(`/api/organizer/earnings/statement?${query}`);
      setStatement(res.statement);
    } catch (e: unknown) {
      setStatement(null);
      setError(formatApiError(e, 'Could not load earnings statement'));
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setFilters((prev) => {
        if (prev.q === searchDraft) return prev;
        return { ...prev, q: searchDraft, page: 1 };
      });
    }, 250);
    return () => window.clearTimeout(t);
  }, [searchDraft]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.isContentEditable;
      if (e.key === '/' && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if ((e.key === 'e' || e.key === 'E') && !typing) {
        e.preventDefault();
        setExportOpen(true);
        exportBtnRef.current?.focus();
      }
      if (e.key === 'Escape') {
        setExportOpen(false);
        setFiltersOpen(false);
        setFeeInfoOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const patchFilters = (patch: Partial<FilterState>) => {
    setFilters((prev) => ({
      ...prev,
      ...patch,
      page: patch.page != null ? patch.page : 1,
    }));
  };

  const clearFilters = () => {
    const range = defaultEarningsDateRange();
    setSearchDraft('');
    setFilters({
      ...initialFilters,
      from: range.from,
      to: range.to,
      datePreset: '30',
    });
  };

  const applyPreset = (preset: DatePreset) => {
    const tzNow = defaultEarningsDateRange();
    const today = tzNow.to;
    if (preset === 'custom') {
      patchFilters({ datePreset: 'custom' });
      return;
    }
    if (preset === 'today') {
      patchFilters({ datePreset: 'today', from: today, to: today });
      return;
    }
    if (preset === 'week') {
      const d = new Date();
      const day = (d.getDay() + 6) % 7;
      d.setDate(d.getDate() - day);
      const from = defaultEarningsDateRange(d).to;
      patchFilters({ datePreset: 'week', from, to: today });
      return;
    }
    if (preset === 'month') {
      const d = new Date();
      const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
      patchFilters({ datePreset: 'month', from, to: today });
      return;
    }
    if (preset === 'lastMonth') {
      const d = new Date();
      const firstThis = new Date(d.getFullYear(), d.getMonth(), 1);
      const lastPrev = new Date(firstThis.getTime() - 86400000);
      const from = `${lastPrev.getFullYear()}-${String(lastPrev.getMonth() + 1).padStart(2, '0')}-01`;
      const to = `${lastPrev.getFullYear()}-${String(lastPrev.getMonth() + 1).padStart(2, '0')}-${String(
        lastPrev.getDate()
      ).padStart(2, '0')}`;
      patchFilters({ datePreset: 'lastMonth', from, to });
      return;
    }
    if (preset === '30') {
      const range = defaultEarningsDateRange();
      patchFilters({ datePreset: '30', from: range.from, to: range.to });
      return;
    }
    if (preset === 'event' && filters.eventIds.length === 1) {
      patchFilters({ datePreset: 'event', from: '2000-01-01', to: today, eventIds: filters.eventIds });
    }
  };

  const downloadExport = async (format: 'xlsx' | 'csv' | 'pdf') => {
    setExporting(true);
    setExportOpen(false);
    try {
      const token = getAuthToken();
      const url = toApiUrl(`/api/organizer/earnings/statement/export?${query}&format=${format}`);
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] || `turnout-earnings.${format}`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e: unknown) {
      setError(formatApiError(e, 'Could not export statement'));
    } finally {
      setExporting(false);
    }
  };

  const toggleSort = (key: string) => {
    setFilters((prev) => {
      if (prev.sort === key) {
        return { ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' };
      }
      return { ...prev, sort: key, dir: 'asc', page: 1 };
    });
  };

  const empty = !loading && statement && statement.totals.qualifyingOrders === 0;
  const showThisEvent = filters.eventIds.length === 1;

  const eventSummary =
    filters.eventIds.length === 0
      ? 'All events'
      : filters.eventIds.length === 1
        ? options?.events.find((e) => e.id === filters.eventIds[0])?.title || '1 event'
        : `${filters.eventIds.length} events`;

  const ticketSummary =
    filters.ticketTypes.length === 0
      ? 'All ticket types'
      : filters.ticketTypes.length === 1
        ? filters.ticketTypes[0]
        : `${filters.ticketTypes.length} ticket types`;

  const couponSummary =
    filters.couponCodes.length === 0
      ? 'All coupons'
      : filters.couponCodes.length === 1
        ? filters.couponCodes[0] === '__none__'
          ? 'No coupon'
          : filters.couponCodes[0]
        : `${filters.couponCodes.length} coupons`;

  const appliedChips: { key: string; label: string; onClear: () => void }[] = [];
  if (filters.from && filters.to) {
    appliedChips.push({
      key: 'dates',
      label: `${shortDate(filters.from)} – ${shortDate(filters.to)}`,
      onClear: () => applyPreset('30'),
    });
  }
  for (const id of filters.eventIds) {
    const title = options?.events.find((e) => e.id === id)?.title || id;
    appliedChips.push({
      key: `event-${id}`,
      label: title,
      onClear: () => patchFilters({ eventIds: filters.eventIds.filter((x) => x !== id) }),
    });
  }
  for (const t of filters.ticketTypes) {
    appliedChips.push({
      key: `ticket-${t}`,
      label: t,
      onClear: () => patchFilters({ ticketTypes: filters.ticketTypes.filter((x) => x !== t) }),
    });
  }
  for (const c of filters.couponCodes) {
    appliedChips.push({
      key: `coupon-${c}`,
      label: c === '__none__' ? 'No coupon' : c,
      onClear: () => patchFilters({ couponCodes: filters.couponCodes.filter((x) => x !== c) }),
    });
  }
  if (filters.minOrderValue && Number(filters.minOrderValue) > 0) {
    appliedChips.push({
      key: 'min',
      label: `Min ${formatLKR(Number(filters.minOrderValue))}`,
      onClear: () => patchFilters({ minOrderValue: '0' }),
    });
  }
  if (filters.q.trim()) {
    appliedChips.push({
      key: 'q',
      label: `Search “${filters.q.trim()}”`,
      onClear: () => {
        setSearchDraft('');
        patchFilters({ q: '' });
      },
    });
  }

  const datePresets: { key: DatePreset; label: string }[] = [
    { key: 'today', label: 'Today' },
    { key: 'week', label: 'This week' },
    { key: 'month', label: 'This month' },
    { key: 'lastMonth', label: 'Last month' },
    { key: '30', label: 'Last 30 days' },
    ...(showThisEvent ? [{ key: 'event' as const, label: 'This event' }] : []),
    { key: 'custom', label: 'Custom' },
  ];

  const showCouponCol = Boolean(statement?.hasCoupons);
  const pageStart =
    statement && statement.pagination.total > 0
      ? (statement.pagination.page - 1) * statement.pagination.pageSize + 1
      : 0;
  const pageEnd = statement
    ? Math.min(statement.pagination.page * statement.pagination.pageSize, statement.pagination.total)
    : 0;

  const SortLabel = ({ col, label, align = 'left' }: { col: string; label: string; align?: 'left' | 'right' }) => {
    const active = statement?.pagination.sort === col;
    const Icon = active && statement?.pagination.dir === 'desc' ? ChevronDown : ChevronUp;
    return (
      <button
        type="button"
        onClick={() => toggleSort(col)}
        className={cn('inline-flex items-center gap-0.5 font-semibold', align === 'right' && 'w-full justify-end')}
        style={{ color: ui.textMuted }}
      >
        {label}
        <Icon className={cn('h-3 w-3', !active && 'opacity-35')} />
      </button>
    );
  };

  const FilterControls = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div
          className="inline-flex flex-wrap rounded-full border p-0.5"
          style={{ borderColor: ui.borderColor, background: ui.cardMutedBg }}
          role="tablist"
          aria-label="Date range"
        >
          {datePresets.map((p) => {
            const active = filters.datePreset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => applyPreset(p.key)}
                className="rounded-full px-3 py-1.5 text-xs font-semibold transition"
                style={
                  active
                    ? accentButtonStyleFor(ui)
                    : { color: ui.textMuted, background: 'transparent' }
                }
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {filters.datePreset === 'custom' ? (
        <div className="flex flex-wrap gap-3">
          <label className="block text-xs font-semibold" style={{ color: ui.textMuted }}>
            From
            <input
              type="date"
              className={cn(fieldClass, 'mt-1 w-auto')}
              style={fieldStyle}
              value={filters.from}
              onChange={(e) => patchFilters({ from: e.target.value, datePreset: 'custom' })}
            />
          </label>
          <label className="block text-xs font-semibold" style={{ color: ui.textMuted }}>
            To
            <input
              type="date"
              className={cn(fieldClass, 'mt-1 w-auto')}
              style={fieldStyle}
              value={filters.to}
              onChange={(e) => patchFilters({ to: e.target.value, datePreset: 'custom' })}
            />
          </label>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <MultiSelectPill
          label="Events"
          summary={eventSummary}
          ui={ui}
          selected={filters.eventIds}
          onChange={(eventIds) => patchFilters({ eventIds })}
          options={(options?.events || []).map((ev) => ({
            value: ev.id,
            label: `${ev.title}${ev.date ? ` · ${eventDateLabel(ev.date)}` : ''}`,
          }))}
        />
        <MultiSelectPill
          label="Ticket types"
          summary={ticketSummary}
          ui={ui}
          selected={filters.ticketTypes}
          onChange={(ticketTypes) => patchFilters({ ticketTypes })}
          options={(options?.ticketTypes || []).map((t) => ({ value: t, label: t }))}
        />
        <MultiSelectPill
          label="Coupon codes"
          summary={couponSummary}
          ui={ui}
          selected={filters.couponCodes}
          onChange={(couponCodes) => patchFilters({ couponCodes })}
          options={[
            { value: '__none__', label: 'No coupon' },
            ...(options?.couponCodes || []).map((c) => ({ value: c, label: c })),
          ]}
        />
        <label className="inline-flex items-center gap-2 text-xs font-semibold" style={{ color: ui.textMuted }}>
          Min LKR
          <input
            type="number"
            min={0}
            step="0.01"
            className={cn(fieldClass, 'w-24 py-1.5')}
            style={fieldStyle}
            value={filters.minOrderValue}
            onChange={(e) => patchFilters({ minOrderValue: e.target.value })}
          />
        </label>
      </div>
    </div>
  );

  return (
    <OrganizerFlowShell
      title="Earnings"
      subtitle="What Turnout owes you for settled ticket sales."
      navLinks={organizerMainNav}
      showBack={false}
      maxWidth="wide"
    >
      <FlowPage>
        {error ? <FlowAlert variant="error">{error}</FlowAlert> : null}

        <div
          className="sticky top-0 z-20 space-y-3 rounded-2xl border p-4 backdrop-blur"
          style={{
            borderColor: ui.borderColor,
            background: 'color-mix(in srgb, var(--flow-card-bg, #0a2426) 92%, transparent)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: ui.textMuted }}>
              Filters
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold md:hidden"
                style={{ borderColor: ui.borderColor, color: ui.text }}
                onClick={() => setFiltersOpen(true)}
              >
                <Filter className="h-3.5 w-3.5" />
                Filters
              </button>
              <div className="relative">
                <button
                  ref={exportBtnRef}
                  type="button"
                  disabled={exporting || !statement}
                  onClick={() => setExportOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold disabled:opacity-50"
                  style={accentButtonStyleFor(ui)}
                >
                  <Download className="h-3.5 w-3.5" />
                  {exporting ? 'Exporting…' : 'Export'}
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                {exportOpen ? (
                  <div
                    className="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-xl border shadow-lg"
                    style={{ borderColor: ui.borderColor, background: ui.cardBg }}
                  >
                    <button
                      type="button"
                      className="block w-full px-3 py-2.5 text-left text-xs font-semibold hover:opacity-80"
                      style={{ color: ui.text }}
                      onClick={() => void downloadExport('xlsx')}
                    >
                      Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      className="block w-full px-3 py-2.5 text-left text-xs font-semibold hover:opacity-80"
                      style={{ color: ui.text }}
                      onClick={() => void downloadExport('csv')}
                    >
                      CSV
                    </button>
                    <button
                      type="button"
                      className="block w-full border-t px-3 py-2.5 text-left hover:opacity-80"
                      style={{ color: ui.text, borderColor: ui.borderColor }}
                      onClick={() => void downloadExport('pdf')}
                    >
                      <span className="block text-xs font-semibold">PDF statement</span>
                      <span className="mt-0.5 block text-[11px] font-medium" style={{ color: ui.textMuted }}>
                        One-page, branded, printable
                      </span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          <div className="hidden md:block">{FilterControls}</div>
          {appliedChips.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {appliedChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onClear}
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                  style={{ borderColor: ui.borderColor, color: ui.text, background: ui.cardMutedBg }}
                >
                  {chip.label}
                  <X className="h-3 w-3 opacity-70" />
                </button>
              ))}
              <button type="button" className="text-[11px] font-semibold underline-offset-2 hover:underline" style={{ color: ui.textMuted }} onClick={clearFilters}>
                Clear all
              </button>
            </div>
          ) : null}
        </div>

        {filtersOpen ? (
          <div className="fixed inset-0 z-50 md:hidden" style={{ background: 'rgba(0,0,0,0.55)' }}>
            <div
              className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-3xl border p-4"
              style={{ borderColor: ui.borderColor, background: ui.cardBg }}
            >
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-bold" style={{ color: ui.text }}>
                  Filters
                </p>
                <button type="button" onClick={() => setFiltersOpen(false)} aria-label="Close filters">
                  <X className="h-5 w-5" style={{ color: ui.textMuted }} />
                </button>
              </div>
              {FilterControls}
              <button
                type="button"
                className="mt-4 w-full rounded-xl py-3 text-sm font-bold"
                style={accentButtonStyleFor(ui)}
                onClick={() => setFiltersOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        ) : null}

        {loading ? (
          <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-3">
              <Skeleton className="h-40 rounded-2xl lg:col-span-2" />
              <Skeleton className="h-40 rounded-2xl" />
            </div>
            <Skeleton className="h-36 rounded-2xl" />
            <Skeleton className="h-72 rounded-2xl" />
          </div>
        ) : null}

        {!loading && statement ? (
          <div className="space-y-6">
            <div className="grid gap-4 lg:grid-cols-3">
              <div
                className="rounded-2xl border p-6 lg:col-span-2"
                style={{
                  borderColor: ui.borderColor,
                  background: `linear-gradient(135deg, ${ui.cardBg}, color-mix(in srgb, ${ui.accent} 12%, ${ui.cardBg}))`,
                }}
              >
                <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: ui.textMuted }}>
                  Organizer payout
                </p>
                <p className="mt-2 text-4xl font-bold tracking-tight tabular-nums sm:text-5xl" style={{ color: ui.accent }}>
                  {formatLKR(statement.totals.payout)}
                </p>
                <p className="mt-3 text-sm" style={{ color: ui.textMuted }}>
                  Across {statement.totals.qualifyingOrders} settled sale
                  {statement.totals.qualifyingOrders === 1 ? '' : 's'} for the filter you&apos;ve applied.
                </p>
              </div>
              <div className="flex flex-col justify-center gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center lg:flex-col lg:items-stretch" style={{ borderColor: ui.borderColor, background: ui.cardBg }}>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: ui.textMuted }}>
                    Gross
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums" style={{ color: ui.text }}>
                    {formatLKR(statement.totals.gross)}
                  </p>
                </div>
                <div className="relative">
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: ui.textMuted }}>
                    Platform fee ({statement.ratePercent}%)
                    <button
                      type="button"
                      aria-label="About platform fee"
                      className="rounded-full p-0.5"
                      onClick={() => setFeeInfoOpen((v) => !v)}
                    >
                      <Info className="h-3.5 w-3.5" />
                    </button>
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums" style={{ color: ui.text }}>
                    {formatLKR(statement.totals.platformFee)}
                  </p>
                  {feeInfoOpen ? (
                    <div
                      className="absolute left-0 z-20 mt-2 w-64 rounded-xl border p-3 text-xs shadow-lg"
                      style={{ borderColor: ui.borderColor, background: ui.cardBg, color: ui.textMuted }}
                    >
                      Platform fee is all-inclusive of payment processing. You are not billed separately for gateway charges.
                    </div>
                  ) : null}
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: ui.textMuted }}>
                    Tickets sold
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums" style={{ color: ui.text }}>
                    {statement.totals.ticketsSold}
                  </p>
                </div>
              </div>
            </div>

            {empty ? (
              <FlowCard>
                <p className="text-base font-semibold" style={{ color: ui.text }}>
                  No settled sales match this filter yet.
                </p>
                <button
                  type="button"
                  className="mt-4 rounded-xl px-4 py-2 text-sm font-bold"
                  style={accentButtonStyleFor(ui)}
                  onClick={clearFilters}
                >
                  Clear filters
                </button>
              </FlowCard>
            ) : (
              <>
                <div>
                  <h2 className="mb-3 text-lg font-semibold" style={{ color: ui.text }}>
                    Per-event breakdown
                  </h2>
                  {statement.byEvent.length > 6 ? (
                    <FlowCard>
                      <div className="overflow-x-auto">
                        <table className="min-w-full text-left text-sm">
                          <thead>
                            <tr style={{ color: ui.textMuted }}>
                              <th className="py-2 pr-3 font-semibold">Event</th>
                              <th className="py-2 pr-3 text-right font-semibold">Orders</th>
                              <th className="py-2 pr-3 text-right font-semibold">Tickets</th>
                              <th className="py-2 pr-3 text-right font-semibold">Gross</th>
                              <th className="py-2 pr-3 text-right font-semibold">Platform fee</th>
                              <th className="py-2 text-right font-semibold">Payout</th>
                            </tr>
                          </thead>
                          <tbody>
                            {statement.byEvent.map((row) => (
                              <tr
                                key={row.eventId}
                                className="cursor-pointer border-t transition hover:opacity-90"
                                style={{ borderColor: ui.borderColor }}
                                onClick={() => patchFilters({ eventIds: [row.eventId] })}
                              >
                                <td className="py-2.5 pr-3 font-medium" style={{ color: ui.text }}>
                                  {row.eventTitle}
                                </td>
                                <td className="py-2.5 pr-3 text-right tabular-nums" style={{ color: ui.text }}>
                                  {row.orders}
                                </td>
                                <td className="py-2.5 pr-3 text-right tabular-nums" style={{ color: ui.text }}>
                                  {row.tickets}
                                </td>
                                <td className="py-2.5 pr-3 text-right tabular-nums" style={{ color: ui.text }}>
                                  {formatLKR(row.gross)}
                                </td>
                                <td className="py-2.5 pr-3 text-right tabular-nums" style={{ color: ui.text }}>
                                  {formatLKR(row.platformFee)}
                                </td>
                                <td className="py-2.5 text-right tabular-nums font-semibold" style={{ color: ui.accent }}>
                                  {formatLKR(row.payout)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </FlowCard>
                  ) : (
                    <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1 md:grid md:grid-cols-2 md:overflow-visible xl:grid-cols-3">
                      {statement.byEvent.map((row) => {
                        const grossShare = statement.totals.gross > 0 ? (row.gross / statement.totals.gross) * 100 : 0;
                        const payoutShare = row.gross > 0 ? (row.payout / row.gross) * 100 : 0;
                        return (
                          <button
                            key={row.eventId}
                            type="button"
                            onClick={() => patchFilters({ eventIds: [row.eventId] })}
                            className="min-w-[260px] flex-shrink-0 rounded-2xl border p-4 text-left transition hover:opacity-95 md:min-w-0"
                            style={{ borderColor: ui.borderColor, background: ui.cardBg }}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate font-semibold" style={{ color: ui.text }}>
                                  {row.eventTitle}
                                </p>
                                <p className="mt-0.5 text-xs" style={{ color: ui.textMuted }}>
                                  {eventDateLabel(row.eventDate) || `${row.orders} orders`}
                                </p>
                              </div>
                              <p className="shrink-0 text-sm font-bold tabular-nums" style={{ color: ui.accent }}>
                                {formatLKR(row.payout)}
                              </p>
                            </div>
                            <div className="mt-3 h-1.5 overflow-hidden rounded-full" style={{ background: ui.cardMutedBg }}>
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max(8, Math.min(100, payoutShare))}%`,
                                  background: `linear-gradient(90deg, ${ui.accent}, color-mix(in srgb, ${ui.accent} 45%, white))`,
                                  opacity: 0.85 + grossShare / 500,
                                }}
                              />
                            </div>
                            <p className="mt-3 text-xs tabular-nums" style={{ color: ui.textMuted }}>
                              Gross {formatLKR(row.gross)} · Fee {formatLKR(row.platformFee)} · {row.tickets} tickets
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <FlowCard>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold" style={{ color: ui.text }}>
                      Transactions
                    </h2>
                    <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: ui.textMuted }} />
                      <input
                        ref={searchRef}
                        value={searchDraft}
                        onChange={(e) => setSearchDraft(e.target.value)}
                        placeholder="Search name, email, or order ID"
                        className={cn(fieldClass, 'w-full py-2 pl-9 pr-3 text-sm')}
                        style={fieldStyle}
                        aria-label="Search transactions"
                      />
                    </div>
                  </div>
                  <p className="mt-2 text-xs" style={{ color: ui.textMuted }}>
                    Showing {pageStart}–{pageEnd} of {statement.pagination.total}
                  </p>

                  <div className="mt-4 hidden overflow-x-auto lg:block">
                    <table className="min-w-full text-left text-xs">
                      <thead>
                        <tr>
                          <th className="py-2 pr-3"><SortLabel col="createdAt" label="Order date" /></th>
                          <th className="py-2 pr-3"><SortLabel col="orderId" label="Order ID" /></th>
                          <th className="py-2 pr-3"><SortLabel col="eventTitle" label="Event" /></th>
                          <th className="py-2 pr-3"><SortLabel col="ticketTypes" label="Ticket type(s)" /></th>
                          <th className="py-2 pr-3"><SortLabel col="ticketCount" label="Tickets" align="right" /></th>
                          <th className="py-2 pr-3"><SortLabel col="buyerName" label="Customer" /></th>
                          {showCouponCol ? (
                            <th className="py-2 pr-3"><SortLabel col="couponCode" label="Coupon" /></th>
                          ) : null}
                          <th className="py-2 pr-3"><SortLabel col="gross" label="Gross" align="right" /></th>
                          <th className="py-2 pr-3"><SortLabel col="platformFee" label="Fee" align="right" /></th>
                          <th className="py-2"><SortLabel col="payout" label="Payout" align="right" /></th>
                        </tr>
                      </thead>
                      <tbody>
                        {statement.lines.map((row, idx) => (
                          <tr
                            key={row.orderId}
                            className="border-t transition"
                            style={{
                              borderColor: ui.borderColor,
                              background: idx % 2 === 1 ? 'rgba(255,255,255,0.03)' : 'transparent',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.background = 'rgba(255,255,255,0.06)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.background = idx % 2 === 1 ? 'rgba(255,255,255,0.03)' : 'transparent';
                            }}
                          >
                            <td className="py-2.5 pr-3 whitespace-nowrap" style={{ color: ui.text }}>
                              {colomboDateLabel(row.createdAt)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums" style={{ color: ui.text }}>
                              {row.orderId}
                            </td>
                            <td className="py-2.5 pr-3" style={{ color: ui.text }}>
                              {row.eventTitle}
                            </td>
                            <td className="py-2.5 pr-3" style={{ color: ui.textMuted }}>
                              {row.ticketTypes}
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums" style={{ color: ui.text }}>
                              {row.ticketCount}
                            </td>
                            <td className="py-2.5 pr-3" style={{ color: ui.text }}>
                              <div>{row.buyerName}</div>
                              <div className="text-[11px]" style={{ color: ui.textSubtle }}>
                                {row.buyerEmail}
                              </div>
                            </td>
                            {showCouponCol ? (
                              <td className="py-2.5 pr-3" style={{ color: row.couponCode ? ui.textMuted : 'rgba(255,255,255,0.4)' }}>
                                {row.couponCode || '—'}
                              </td>
                            ) : null}
                            <td className="py-2.5 pr-3 text-right tabular-nums" style={{ color: ui.text }}>
                              {formatLKR(row.gross)}
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums" style={{ color: ui.text }}>
                              {formatLKR(row.platformFee)}
                            </td>
                            <td className="py-2.5 text-right tabular-nums font-semibold" style={{ color: ui.accent }}>
                              {formatLKR(row.payout)}
                            </td>
                          </tr>
                        ))}
                        {statement.roundingAdjustment != null ? (
                          <tr className="border-t" style={{ borderColor: ui.borderColor }}>
                            <td colSpan={showCouponCol ? 7 : 6} className="py-2 pr-3 font-semibold" style={{ color: ui.text }}>
                              Rounding adjustment
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums" style={{ color: 'rgba(255,255,255,0.4)' }}>
                              —
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums" style={{ color: 'rgba(255,255,255,0.4)' }}>
                              —
                            </td>
                            <td className="py-2 text-right tabular-nums font-semibold" style={{ color: ui.text }}>
                              {formatLKR(statement.roundingAdjustment)}
                            </td>
                          </tr>
                        ) : null}
                      </tbody>
                      <tfoot>
                        <tr className="border-t" style={{ borderColor: ui.borderColor, background: ui.cardMutedBg }}>
                          <td colSpan={showCouponCol ? 4 : 3} className="py-2.5 pr-3 font-bold" style={{ color: ui.text }}>
                            Totals (filtered)
                          </td>
                          <td className="py-2.5 pr-3 text-right font-bold tabular-nums" style={{ color: ui.text }}>
                            {statement.totals.ticketsSold}
                          </td>
                          <td colSpan={showCouponCol ? 2 : 1} />
                          <td className="py-2.5 pr-3 text-right font-bold tabular-nums" style={{ color: ui.text }}>
                            {formatLKR(statement.totals.gross)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-bold tabular-nums" style={{ color: ui.text }}>
                            {formatLKR(statement.totals.platformFee)}
                          </td>
                          <td className="py-2.5 text-right font-bold tabular-nums" style={{ color: ui.accent }}>
                            {formatLKR(statement.totals.payout)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  <div className="mt-3 space-y-2 lg:hidden">
                    {statement.lines.map((row) => (
                      <div
                        key={row.orderId}
                        className="rounded-xl border p-3"
                        style={{ borderColor: ui.borderColor, ...cardMutedStyleFor(ui) }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs" style={{ color: ui.textMuted }}>
                            {colomboDateLabel(row.createdAt)}
                          </p>
                          <p className="text-sm font-bold tabular-nums" style={{ color: ui.accent }}>
                            {formatLKR(row.payout)}
                          </p>
                        </div>
                        <p className="mt-1 text-sm font-semibold" style={{ color: ui.text }}>
                          {row.eventTitle}
                        </p>
                        <p className="text-xs" style={{ color: ui.textMuted }}>
                          #{row.orderId} · {row.buyerName}
                        </p>
                        <p className="mt-2 text-right text-xs tabular-nums" style={{ color: ui.textMuted }}>
                          Gross {formatLKR(row.gross)} · Fee {formatLKR(row.platformFee)}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 flex items-center justify-between">
                    <button
                      type="button"
                      disabled={statement.pagination.page <= 1}
                      className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-40"
                      style={{ borderColor: ui.borderColor, color: ui.text }}
                      onClick={() => setFilters((p) => ({ ...p, page: Math.max(1, p.page - 1) }))}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" /> Prev
                    </button>
                    <p className="text-xs" style={{ color: ui.textMuted }}>
                      Page {statement.pagination.page} / {Math.max(statement.pagination.totalPages, 1)}
                    </p>
                    <button
                      type="button"
                      disabled={statement.pagination.page >= statement.pagination.totalPages}
                      className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-40"
                      style={{ borderColor: ui.borderColor, color: ui.text }}
                      onClick={() =>
                        setFilters((p) => ({
                          ...p,
                          page: Math.min(statement.pagination.totalPages, p.page + 1),
                        }))
                      }
                    >
                      Next <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </FlowCard>
              </>
            )}
          </div>
        ) : null}
      </FlowPage>
    </OrganizerFlowShell>
  );
};
