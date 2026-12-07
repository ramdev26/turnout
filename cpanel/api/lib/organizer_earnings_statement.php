<?php

/**
 * Organizer Earnings statement — qualifying rules, 5% all-inclusive fee math,
 * filters, pagination, and export helpers.
 *
 * Does not change checkout / orders schema / PayHere notify code.
 */

if (!defined('ORGANIZER_EARNINGS_TEST_ORDER_MAX_LKR')) {
  define('ORGANIZER_EARNINGS_TEST_ORDER_MAX_LKR', 50.0);
}

if (!defined('ORGANIZER_EARNINGS_DEFAULT_RATE')) {
  define('ORGANIZER_EARNINGS_DEFAULT_RATE', 0.05);
}

function earnings_round_half_up(float|string $value, int $places = 2): float {
  $n = (float)$value;
  $factor = 10 ** $places;
  $scaled = $n * $factor;
  $sign = $scaled < 0 ? -1.0 : 1.0;
  $abs = abs($scaled);
  $floored = floor($abs);
  $frac = $abs - $floored;
  $rounded = $frac >= 0.5 ? $floored + 1.0 : $floored;
  return ($sign * $rounded) / $factor;
}

function earnings_money(float|string $value): float {
  return earnings_round_half_up($value, 2);
}

function ensure_organizer_went_live_column(PDO $pdo): void {
  static $done = false;
  if ($done) return;
  if (function_exists('ensure_organizer_payment_tables')) {
    ensure_organizer_payment_tables($pdo);
  }
  $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  try {
    if ($driver === 'pgsql') {
      $pdo->exec('ALTER TABLE organizer_payment_settings ADD COLUMN IF NOT EXISTS went_live_at TIMESTAMP NULL');
    } elseif ($driver === 'sqlite') {
      // SQLite cannot easily IF NOT EXISTS for columns — try and ignore.
      $pdo->exec('ALTER TABLE organizer_payment_settings ADD COLUMN went_live_at TEXT NULL');
    } else {
      $pdo->exec('ALTER TABLE organizer_payment_settings ADD COLUMN went_live_at DATETIME NULL');
    }
  } catch (Throwable $e) {
    // column may already exist
  }
  $done = true;
}

function organizer_earnings_went_live_at(PDO $pdo, int $organizerUserId): ?string {
  ensure_organizer_went_live_column($pdo);
  try {
    $stmt = $pdo->prepare('SELECT went_live_at FROM organizer_payment_settings WHERE user_id = ? LIMIT 1');
    $stmt->execute([$organizerUserId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    $raw = is_array($row) ? trim((string)($row['went_live_at'] ?? '')) : '';
    if ($raw === '') return null;
    $ts = strtotime($raw);
    return $ts ? gmdate('c', $ts) : null;
  } catch (Throwable $e) {
    return null;
  }
}

/** Decimal rate (0.05) from organizer commission percent config. */
function organizer_earnings_commission_rate(PDO $pdo, int $organizerUserId): float {
  $fallbackPct = ORGANIZER_EARNINGS_DEFAULT_RATE * 100.0;
  if (function_exists('get_platform_commission_pct')) {
    $fallbackPct = (float)get_platform_commission_pct($pdo);
  }
  if (!function_exists('organizer_commission_config')) {
    return ORGANIZER_EARNINGS_DEFAULT_RATE;
  }
  $cfg = organizer_commission_config($pdo, $organizerUserId, $fallbackPct);
  $mode = (string)($cfg['mode'] ?? 'percentage');
  $value = (float)($cfg['value'] ?? $fallbackPct);
  if ($mode !== 'percentage') {
    // Statement is always expressed as a % of gross; fall back to platform percent.
    $value = $fallbackPct;
  }
  if ($value <= 0) $value = ORGANIZER_EARNINGS_DEFAULT_RATE * 100.0;
  return earnings_money($value) / 100.0;
}

function earnings_line_amounts(float $gross, float $rate): array {
  $g = earnings_money($gross);
  $fee = earnings_money($g * $rate);
  $payout = earnings_money($g - $fee);
  return ['gross' => $g, 'platformFee' => $fee, 'payout' => $payout];
}

function earnings_aggregate_totals(float $grossSum, float $rate): array {
  $gross = earnings_money($grossSum);
  $fee = earnings_money($gross * $rate);
  $payout = earnings_money($gross - $fee);
  return ['gross' => $gross, 'platformFee' => $fee, 'payout' => $payout];
}

function earnings_parse_date_param(?string $raw): ?string {
  $raw = trim((string)$raw);
  if ($raw === '') return null;
  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $raw)) return null;
  return $raw;
}

/**
 * Parse statement filters from query/body. Dates are Asia/Colombo calendar days.
 *
 * @return array{
 *   from:?string,to:?string,eventIds:list<int>,ticketTypes:list<string>,
 *   couponCodes:list<string>,minOrderValue:float,page:int,pageSize:int,sort:string,dir:string
 * }
 */
