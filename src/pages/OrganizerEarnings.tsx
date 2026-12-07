import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Percent,
  Ticket,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { api, toApiUrl } from '../api/client';
import { getAuthToken } from '../api/authToken';
import { formatLKR } from '../utils/money';
import { formatApiError } from '../utils/apiError';
import { OrganizerFlowShell } from '../components/organizer/OrganizerFlowShell';
import {
  APP_FLOW_UI,
  FlowAlert,
  FlowCard,
  FlowPage,
  FlowStatCard,
} from '../components/flow/FlowPrimitives';
import { organizerMainNav } from '../utils/organizerNav';
import { cardMutedStyleFor, fieldClassFor, fieldStyleFor } from '../themes/flowUi';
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
  filters: {
    from: string | null;
    to: string | null;
    eventIds: string[];
    ticketTypes: string[];
    couponCodes: string[];
    minOrderValue: number;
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

type FilterState = {
  from: string;
  to: string;
  eventIds: string[];
  ticketTypes: string[];
  couponCodes: string[];
  minOrderValue: string;
  sort: string;
  dir: 'asc' | 'desc';
  page: number;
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

function buildQuery(filters: FilterState): string {
  const params = new URLSearchParams();
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.eventIds.length) params.set('eventIds', filters.eventIds.join(','));
  if (filters.ticketTypes.length) params.set('ticketTypes', filters.ticketTypes.join(','));
  if (filters.couponCodes.length) params.set('couponCodes', filters.couponCodes.join(','));
  if (filters.minOrderValue.trim() !== '') params.set('minOrderValue', filters.minOrderValue);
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
  sort: 'createdAt',
  dir: 'asc',
  page: 1,
};

export const OrganizerEarnings: React.FC = () => {
  const ui = APP_FLOW_UI;
  const fieldClass = fieldClassFor(ui);
  const fieldStyle = fieldStyleFor(ui);

  const [filters, setFilters] = useState<FilterState>(initialFilters);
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
      const res = await api.get<{ statement: StatementPayload }>(
        `/api/organizer/earnings/statement?${query}`
      );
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

  const patchFilters = (patch: Partial<FilterState>) => {
    setFilters((prev) => ({
      ...prev,
      ...patch,
      page: patch.page != null ? patch.page : 1,
    }));
  };

  const clearFilters = () => {
    setFilters({ ...initialFilters, from: defaultEarningsDateRange().from, to: defaultEarningsDateRange().to });
  };

  const applyPreset = (preset: string) => {
    const tzNow = defaultEarningsDateRange();
    const today = tzNow.to;
    if (preset === 'today') {
      patchFilters({ from: today, to: today });
      return;
    }
    if (preset === 'week') {
      const d = new Date();
      const day = (d.getDay() + 6) % 7;
      d.setDate(d.getDate() - day);
      const from = defaultEarningsDateRange(d).to;
      patchFilters({ from, to: today });
      return;
    }
    if (preset === 'month') {
      const d = new Date();
      const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
      patchFilters({ from, to: today });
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
      patchFilters({ from, to });
      return;
    }
    if (preset === '30') {
      const range = defaultEarningsDateRange();
      patchFilters({ from: range.from, to: range.to });
      return;
    }
    if (preset === 'event') {
      // Keep the single selected event; widen the date window to all settled sales for that event.
      if (filters.eventIds.length === 1) {
        patchFilters({ from: '2000-01-01', to: today, eventIds: filters.eventIds });
      }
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
      if (!res.ok) {
        throw new Error('Export failed');
      }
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

  const FilterFields = (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <label className="block text-xs font-semibold" style={{ color: ui.textMuted }}>
        From
        <input
          type="date"
          className={cn(fieldClass, 'mt-1 w-full')}
          style={fieldStyle}
          value={filters.from}
          onChange={(e) => patchFilters({ from: e.target.value })}
        />
      </label>
      <label className="block text-xs font-semibold" style={{ color: ui.textMuted }}>
        To
        <input
          type="date"
          className={cn(fieldClass, 'mt-1 w-full')}
          style={fieldStyle}
          value={filters.to}
          onChange={(e) => patchFilters({ to: e.target.value })}
        />
      </label>
      <label className="block text-xs font-semibold sm:col-span-2" style={{ color: ui.textMuted }}>
        Events
        <select
          multiple
          className={cn(fieldClass, 'mt-1 h-24 w-full')}
          style={fieldStyle}
          value={filters.eventIds}
          onChange={(e) =>
            patchFilters({
              eventIds: Array.from(e.target.selectedOptions, (o: HTMLOptionElement) => o.value),
            })
          }
        >
          {(options?.events || []).map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.title}
              {ev.date ? ` · ${new Date(ev.date).toLocaleDateString()}` : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-semibold" style={{ color: ui.textMuted }}>
        Ticket types
        <select
          multiple
          className={cn(fieldClass, 'mt-1 h-24 w-full')}
          style={fieldStyle}
          value={filters.ticketTypes}
          onChange={(e) =>
            patchFilters({
              ticketTypes: Array.from(e.target.selectedOptions, (o: HTMLOptionElement) => o.value),
            })
          }
        >
          {(options?.ticketTypes || []).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-semibold" style={{ color: ui.textMuted }}>
        Coupon codes
        <select
          multiple
          className={cn(fieldClass, 'mt-1 h-24 w-full')}
          style={fieldStyle}
          value={filters.couponCodes}
          onChange={(e) =>
            patchFilters({
              couponCodes: Array.from(e.target.selectedOptions, (o: HTMLOptionElement) => o.value),
            })
          }
        >
          <option value="__none__">No coupon</option>
          {(options?.couponCodes || []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-semibold" style={{ color: ui.textMuted }}>
        Min order (LKR)
        <input
          type="number"
          min={0}
          step="0.01"
          className={cn(fieldClass, 'mt-1 w-full')}
          style={fieldStyle}
          value={filters.minOrderValue}
          onChange={(e) => patchFilters({ minOrderValue: e.target.value })}
        />
      </label>
    </div>
  );

  return (
    <OrganizerFlowShell
      title="Earnings"
      subtitle="Settled PayHere ticket sales — what Turnout owes you, event by event."
      navLinks={organizerMainNav}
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
            <div className="flex flex-wrap gap-2">
              {[
                ['today', 'Today'],
                ['week', 'This week'],
                ['month', 'This month'],
                ['lastMonth', 'Last month'],
                ['30', 'Last 30 days'],
                ['event', 'This event'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  className="rounded-full border px-3 py-1 text-xs font-semibold disabled:opacity-40"
                  style={{ borderColor: ui.borderColor, color: ui.textMuted }}
                  disabled={key === 'event' && filters.eventIds.length !== 1}
                  title={
                    key === 'event' && filters.eventIds.length !== 1
                      ? 'Select exactly one event first'
                      : undefined
                  }
                >
                  {label}
                </button>
              ))}
            </div>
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
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-xl border px-3 py-2 text-xs font-semibold"
                style={{ borderColor: ui.borderColor, color: ui.textMuted }}
              >
                Clear filters
              </button>
              <div className="relative">
                <button
                  type="button"
                  disabled={exporting || !statement}
                  onClick={() => setExportOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-50"
                  style={{ borderColor: ui.borderColor, background: ui.accentSoft, color: ui.accentOn }}
                >
                  <Download className="h-3.5 w-3.5" />
                  {exporting ? 'Exporting…' : 'Export'}
                </button>
                {exportOpen ? (
                  <div
                    className="absolute right-0 mt-2 w-44 overflow-hidden rounded-xl border shadow-lg"
                    style={{ borderColor: ui.borderColor, background: ui.cardBg }}
                  >
                    {[
                      ['xlsx', 'Excel (.xlsx)'],
                      ['csv', 'CSV'],
                      ['pdf', 'PDF'],
                    ].map(([fmt, label]) => (
                      <button
                        key={fmt}
                        type="button"
                        className="block w-full px-3 py-2 text-left text-xs font-semibold hover:opacity-80"
                        style={{ color: ui.text }}
                        onClick={() => void downloadExport(fmt as 'xlsx' | 'csv' | 'pdf')}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          <div className="hidden md:block">{FilterFields}</div>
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
              {FilterFields}
              <button
                type="button"
                className="mt-4 w-full rounded-xl py-3 text-sm font-bold"
                style={{ background: ui.accent, color: ui.accentOn }}
                onClick={() => setFiltersOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        ) : null}

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
          </div>
        ) : null}

        {!loading && statement ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <FlowStatCard
                label="Qualifying orders"
                value={statement.totals.qualifyingOrders}
                icon={<Ticket className="h-5 w-5" />}
              />
              <FlowStatCard
                label="Gross"
                value={formatLKR(statement.totals.gross)}
                icon={<TrendingUp className="h-5 w-5" />}
              />
              <FlowStatCard
                label={`Platform fee (${statement.ratePercent}%)`}
                value={formatLKR(statement.totals.platformFee)}
                icon={<Percent className="h-5 w-5" />}
              />
              <FlowStatCard
                label="Organizer payout"
                value={formatLKR(statement.totals.payout)}
                icon={<Wallet className="h-5 w-5" />}
                accent={ui.accent}
              />
            </div>
            <p className="text-xs" style={{ color: ui.textMuted }}>
              Platform fee is all-inclusive. Payout is the amount Turnout will transfer for the filtered settled
              sales.
            </p>

            {empty ? (
              <FlowCard>
                <p className="text-base font-semibold" style={{ color: ui.text }}>
                  No settled sales in this filter
                </p>
                <p className="mt-1 text-sm" style={{ color: ui.textMuted }}>
                  Try a wider date range or clear filters. Only paid PayHere orders with a successful settlement
                  appear here.
                </p>
                <button
                  type="button"
                  className="mt-4 rounded-xl border px-4 py-2 text-sm font-bold"
                  style={{ borderColor: ui.borderColor, color: ui.text }}
                  onClick={clearFilters}
                >
                  Clear filters
                </button>
              </FlowCard>
            ) : (
              <>
                <FlowCard>
                  <h2 className="text-lg font-semibold" style={{ color: ui.text }}>
                    Per-event breakdown
                  </h2>
                  <div className="mt-4 hidden overflow-x-auto md:block">
                    <table className="min-w-full text-left text-sm">
                      <thead>
                        <tr style={{ color: ui.textMuted }}>
                          <th className="py-2 pr-3 font-semibold">Event</th>
                          <th className="py-2 pr-3 font-semibold">Orders</th>
                          <th className="py-2 pr-3 font-semibold">Tickets</th>
                          <th className="py-2 pr-3 font-semibold">Gross</th>
                          <th className="py-2 pr-3 font-semibold">Platform fee</th>
                          <th className="py-2 font-semibold">Payout</th>
                        </tr>
                      </thead>
                      <tbody>
                        {statement.byEvent.map((row) => (
                          <tr key={row.eventId} className="border-t" style={{ borderColor: ui.borderColor }}>
                            <td className="py-2.5 pr-3 font-medium" style={{ color: ui.text }}>
                              {row.eventTitle}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums" style={{ color: ui.text }}>
                              {row.orders}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums" style={{ color: ui.text }}>
                              {row.tickets}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums" style={{ color: ui.text }}>
                              {formatLKR(row.gross)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums" style={{ color: ui.text }}>
                              {formatLKR(row.platformFee)}
                            </td>
                            <td className="py-2.5 tabular-nums font-semibold" style={{ color: ui.accent }}>
                              {formatLKR(row.payout)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 space-y-2 md:hidden">
                    {statement.byEvent.map((row) => (
                      <div
                        key={row.eventId}
                        className="rounded-xl border p-3"
                        style={{ ...cardMutedStyleFor(ui), borderColor: ui.borderColor }}
                      >
                        <p className="font-semibold" style={{ color: ui.text }}>
                          {row.eventTitle}
                        </p>
                        <p className="mt-1 text-xs" style={{ color: ui.textMuted }}>
                          {row.orders} orders · {row.tickets} tickets
                        </p>
                        <p className="mt-2 text-sm tabular-nums" style={{ color: ui.text }}>
                          Gross {formatLKR(row.gross)} · Fee {formatLKR(row.platformFee)}
                        </p>
                        <p className="text-sm font-bold tabular-nums" style={{ color: ui.accent }}>
                          Payout {formatLKR(row.payout)}
                        </p>
                      </div>
                    ))}
                  </div>
                </FlowCard>

                <FlowCard>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold" style={{ color: ui.text }}>
                      Transactions
                    </h2>
                    <p className="text-xs" style={{ color: ui.textMuted }}>
                      {statement.pagination.total} qualifying · page {statement.pagination.page}/
                      {Math.max(statement.pagination.totalPages, 1)}
                    </p>
                  </div>

                  <div className="mt-4 hidden overflow-x-auto lg:block">
                    <table className="min-w-full text-left text-xs">
                      <thead>
                        <tr style={{ color: ui.textMuted }}>
                          {[
                            ['createdAt', 'Order date'],
                            ['orderId', 'Order ID'],
                            ['eventTitle', 'Event'],
                            ['ticketTypes', 'Ticket type(s)'],
                            ['ticketCount', 'Tickets'],
                            ['buyerName', 'Customer'],
                            ['couponCode', 'Coupon'],
                            ['gross', 'Gross'],
                            ['platformFee', 'Fee'],
                            ['payout', 'Payout'],
                          ].map(([key, label]) => (
                            <th key={key} className="py-2 pr-3 font-semibold">
                              <button type="button" onClick={() => toggleSort(key)}>
                                {label}
                                {statement.pagination.sort === key
                                  ? statement.pagination.dir === 'asc'
                                    ? ' ↑'
                                    : ' ↓'
                                  : ''}
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {statement.lines.map((row) => (
                          <tr key={row.orderId} className="border-t" style={{ borderColor: ui.borderColor }}>
                            <td className="py-2 pr-3 whitespace-nowrap" style={{ color: ui.text }}>
                              {colomboDateLabel(row.createdAt)}
                            </td>
                            <td className="py-2 pr-3 tabular-nums" style={{ color: ui.text }}>
                              {row.orderId}
                            </td>
                            <td className="py-2 pr-3" style={{ color: ui.text }}>
                              {row.eventTitle}
                            </td>
                            <td className="py-2 pr-3" style={{ color: ui.textMuted }}>
                              {row.ticketTypes}
                            </td>
                            <td className="py-2 pr-3 tabular-nums" style={{ color: ui.text }}>
                              {row.ticketCount}
                            </td>
                            <td className="py-2 pr-3" style={{ color: ui.text }}>
                              <div>{row.buyerName}</div>
                              <div className="text-[11px]" style={{ color: ui.textSubtle }}>
                                {row.buyerEmail}
                              </div>
                            </td>
                            <td className="py-2 pr-3" style={{ color: ui.textMuted }}>
                              {row.couponCode || '—'}
                            </td>
                            <td className="py-2 pr-3 tabular-nums" style={{ color: ui.text }}>
                              {formatLKR(row.gross)}
                            </td>
                            <td className="py-2 pr-3 tabular-nums" style={{ color: ui.text }}>
                              {formatLKR(row.platformFee)}
                            </td>
                            <td className="py-2 tabular-nums font-semibold" style={{ color: ui.accent }}>
                              {formatLKR(row.payout)}
                            </td>
                          </tr>
                        ))}
                        {statement.roundingAdjustment != null ? (
                          <tr className="border-t" style={{ borderColor: ui.borderColor }}>
                            <td colSpan={7} className="py-2 pr-3 font-semibold" style={{ color: ui.text }}>
                              Rounding adjustment
                            </td>
                            <td className="py-2 pr-3 tabular-nums">—</td>
                            <td className="py-2 pr-3 tabular-nums">—</td>
                            <td className="py-2 tabular-nums font-semibold" style={{ color: ui.text }}>
                              {formatLKR(statement.roundingAdjustment)}
                            </td>
                          </tr>
                        ) : null}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-3 space-y-2 lg:hidden">
                    {statement.lines.map((row) => (
                      <div
                        key={row.orderId}
                        className="rounded-xl border p-3"
                        style={{ borderColor: ui.borderColor, background: ui.cardMutedBg }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold" style={{ color: ui.text }}>
                              #{row.orderId} · {row.buyerName}
                            </p>
                            <p className="text-xs" style={{ color: ui.textMuted }}>
                              {colomboDateLabel(row.createdAt)} · {row.eventTitle}
                            </p>
                          </div>
                          <p className="text-sm font-bold tabular-nums" style={{ color: ui.accent }}>
                            {formatLKR(row.payout)}
                          </p>
                        </div>
                        <p className="mt-2 text-xs" style={{ color: ui.textMuted }}>
                          {row.ticketTypes} · {row.ticketCount} ticket{row.ticketCount === 1 ? '' : 's'}
                          {row.couponCode ? ` · ${row.couponCode}` : ''}
                        </p>
                        <p className="mt-1 text-xs tabular-nums" style={{ color: ui.text }}>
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
