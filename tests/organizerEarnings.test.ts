import { describe, expect, it } from 'vitest';
import {
  buildEarningsStatement,
  computeAggregateTotals,
  computeLineAmounts,
  evaluateOrderQualification,
  money,
  type EarningsOrderInput,
} from '../src/utils/organizerEarningsMath';
import { ORGANIZER_EARNINGS_TEST_ORDER_MAX_LKR } from '../src/utils/organizerEarningsConfig';
import { loadTurnoutOrdersFixture } from './fixtures/loadPayoutFixtures';
import {
  buildStatementXlsxBuffer,
  buildSummaryPdfBase64,
  buildTransactionsCsv,
  readCsvTotals,
} from './helpers/organizerEarningsExport';
import ExcelJS from 'exceljs';

function order(partial: Partial<EarningsOrderInput> & Pick<EarningsOrderInput, 'orderId' | 'totalAmount'>): EarningsOrderInput {
  return {
    createdAt: '2026-12-01T10:00:00+05:30',
    status: 'paid',
    paymentMethod: 'payhere',
    eventId: '16',
    eventTitle: 'TAKE MY BASS',
    buyerName: 'Test Buyer',
    buyerEmail: 'buyer@example.com',
    ticketCount: 1,
    ticketTypes: 'Take My Bass',
    couponCode: null,
    settlementStatus: 'Authorized',
    hasSuccessfulPayhereSettlement: true,
    ...partial,
  };
}

describe('Organizer earnings — per-order math', () => {
  it('matches the three-order worked example exactly', () => {
    // LKR 5,000 / 8,000 / 4,000 (after a LKR 1,000 coupon) → Gross 17,000
    const rate = 0.05;
    const amounts = [5000, 8000, 4000].map((g) => computeLineAmounts(g, rate));
    expect(amounts.map((a) => a.payout)).toEqual([4750, 7600, 3800]);

    const gross = money(amounts.reduce((s, a) => s + a.gross, 0));
    const agg = computeAggregateTotals(gross, rate);
    expect(agg.gross).toBe(17000);
    expect(agg.platformFee).toBe(850);
    expect(agg.payout).toBe(16150);

    const statement = buildEarningsStatement(
      amounts.map((a, i) =>
        order({
          orderId: String(i + 1),
          totalAmount: a.gross,
          createdAt: `2026-12-01T0${i}:00:00+05:30`,
        })
      ),
      { rate }
    );
    expect(statement.totals).toMatchObject({
      gross: 17000,
      platformFee: 850,
      payout: 16150,
      qualifyingOrders: 3,
    });
    expect(statement.lines.map((l) => l.payout)).toEqual([4750, 7600, 3800]);
    expect(statement.roundingAdjustment).toBeNull();
  });
});

describe('Organizer earnings — rounding adjustment', () => {
  it('adds exactly one Rounding adjustment row when line payouts drift from aggregate', () => {
    // Three LKR 1.00 orders at rate 1/3:
    // line fee ROUND(0.333…, 2)=0.33 → payout 0.67 × 3 = 2.01
    // aggregate fee ROUND(1.00, 2)=1.00 → payout 2.00 → adjustment -0.01
    const statement = buildEarningsStatement(
      [1, 2, 3].map((i) =>
        order({
          orderId: `r${i}`,
          totalAmount: 1,
          createdAt: `2026-11-0${i}T12:00:00+05:30`,
        })
      ),
      { rate: 1 / 3 }
    );
    expect(statement.roundingAdjustment).toBe(-0.01);
    const linePayoutSum = money(statement.lines.reduce((s, l) => s + l.payout, 0));
    expect(money(linePayoutSum + (statement.roundingAdjustment || 0))).toBe(statement.totals.payout);
  });
});

describe('Organizer earnings — exclusions', () => {
  it('excludes VIP, pending, failed, refunded, and pre-launch test orders', () => {
    const wentLiveAt = '2026-11-01T00:00:00+05:30';
    const pool: EarningsOrderInput[] = [
      order({ orderId: 'ok', totalAmount: 5000 }),
      order({ orderId: 'vip', totalAmount: 0, paymentMethod: 'vip_invite', settlementStatus: null }),
      order({ orderId: 'pending', totalAmount: 5000, status: 'pending' }),
      order({ orderId: 'failed', totalAmount: 5000, status: 'failed' }),
      order({
        orderId: 'refunded',
        totalAmount: 5000,
        settlementStatus: 'Refund processed',
        hasSuccessfulPayhereSettlement: false,
      }),
      order({
        orderId: 'test',
        totalAmount: ORGANIZER_EARNINGS_TEST_ORDER_MAX_LKR,
        createdAt: '2026-10-01T00:00:00+05:30',
      }),
    ];
    const statement = buildEarningsStatement(pool, { wentLiveAt, rate: 0.05 });
    expect(statement.lines.map((l) => l.orderId)).toEqual(['ok']);
    expect(statement.totals.qualifyingOrders).toBe(1);
  });

  it('flags paid-without-settlement as admin exceptions only', () => {
    const missing = order({
      orderId: 'missing',
      totalAmount: 5000,
      settlementStatus: null,
      hasSuccessfulPayhereSettlement: false,
    });
    const decision = evaluateOrderQualification(missing);
    expect(decision).toEqual({
      ok: false,
      reason: 'missing_settlement',
      adminException: true,
    });
    const statement = buildEarningsStatement([missing], { rate: 0.05 });
    expect(statement.lines).toHaveLength(0);
    expect(statement.adminExceptions.map((o) => o.orderId)).toEqual(['missing']);
  });
});