function earnings_parse_filters(array $src): array {
  $from = earnings_parse_date_param($src['from'] ?? null);
  $to = earnings_parse_date_param($src['to'] ?? null);
  if ($from === null && $to === null) {
    // Default: last 30 days in Asia/Colombo.
    $tz = new DateTimeZone('Asia/Colombo');
    $now = new DateTimeImmutable('now', $tz);
    $to = $now->format('Y-m-d');
    $from = $now->modify('-29 days')->format('Y-m-d');
  }

  $eventIds = [];
  $rawEvents = $src['eventIds'] ?? ($src['eventId'] ?? '');
  if (is_array($rawEvents)) {
    foreach ($rawEvents as $id) {
      $n = (int)$id;
      if ($n > 0) $eventIds[] = $n;
    }
  } else {
    foreach (preg_split('/\s*,\s*/', (string)$rawEvents) as $id) {
      $n = (int)$id;
      if ($n > 0) $eventIds[] = $n;
    }
  }
  $eventIds = array_values(array_unique($eventIds));

  $ticketTypes = [];
  $rawTickets = $src['ticketTypes'] ?? '';
  if (is_array($rawTickets)) {
    foreach ($rawTickets as $t) {
      $t = trim((string)$t);
      if ($t !== '') $ticketTypes[] = $t;
    }
  } else {
    foreach (preg_split('/\s*,\s*/', (string)$rawTickets) as $t) {
      $t = trim($t);
      if ($t !== '') $ticketTypes[] = $t;
    }
  }

  $couponCodes = [];
  $rawCoupons = $src['couponCodes'] ?? '';
  if (is_array($rawCoupons)) {
    foreach ($rawCoupons as $c) {
      $c = trim((string)$c);
      if ($c !== '') $couponCodes[] = $c;
    }
  } else {
    foreach (preg_split('/\s*,\s*/', (string)$rawCoupons) as $c) {
      $c = trim($c);
      if ($c !== '') $couponCodes[] = $c;
    }
  }

  $minOrderValue = (float)($src['minOrderValue'] ?? 0);
  if ($minOrderValue < 0) $minOrderValue = 0;

  $page = max(1, (int)($src['page'] ?? 1));
  $pageSize = (int)($src['pageSize'] ?? 50);
  if ($pageSize < 1) $pageSize = 50;
  if ($pageSize > 200) $pageSize = 200;

  $sort = strtolower(trim((string)($src['sort'] ?? 'createdAt')));
  $allowedSort = [
    'createdat' => 'createdAt',
    'orderid' => 'orderId',
    'event' => 'eventTitle',
    'tickets' => 'ticketCount',
    'gross' => 'gross',
    'platformfee' => 'platformFee',
    'payout' => 'payout',
    'buyername' => 'buyerName',
    'buyeremail' => 'buyerEmail',
    'couponcode' => 'couponCode',
    'tickettypes' => 'ticketTypes',
  ];
  $sortKey = $allowedSort[preg_replace('/[^a-z]/', '', $sort)] ?? 'createdAt';
  $dir = strtolower((string)($src['dir'] ?? 'asc')) === 'desc' ? 'desc' : 'asc';

  return [
    'from' => $from,
    'to' => $to,
    'eventIds' => $eventIds,
    'ticketTypes' => $ticketTypes,
    'couponCodes' => $couponCodes,
    'minOrderValue' => $minOrderValue,
    'page' => $page,
    'pageSize' => $pageSize,
    'sort' => $sortKey,
    'dir' => $dir,
  ];
}

/**
 * Load candidate orders for an organizer (scope enforced).
 * Settlement success = payhere_transactions.status_code = '2'.
 *
 * @return list<array>
 */
