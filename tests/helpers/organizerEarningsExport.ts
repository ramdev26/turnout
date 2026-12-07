import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import {
  formatColomboDateTime,
  money,
  type EarningsStatement,
} from '../../src/utils/organizerEarningsMath';
import { ORGANIZER_EARNINGS_SUPPORT_EMAIL } from '../../src/utils/organizerEarningsConfig';

export type StatementMeta = {
  organizerName: string;
  organizerSlug: string;
  periodLabel: string;
  eventScopeLabel: string;
  generatedAtIso: string;
  currency: string;
};

function pctLabel(rate: number): string {
  return `${money(rate * 100)}%`;
}

export function buildTransactionsCsv(statement: EarningsStatement): string {
  const header = [
    'Order date',
    'Order ID',
    'Event',
    'Ticket type(s)',
    'Tickets',
    'Customer name',
    'Customer email',
    'Coupon code',
    'Gross (LKR)',
    `Platform fee ${pctLabel(statement.rate)} (LKR)`,
    'Payout (LKR)',
  ];
  const lines = [header.join(',')];
  const esc = (v: string | number | null) => {
    const s = v == null ? '' : String(v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  for (const row of statement.lines) {
    lines.push(
      [
        formatColomboDateTime(row.createdAt),
        row.orderId,
        row.eventTitle,
        row.ticketTypes,
        row.ticketCount,
        row.buyerName,
        row.buyerEmail,
        row.couponCode || '',
        money(row.gross).toFixed(2),
        money(row.platformFee).toFixed(2),
        money(row.payout).toFixed(2),
      ]
        .map(esc)
        .join(',')
    );
  }
  if (statement.roundingAdjustment != null) {
    lines.push(
      [
        '',
        '',
        'Rounding adjustment',
        '',
        '',
        '',
        '',
        '',
        '0.00',
        '0.00',
        money(statement.roundingAdjustment).toFixed(2),
      ]
        .map(esc)
        .join(',')
    );
  }
  lines.push(
    [
      '',
      '',
      'Totals',
      '',
      statement.totals.ticketsSold,
      '',
      '',
      '',
      money(statement.totals.gross).toFixed(2),
      money(statement.totals.platformFee).toFixed(2),
      money(statement.totals.payout).toFixed(2),
    ]
      .map(esc)
      .join(',')
  );
  return `${lines.join('\n')}\n`;
}

export async function buildStatementXlsxBuffer(
  statement: EarningsStatement,
  meta: StatementMeta
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Turnout';
  wb.created = new Date(meta.generatedAtIso);

  const moneyFmt = '#,##0.00;(#,##0.00);-';
  const font = { name: 'Arial', size: 10 };

  // ---- Summary ----
  const summary = wb.addWorksheet('Summary');
  summary.views = [{ state: 'frozen', ySplit: 1 }];
  summary.getColumn(1).width = 28;
  summary.getColumn(2).width = 22;
  summary.getColumn(3).width = 12;
  summary.getColumn(4).width = 12;
  summary.getColumn(5).width = 16;
  summary.getColumn(6).width = 16;
  summary.getColumn(7).width = 16;

  const s = (row: number, col: number, value: string | number, opts?: Partial<ExcelJS.Style>) => {
    const cell = summary.getCell(row, col);
    cell.value = value;
    cell.font = { ...font, ...(opts?.font || {}) };
    if (opts?.numFmt) cell.numFmt = opts.numFmt;
    if (opts?.fill) cell.fill = opts.fill;
  };

  s(1, 1, 'Turnout organizer earnings statement', { font: { ...font, bold: true, size: 14 } });
  s(3, 1, 'Organizer');
  s(3, 2, meta.organizerName);
  s(4, 1, 'Statement period');
  s(4, 2, meta.periodLabel);
  s(5, 1, 'Event scope');
  s(5, 2, meta.eventScopeLabel);
  s(6, 1, 'Generated at');
  s(6, 2, formatColomboDateTime(meta.generatedAtIso));
  s(7, 1, 'Currency');
  s(7, 2, meta.currency);

  s(9, 1, 'Key figures', { font: { ...font, bold: true, size: 12 } });
  s(10, 1, 'Qualifying orders');
  s(10, 2, statement.totals.qualifyingOrders);
  s(11, 1, 'Tickets sold');
  s(11, 2, statement.totals.ticketsSold);
  s(12, 1, 'Gross ticket revenue');
  s(12, 2, statement.totals.gross, { numFmt: moneyFmt });
  s(13, 1, `Platform fee (${pctLabel(statement.rate)})`);
  s(13, 2, statement.totals.platformFee, { numFmt: moneyFmt });
  s(14, 1, 'Organizer payout');
  s(14, 2, statement.totals.payout, {
    numFmt: moneyFmt,
    font: { ...font, bold: true },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9F99D' } },
  });
  s(15, 1, 'Amount Turnout will transfer', { font: { ...font, italic: true, size: 9 } });

  s(17, 1, 'Per-event breakdown', { font: { ...font, bold: true, size: 12 } });
  const hdr = ['Event', 'Orders', 'Tickets', 'Gross', 'Platform fee', 'Payout'];
  hdr.forEach((h, i) => s(18, i + 1, h, { font: { ...font, bold: true } }));

  const firstDataRow = 19;
  statement.byEvent.forEach((row, idx) => {
    const r = firstDataRow + idx;
    s(r, 1, row.eventTitle);
    s(r, 2, row.orders);
    s(r, 3, row.tickets);
    s(r, 4, row.gross, { numFmt: moneyFmt });
    s(r, 5, row.platformFee, { numFmt: moneyFmt });
    s(r, 6, row.payout, { numFmt: moneyFmt });
  });
  const lastDataRow = firstDataRow + Math.max(statement.byEvent.length, 1) - 1;
  const totalsRow = lastDataRow + 1;
  s(totalsRow, 1, 'Totals', { font: { ...font, bold: true } });
  if (statement.byEvent.length > 0) {
    summary.getCell(totalsRow, 2).value = { formula: `SUM(B${firstDataRow}:B${lastDataRow})` };
    summary.getCell(totalsRow, 3).value = { formula: `SUM(C${firstDataRow}:C${lastDataRow})` };
    summary.getCell(totalsRow, 4).value = { formula: `SUM(D${firstDataRow}:D${lastDataRow})` };
    summary.getCell(totalsRow, 5).value = { formula: `SUM(E${firstDataRow}:E${lastDataRow})` };
    summary.getCell(totalsRow, 6).value = { formula: `SUM(F${firstDataRow}:F${lastDataRow})` };
  } else {
    s(totalsRow, 2, 0);
    s(totalsRow, 3, 0);
    s(totalsRow, 4, 0, { numFmt: moneyFmt });
    s(totalsRow, 5, 0, { numFmt: moneyFmt });
    s(totalsRow, 6, 0, { numFmt: moneyFmt });
  }
  for (let c = 2; c <= 6; c += 1) {
    summary.getCell(totalsRow, c).font = { ...font, bold: true };
    if (c >= 4) summary.getCell(totalsRow, c).numFmt = moneyFmt;
  }

  // ---- Transactions ----
  const tx = wb.addWorksheet('Transactions');
  tx.views = [{ state: 'frozen', ySplit: 1 }];
  const txHeaders = [
    'Order date',
    'Order ID',
    'Event',
    'Ticket type(s)',
    'Tickets',
    'Customer name',
    'Customer email',
    'Coupon code',
    'Gross (LKR)',
    `Platform fee ${pctLabel(statement.rate)} (LKR)`,
    'Payout (LKR)',
  ];
  txHeaders.forEach((h, i) => {
    const cell = tx.getCell(1, i + 1);
    cell.value = h;
    cell.font = { ...font, bold: true };
  });
  tx.columns = [
    { width: 18 },
    { width: 12 },
    { width: 22 },
    { width: 24 },
    { width: 10 },
    { width: 22 },
    { width: 28 },
    { width: 14 },
    { width: 14 },
    { width: 18 },
    { width: 14 },
  ];

  statement.lines.forEach((row, idx) => {
    const r = idx + 2;
    tx.getCell(r, 1).value = formatColomboDateTime(row.createdAt);
    tx.getCell(r, 2).value = row.orderId;
    tx.getCell(r, 3).value = row.eventTitle;
    tx.getCell(r, 4).value = row.ticketTypes;
    tx.getCell(r, 5).value = row.ticketCount;
    tx.getCell(r, 6).value = row.buyerName;
    tx.getCell(r, 7).value = row.buyerEmail;
    tx.getCell(r, 8).value = row.couponCode || '';
    tx.getCell(r, 9).value = row.gross;
    tx.getCell(r, 10).value = row.platformFee;
    tx.getCell(r, 11).value = row.payout;
    for (let c = 1; c <= 11; c += 1) tx.getCell(r, c).font = font;
    for (const c of [9, 10, 11]) tx.getCell(r, c).numFmt = moneyFmt;
  });

  let footerRow = statement.lines.length + 2;
  if (statement.roundingAdjustment != null) {
    tx.getCell(footerRow, 3).value = 'Rounding adjustment';
    tx.getCell(footerRow, 9).value = 0;
    tx.getCell(footerRow, 10).value = 0;
    tx.getCell(footerRow, 11).value = statement.roundingAdjustment;
    for (const c of [9, 10, 11]) tx.getCell(footerRow, c).numFmt = moneyFmt;
    footerRow += 1;
  }

  const firstTx = 2;
  const lastTx = Math.max(statement.lines.length + 1, 1);
  const hasRows = statement.lines.length > 0;
  tx.getCell(footerRow, 3).value = 'Totals';
  tx.getCell(footerRow, 3).font = { ...font, bold: true };
  if (hasRows) {
    tx.getCell(footerRow, 5).value = { formula: `SUM(E${firstTx}:E${lastTx})` };
    tx.getCell(footerRow, 9).value = { formula: `SUM(I${firstTx}:I${lastTx})` };
    tx.getCell(footerRow, 10).value = { formula: `SUM(J${firstTx}:J${lastTx})` };
    if (statement.roundingAdjustment != null) {
      tx.getCell(footerRow, 11).value = {
        formula: `SUM(K${firstTx}:K${footerRow - 1})`,
      };
    } else {
      tx.getCell(footerRow, 11).value = { formula: `SUM(K${firstTx}:K${lastTx})` };
    }
  } else {
    tx.getCell(footerRow, 5).value = 0;
    tx.getCell(footerRow, 9).value = 0;
    tx.getCell(footerRow, 10).value = 0;
    tx.getCell(footerRow, 11).value = 0;
  }
  for (const c of [5, 9, 10, 11]) {
    tx.getCell(footerRow, c).font = { ...font, bold: true };
    if (c >= 9) tx.getCell(footerRow, c).numFmt = moneyFmt;
  }

  // ---- Terms ----
  const terms = wb.addWorksheet('Terms');
  terms.getColumn(1).width = 100;
  const paragraphs = [
    `How the platform fee works: Turnout charges a single all-inclusive platform fee of ${pctLabel(statement.rate)} of your gross ticket revenue. That fee already covers payment processing — you are not billed separately for gateway fees.`,
    'What is excluded: Complimentary VIP invite passes, refunded orders, failed or pending checkouts, and pre-launch test transactions do not appear on this statement and are not included in your payout.',
    `Payouts & questions: Turnout transfers the Organizer payout shown on the Summary sheet according to the payout schedule agreed with your account. For questions about this statement, email ${ORGANIZER_EARNINGS_SUPPORT_EMAIL}.`,
  ];
  paragraphs.forEach((p, i) => {
    const cell = terms.getCell(i + 1, 1);
    cell.value = p;
    cell.font = font;
    cell.alignment = { wrapText: true, vertical: 'top' };
    terms.getRow(i + 1).height = 48;
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export function buildSummaryPdfBase64(statement: EarningsStatement, meta: StatementMeta): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const margin = 48;
  let y = margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('TURNOUT', margin, y);
  y += 22;
  doc.setFontSize(12);
  doc.text('Organizer earnings statement', margin, y);
  y += 28;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  const lines = [
    `Organizer: ${meta.organizerName}`,
    `Period: ${meta.periodLabel}`,
    `Events: ${meta.eventScopeLabel}`,
    `Generated: ${formatColomboDateTime(meta.generatedAtIso)} (${meta.currency})`,
    '',
    `Qualifying orders: ${statement.totals.qualifyingOrders}`,
    `Tickets sold: ${statement.totals.ticketsSold}`,
    `Gross ticket revenue: LKR ${money(statement.totals.gross).toFixed(2)}`,
    `Platform fee (${pctLabel(statement.rate)}): LKR ${money(statement.totals.platformFee).toFixed(2)}`,
    `Organizer payout: LKR ${money(statement.totals.payout).toFixed(2)}`,
    '',
    'This is the amount Turnout will transfer for the filtered sales above.',
  ];
  for (const line of lines) {
    doc.text(line, margin, y);
    y += 16;
  }
  y += 12;
  doc.setFont('helvetica', 'bold');
  doc.text('Per-event breakdown', margin, y);
  y += 18;
  doc.setFont('helvetica', 'normal');
  for (const row of statement.byEvent) {
    const text = `${row.eventTitle}: ${row.orders} orders · ${row.tickets} tickets · Gross ${money(row.gross).toFixed(2)} · Fee ${money(row.platformFee).toFixed(2)} · Payout ${money(row.payout).toFixed(2)}`;
    const wrapped = doc.splitTextToSize(text, 500);
    doc.text(wrapped, margin, y);
    y += wrapped.length * 14 + 4;
    if (y > 760) break;
  }
  return doc.output('datauristring').split(',')[1] || '';
}

export function buildEarningsFilename(opts: {
  organizerSlug: string;
  from: string;
  to: string;
  eventSlug?: string | null;
  ext: 'xlsx' | 'csv' | 'pdf';
}): string {
  const parts = ['turnout-earnings', opts.organizerSlug];
  if (opts.eventSlug) parts.push(opts.eventSlug);
  parts.push(opts.from, opts.to);
  return `${parts.join('_')}.${opts.ext}`;
}

export function readCsvTotals(csv: string): { tickets: number; gross: number; fee: number; payout: number } {
  const lines = csv.trim().split(/\r?\n/);
  const last = lines[lines.length - 1]?.split(',') || [];
  // Totals row ends with tickets, empty, empty, empty, gross, fee, payout — fragile;
  // prefer scanning for a Totals label.
  const totalsLine = [...lines].reverse().find((l) => l.includes('Totals')) || lines[lines.length - 1];
  const cols = totalsLine.match(/("([^"]|"")*"|[^,]*)/g) || [];
  const nums = cols.map((c) => c.replace(/^"|"$/g, '')).filter((c) => /^-?\d+(\.\d+)?$/.test(c));
  // Expect tickets, gross, fee, payout near the end
  const payout = Number(nums[nums.length - 1] || 0);
  const fee = Number(nums[nums.length - 2] || 0);
  const gross = Number(nums[nums.length - 3] || 0);
  const tickets = Number(nums[nums.length - 4] || 0);
  return { tickets, gross, fee, payout };
}
