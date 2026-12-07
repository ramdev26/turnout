/** Config constants for the Organizer Earnings statement module. */

/** Pre-launch test orders at or below this LKR amount are excluded when before went_live_at. */
export const ORGANIZER_EARNINGS_TEST_ORDER_MAX_LKR = 50;

/** Default Turnout commission rate (5% of gross). Organizer config may override. */
export const ORGANIZER_EARNINGS_DEFAULT_RATE = 0.05;

/** PayHere settlement statuses that count as settled for payout. */
export const ORGANIZER_EARNINGS_SETTLED_STATUSES = new Set(['Authorized', 'Paid out']);

/** PayHere settlement statuses that must never appear on the organizer statement. */
export const ORGANIZER_EARNINGS_EXCLUDED_SETTLEMENT_STATUSES = new Set([
  'Refund processed',
  'Pending',
  'Failed',
  'Chargeback',
  'None',
]);

/** PayHere notify status_code values treated as successful settlement. */
export const ORGANIZER_EARNINGS_PAYHERE_SUCCESS_STATUS_CODES = new Set(['2']);

/** PayHere notify status_code values treated as chargeback / reverse. */
export const ORGANIZER_EARNINGS_PAYHERE_CHARGEBACK_STATUS_CODES = new Set(['-3']);

export const ORGANIZER_EARNINGS_TIMEZONE = 'Asia/Colombo';

export const ORGANIZER_EARNINGS_SUPPORT_EMAIL = 'info@buildastore.io';

export const ORGANIZER_EARNINGS_PAGE_SIZE = 50;