function earnings_load_organizer_orders(PDO $pdo, int $organizerUserId, array $filters): array {
  if (function_exists('ensure_order_bank_transfer_columns')) ensure_order_bank_transfer_columns($pdo);
  if (function_exists('ensure_order_coupon_columns')) ensure_order_coupon_columns($pdo);
  if (function_exists('ensure_payhere_tables')) ensure_payhere_tables($pdo);

  $where = ['e.organizer_user_id = ?'];
  $params = [$organizerUserId];

  if ($filters['eventIds'] !== []) {
    $ph = implode(',', array_fill(0, count($filters['eventIds']), '?'));
    $where[] = "o.event_id IN ($ph)";
    foreach ($filters['eventIds'] as $id) $params[] = $id;
  }

  // Date filter on created_at interpreted in Asia/Colombo calendar days.
  // Convert Colombo day bounds to UTC timestamps for comparison.
  if (!empty($filters['from'])) {
    $fromUtc = earnings_colombo_day_start_utc((string)$filters['from']);
    if ($fromUtc) {
      $where[] = 'o.created_at >= ?';
      $params[] = $fromUtc;
    }
  }
  if (!empty($filters['to'])) {
    $toUtc = earnings_colombo_day_end_utc((string)$filters['to']);
    if ($toUtc) {
      $where[] = 'o.created_at <= ?';
      $params[] = $toUtc;
    }
  }

  if ($filters['minOrderValue'] > 0) {
    $where[] = 'o.total_amount_cents >= ?';
    $params[] = (int)round($filters['minOrderValue'] * 100);
  }

  $sql =
    'SELECT o.id, o.event_id, o.status, o.payment_method, o.buyer_name, o.buyer_email,
            o.tickets_json, o.total_amount_cents, o.created_at, o.coupon_code,
            e.title AS event_title, e.slug AS event_slug,
            (
              SELECT t.refund_requested FROM transactions t
              WHERE t.order_id = o.id
              ORDER BY t.id DESC LIMIT 1
            ) AS refund_requested,
            EXISTS (
              SELECT 1 FROM payhere_transactions ph
              WHERE ph.order_id = o.id AND ph.status_code = \'2\'
            ) AS has_success_settlement,
            EXISTS (
              SELECT 1 FROM payhere_transactions ph
              WHERE ph.order_id = o.id AND ph.status_code = \'-3\'
            ) AS has_chargeback
     FROM orders o
     INNER JOIN events e ON e.id = o.event_id
     WHERE ' . implode(' AND ', $where) . '
     ORDER BY o.created_at ASC, o.id ASC';

  $stmt = $pdo->prepare($sql);
  $stmt->execute($params);
  $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

  $out = [];
  foreach ($rows as $row) {
    $items = json_decode((string)($row['tickets_json'] ?? ''), true);
    if (!is_array($items)) $items = [];
    $summary = function_exists('organizer_order_ticket_summary')
      ? organizer_order_ticket_summary($items)
      : ['ticketCount' => 0, 'ticketSummary' => ''];

    $ticketTypesLabel = (string)($summary['ticketSummary'] ?? '');
    // Flatten names without qty markers for ticket-type filter matching.
    $typeNames = [];
    foreach ($items as $it) {
      if (!is_array($it)) continue;
      $name = trim((string)($it['name'] ?? ''));
      if ($name !== '') $typeNames[] = $name;
    }
    $typeNames = array_values(array_unique($typeNames));

    if ($filters['ticketTypes'] !== []) {
      $want = array_map(fn($v) => strtolower((string)$v), $filters['ticketTypes']);
      $have = array_map(fn($v) => strtolower((string)$v), $typeNames);
      $hit = false;
      foreach ($have as $h) {
        if (in_array($h, $want, true)) { $hit = true; break; }
      }
      if (!$hit) continue;
    }

    $coupon = trim((string)($row['coupon_code'] ?? ''));
    if ($filters['couponCodes'] !== []) {
      $none = in_array('__none__', $filters['couponCodes'], true);
      $codes = array_map(fn($c) => strtolower((string)$c), array_values(array_filter(
        $filters['couponCodes'],
        fn($c) => $c !== '__none__'
      )));
      if ($coupon === '') {
        if (!$none) continue;
      } else {
        if (!in_array(strtolower($coupon), $codes, true)) continue;
      }
    }

    $out[] = [
      'orderId' => (string)$row['id'],
      'createdAt' => !empty($row['created_at']) ? gmdate('c', strtotime((string)$row['created_at'])) : null,
      'status' => (string)($row['status'] ?? ''),
      'paymentMethod' => (string)($row['payment_method'] ?? ''),
      'eventId' => (string)$row['event_id'],
      'eventTitle' => (string)($row['event_title'] ?? ''),
      'eventSlug' => (string)($row['event_slug'] ?? ''),
      'buyerName' => (string)($row['buyer_name'] ?? ''),
      'buyerEmail' => (string)($row['buyer_email'] ?? ''),
      'ticketCount' => (int)($summary['ticketCount'] ?? 0),
      'ticketTypes' => $ticketTypesLabel !== '' ? $ticketTypesLabel : implode(', ', $typeNames),
      'ticketTypeNames' => $typeNames,
      'couponCode' => $coupon !== '' ? $coupon : null,
      'totalAmount' => ((int)($row['total_amount_cents'] ?? 0)) / 100,
      'hasSuccessfulPayhereSettlement' => !empty($row['has_success_settlement']),
      'refundRequested' => !empty($row['refund_requested']),
      'disputed' => !empty($row['has_chargeback']),
      'refundedAt' => null,
    ];
  }
  return $out;
}

function earnings_colombo_day_start_utc(string $ymd): ?string {
  try {
    $dt = new DateTimeImmutable($ymd . ' 00:00:00', new DateTimeZone('Asia/Colombo'));
    return $dt->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
  } catch (Throwable $e) {
    return null;
  }
}

function earnings_colombo_day_end_utc(string $ymd): ?string {
  try {
    $dt = new DateTimeImmutable($ymd . ' 23:59:59', new DateTimeZone('Asia/Colombo'));
    return $dt->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
  } catch (Throwable $e) {
    return null;
  }
}

/**
 * @param list<array> $orders
 * @return array{ok:bool,reason?:string,adminException?:bool}
 */
function earnings_evaluate_qualification(array $order, ?string $wentLiveAt, float $testMaxLkr): array {
  $method = strtolower(trim((string)($order['paymentMethod'] ?? '')));
  $status = strtolower(trim((string)($order['status'] ?? '')));
  $gross = earnings_money((float)($order['totalAmount'] ?? 0));

  if ($method === 'vip_invite' || $gross <= 0) {
    return ['ok' => false, 'reason' => 'comp_or_vip'];
  }
  if ($status !== 'paid') {
    return ['ok' => false, 'reason' => 'not_paid'];
  }
  if ($method !== 'payhere') {
    return ['ok' => false, 'reason' => 'not_payhere'];
  }
  if (!empty($order['refundRequested']) || !empty($order['disputed']) || !empty($order['refundedAt'])) {
    return ['ok' => false, 'reason' => 'refund_or_dispute'];
  }

  if ($wentLiveAt) {
    $liveTs = strtotime($wentLiveAt);
    $createdTs = strtotime((string)($order['createdAt'] ?? ''));
    if ($liveTs && $createdTs && $createdTs < $liveTs && $gross <= $testMaxLkr) {
      return ['ok' => false, 'reason' => 'prelaunch_test'];
    }
  }

  if (empty($order['hasSuccessfulPayhereSettlement'])) {
    return ['ok' => false, 'reason' => 'missing_settlement', 'adminException' => true];
  }

  return ['ok' => true];
}

/**
 * Build full statement for an organizer under the given filters.
 */