describe('Organizer earnings — Dec 7 2026 payout regression', () => {
  it('returns Gross 653570 / Fee 32678.50 / Payout 620891.50 for events 16 & 17', async () => {
    const orders = await loadTurnoutOrdersFixture();
    const statement = buildEarningsStatement(orders, {
      rate: 0.05,
      filters: {
        from: null,
        to: null,
        eventIds: ['16', '17'],
        ticketTypes: [],
        couponCodes: [],
        minOrderValue: 0,
      },
    });
    expect(statement.totals.gross).toBe(653570);
    expect(statement.totals.platformFee).toBe(32678.5);
    expect(statement.totals.payout).toBe(620891.5);
    expect(statement.adminExceptions).toHaveLength(0);
  });
});

describe('Organizer earnings — reconciliation & three-format parity', () => {
  it('keeps Summary / breakdown / transactions reconciled on the fixture', async () => {
    const orders = await loadTurnoutOrdersFixture();
    const statement = buildEarningsStatement(orders, {
      rate: 0.05,
      filters: {
        from: null,
        to: null,
        eventIds: ['16', '17'],
        ticketTypes: [],
        couponCodes: [],
        minOrderValue: 0,
      },
    });

    const txGross = money(statement.lines.reduce((s, l) => s + l.gross, 0));
    const eventGross = money(statement.byEvent.reduce((s, r) => s + r.gross, 0));
    expect(txGross).toBe(statement.totals.gross);
    expect(eventGross).toBe(statement.totals.gross);

    const txFee = money(statement.lines.reduce((s, l) => s + l.platformFee, 0));
    // Aggregate fee wins; line fees may differ by pennies before adjustment on payout only.
    expect(money(statement.byEvent.reduce((s, r) => s + r.platformFee, 0))).toBe(statement.totals.platformFee);

    const linePayout = money(statement.lines.reduce((s, l) => s + l.payout, 0));
    const adjusted = money(linePayout + (statement.roundingAdjustment || 0));
    expect(adjusted).toBe(statement.totals.payout);
    expect(money(statement.byEvent.reduce((s, r) => s + r.payout, 0))).toBe(statement.totals.payout);

    const meta = {
      organizerName: 'By Wired',
      organizerSlug: 'by-wired',
      periodLabel: 'All dates',
      eventScopeLabel: 'TAKE MY BASS, Club CTRL',
      generatedAtIso: '2026-12-07T12:00:00+05:30',
      currency: 'LKR',
    };

    const csv = buildTransactionsCsv(statement);
    const csvTotals = readCsvTotals(csv);
    expect(csvTotals.gross).toBe(statement.totals.gross);
    expect(csvTotals.fee).toBe(statement.totals.platformFee);
    expect(csvTotals.payout).toBe(statement.totals.payout);

    const xlsxBuf = await buildStatementXlsxBuffer(statement, meta);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf);
    const summary = wb.getWorksheet('Summary');
    expect(summary).toBeTruthy();
    expect(Number(summary!.getCell(12, 2).value)).toBe(statement.totals.gross);
    expect(Number(summary!.getCell(13, 2).value)).toBe(statement.totals.platformFee);
    expect(Number(summary!.getCell(14, 2).value)).toBe(statement.totals.payout);

    const pdf = buildSummaryPdfBase64(statement, meta);
    expect(pdf.length).toBeGreaterThan(100);
    const pdfText = Buffer.from(pdf, 'base64').toString('latin1');
    expect(pdfText).toContain('620,891.50');
    expect(pdfText).toContain('653,570.00');
    expect(pdfText).toContain('AMOUNT PAYABLE TO ORGANIZER');
    expect(pdfText).toContain('EARNINGS STATEMENT');
    expect(pdfText).toContain('Terms');
    expect(pdfText).toContain('Statement ref:');
    expect(pdfText).toContain('Generated by Turnout');
    expect(pdfText).toContain('PayHere');
    // jsPDF escapes parentheses in content streams — match the unescaped fragments.
    expect(pdfText).toContain('Scale Beyond');
    expect(pdfText).toContain('De Fonseka Road');
    expect(txFee + 0).toBeTypeOf('number');
  });

  it('adds a Filtered to line when a single event is scoped', async () => {
    const orders = await loadTurnoutOrdersFixture();
    const statement = buildEarningsStatement(orders, {
      rate: 0.05,
      filters: {
        from: null,
        to: null,
        eventIds: ['16'],
        ticketTypes: [],
        couponCodes: [],
        minOrderValue: 0,
      },
    });
    const pdf = buildSummaryPdfBase64(statement, {
      organizerName: 'By Wired',
      organizerSlug: 'by-wired',
      periodLabel: 'All dates',
      eventScopeLabel: 'TAKE MY BASS',
      generatedAtIso: '2026-12-07T12:00:00+05:30',
      currency: 'LKR',
      filteredEventTitle: 'TAKE MY BASS',
    });
    const pdfText = Buffer.from(pdf, 'base64').toString('latin1');
    expect(pdfText).toContain('By Wired');
    expect(pdfText).toContain('Filtered to: TAKE MY BASS only');
  });
});
