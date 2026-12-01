<?php

/**
 * Event coupon codes — percent or fixed discount on order subtotal (after ticket pricing).
 * Optional ticket_ids_json limits the discount to selected ticket tiers.
 */

function ensure_event_coupons_table(PDO $pdo): void {
  static $checked = false;
  if ($checked) return;
  $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);

  if ($driver === 'sqlite') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS event_coupons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER NOT NULL,
        code TEXT NOT NULL,
        discount_type TEXT NOT NULL,
        discount_value_cents INTEGER NOT NULL DEFAULT 0,
        discount_percent REAL NOT NULL DEFAULT 0,
        max_uses INTEGER NULL,
        used_count INTEGER NOT NULL DEFAULT 0,
        min_order_cents INTEGER NULL,
        starts_at TEXT NULL,
        ends_at TEXT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        ticket_ids_json TEXT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(event_id, code)
      )'
    );
  } elseif ($driver === 'pgsql') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS event_coupons (
        id BIGSERIAL PRIMARY KEY,
        event_id BIGINT NOT NULL,
        code VARCHAR(64) NOT NULL,
        discount_type VARCHAR(16) NOT NULL,
        discount_value_cents INT NOT NULL DEFAULT 0,
        discount_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
        max_uses INT NULL,
        used_count INT NOT NULL DEFAULT 0,
        min_order_cents INT NULL,
        starts_at TIMESTAMP NULL,
        ends_at TIMESTAMP NULL,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        ticket_ids_json TEXT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(event_id, code)
      )'
    );
  } else {
    $pdo->exec(
      "CREATE TABLE IF NOT EXISTS event_coupons (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        event_id BIGINT UNSIGNED NOT NULL,
        code VARCHAR(64) NOT NULL,
        discount_type VARCHAR(16) NOT NULL,
        discount_value_cents INT NOT NULL DEFAULT 0,
        discount_percent DECIMAL(8,2) NOT NULL DEFAULT 0,
        max_uses INT NULL,
        used_count INT NOT NULL DEFAULT 0,
        min_order_cents INT NULL,
        starts_at DATETIME NULL,
        ends_at DATETIME NULL,
        active TINYINT(1) NOT NULL DEFAULT 1,
        ticket_ids_json TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uniq_event_coupon_code (event_id, code),
        KEY idx_event_coupons_event (event_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );
  }

  // Older installs: add ticket_ids_json if missing.
  try {
    if ($driver === 'pgsql') {
      $pdo->exec('ALTER TABLE event_coupons ADD COLUMN IF NOT EXISTS ticket_ids_json TEXT NULL');
    } else {
      $pdo->exec('ALTER TABLE event_coupons ADD COLUMN ticket_ids_json TEXT NULL');
    }
  } catch (Throwable $e) {
    // Column may already exist.
  }

  $checked = true;
}

function ensure_order_coupon_columns(PDO $pdo): void {
  static $checked = false;
  if ($checked) return;
  $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  $cols = [
    'coupon_id' => $driver === 'pgsql' ? 'BIGINT NULL' : ($driver === 'sqlite' ? 'INTEGER NULL' : 'BIGINT UNSIGNED NULL'),
    'coupon_code' => $driver === 'pgsql' ? 'VARCHAR(64) NULL' : ($driver === 'sqlite' ? 'TEXT NULL' : 'VARCHAR(64) NULL'),
    'discount_amount_cents' => $driver === 'pgsql' ? 'INT NOT NULL DEFAULT 0' : ($driver === 'sqlite' ? 'INTEGER NOT NULL DEFAULT 0' : 'INT NOT NULL DEFAULT 0'),
  ];
  foreach ($cols as $name => $type) {
    try {
      if ($driver === 'pgsql') {
        $pdo->exec("ALTER TABLE orders ADD COLUMN IF NOT EXISTS {$name} {$type}");
      } else {
        $pdo->exec("ALTER TABLE orders ADD COLUMN {$name} {$type}");
      }
    } catch (Throwable $e) {
      // Column may already exist.
    }
  }
  $checked = true;
}