function earnings_build_statement(PDO $pdo, int $organizerUserId, array $filters): array {
  $rate = organizer_earnings_commission_rate($pdo, $organizerUserId);
  $wentLiveAt = organizer_earnings_went_live_at($pdo, $organizerUserId);
  $orders = earnings_load_organizer_orders($pdo, $organizerUserId, $filters);

  $lines = [];
  $exceptions = [];
  foreach ($orders as $order) {
    $decision = earnings_evaluate_qualification(
      $order,
      $wentLiveAt,
      (float)ORGANIZER_EARNINGS_TEST_ORDER_MAX_LKR
    );
    if (!empty($decision['ok'])) {
      $amounts = earnings_line_amounts((float)$order['totalAmount'], $rate);
      $lines[] = [
        'orderId' => $order['orderId'],
        'createdAt' => $order['createdAt'],
        'eventId' => $order['eventId'],
        'eventTitle' => $order['eventTitle'],
        'eventSlug' => $order['eventSlug'] ?? null,
        'ticketTypes' => $order['ticketTypes'],
        'ticketCount' => (int)$order['ticketCount'],
        'buyerName' => $order['buyerName'],
        'buyerEmail' => $order['buyerEmail'],
        'couponCode' => $order['couponCode'],
        'gross' => $amounts['gross'],
        'platformFee' => $amounts['platformFee'],
        'payout' => $amounts['payout'],
      ];
    } elseif (!empty($decision['adminException'])) {
      $exceptions[] = [
        'orderId' => $order['orderId'],
        'amount' => earnings_money((float)$order['totalAmount']),
        'createdAt' => $order['createdAt'],
        'orderStatus' => $order['status'],
        'settlementStatus' => 'missing_success_notify',
        'eventId' => $order['eventId'],
        'eventTitle' => $order['eventTitle'],
      ];
    }
  }

  $grossSum = 0.0;
  $tickets = 0;
  foreach ($lines as $line) {
    $grossSum += (float)$line['gross'];
    $tickets += (int)$line['ticketCount'];
  }
  $agg = earnings_aggregate_totals($grossSum, $rate);
  $totals = [
    'qualifyingOrders' => count($lines),
    'ticketsSold' => $tickets,
    'gross' => $agg['gross'],
    'platformFee' => $agg['platformFee'],
    'payout' => $agg['payout'],
  ];

  $linePayoutSum = 0.0;
  foreach ($lines as $line) $linePayoutSum += (float)$line['payout'];
  $linePayoutSum = earnings_money($linePayoutSum);
  $diff = earnings_money($totals['payout'] - $linePayoutSum);
  $roundingAdjustment = $diff == 0.0 ? null : $diff;

  $byEventMap = [];
  foreach ($lines as $line) {
    $eid = (string)$line['eventId'];
    if (!isset($byEventMap[$eid])) {
      $byEventMap[$eid] = [
        'eventId' => $eid,
        'eventTitle' => $line['eventTitle'],
        'eventSlug' => $line['eventSlug'] ?? null,
        'orders' => 0,
        'tickets' => 0,
        'gross' => 0.0,
      ];
    }
    $byEventMap[$eid]['orders'] += 1;
    $byEventMap[$eid]['tickets'] += (int)$line['ticketCount'];
    $byEventMap[$eid]['gross'] = earnings_money($byEventMap[$eid]['gross'] + (float)$line['gross']);
  }
  $byEvent = [];
  foreach ($byEventMap as $row) {
    $fee = earnings_money($row['gross'] * $rate);
    $payout = earnings_money($row['gross'] - $fee);
    $byEvent[] = [
      'eventId' => $row['eventId'],
      'eventTitle' => $row['eventTitle'],
      'eventSlug' => $row['eventSlug'],
      'orders' => $row['orders'],
      'tickets' => $row['tickets'],
      'gross' => $row['gross'],
      'platformFee' => $fee,
      'payout' => $payout,
    ];
  }
  $eventPayoutSum = 0.0;
  foreach ($byEvent as $row) $eventPayoutSum += (float)$row['payout'];
  $eventDiff = earnings_money($totals['payout'] - earnings_money($eventPayoutSum));
  if ($eventDiff != 0.0 && $byEvent !== []) {
    $last = count($byEvent) - 1;
    $byEvent[$last]['payout'] = earnings_money($byEvent[$last]['payout'] + $eventDiff);
  }

  return [
    'rate' => $rate,
    'ratePercent' => earnings_money($rate * 100),
    'filters' => [
      'from' => $filters['from'],
      'to' => $filters['to'],
      'eventIds' => array_map('strval', $filters['eventIds']),
      'ticketTypes' => $filters['ticketTypes'],
      'couponCodes' => $filters['couponCodes'],
      'minOrderValue' => $filters['minOrderValue'],
    ],
    'totals' => $totals,
    'byEvent' => $byEvent,
    'lines' => $lines,
    'roundingAdjustment' => $roundingAdjustment,
    'adminExceptions' => $exceptions,
    'adminExceptionCount' => count($exceptions),
  ];
}

function earnings_sort_lines(array $lines, string $sort, string $dir): array {
  usort($lines, function ($a, $b) use ($sort, $dir) {
    $av = $a[$sort] ?? null;
    $bv = $b[$sort] ?? null;
    if (is_string($av) && is_string($bv) && in_array($sort, ['createdAt', 'orderId', 'eventTitle', 'ticketTypes', 'buyerName', 'buyerEmail', 'couponCode'], true)) {
      $cmp = strcmp((string)$av, (string)$bv);
    } else {
      $cmp = ((float)$av <=> (float)$bv);
    }
    return $dir === 'desc' ? -$cmp : $cmp;
  });
  return $lines;
}

function earnings_paginate_statement(array $statement, array $filters): array {
  $sorted = earnings_sort_lines($statement['lines'], (string)$filters['sort'], (string)$filters['dir']);
  $total = count($sorted);
  $page = (int)$filters['page'];
  $pageSize = (int)$filters['pageSize'];
  $offset = ($page - 1) * $pageSize;
  $slice = array_slice($sorted, $offset, $pageSize);
  $statement['lines'] = $slice;
  $statement['pagination'] = [
    'page' => $page,
    'pageSize' => $pageSize,
    'total' => $total,
    'totalPages' => $pageSize > 0 ? (int)ceil($total / $pageSize) : 1,
    'sort' => $filters['sort'],
    'dir' => $filters['dir'],
  ];
  // Keep full lines for export callers — they pass pageSize large / use export builder.
  return $statement;
}

