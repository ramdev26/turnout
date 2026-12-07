import {
  ORGANIZER_EARNINGS_DEFAULT_RATE,
  ORGANIZER_EARNINGS_EXCLUDED_SETTLEMENT_STATUSES,
  ORGANIZER_EARNINGS_SETTLED_STATUSES,
  ORGANIZER_EARNINGS_TEST_ORDER_MAX_LKR,
} from './organizerEarningsConfig';

/** Banker-neutral ROUND_HALF_UP to `places` decimal places using integer arithmetic. */
export function roundHalfUp(value: number | string, places = 2): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return 0;
  const factor = 10 ** places;
  const scaled = n * factor;
  const sign = scaled < 0 ? -1 : 1;
  const abs = Math.abs(scaled);
  const floored = Math.floor(abs);
  const frac = abs - floored;
  // Explicit HALF_UP (away from zero on .5).
  const halfUpAbs = frac >= 0.5 ? floored + 1 : floored;
  return (sign * halfUpAbs) / factor;
}

export function money(value: number | string): number {
  return roundHalfUp(value, 2);
}

export type EarningsCommissionConfig = {
  /** Decimal rate such as 0.05 for 5%. */
  rate: number;
};

export function commissionRateFromOrganizerPercent(percent: number | null | undefined): number {
  if (percent == null || !Number.isFinite(percent)) return ORGANIZER_EARNINGS_DEFAULT_RATE;
  return money(percent) / 100;
}

export type EarningsOrderInput = {
  orderId: string;
  createdAt: string; // ISO
  status: string;
  paymentMethod: string;
  eventId: string;
  eventTitle: string;
  eventSlug?: string;
  buyerName: string;
  buyerEmail: string;
  ticketCount: number;
  ticketTypes: string; // display label, e.g. "Club Ctrl" or "A, B"
  couponCode: string | null;
  totalAmount: number;
  /** Optional PayHere export status (Authorized, Paid out, …). */
  settlementStatus?: string | null;
  /** True when a successful PayHere notify (status_code=2) exists. */
  hasSuccessfulPayhereSettlement?: boolean;
  refundedAt?: string | null;
  disputed?: boolean;
  refundRequested?: boolean;
};

export type EarningsFilterState = {
  from: string | null; // YYYY-MM-DD Asia/Colombo calendar date inclusive
  to: string | null;
  eventIds: string[]; // empty = all
  ticketTypes: string[]; // empty = all; match against line labels
  couponCodes: string[]; // empty = all; special "__none__" = no coupon
  minOrderValue: number;
};

export type QualifyingDecision =
  | { ok: true }
  | { ok: false; reason: string; adminException: boolean };

export function isSettlementSettled(status: string | null | undefined): boolean {
  if (!status) return false;
  return ORGANIZER_EARNINGS_SETTLED_STATUSES.has(status.trim());
}

export function isSettlementExcluded(status: string | null | undefined): boolean {
  if (!status) return false;
  return ORGANIZER_EARNINGS_EXCLUDED_SETTLEMENT_STATUSES.has(status.trim());
}

/**
 * Decide whether an order qualifies for the organizer payout statement.
 * Admin exceptions (paid in Turnout, no matching settlement) are not qualifying
 * and are flagged for the admin-only view.
 */