function normalize_coupon_code(string $code): string {
  $code = strtoupper(trim($code));
  $code = preg_replace('/\s+/', '', $code) ?? $code;
  return $code;
}

/**
 * @return list<string>|null null/empty means all ticket types
 */
function decode_coupon_ticket_ids(mixed $raw): ?array {
  if ($raw === null || $raw === '') return null;
  if (is_array($raw)) {
    $decoded = $raw;
  } else {
    $decoded = json_decode((string)$raw, true);
  }
  if (!is_array($decoded) || count($decoded) < 1) return null;
  $ids = [];
  foreach ($decoded as $id) {
    $id = trim((string)$id);
    if ($id === '' || !ctype_digit($id)) continue;
    $ids[$id] = true;
  }
  $list = array_keys($ids);
  return $list === [] ? null : array_values($list);
}

/**
 * Validate + normalize ticketIds from organizer payload for an event.
 * Empty / null => all tickets (store NULL).
 *
 * @return list<string>|null
 */
function normalize_coupon_ticket_ids_for_event(PDO $pdo, int $eventId, mixed $raw): ?array {
  if ($raw === null || $raw === '') return null;
  if (!is_array($raw)) {
    json_response(400, [
      'error' => 'invalid_ticket_ids',
      'message' => 'Ticket types must be sent as a list of ticket IDs.',
    ]);
  }
  if (count($raw) < 1) return null;

  $wanted = [];
  foreach ($raw as $id) {
    $id = trim((string)$id);
    if ($id === '' || !ctype_digit($id)) {
      json_response(400, [
        'error' => 'invalid_ticket_ids',
        'message' => 'Each ticket type must be a valid ticket ID.',
      ]);
    }
    $wanted[$id] = true;
  }
  $ids = array_keys($wanted);
  if ($ids === []) return null;

  $placeholders = implode(',', array_fill(0, count($ids), '?'));
  $params = array_map('intval', $ids);
  $params[] = $eventId;
  $stmt = $pdo->prepare(
    "SELECT id FROM tickets WHERE id IN ({$placeholders}) AND event_id = ?"
  );
  $stmt->execute($params);
  $found = [];
  while ($row = $stmt->fetch()) {
    $found[(string)$row['id']] = true;
  }
  foreach ($ids as $id) {
    if (!isset($found[$id])) {
      json_response(400, [
        'error' => 'invalid_ticket_ids',
        'message' => 'One or more selected ticket types are not part of this event.',
      ]);
    }
  }
  return $ids;
}

function encode_coupon_ticket_ids(?array $ticketIds): ?string {
  if ($ticketIds === null || count($ticketIds) < 1) return null;
  return json_encode(array_values($ticketIds), JSON_UNESCAPED_SLASHES);
}

/**
 * Eligible subtotal for a coupon: full cart, or only matching ticket lines.
 */
function coupon_eligible_subtotal_cents(array $coupon, array $normalizedItems, int $fullSubtotalCents): int {
  $ticketIds = decode_coupon_ticket_ids($coupon['ticket_ids_json'] ?? null);
  if ($ticketIds === null || $ticketIds === []) {
    return max(0, $fullSubtotalCents);
  }
  $allowed = array_fill_keys($ticketIds, true);
  $eligible = 0;
  foreach ($normalizedItems as $it) {
    if (!is_array($it)) continue;
    $tid = (string)($it['ticketId'] ?? '');
    if ($tid === '' || !isset($allowed[$tid])) continue;
    if (isset($it['lineTotalCents'])) {
      $eligible += (int)$it['lineTotalCents'];
      continue;
    }
    $qty = (int)($it['quantity'] ?? 0);
    $unitCents = (int)round(((float)($it['price'] ?? 0)) * 100);
    if ($qty > 0 && $unitCents > 0) {
      $eligible += $unitCents * $qty;
    }
  }
  return max(0, $eligible);
}