function earnings_filter_options(PDO $pdo, int $organizerUserId): array {
  $eventsStmt = $pdo->prepare(
    'SELECT id, title, slug, event_date FROM events WHERE organizer_user_id = ? ORDER BY event_date DESC, id DESC'
  );
  $eventsStmt->execute([$organizerUserId]);
  $events = [];
  while ($r = $eventsStmt->fetch(PDO::FETCH_ASSOC)) {
    $events[] = [
      'id' => (string)$r['id'],
      'title' => (string)$r['title'],
      'slug' => (string)$r['slug'],
      'date' => !empty($r['event_date']) ? gmdate('c', strtotime((string)$r['event_date'])) : null,
    ];
  }

  $ticketTypes = [];
  $coupons = [];
  if (function_exists('ensure_order_coupon_columns')) ensure_order_coupon_columns($pdo);
  $stmt = $pdo->prepare(
    "SELECT o.tickets_json, o.coupon_code
     FROM orders o
     INNER JOIN events e ON e.id = o.event_id
     WHERE e.organizer_user_id = ?
       AND o.status = 'paid'
       AND COALESCE(o.payment_method, '') = 'payhere'"
  );
  $stmt->execute([$organizerUserId]);
  while ($r = $stmt->fetch(PDO::FETCH_ASSOC)) {
    $items = json_decode((string)($r['tickets_json'] ?? ''), true);
    if (is_array($items)) {
      foreach ($items as $it) {
        if (!is_array($it)) continue;
        $name = trim((string)($it['name'] ?? ''));
        if ($name !== '') $ticketTypes[$name] = true;
      }
    }
    $code = trim((string)($r['coupon_code'] ?? ''));
    if ($code !== '') $coupons[$code] = true;
  }

  return [
    'events' => $events,
    'ticketTypes' => array_keys($ticketTypes),
    'couponCodes' => array_keys($coupons),
    'testOrderMaxLkr' => (float)ORGANIZER_EARNINGS_TEST_ORDER_MAX_LKR,
    'defaultRate' => (float)ORGANIZER_EARNINGS_DEFAULT_RATE,
  ];
}

