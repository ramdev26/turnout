/**
 * Smoke-check the earnings PDF HTML template layout:
 * - no flex/gap (table + margin-bottom only)
 * - Terms + Footer present
 * - Chrome print-to-pdf when available
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const outDir = '/opt/cursor/artifacts/earnings-pdf-verify';
mkdirSync(outDir, { recursive: true });

const green = '#1F6B3A';
const dark = '#0A1F18';
const muted = '#5B6B63';
const ink = '#12201A';
const num = 'font-variant-numeric:tabular-nums;font-feature-settings:"tnum";';

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: Inter, Arial, Helvetica, sans-serif; color: ${ink}; font-size: 10.5pt; width: 210mm; min-height: 297mm; }
.page { padding: 0 0 18mm 0; }
.header { background: ${dark}; color: #fff; width: 100%; height: 24mm; padding: 0 20mm; }
.header-table { width: 100%; height: 24mm; border-collapse: collapse; }
.header-table td { vertical-align: middle; padding: 0; }
.logo { font-size: 18pt; font-weight: 800; letter-spacing: 0.04em; color: #fff; }
.addr { text-align: right; font-size: 7.5pt; color: #B7C7BE; }
.addr-line { display: block; margin: 0 0 3px 0; line-height: 1.25; }
.addr-line:last-child { margin-bottom: 0; }
.content { padding: 12mm 20mm 0 20mm; }
.eyebrow { font-size: 8pt; letter-spacing: 0.18em; font-weight: 700; color: ${muted}; margin: 0 0 4px 0; }
h1 { font-size: 20pt; margin: 0 0 6px 0; font-weight: 800; }
.meta { color: ${muted}; font-size: 9pt; margin: 0 0 14px 0; }
.hero { border: 1.5px solid #D5DED8; border-radius: 10px; padding: 14px 16px; width: 100%; margin: 0 0 8px 0; }
.hero-table { width: 100%; border-collapse: collapse; }
.hero-table td { vertical-align: middle; padding: 0; }
.hero-left { width: 52%; padding-right: 16px; }
.hero-right { width: 48%; text-align: right; }
.label { font-size: 7.5pt; letter-spacing: 0.14em; font-weight: 700; color: ${muted}; margin: 0 0 8px 0; }
.amount { font-size: 26pt; font-weight: 800; color: ${green}; margin: 0; ${num} }
.stat-line { display: block; margin: 0 0 8px 0; font-size: 9pt; color: ${ink}; line-height: 1.3; ${num} }
.stat-line:last-child { margin-bottom: 0; }
.caption { margin: 0 0 16px 0; font-size: 8.5pt; color: ${muted}; }
h2 { font-size: 11pt; margin: 0 0 8px 0; font-weight: 700; }
.breakdown { width: 100%; border-collapse: collapse; font-size: 9pt; margin: 0 0 18px 0; }
.breakdown th { text-align: right; padding: 8px 6px; color: ${muted}; font-weight: 700; border-bottom: 1px solid #D5DED8; }
.breakdown th.c-event, .breakdown td.c-event { text-align: left; }
.breakdown td { padding: 8px 6px; }
.breakdown td.c-num { text-align: right; ${num} }
.breakdown td.c-payout { font-weight: 700; color: ${green}; }
.breakdown tr.totals td { border-top: 1px solid #C9D4CE; font-weight: 700; padding-top: 10px; }
.terms p { font-size: 9pt; line-height: 1.45; margin: 0 0 8px 0; }
.footer { width: 100%; border-top: 1px solid #D5DED8; padding-top: 8px; margin-top: 8px; }
.footer-table { width: 100%; border-collapse: collapse; font-size: 7.5pt; color: ${muted}; }
.footer-left { text-align: left; width: 42%; }
.footer-center { text-align: center; width: 16%; }
.footer-right { text-align: right; width: 42%; }
</style></head><body>
<div class="page">
  <div class="header">
    <table class="header-table" role="presentation"><tr>
      <td class="logo">TURNOUT</td>
      <td class="addr">
        <span class="addr-line">Scale Beyond (Private) Limited</span>
        <span class="addr-line">5 De Fonseka Road, Colombo 5, Sri Lanka</span>
        <span class="addr-line">info@buildastore.io · bigturnout.co</span>
      </td>
    </tr></table>
  </div>
  <div class="content">
    <div class="eyebrow">EARNINGS STATEMENT</div>
    <h1>By Wired</h1>
    <div class="meta">Statement period: 8 Nov 2026 – 7 Dec 2026 · Generated: 7 Dec 2026 · Currency: LKR</div>
    <div class="hero">
      <table class="hero-table" role="presentation"><tr>
        <td class="hero-left">
          <div class="label">AMOUNT PAYABLE TO ORGANIZER</div>
          <div class="amount">LKR 620,891.50</div>
        </td>
        <td class="hero-right">
          <span class="stat-line">Gross ticket revenue · LKR 653,570.00</span>
          <span class="stat-line">Platform fee (5%) · LKR 32,678.50</span>
          <span class="stat-line">Qualifying sales · 83 orders · 115 tickets</span>
        </td>
      </tr></table>
    </div>
    <div class="caption">Platform fee is inclusive of all payment-gateway charges. See Terms below.</div>
    <h2>Breakdown by event</h2>
    <table class="breakdown">
      <thead><tr>
        <th class="c-event">Event</th><th>Orders</th><th>Tickets</th><th>Gross</th><th>Platform fee</th><th>Payout</th>
      </tr></thead>
      <tbody>
        <tr><td class="c-event">Take My Bass</td><td class="c-num">48</td><td class="c-num">65</td><td class="c-num">LKR 407,730.00</td><td class="c-num">LKR 20,386.50</td><td class="c-num c-payout">LKR 387,343.50</td></tr>
        <tr style="background:#F4F7F5"><td class="c-event">Club CTRL</td><td class="c-num">35</td><td class="c-num">50</td><td class="c-num">LKR 245,840.00</td><td class="c-num">LKR 12,292.00</td><td class="c-num c-payout">LKR 233,548.00</td></tr>
        <tr class="totals"><td class="c-event">Total</td><td class="c-num">83</td><td class="c-num">115</td><td class="c-num">LKR 653,570.00</td><td class="c-num">LKR 32,678.50</td><td class="c-num c-payout">LKR 620,891.50</td></tr>
      </tbody>
    </table>
    <div class="terms">
      <h2>Terms</h2>
      <p>Turnout charges a single platform fee of 5% of gross ticket value. This fee is inclusive of all payment-gateway charges — the organizer is not billed separately for payment processing.</p>
      <p>This statement excludes complimentary tickets (VIP invites), refunded, failed, and pending orders, and any pre-launch test transactions. Only orders settled through PayHere in Authorized or Paid out status are included.</p>
      <p>Payout will be transferred to the organizer's nominated bank account within 7 business days of statement issue. For any query on this statement, reply to this email or write to info@buildastore.io quoting the statement reference below.</p>
    </div>
    <div class="footer">
      <table class="footer-table" role="presentation"><tr>
        <td class="footer-left">Statement ref: TRN-by-wired-20261207-001</td>
        <td class="footer-center">Page 1 of 1</td>
        <td class="footer-right">Generated by Turnout · bigturnout.co</td>
      </tr></table>
    </div>
  </div>
</div>
</body></html>`;

const htmlPath = join(outDir, 'statement.html');
const pdfPath = join(outDir, 'statement-chrome.pdf');
writeFileSync(htmlPath, html);

// Structural checks on template (must match PHP rules).
const php = readFileSync('cpanel/api/lib/organizer_earnings_statement.php', 'utf8');
const htmlFn = php.slice(php.indexOf('function earnings_statement_html'), php.indexOf('function earnings_pdf_via_chrome'));
const badFlex = /display\s*:\s*flex/i.test(htmlFn) || /\bgap\s*:/i.test(htmlFn);
const hasTerms = htmlFn.includes('class="terms"') && htmlFn.includes('Statement ref:');
const hasTables = htmlFn.includes('header-table') && htmlFn.includes('hero-table') && htmlFn.includes('footer-table');
const hasMarginBottom = htmlFn.includes('addr-line') && htmlFn.includes('stat-line');
const hasTnum = htmlFn.includes('tabular-nums') || htmlFn.includes('"tnum"');
const pageMarginZero = htmlFn.includes('@page { size: A4; margin: 0; }') || htmlFn.includes('@page { size: A4; margin: 0 }');

console.log(
  JSON.stringify(
    {
      phpTemplate: {
        noFlexGap: !badFlex,
        hasTermsFooter: hasTerms,
        tableLayouts: hasTables,
        stackedMargins: hasMarginBottom,
        tabularNums: hasTnum,
        pageMarginZero,
      },
    },
    null,
    2
  )
);

if (badFlex || !hasTerms || !hasTables || !pageMarginZero) {
  console.error('PHP HTML template checks failed');
  process.exit(1);
}

const chrome =
  ['/usr/local/bin/google-chrome', 'google-chrome', 'chromium', 'chromium-browser'].find((b) => {
    if (b.startsWith('/')) return existsSync(b);
    const r = spawnSync('command', ['-v', b], { encoding: 'utf8' });
    return r.status === 0;
  }) || null;

if (chrome) {
  const result = spawnSync(
    'timeout',
    [
      '45s',
      chrome,
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--no-pdf-header-footer',
      `--print-to-pdf=${pdfPath}`,
      `file://${htmlPath}`,
    ],
    { encoding: 'utf8' }
  );
  const ok = existsSync(pdfPath) && readFileSync(pdfPath).slice(0, 4).toString() === '%PDF';
  console.log(JSON.stringify({ chrome: { path: chrome, status: result.status, pdfOk: ok, pdfPath } }, null, 2));
  if (ok) {
    const bytes = readFileSync(pdfPath);
    const textish = bytes.toString('latin1');
    const checks = {
      hasTerms: textish.includes('Terms') || textish.includes('platform fee'),
      hasFooter: textish.includes('Statement ref') || textish.includes('TRN-'),
      hasTurnout: textish.includes('TURNOUT'),
      hasPayout: textish.includes('620,891.50') || textish.includes('620891.50'),
      hasScaleBeyond: textish.includes('Scale Beyond'),
      hasAddress: textish.includes('De Fonseka'),
    };
    console.log(JSON.stringify({ chromePdfText: checks }, null, 2));
  }
} else {
  console.log(JSON.stringify({ chrome: null }, null, 2));
}