export function evaluateOrderQualification(
  order: EarningsOrderInput,
  opts: {
    wentLiveAt?: string | null;
    testOrderMaxLkr?: number;
  } = {}
): QualifyingDecision {
  const testMax = opts.testOrderMaxLkr ?? ORGANIZER_EARNINGS_TEST_ORDER_MAX_LKR;
  const method = (order.paymentMethod || '').trim().toLowerCase();
  const status = (order.status || '').trim().toLowerCase();
  const gross = money(order.totalAmount);

  if (method === 'vip_invite' || gross <= 0) {
    return { ok: false, reason: 'comp_or_vip', adminException: false };
  }
  if (status !== 'paid') {
    return { ok: false, reason: 'not_paid', adminException: false };
  }
  if (method !== 'payhere') {
    return { ok: false, reason: 'not_payhere', adminException: false };
  }
  if (order.refundedAt || order.refundRequested || order.disputed) {
    return { ok: false, reason: 'refund_or_dispute', adminException: false };
  }
  if (order.settlementStatus && isSettlementExcluded(order.settlementStatus)) {
    return { ok: false, reason: 'settlement_excluded', adminException: false };
  }

  const wentLiveAt = opts.wentLiveAt ? Date.parse(opts.wentLiveAt) : NaN;
  const createdMs = Date.parse(order.createdAt);
  if (
    Number.isFinite(wentLiveAt) &&
    Number.isFinite(createdMs) &&
    createdMs < wentLiveAt &&
    gross <= testMax
  ) {
    return { ok: false, reason: 'prelaunch_test', adminException: false };
  }

  const settledByExport = isSettlementSettled(order.settlementStatus ?? null);
  const settledByNotify = order.hasSuccessfulPayhereSettlement === true;
  const hasSettlementSignal =
    order.settlementStatus != null || order.hasSuccessfulPayhereSettlement != null;

  if (hasSettlementSignal) {
    if (!settledByExport && !settledByNotify) {
      // Paid in Turnout but no Authorized/Paid out settlement → admin exception.
      return { ok: false, reason: 'missing_settlement', adminException: true };
    }
  }

  return { ok: true };
}

export type EarningsLine = {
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

export type EarningsTotals = {
  qualifyingOrders: number;
  ticketsSold: number;
  gross: number;
  platformFee: number;
  payout: number;
};

export type EventBreakdownRow = {
  eventId: string;
  eventTitle: string;
  orders: number;
  tickets: number;
  gross: number;
  platformFee: number;
  payout: number;
};

export type EarningsStatement = {
  rate: number;
  lines: EarningsLine[];
  totals: EarningsTotals;
  byEvent: EventBreakdownRow[];
  /** Present when sum(line.payout) differs from aggregate payout after rounding. */
  roundingAdjustment: number | null;
  adminExceptions: EarningsOrderInput[];
};

export function computeLineAmounts(
  grossInput: number | string,
  rate: number
): { gross: number; platformFee: number; payout: number } {
  const gross = money(grossInput);
  const platformFee = money(gross * rate);
  const payout = money(gross - platformFee);
  return { gross, platformFee, payout };
}

export function computeAggregateTotals(grossSum: number, rate: number): EarningsTotals {
  const gross = money(grossSum);
  const platformFee = money(gross * rate);
  const payout = money(gross - platformFee);
  return {
    qualifyingOrders: 0,
    ticketsSold: 0,
    gross,
    platformFee,
    payout,
  };
}

function orderInDateRange(order: EarningsOrderInput, from: string | null, to: string | null): boolean {
  if (!from && !to) return true;
  // Compare on Asia/Colombo calendar date of createdAt.
  const colomboDate = toColomboDateString(order.createdAt);
  if (!colomboDate) return false;
  if (from && colomboDate < from) return false;
  if (to && colomboDate > to) return false;
  return true;
}

export function toColomboDateString(iso: string): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  // en-CA yields YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

export function formatColomboDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms));
}

function ticketTypesMatch(orderTypes: string, selected: string[]): boolean {
  if (selected.length === 0) return true;
  const parts = orderTypes
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const want = selected.map((s) => s.trim().toLowerCase());
  return parts.some((p) => want.includes(p));
}

function couponMatches(code: string | null, selected: string[]): boolean {
  if (selected.length === 0) return true;
  const normalized = (code || '').trim();
  const noneSelected = selected.includes('__none__');
  const codes = selected.filter((c) => c !== '__none__').map((c) => c.trim().toLowerCase());
  if (!normalized) return noneSelected;
  return codes.includes(normalized.toLowerCase());
}

export function applyEarningsFilters(
  orders: EarningsOrderInput[],
  filters: EarningsFilterState
): EarningsOrderInput[] {
  return orders.filter((o) => {
    if (filters.eventIds.length > 0 && !filters.eventIds.includes(String(o.eventId))) return false;
    if (!orderInDateRange(o, filters.from, filters.to)) return false;
    if (!ticketTypesMatch(o.ticketTypes, filters.ticketTypes)) return false;
    if (!couponMatches(o.couponCode, filters.couponCodes)) return false;
    if (money(o.totalAmount) < money(filters.minOrderValue || 0)) return false;
    return true;
  });
}

