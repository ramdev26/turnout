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
  /** When the export is scoped to exactly one event. */
  filteredEventTitle?: string | null;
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

function lkr(amount: number): string {
  return `LKR ${money(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function statementRef(slug: string, generatedAtIso: string): string {
  const d = new Date(generatedAtIso);
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(d)
    .replace(/-/g, '');
  const clean = slug.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'organizer';
  return `TRN-${clean}-${ymd}-001`;
}

export function buildSummaryPdfBase64(statement: EarningsStatement, meta: StatementMeta): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const margin = 56.7; // ~20mm
  const pageW = 595.28;
  const pageH = 841.89;
  const contentW = pageW - margin * 2;
  const dark = '#0A1F18';
  const green = '#1F6B3A';
  const muted = '#5B6B63';
  const ink = '#12201A';

  // Header band
  doc.setFillColor(dark);
  doc.rect(0, 0, pageW, 68, 'F');
  doc.setTextColor('#FFFFFF');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('TURNOUT', margin, 32);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor('#B7C7BE');
  doc.text(
    ['Scale Beyond (Private) Limited', '5 De Fonseka Road, Colombo 5, Sri Lanka', 'info@buildastore.io · bigturnout.co'],
    pageW - margin,
    24,
    { align: 'right' }
  );

  let y = 92;
  doc.setTextColor(muted);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('EARNINGS STATEMENT', margin, y);
  y += 18;
  doc.setTextColor(ink);
  doc.setFontSize(18);
  doc.text(meta.organizerName, margin, y);
  y += 16;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(muted);
  const generated = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(meta.generatedAtIso));
  doc.text(`Statement period: ${meta.periodLabel} · Generated: ${generated} · Currency: ${meta.currency}`, margin, y);
  y += 12;
  if (meta.filteredEventTitle) {
    doc.setTextColor(muted);
    doc.text(`Filtered to: ${meta.filteredEventTitle} only`, margin, y);
    y += 14;
  } else {
    y += 6;
  }

  // Hero card — explicit per-line Y offsets (no flex/gap equivalent).
  doc.setDrawColor('#D5DED8');
  doc.setLineWidth(1.2);
  doc.roundedRect(margin, y, contentW, 100, 6, 6, 'S');
  const heroY = y + 18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(muted);
  doc.text('AMOUNT PAYABLE TO ORGANIZER', margin + 14, heroY);
  doc.setFontSize(22);
  doc.setTextColor(green);
  doc.text(lkr(statement.totals.payout), margin + 14, heroY + 28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(ink);
  const rightX = margin + contentW - 14;
  doc.text(`Gross ticket revenue · ${lkr(statement.totals.gross)}`, rightX, heroY, { align: 'right' });
  doc.text(`Platform fee (${pctLabel(statement.rate)}) · ${lkr(statement.totals.platformFee)}`, rightX, heroY + 16, {
    align: 'right',
  });
  doc.text(
    `Qualifying sales · ${statement.totals.qualifyingOrders} orders · ${statement.totals.ticketsSold} tickets`,
    rightX,
    heroY + 32,
    { align: 'right' }
  );
  y += 112;
  doc.setFontSize(8.5);
  doc.setTextColor(muted);
  doc.text('Platform fee is inclusive of all payment-gateway charges. See Terms below.', margin, y);
  y += 22;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(ink);
  doc.text('Breakdown by event', margin, y);
  y += 14;
  doc.setFontSize(8);
  doc.setTextColor(muted);
  const cols = [
    { x: margin, label: 'Event', align: 'left' as const },
    { x: margin + 180, label: 'Orders', align: 'right' as const },
    { x: margin + 230, label: 'Tickets', align: 'right' as const },
    { x: margin + 310, label: 'Gross', align: 'right' as const },
    { x: margin + 390, label: 'Platform fee', align: 'right' as const },
    { x: margin + contentW, label: 'Payout', align: 'right' as const },
  ];
  for (const c of cols) doc.text(c.label, c.x, y, { align: c.align });
  y += 4;
  doc.setDrawColor('#D5DED8');
  doc.line(margin, y, margin + contentW, y);
  y += 12;
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(ink);
  statement.byEvent.forEach((row, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(244, 247, 245);
      doc.rect(margin, y - 9, contentW, 14, 'F');
    }
    doc.text(row.eventTitle.slice(0, 28), cols[0].x, y, { align: 'left' });
    doc.text(String(row.orders), cols[1].x, y, { align: 'right' });
    doc.text(String(row.tickets), cols[2].x, y, { align: 'right' });
    doc.text(lkr(row.gross), cols[3].x, y, { align: 'right' });
    doc.text(lkr(row.platformFee), cols[4].x, y, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(green);
    doc.text(lkr(row.payout), cols[5].x, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(ink);
    y += 14;
  });
  doc.setDrawColor('#C9D4CE');
  doc.line(margin, y - 8, margin + contentW, y - 8);
  doc.setFont('helvetica', 'bold');
  doc.text('Total', cols[0].x, y);
  doc.text(String(statement.totals.qualifyingOrders), cols[1].x, y, { align: 'right' });
  doc.text(String(statement.totals.ticketsSold), cols[2].x, y, { align: 'right' });
  doc.text(lkr(statement.totals.gross), cols[3].x, y, { align: 'right' });
  doc.text(lkr(statement.totals.platformFee), cols[4].x, y, { align: 'right' });
  doc.setTextColor(green);
  doc.text(lkr(statement.totals.payout), cols[5].x, y, { align: 'right' });
  y += 22;

  doc.setTextColor(ink);
  doc.setFontSize(11);
  doc.text('Terms', margin, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const terms = [
    `Turnout charges a single platform fee of ${pctLabel(statement.rate)} of gross ticket value. This fee is inclusive of all payment-gateway charges — the organizer is not billed separately for payment processing.`,
    'This statement excludes complimentary tickets (VIP invites), refunded, failed, and pending orders, and any pre-launch test transactions. Only orders settled through PayHere in Authorized or Paid out status are included.',
    `Payout will be transferred to the organizer's nominated bank account within 7 business days of statement issue. For any query on this statement, reply to this email or write to ${ORGANIZER_EARNINGS_SUPPORT_EMAIL} quoting the statement reference below.`,
  ];
  for (const para of terms) {
    const wrapped = doc.splitTextToSize(para, contentW);
    doc.text(wrapped, margin, y);
    y += wrapped.length * 12 + 6;
  }

  doc.setDrawColor('#D5DED8');
  doc.line(margin, pageH - 42, margin + contentW, pageH - 42);
  doc.setFontSize(7.5);
  doc.setTextColor(muted);
  doc.text(`Statement ref: ${statementRef(meta.organizerSlug, meta.generatedAtIso)}`, margin, pageH - 28);
  doc.text('Page 1 of 1', pageW / 2, pageH - 28, { align: 'center' });
  doc.text('Generated by Turnout · bigturnout.co', pageW - margin, pageH - 28, { align: 'right' });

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