function earnings_organizer_slug(PDO $pdo, int $organizerUserId): string {
  if (function_exists('organizer_profile_api_shape')) {
    $profile = organizer_profile_api_shape($pdo, $organizerUserId);
    $name = trim((string)($profile['organizationName'] ?? $profile['displayName'] ?? 'organizer'));
  } else {
    $stmt = $pdo->prepare('SELECT display_name, email FROM users WHERE id = ? LIMIT 1');
    $stmt->execute([$organizerUserId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: [];
    $name = trim((string)($row['display_name'] ?? $row['email'] ?? 'organizer'));
  }
  $slug = strtolower(preg_replace('/[^a-z0-9]+/i', '-', $name) ?? 'organizer');
  return trim($slug, '-') ?: 'organizer';
}

function earnings_organizer_display_name(PDO $pdo, int $organizerUserId): string {
  if (function_exists('organizer_profile_api_shape')) {
    $profile = organizer_profile_api_shape($pdo, $organizerUserId);
    $org = trim((string)($profile['organizationName'] ?? ''));
    if ($org !== '') return $org;
    $display = trim((string)($profile['displayName'] ?? ''));
    if ($display !== '') return $display;
  }
  $stmt = $pdo->prepare('SELECT display_name, email FROM users WHERE id = ? LIMIT 1');
  $stmt->execute([$organizerUserId]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: [];
  $name = trim((string)($row['display_name'] ?? ''));
  return $name !== '' ? $name : (string)($row['email'] ?? 'Organizer');
}

function earnings_build_filename(array $meta, string $ext): string {
  $parts = ['turnout-earnings', $meta['organizerSlug']];
  if (!empty($meta['eventSlug'])) $parts[] = $meta['eventSlug'];
  $parts[] = $meta['from'] ?: 'all';
  $parts[] = $meta['to'] ?: 'all';
  return implode('_', $parts) . '.' . $ext;
}

function earnings_export_csv(array $statement): string {
  $ratePct = earnings_money(((float)$statement['rate']) * 100);
  $out = fopen('php://temp', 'r+');
  fputcsv($out, [
    'Order date',
    'Order ID',
    'Event',
    'Ticket type(s)',
    'Tickets',
    'Customer name',
    'Customer email',
    'Coupon code',
    'Gross (LKR)',
    "Platform fee {$ratePct}% (LKR)",
    'Payout (LKR)',
  ]);
  foreach ($statement['lines'] as $line) {
    fputcsv($out, [
      earnings_format_colombo_datetime((string)$line['createdAt']),
      $line['orderId'],
      $line['eventTitle'],
      $line['ticketTypes'],
      $line['ticketCount'],
      $line['buyerName'],
      $line['buyerEmail'],
      $line['couponCode'] ?? '',
      number_format((float)$line['gross'], 2, '.', ''),
      number_format((float)$line['platformFee'], 2, '.', ''),
      number_format((float)$line['payout'], 2, '.', ''),
    ]);
  }
  if ($statement['roundingAdjustment'] !== null) {
    fputcsv($out, [
      '', '', 'Rounding adjustment', '', '', '', '', '',
      '0.00', '0.00', number_format((float)$statement['roundingAdjustment'], 2, '.', ''),
    ]);
  }
  fputcsv($out, [
    '', '', 'Totals', '',
    (int)$statement['totals']['ticketsSold'],
    '', '', '',
    number_format((float)$statement['totals']['gross'], 2, '.', ''),
    number_format((float)$statement['totals']['platformFee'], 2, '.', ''),
    number_format((float)$statement['totals']['payout'], 2, '.', ''),
  ]);
  rewind($out);
  $csv = stream_get_contents($out) ?: '';
  fclose($out);
  return $csv;
}

function earnings_format_colombo_datetime(string $iso): string {
  try {
    $dt = new DateTimeImmutable($iso);
    return $dt->setTimezone(new DateTimeZone('Asia/Colombo'))->format('d M Y H:i');
  } catch (Throwable $e) {
    return $iso;
  }
}

/**
 * SpreadsheetML workbook (Excel-compatible) with Summary / Transactions / Terms.
 */
function earnings_export_xlsx_xml(array $statement, array $meta): string {
  $esc = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES | ENT_XML1, 'UTF-8');
  $ratePct = earnings_money(((float)$statement['rate']) * 100);
  $lines = $statement['lines'];
  $byEvent = $statement['byEvent'];

  $summaryRows = '';
  $summaryRows .= '<Row><Cell ss:StyleID="Title"><Data ss:Type="String">Turnout organizer earnings statement</Data></Cell></Row>';
  $summaryRows .= '<Row></Row>';
  $summaryRows .= '<Row><Cell><Data ss:Type="String">Organizer</Data></Cell><Cell><Data ss:Type="String">' . $esc($meta['organizerName']) . '</Data></Cell></Row>';
  $summaryRows .= '<Row><Cell><Data ss:Type="String">Statement period</Data></Cell><Cell><Data ss:Type="String">' . $esc($meta['periodLabel']) . '</Data></Cell></Row>';
  $summaryRows .= '<Row><Cell><Data ss:Type="String">Event scope</Data></Cell><Cell><Data ss:Type="String">' . $esc($meta['eventScopeLabel']) . '</Data></Cell></Row>';
  $summaryRows .= '<Row><Cell><Data ss:Type="String">Generated at</Data></Cell><Cell><Data ss:Type="String">' . $esc(earnings_format_colombo_datetime($meta['generatedAtIso'])) . '</Data></Cell></Row>';
  $summaryRows .= '<Row><Cell><Data ss:Type="String">Currency</Data></Cell><Cell><Data ss:Type="String">LKR</Data></Cell></Row>';
  $summaryRows .= '<Row></Row>';
  $summaryRows .= '<Row><Cell ss:StyleID="Bold"><Data ss:Type="String">Key figures</Data></Cell></Row>';
  $summaryRows .= '<Row><Cell><Data ss:Type="String">Qualifying orders</Data></Cell><Cell><Data ss:Type="Number">' . (int)$statement['totals']['qualifyingOrders'] . '</Data></Cell></Row>';
  $summaryRows .= '<Row><Cell><Data ss:Type="String">Tickets sold</Data></Cell><Cell><Data ss:Type="Number">' . (int)$statement['totals']['ticketsSold'] . '</Data></Cell></Row>';
  $summaryRows .= '<Row><Cell><Data ss:Type="String">Gross ticket revenue</Data></Cell><Cell ss:StyleID="Money"><Data ss:Type="Number">' . $esc(number_format((float)$statement['totals']['gross'], 2, '.', '')) . '</Data></Cell></Row>';
  $summaryRows .= '<Row><Cell><Data ss:Type="String">Platform fee (' . $esc((string)$ratePct) . '%)</Data></Cell><Cell ss:StyleID="Money"><Data ss:Type="Number">' . $esc(number_format((float)$statement['totals']['platformFee'], 2, '.', '')) . '</Data></Cell></Row>';
  $summaryRows .= '<Row><Cell ss:StyleID="Bold"><Data ss:Type="String">Organizer payout</Data></Cell><Cell ss:StyleID="Payout"><Data ss:Type="Number">' . $esc(number_format((float)$statement['totals']['payout'], 2, '.', '')) . '</Data></Cell></Row>';
  $summaryRows .= '<Row><Cell><Data ss:Type="String">Amount Turnout will transfer</Data></Cell></Row>';
  $summaryRows .= '<Row></Row>';
  $summaryRows .= '<Row><Cell ss:StyleID="Bold"><Data ss:Type="String">Per-event breakdown</Data></Cell></Row>';
  $summaryRows .= '<Row>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Event</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Orders</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Tickets</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Gross</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Platform fee</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Payout</Data></Cell>'
    . '</Row>';

  $firstEventRow = 19; // approximate; formulas use relative row numbers we track
  $eventStart = 0;
  $rowNum = 18; // header is row 18 in 1-based after previous rows — recount carefully below
  // Rebuild with accurate counters:
  $rows = [];
  $rows[] = ['title'];
  $rows[] = [];
  $rows[] = ['meta'];
  // Simpler: emit event table with formulas using known indices after fixed preamble of 17 rows.
  $preamble = 17;
  $headerRow = $preamble + 1;
  $dataStart = $headerRow + 1;
  $i = 0;
  foreach ($byEvent as $row) {
    $r = $dataStart + $i;
    $summaryRows .= '<Row>'
      . '<Cell><Data ss:Type="String">' . $esc($row['eventTitle']) . '</Data></Cell>'
      . '<Cell><Data ss:Type="Number">' . (int)$row['orders'] . '</Data></Cell>'
      . '<Cell><Data ss:Type="Number">' . (int)$row['tickets'] . '</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">' . $esc(number_format((float)$row['gross'], 2, '.', '')) . '</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">' . $esc(number_format((float)$row['platformFee'], 2, '.', '')) . '</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">' . $esc(number_format((float)$row['payout'], 2, '.', '')) . '</Data></Cell>'
      . '</Row>';
    $i++;
  }
  $dataEnd = $i > 0 ? ($dataStart + $i - 1) : $dataStart;
  if ($i > 0) {
    $summaryRows .= '<Row>'
      . '<Cell ss:StyleID="Bold"><Data ss:Type="String">Totals</Data></Cell>'
      . '<Cell ss:Formula="=SUM(R[-' . $i . ']C:R[-1]C)"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:Formula="=SUM(R[-' . $i . ']C:R[-1]C)"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:StyleID="Money" ss:Formula="=SUM(R[-' . $i . ']C:R[-1]C)"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:StyleID="Money" ss:Formula="=SUM(R[-' . $i . ']C:R[-1]C)"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:StyleID="Money" ss:Formula="=SUM(R[-' . $i . ']C:R[-1]C)"><Data ss:Type="Number">0</Data></Cell>'
      . '</Row>';
  } else {
    $summaryRows .= '<Row><Cell ss:StyleID="Bold"><Data ss:Type="String">Totals</Data></Cell>'
      . '<Cell><Data ss:Type="Number">0</Data></Cell><Cell><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">0</Data></Cell></Row>';
  }

  $txRows = '<Row>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Order date</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Order ID</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Event</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Ticket type(s)</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Tickets</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Customer name</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Customer email</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Coupon code</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Gross (LKR)</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Platform fee ' . $esc((string)$ratePct) . '% (LKR)</Data></Cell>'
    . '<Cell ss:StyleID="Header"><Data ss:Type="String">Payout (LKR)</Data></Cell>'
    . '</Row>';

  $n = count($lines);
  foreach ($lines as $line) {
    $txRows .= '<Row>'
      . '<Cell><Data ss:Type="String">' . $esc(earnings_format_colombo_datetime((string)$line['createdAt'])) . '</Data></Cell>'
      . '<Cell><Data ss:Type="String">' . $esc($line['orderId']) . '</Data></Cell>'
      . '<Cell><Data ss:Type="String">' . $esc($line['eventTitle']) . '</Data></Cell>'
      . '<Cell><Data ss:Type="String">' . $esc($line['ticketTypes']) . '</Data></Cell>'
      . '<Cell><Data ss:Type="Number">' . (int)$line['ticketCount'] . '</Data></Cell>'
      . '<Cell><Data ss:Type="String">' . $esc($line['buyerName']) . '</Data></Cell>'
      . '<Cell><Data ss:Type="String">' . $esc($line['buyerEmail']) . '</Data></Cell>'
      . '<Cell><Data ss:Type="String">' . $esc((string)($line['couponCode'] ?? '')) . '</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">' . $esc(number_format((float)$line['gross'], 2, '.', '')) . '</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">' . $esc(number_format((float)$line['platformFee'], 2, '.', '')) . '</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">' . $esc(number_format((float)$line['payout'], 2, '.', '')) . '</Data></Cell>'
      . '</Row>';
  }
  $adjCount = 0;
  if ($statement['roundingAdjustment'] !== null) {
    $adjCount = 1;
    $txRows .= '<Row>'
      . '<Cell/><Cell/>'
      . '<Cell><Data ss:Type="String">Rounding adjustment</Data></Cell>'
      . '<Cell/><Cell/><Cell/><Cell/><Cell/>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:StyleID="Money"><Data ss:Type="Number">' . $esc(number_format((float)$statement['roundingAdjustment'], 2, '.', '')) . '</Data></Cell>'
      . '</Row>';
  }
  if ($n > 0) {
    $span = $n + $adjCount;
    $txRows .= '<Row>'
      . '<Cell/><Cell/>'
      . '<Cell ss:StyleID="Bold"><Data ss:Type="String">Totals</Data></Cell><Cell/>'
      . '<Cell ss:Formula="=SUM(R[-' . $span . ']C:R[-1]C)"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell/><Cell/><Cell/>'
      . '<Cell ss:StyleID="Money" ss:Formula="=SUM(R[-' . $span . ']C:R[-1]C)"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:StyleID="Money" ss:Formula="=SUM(R[-' . $span . ']C:R[-1]C)"><Data ss:Type="Number">0</Data></Cell>'
      . '<Cell ss:StyleID="Money" ss:Formula="=SUM(R[-' . $span . ']C:R[-1]C)"><Data ss:Type="Number">0</Data></Cell>'
      . '</Row>';
  }

  $terms = [
    "How the platform fee works: Turnout charges a single all-inclusive platform fee of {$ratePct}% of your gross ticket revenue. That fee already covers payment processing — you are not billed separately for gateway fees.",
    'What is excluded: Complimentary VIP invite passes, refunded orders, failed or pending checkouts, and pre-launch test transactions do not appear on this statement and are not included in your payout.',
    'Payouts & questions: Turnout transfers the Organizer payout shown on the Summary sheet according to the payout schedule agreed with your account. For questions about this statement, email info@buildastore.io.',
  ];
  $termRows = '';
  foreach ($terms as $p) {
    $termRows .= '<Row ss:Height="60"><Cell ss:StyleID="Wrap"><Data ss:Type="String">' . $esc($p) . '</Data></Cell></Row>';
  }

  return '<?xml version="1.0"?>'
    . '<?mso-application progid="Excel.Sheet"?>'
    . '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"'
    . ' xmlns:o="urn:schemas-microsoft-com:office:office"'
    . ' xmlns:x="urn:schemas-microsoft-com:office:excel"'
    . ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"'
    . ' xmlns:html="http://www.w3.org/TR/REC-html40">'
    . '<Styles>'
    . '<Style ss:ID="Default"><Font ss:FontName="Arial" ss:Size="10"/></Style>'
    . '<Style ss:ID="Title"><Font ss:FontName="Arial" ss:Size="14" ss:Bold="1"/></Style>'
    . '<Style ss:ID="Bold"><Font ss:FontName="Arial" ss:Size="10" ss:Bold="1"/></Style>'
    . '<Style ss:ID="Header"><Font ss:FontName="Arial" ss:Size="10" ss:Bold="1"/></Style>'
    . '<Style ss:ID="Money"><NumberFormat ss:Format="#,##0.00;(#,##0.00);-"/></Style>'
    . '<Style ss:ID="Payout"><Font ss:FontName="Arial" ss:Size="10" ss:Bold="1"/><Interior ss:Color="#D9F99D" ss:Pattern="Solid"/><NumberFormat ss:Format="#,##0.00;(#,##0.00);-"/></Style>'
    . '<Style ss:ID="Wrap"><Alignment ss:WrapText="1"/><Font ss:FontName="Arial" ss:Size="10"/></Style>'
    . '</Styles>'
    . '<Worksheet ss:Name="Summary"><Table>' . $summaryRows . '</Table>'
    . '<WorksheetOptions><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions>'
    . '</Worksheet>'
    . '<Worksheet ss:Name="Transactions"><Table>' . $txRows . '</Table>'
    . '<WorksheetOptions><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions>'
    . '</Worksheet>'
    . '<Worksheet ss:Name="Terms"><Table>' . $termRows . '</Table></Worksheet>'
    . '</Workbook>';
}

/** Minimal one-page PDF (Summary) as binary string. */
function earnings_export_pdf(array $statement, array $meta): string {
  $lines = [];
  $lines[] = 'TURNOUT';
  $lines[] = 'Organizer earnings statement';
  $lines[] = '';
  $lines[] = 'Organizer: ' . $meta['organizerName'];
  $lines[] = 'Period: ' . $meta['periodLabel'];
  $lines[] = 'Events: ' . $meta['eventScopeLabel'];
  $lines[] = 'Generated: ' . earnings_format_colombo_datetime($meta['generatedAtIso']) . ' (LKR)';
  $lines[] = '';
  $lines[] = 'Qualifying orders: ' . (int)$statement['totals']['qualifyingOrders'];
  $lines[] = 'Tickets sold: ' . (int)$statement['totals']['ticketsSold'];
  $lines[] = 'Gross ticket revenue: LKR ' . number_format((float)$statement['totals']['gross'], 2);
  $lines[] = 'Platform fee (' . earnings_money(((float)$statement['rate']) * 100) . '%): LKR ' . number_format((float)$statement['totals']['platformFee'], 2);
  $lines[] = 'Organizer payout: LKR ' . number_format((float)$statement['totals']['payout'], 2);
  $lines[] = '';
  $lines[] = 'This is the amount Turnout will transfer for the filtered sales above.';
  $lines[] = '';
  $lines[] = 'Per-event breakdown';
  foreach ($statement['byEvent'] as $row) {
    $lines[] = sprintf(
      '%s — %d orders, %d tickets, Gross %s, Fee %s, Payout %s',
      $row['eventTitle'],
      (int)$row['orders'],
      (int)$row['tickets'],
      number_format((float)$row['gross'], 2),
      number_format((float)$row['platformFee'], 2),
      number_format((float)$row['payout'], 2)
    );
  }

  $content = "BT /F1 11 Tf 48 780 Td 14 TL\n";
  foreach ($lines as $i => $line) {
    $safe = str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $line);
    if ($i === 0) {
      $content .= "/F1 16 Tf ($safe) Tj T*\n/F1 11 Tf\n";
    } else {
      $content .= "($safe) Tj T*\n";
    }
  }
  $content .= "ET";

  $objects = [];
  $objects[] = "<< /Type /Catalog /Pages 2 0 R >>";
  $objects[] = "<< /Type /Pages /Kids [3 0 R] /Count 1 >>";
  $objects[] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>";
  $objects[] = "<< /Length " . strlen($content) . " >>\nstream\n" . $content . "\nendstream";
  $objects[] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

  $pdf = "%PDF-1.4\n";
  $offsets = [0];
  foreach ($objects as $i => $obj) {
    $offsets[] = strlen($pdf);
    $pdf .= ($i + 1) . " 0 obj\n" . $obj . "\nendobj\n";
  }
  $xref = strlen($pdf);
  $pdf .= "xref\n0 " . (count($objects) + 1) . "\n";
  $pdf .= "0000000000 65535 f \n";
  for ($i = 1; $i <= count($objects); $i++) {
    $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
  }
  $pdf .= "trailer << /Size " . (count($objects) + 1) . " /Root 1 0 R >>\n";
  $pdf .= "startxref\n" . $xref . "\n%%EOF";
  return $pdf;
}

function earnings_period_label(?string $from, ?string $to): string {
  if ($from && $to) return $from . ' → ' . $to;
  if ($from) return 'From ' . $from;
  if ($to) return 'Until ' . $to;
  return 'All dates';
}

function earnings_event_scope_label(array $statement, array $filters): string {
  if ($filters['eventIds'] === []) return 'All events';
  $titles = [];
  foreach ($statement['byEvent'] as $row) {
    $titles[] = $row['eventTitle'];
  }
  if ($titles === []) return 'Selected events';
  return implode(', ', $titles);
}