export function buildEarningsStatement(
  orders: EarningsOrderInput[],
  opts: {
    rate?: number;
    wentLiveAt?: string | null;
    testOrderMaxLkr?: number;
    filters?: EarningsFilterState;
  } = {}
): EarningsStatement {
  const rate = opts.rate ?? ORGANIZER_EARNINGS_DEFAULT_RATE;
  const filtered = applyEarningsFilters(
    orders,
    opts.filters ?? {
      from: null,
      to: null,
      eventIds: [],
      ticketTypes: [],
      couponCodes: [],
      minOrderValue: 0,
    }
  );

  const adminExceptions: EarningsOrderInput[] = [];
  const qualifying: EarningsOrderInput[] = [];

  for (const order of filtered) {
    const decision = evaluateOrderQualification(order, {
      wentLiveAt: opts.wentLiveAt,
      testOrderMaxLkr: opts.testOrderMaxLkr,
    });
    if (decision.ok === true) {
      qualifying.push(order);
      continue;
    }
    if (decision.adminException) {
      adminExceptions.push(order);
    }
  }

  qualifying.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  const lines: EarningsLine[] = qualifying.map((o) => {
    const amounts = computeLineAmounts(o.totalAmount, rate);
    return {
      orderId: String(o.orderId),
      createdAt: o.createdAt,
      eventId: String(o.eventId),
      eventTitle: o.eventTitle,
      ticketTypes: o.ticketTypes,
      ticketCount: Number(o.ticketCount) || 0,
      buyerName: o.buyerName || '',
      buyerEmail: o.buyerEmail || '',
      couponCode: o.couponCode?.trim() ? o.couponCode.trim() : null,
      ...amounts,
    };
  });

  const grossSum = lines.reduce((s, l) => s + l.gross, 0);
  const totalsBase = computeAggregateTotals(grossSum, rate);
  const totals: EarningsTotals = {
    ...totalsBase,
    qualifyingOrders: lines.length,
    ticketsSold: lines.reduce((s, l) => s + l.ticketCount, 0),
  };

  const linePayoutSum = money(lines.reduce((s, l) => s + l.payout, 0));
  const payoutDiff = money(totals.payout - linePayoutSum);
  const roundingAdjustment = payoutDiff === 0 ? null : payoutDiff;

  const byEventMap = new Map<string, EventBreakdownRow>();
  for (const line of lines) {
    const existing = byEventMap.get(line.eventId);
    if (!existing) {
      byEventMap.set(line.eventId, {
        eventId: line.eventId,
        eventTitle: line.eventTitle,
        orders: 1,
        tickets: line.ticketCount,
        gross: line.gross,
        platformFee: 0,
        payout: 0,
      });
    } else {
      existing.orders += 1;
      existing.tickets += line.ticketCount;
      existing.gross = money(existing.gross + line.gross);
    }
  }

  const byEvent = Array.from(byEventMap.values()).map((row) => {
    const platformFee = money(row.gross * rate);
    const payout = money(row.gross - platformFee);
    return { ...row, platformFee, payout };
  });

  // Reconcile event payouts to aggregate if needed (aggregate wins).
  const eventPayoutSum = money(byEvent.reduce((s, r) => s + r.payout, 0));
  const eventDiff = money(totals.payout - eventPayoutSum);
  if (eventDiff !== 0 && byEvent.length > 0) {
    const last = byEvent[byEvent.length - 1];
    last.payout = money(last.payout + eventDiff);
  }

  return {
    rate,
    lines,
    totals,
    byEvent,
    roundingAdjustment,
    adminExceptions,
  };
}

/** Default filter window: last 30 days inclusive in Asia/Colombo. */
export function defaultEarningsDateRange(now = new Date()): { from: string; to: string } {
  const to = toColomboDateString(now.toISOString()) || '';
  const fromDate = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
  const from = toColomboDateString(fromDate.toISOString()) || '';
  return { from, to };
}