function coupon_api_shape(array $row): array {
  $type = strtolower(trim((string)($row['discount_type'] ?? 'percent')));
  $active = !empty($row['active']);
  if ($row['active'] === '0' || $row['active'] === 0 || $row['active'] === false) {
    $active = false;
  }
  $ticketIds = decode_coupon_ticket_ids($row['ticket_ids_json'] ?? null);
  return [
    'id' => (string)$row['id'],
    'eventId' => (string)$row['event_id'],
    'code' => (string)$row['code'],
    'discountType' => $type === 'fixed' ? 'fixed' : 'percent',
    'discountPercent' => (float)($row['discount_percent'] ?? 0),
    'discountValue' => ((int)($row['discount_value_cents'] ?? 0)) / 100,
    'maxUses' => isset($row['max_uses']) && $row['max_uses'] !== null && $row['max_uses'] !== ''
      ? (int)$row['max_uses']
      : null,
    'usedCount' => (int)($row['used_count'] ?? 0),
    'minOrderAmount' => isset($row['min_order_cents']) && $row['min_order_cents'] !== null && $row['min_order_cents'] !== ''
      ? ((int)$row['min_order_cents']) / 100
      : null,
    'startsAt' => !empty($row['starts_at']) ? gmdate('c', strtotime((string)$row['starts_at'])) : null,
    'endsAt' => !empty($row['ends_at']) ? gmdate('c', strtotime((string)$row['ends_at'])) : null,
    'active' => $active,
    'ticketIds' => $ticketIds,
    'createdAt' => !empty($row['created_at']) ? gmdate('c', strtotime((string)$row['created_at'])) : null,
  ];
}

function parse_optional_datetime_input(mixed $raw): ?string {
  if ($raw === null || $raw === '') return null;
  $s = trim((string)$raw);
  if ($s === '') return null;
  $ts = strtotime($s);
  if ($ts === false) {
    json_response(400, ['error' => 'invalid_datetime', 'message' => 'Enter a valid date/time.']);
  }
  return gmdate('Y-m-d H:i:s', $ts);
}

function compute_coupon_discount_cents(int $subtotalCents, array $coupon): int {
  if ($subtotalCents <= 0) return 0;
  $type = strtolower(trim((string)($coupon['discount_type'] ?? 'percent')));
  if ($type === 'fixed') {
    $discount = (int)($coupon['discount_value_cents'] ?? 0);
  } else {
    $pct = (float)($coupon['discount_percent'] ?? 0);
    if ($pct <= 0) return 0;
    $discount = (int)round($subtotalCents * ($pct / 100.0));
  }
  if ($discount < 0) $discount = 0;
  if ($discount > $subtotalCents) $discount = $subtotalCents;
  return $discount;
}

function event_custom_domain_host_from_row(array $row): ?string {
  $col = normalize_event_hostname((string)($row['custom_domain'] ?? ''));
  if ($col !== '') return $col;
  $customization = function_exists('event_customization_array')
    ? event_customization_array($row)
    : [];
  if (!is_array($customization)) $customization = [];
  $jsonHost = normalize_event_hostname((string)($customization['customDomain'] ?? ''));
  return $jsonHost !== '' ? $jsonHost : null;
}

/**
 * Other events sharing this event's custom domain (e.g. /tmb + /cc).
 *
 * @return list<array<string,mixed>>
 */
