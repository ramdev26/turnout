import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import type { EarningsOrderInput } from '../../src/utils/organizerEarningsMath';
import { isSettlementSettled } from '../../src/utils/organizerEarningsMath';

const here = path.dirname(fileURLToPath(import.meta.url));

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];
  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  };
  const headers = parseLine(lines[0]);
  return lines.slice(1).map((line) => {
    const cols = parseLine(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = cols[i] ?? '';
    });
    return row;
  });
}

export async function loadPayhereSettlementMap(
  xlsxPath = path.join(here, 'payhere-payments-sample.xlsx')
): Promise<Map<string, string>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsxPath);
  const sheet = wb.worksheets[0];
  const map = new Map<string, string>();
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const orderId = row.getCell(8).value;
    const status = row.getCell(16).value;
    if (orderId == null || status == null) return;
    const key = String(typeof orderId === 'number' ? Math.trunc(orderId) : orderId).trim();
    if (!key) return;
    map.set(key, String(status).trim());
  });
  return map;
}

export async function loadTurnoutOrdersFixture(
  csvPath = path.join(here, 'turnout-orders-2026-12-07.csv'),
  xlsxPath = path.join(here, 'payhere-payments-sample.xlsx')
): Promise<EarningsOrderInput[]> {
  const raw = fs.readFileSync(csvPath, 'utf8');
  const rows = parseCsv(raw);
  const settlements = await loadPayhereSettlementMap(xlsxPath);

  return rows.map((r) => {
    const orderId = String(r.order_id || '').trim();
    const settlementStatus = settlements.get(orderId) ?? null;
    return {
      orderId,
      createdAt: r.created_at,
      status: r.status,
      paymentMethod: r.payment_method,
      eventId: String(r.event_id),
      eventTitle: r.event_title,
      eventSlug: r.event_slug,
      buyerName: r.buyer_name,
      buyerEmail: r.buyer_email,
      ticketCount: Number(r.ticket_count) || 0,
      ticketTypes: r.tickets || '',
      couponCode: (r.coupon_code || '').trim() || null,
      totalAmount: Number(r.total_amount) || 0,
      settlementStatus,
      hasSuccessfulPayhereSettlement: isSettlementSettled(settlementStatus),
      refundedAt: null,
      disputed: false,
      refundRequested: false,
    };
  });
}