function list_coupon_sibling_events(PDO $pdo, int $eventId): array {
  if (!function_exists('list_events_for_custom_host')) return [];
  $stmt = $pdo->prepare('SELECT * FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) return [];
  $host = event_custom_domain_host_from_row($row);
  if ($host === null) return [];
  $siblings = [];
  foreach (list_events_for_custom_host($pdo, $host) as $peer) {
    if ((int)($peer['id'] ?? 0) === $eventId) continue;
    $siblings[] = $peer;
  }
  return $siblings;
}

/**
 * @return list<array{id:string,title:string,slug:string,path:?string}>
 */
function coupon_sibling_events_api_shape(PDO $pdo, int $eventId): array {
  $out = [];
  foreach (list_coupon_sibling_events($pdo, $eventId) as $peer) {
    $path = function_exists('event_row_domain_path') ? event_row_domain_path($peer) : null;
    $out[] = [
      'id' => (string)$peer['id'],
      'title' => (string)($peer['title'] ?? ''),
      'slug' => (string)($peer['slug'] ?? ''),
      'path' => $path,
    ];
  }
  return $out;
}

function coupon_not_found_sibling_hint(PDO $pdo, int $eventId, string $code): ?string {
  ensure_event_coupons_table($pdo);
  $code = normalize_coupon_code($code);
  if ($code === '') return null;
  foreach (list_coupon_sibling_events($pdo, $eventId) as $peer) {
    $peerId = (int)($peer['id'] ?? 0);
    if ($peerId <= 0) continue;
    $stmt = $pdo->prepare('SELECT id FROM event_coupons WHERE event_id = ? AND code = ? LIMIT 1');
    $stmt->execute([$peerId, $code]);
    if (!$stmt->fetch()) continue;
    $title = trim((string)($peer['title'] ?? ''));
    if ($title === '') $title = trim((string)($peer['slug'] ?? 'another linked event'));
    return "That code belongs to {$title}. Coupons are per event — create the same code on this event too.";
  }
  return null;
}

/**
 * Map ticket IDs from a source event onto a target event by ticket name.
 *
 * @param list<string>|null $sourceTicketIds
 * @return list<string>|null
 */
function map_coupon_ticket_ids_by_name(PDO $pdo, int $sourceEventId, int $targetEventId, ?array $sourceTicketIds): ?array {
  if ($sourceTicketIds === null || count($sourceTicketIds) < 1) return null;

  $srcStmt = $pdo->prepare('SELECT id, name FROM tickets WHERE event_id = ?');
  $srcStmt->execute([$sourceEventId]);
  $srcNames = [];
  while ($row = $srcStmt->fetch()) {
    $srcNames[(string)$row['id']] = strtolower(trim((string)$row['name']));
  }

  $wantedNames = [];
  foreach ($sourceTicketIds as $id) {
    $id = (string)$id;
    if (!isset($srcNames[$id]) || $srcNames[$id] === '') continue;
    $wantedNames[$srcNames[$id]] = true;
  }
  if ($wantedNames === []) return null;

  $tgtStmt = $pdo->prepare('SELECT id, name FROM tickets WHERE event_id = ?');
  $tgtStmt->execute([$targetEventId]);
  $mapped = [];
  while ($row = $tgtStmt->fetch()) {
    $name = strtolower(trim((string)$row['name']));
    if (isset($wantedNames[$name])) {
      $mapped[(string)$row['id']] = true;
    }
  }
  $ids = array_keys($mapped);
  return $ids === [] ? null : array_values($ids);
}

/**
 * Insert a coupon row onto another event (same settings; ticket scope remapped by name).
 *
 * @return array{ok:bool,coupon?:array,error?:string,message?:string,eventId:string}
 */
function copy_coupon_row_to_event(PDO $pdo, array $sourceCoupon, int $targetEventId): array {
  ensure_event_coupons_table($pdo);
  $targetEventId = (int)$targetEventId;
  $sourceEventId = (int)($sourceCoupon['event_id'] ?? 0);
  $code = normalize_coupon_code((string)($sourceCoupon['code'] ?? ''));
  if ($targetEventId <= 0 || $code === '') {
    return ['ok' => false, 'error' => 'invalid_target', 'message' => 'Invalid target event.', 'eventId' => (string)$targetEventId];
  }

  $exists = $pdo->prepare('SELECT id FROM event_coupons WHERE event_id = ? AND code = ? LIMIT 1');
  $exists->execute([$targetEventId, $code]);
  if ($exists->fetch()) {
    return [
      'ok' => false,
      'error' => 'coupon_exists',
      'message' => 'That code already exists on the linked event.',
      'eventId' => (string)$targetEventId,
    ];
  }

  $sourceTicketIds = decode_coupon_ticket_ids($sourceCoupon['ticket_ids_json'] ?? null);
  $mappedTicketIds = map_coupon_ticket_ids_by_name($pdo, $sourceEventId, $targetEventId, $sourceTicketIds);
  // If source was scoped but no matching ticket names on target, skip rather than broaden to all tickets.
  if ($sourceTicketIds !== null && $sourceTicketIds !== [] && ($mappedTicketIds === null || $mappedTicketIds === [])) {
    return [
      'ok' => false,
      'error' => 'ticket_mismatch',
      'message' => 'Could not match ticket types on the linked event (e.g. Both Rooms).',
      'eventId' => (string)$targetEventId,
    ];
  }
  $ticketIdsJson = encode_coupon_ticket_ids($mappedTicketIds);

  try {
    $ins = $pdo->prepare(
      'INSERT INTO event_coupons
        (event_id, code, discount_type, discount_value_cents, discount_percent, max_uses, min_order_cents, starts_at, ends_at, active, ticket_ids_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $ins->execute([
      $targetEventId,
      $code,
      (string)($sourceCoupon['discount_type'] ?? 'percent'),
      (int)($sourceCoupon['discount_value_cents'] ?? 0),
      (float)($sourceCoupon['discount_percent'] ?? 0),
      $sourceCoupon['max_uses'] !== null && $sourceCoupon['max_uses'] !== '' ? (int)$sourceCoupon['max_uses'] : null,
      $sourceCoupon['min_order_cents'] !== null && $sourceCoupon['min_order_cents'] !== '' ? (int)$sourceCoupon['min_order_cents'] : null,
      $sourceCoupon['starts_at'] ?: null,
      $sourceCoupon['ends_at'] ?: null,
      !empty($sourceCoupon['active']) ? 1 : 0,
      $ticketIdsJson,
    ]);
    $id = (int)$pdo->lastInsertId();
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] coupon sibling copy failed: %s', $e->getMessage()));
    return [
      'ok' => false,
      'error' => 'coupon_copy_failed',
      'message' => 'Could not copy coupon to the linked event.',
      'eventId' => (string)$targetEventId,
    ];
  }

  $stmt = $pdo->prepare('SELECT * FROM event_coupons WHERE id = ? AND event_id = ? LIMIT 1');
  $stmt->execute([$id, $targetEventId]);
  $row = $stmt->fetch();
  return [
    'ok' => true,
    'coupon' => $row ? coupon_api_shape($row) : null,
    'eventId' => (string)$targetEventId,
  ];
}

/**
 * Load and validate a coupon for checkout. Returns coupon row or errors via json_response.
 */
function load_valid_coupon_for_checkout(PDO $pdo, int $eventId, string $code, int $subtotalCents): array {
  ensure_event_coupons_table($pdo);
  $code = normalize_coupon_code($code);
  if ($code === '' || strlen($code) > 64) {
    json_response(400, ['error' => 'invalid_coupon_code', 'message' => 'Enter a valid coupon code.']);
  }

  $stmt = $pdo->prepare('SELECT * FROM event_coupons WHERE event_id = ? AND code = ? LIMIT 1');
  $stmt->execute([$eventId, $code]);
  $row = $stmt->fetch();
  if (!$row) {
    $siblingHint = coupon_not_found_sibling_hint($pdo, $eventId, $code);
    json_response(404, [
      'error' => 'coupon_not_found',
      'message' => $siblingHint ?? 'That coupon code was not found.',
    ]);
  }

  $active = !empty($row['active']);
  if ($row['active'] === '0' || $row['active'] === 0 || $row['active'] === false) {
    $active = false;
  }
  if (!$active) {
    json_response(400, ['error' => 'coupon_inactive', 'message' => 'This coupon is no longer active.']);
  }

  $now = time();
  if (!empty($row['starts_at'])) {
    $startTs = strtotime((string)$row['starts_at']);
    if ($startTs !== false && $now < $startTs) {
      json_response(400, ['error' => 'coupon_not_started', 'message' => 'This coupon is not active yet.']);
    }
  }
  if (!empty($row['ends_at'])) {
    $endTs = strtotime((string)$row['ends_at']);
    if ($endTs !== false && $now > $endTs) {
      json_response(400, ['error' => 'coupon_expired', 'message' => 'This coupon has expired.']);
    }
  }

  $maxUses = $row['max_uses'] !== null && $row['max_uses'] !== '' ? (int)$row['max_uses'] : null;
  $used = (int)($row['used_count'] ?? 0);
  if ($maxUses !== null && $maxUses > 0 && $used >= $maxUses) {
    json_response(400, ['error' => 'coupon_exhausted', 'message' => 'This coupon has reached its usage limit.']);
  }

  $minOrder = $row['min_order_cents'] !== null && $row['min_order_cents'] !== ''
    ? (int)$row['min_order_cents']
    : null;
  if ($minOrder !== null && $minOrder > 0 && $subtotalCents < $minOrder) {
    json_response(400, [
      'error' => 'coupon_min_order',
      'message' => 'Order total is below the minimum for this coupon (LKR ' . number_format($minOrder / 100, 2) . ').',
    ]);
  }

  return $row;
}

/**
 * @param list<array<string,mixed>>|null $normalizedItems cart lines from normalize_order_items_from_db
 * @return array{subtotalCents:int,discountCents:int,totalCents:int,eligibleSubtotalCents:int,coupon:?array}
 */
function apply_coupon_code_to_subtotal(
  PDO $pdo,
  int $eventId,
  int $subtotalCents,
  ?string $couponCode,
  ?array $normalizedItems = null
): array {
  $code = normalize_coupon_code((string)($couponCode ?? ''));
  if ($code === '') {
    return [
      'subtotalCents' => $subtotalCents,
      'discountCents' => 0,
      'totalCents' => $subtotalCents,
      'eligibleSubtotalCents' => $subtotalCents,
      'coupon' => null,
    ];
  }

  $items = is_array($normalizedItems) ? $normalizedItems : [];
  // Load with full subtotal first for existence/active/dates/uses.
  // Min-order and discount use eligible ticket subtotal when ticketIds are set.
  $coupon = load_valid_coupon_for_checkout($pdo, $eventId, $code, $subtotalCents);
  $eligible = coupon_eligible_subtotal_cents($coupon, $items, $subtotalCents);

  $ticketIds = decode_coupon_ticket_ids($coupon['ticket_ids_json'] ?? null);
  if ($ticketIds !== null && $ticketIds !== [] && $eligible <= 0) {
    json_response(400, [
      'error' => 'coupon_ticket_mismatch',
      'message' => 'This coupon only applies to specific ticket types that are not in your cart.',
    ]);
  }

  // Re-check min order against eligible subtotal when the coupon is ticket-scoped.
  if ($ticketIds !== null && $ticketIds !== []) {
    $minOrder = $coupon['min_order_cents'] !== null && $coupon['min_order_cents'] !== ''
      ? (int)$coupon['min_order_cents']
      : null;
    if ($minOrder !== null && $minOrder > 0 && $eligible < $minOrder) {
      json_response(400, [
        'error' => 'coupon_min_order',
        'message' => 'Eligible ticket total is below the minimum for this coupon (LKR ' .
          number_format($minOrder / 100, 2) . ').',
      ]);
    }
  }

  $discount = compute_coupon_discount_cents($eligible, $coupon);
  if ($discount > $subtotalCents) $discount = $subtotalCents;

  return [
    'subtotalCents' => $subtotalCents,
    'discountCents' => $discount,
    'totalCents' => max(0, $subtotalCents - $discount),
    'eligibleSubtotalCents' => $eligible,
    'coupon' => $coupon,
  ];
}

function attach_coupon_to_order(PDO $pdo, int $orderId, ?array $coupon, int $discountCents): void {
  ensure_order_coupon_columns($pdo);
  if (!$coupon) {
    $stmt = $pdo->prepare('UPDATE orders SET coupon_id = NULL, coupon_code = NULL, discount_amount_cents = 0 WHERE id = ?');
    $stmt->execute([$orderId]);
    return;
  }
  $stmt = $pdo->prepare(
    'UPDATE orders SET coupon_id = ?, coupon_code = ?, discount_amount_cents = ? WHERE id = ?'
  );
  $stmt->execute([
    (int)$coupon['id'],
    (string)$coupon['code'],
    max(0, $discountCents),
    $orderId,
  ]);
}

function increment_coupon_used_count(PDO $pdo, int $couponId): void {
  if ($couponId <= 0) return;
  $stmt = $pdo->prepare('UPDATE event_coupons SET used_count = used_count + 1 WHERE id = ?');
  $stmt->execute([$couponId]);
}
