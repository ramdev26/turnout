<?php

function load_event_customization_row(PDO $pdo, int $eventId): array {
  $stmt = $pdo->prepare('SELECT customization_json FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) return [];
  $custom = json_decode((string)$row['customization_json'], true);
  return is_array($custom) ? $custom : [];
}

function save_event_customization(PDO $pdo, int $eventId, array $custom): void {
  $upd = $pdo->prepare('UPDATE events SET customization_json = ? WHERE id = ?');
  $upd->execute([json_encode($custom, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), $eventId]);
}

function normalize_checkin_pin(string $pin): string {
  $digits = preg_replace('/\D+/', '', $pin);
  if ($digits === null || strlen($digits) < 4) return '';
  return substr($digits, 0, 8);
}

function generate_checkin_pin(): string {
  return str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
}

function get_event_checkin_pin(PDO $pdo, int $eventId): ?string {
  $custom = load_event_customization_row($pdo, $eventId);
  $pin = normalize_checkin_pin((string)($custom['checkinPin'] ?? ''));
  return $pin !== '' ? $pin : null;
}

function set_event_checkin_pin(PDO $pdo, int $eventId, ?string $pin): string {
  $custom = load_event_customization_row($pdo, $eventId);
  $normalized = $pin !== null && $pin !== '' ? normalize_checkin_pin($pin) : '';
  if ($normalized === '' && $pin !== null && $pin !== '') {
    json_response(400, ['error' => 'invalid_checkin_pin', 'message' => 'PIN must be 4–8 digits.']);
  }
  if ($normalized === '') {
    unset($custom['checkinPin']);
    $generated = generate_checkin_pin();
    $custom['checkinPin'] = $generated;
    save_event_customization($pdo, $eventId, $custom);
    return $generated;
  }
  $custom['checkinPin'] = $normalized;
  save_event_customization($pdo, $eventId, $custom);
  return $normalized;
}

function verify_event_checkin_pin(PDO $pdo, int $eventId, string $pin): bool {
  $stored = get_event_checkin_pin($pdo, $eventId);
  if ($stored === null) return false;
  return hash_equals($stored, normalize_checkin_pin($pin));
}

function require_event_access(PDO $pdo, int $eventId, int $uid, string $minRole = 'editor'): void {
  $stmt = $pdo->prepare('SELECT * FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, $minRole);
}

function require_event_owner(PDO $pdo, int $eventId, int $uid, string $minRole = 'editor'): void {
  require_event_access($pdo, $eventId, $uid, $minRole);
}

function require_checkin_access(PDO $pdo, int $eventId, array $body): int {
  $uid = current_user_id();
  if ($uid !== null) {
    $user = load_user_profile($uid);
    if (($user['role'] ?? '') === 'organizer') {
      $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
      $stmt->execute([$eventId]);
      $row = $stmt->fetch();
      if (!$row) json_response(404, ['error' => 'event_not_found']);
      if (user_can_access_event_row($pdo, $row, $uid, 'editor')) return $uid;
    }
  }

  $pin = normalize_checkin_pin((string)($body['staffPin'] ?? ''));
  if ($pin === '') json_response(401, ['error' => 'checkin_unauthorized', 'message' => 'Organizer login or staff PIN required.']);
  if (!verify_event_checkin_pin($pdo, $eventId, $pin)) {
    json_response(403, ['error' => 'invalid_staff_pin', 'message' => 'Invalid staff PIN for this event.']);
  }
  return 0;
}

function expected_attendee_count_from_items(array $items): int {
  $total = 0;
  foreach ($items as $it) {
    if (!is_array($it)) continue;
    $total += max(0, (int)($it['quantity'] ?? 0));
  }
  return $total;
}

function validate_attendees_for_order(array $normalizedItems, array $attendees, array $checkoutFields = []): void {
  $expected = expected_attendee_count_from_items($normalizedItems);
  if ($expected < 1) json_response(400, ['error' => 'invalid_order_items']);
  if (!is_array($attendees) || count($attendees) !== $expected) {
    json_response(400, [
      'error' => 'attendee_count_mismatch',
      'message' => 'Attendee count must match total ticket quantity (' . $expected . ').',
    ]);
  }

  $requiredByTicket = [];
  foreach ($normalizedItems as $it) {
    if (!is_array($it)) continue;
    $tid = (string)($it['ticketId'] ?? '');
    $qty = (int)($it['quantity'] ?? 0);
    if ($tid !== '' && $qty > 0) {
      $requiredByTicket[$tid] = ($requiredByTicket[$tid] ?? 0) + $qty;
    }
  }

  $providedByTicket = [];
  foreach ($attendees as $a) {
    if (!is_array($a)) json_response(400, ['error' => 'invalid_attendee']);
    $ticketId = (string)($a['ticketId'] ?? '');
    $fullName = trim((string)($a['fullName'] ?? ''));
    $email = strtolower(trim((string)($a['email'] ?? '')));
    if ($ticketId === '' || $fullName === '' || $email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
      json_response(400, ['error' => 'invalid_attendee', 'message' => 'Each attendee needs ticket, name, and valid email.']);
    }
    if (!isset($requiredByTicket[$ticketId])) {
      json_response(400, ['error' => 'invalid_attendee_ticket', 'message' => 'Attendee ticket does not match order.']);
    }
    validate_attendee_custom_fields($checkoutFields, $a['customFields'] ?? null);
    $providedByTicket[$ticketId] = ($providedByTicket[$ticketId] ?? 0) + 1;
  }

  foreach ($requiredByTicket as $tid => $qty) {
    if (($providedByTicket[$tid] ?? 0) !== $qty) {
      json_response(400, ['error' => 'attendee_ticket_mismatch', 'message' => 'Attendee rows must match each ticket quantity.']);
    }
  }
}

/**
 * Organizer pass list IDs (e.g. TMBCC0001) stored on VIP invitees.
 */
function normalize_vip_pass_id(mixed $raw): ?string {
  $id = strtoupper(trim((string)$raw));
  $id = preg_replace('/\s+/', '', $id) ?? $id;
  if ($id === '') return null;
  if (!preg_match('/^[A-Z0-9][A-Z0-9_-]{1,31}$/', $id)) return null;
  return $id;
}

function attendee_pass_id_from_custom(mixed $customFieldsJson): ?string {
  $custom = decode_attendee_custom_fields($customFieldsJson);
  if (!is_array($custom)) return null;
  return normalize_vip_pass_id($custom['passId'] ?? $custom['pass_id'] ?? null);
}

function is_synthetic_vip_pass_email(string $email): bool {
  $email = strtolower(trim($email));
  return (bool)preg_match('/@pass\.turnout\.local$/', $email);
}

function synthetic_vip_pass_email(string $passId): string {
  $slug = strtolower(preg_replace('/[^a-z0-9]+/i', '', $passId) ?? '');
  if ($slug === '') $slug = 'pass' . substr(bin2hex(random_bytes(4)), 0, 8);
  return $slug . '@pass.turnout.local';
}

function merge_attendee_custom_fields_json(?string $checkoutJson, array $systemFields): ?string {
  $stored = [];
  if ($checkoutJson !== null && $checkoutJson !== '') {
    $decoded = json_decode($checkoutJson, true);
    if (is_array($decoded)) $stored = $decoded;
  }
  foreach ($systemFields as $key => $value) {
    $key = trim((string)$key);
    $value = trim((string)$value);
    if ($key === '' || $value === '') continue;
    if (!preg_match('/^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/', $key)) continue;
    $stored[$key] = function_exists('mb_substr') ? mb_substr($value, 0, 80) : substr($value, 0, 80);
  }
  if ($stored === []) return null;
  return json_encode($stored, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
}

function event_has_vip_pass_id(PDO $pdo, int $eventId, string $passId): bool {
  $passId = normalize_vip_pass_id($passId);
  if ($passId === null) return false;
  // Match stored passId in custom_fields_json (JSON/JSONB or plain text).
  // Postgres JSONB cannot use LIKE without a text cast.
  $needle = '"passId":"' . $passId . '"';
  $driver = (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  $jsonExpr = $driver === 'pgsql'
    ? 'CAST(custom_fields_json AS TEXT)'
    : 'custom_fields_json';
  $stmt = $pdo->prepare(
    "SELECT id FROM attendees
     WHERE event_id = ?
       AND custom_fields_json IS NOT NULL
       AND {$jsonExpr} LIKE ?
     LIMIT 1"
  );
  $stmt->execute([$eventId, '%' . $needle . '%']);
  return (bool)$stmt->fetch();
}

function attendee_api_shape(array $a, int $eventId): array {
  $shape = [
    'id' => (string)$a['id'],
    'eventId' => (string)$eventId,
    'ticketId' => (string)$a['ticket_id'],
    'ticketName' => (string)($a['ticket_name'] ?? ''),
    'fullName' => (string)$a['full_name'],
    'email' => (string)$a['email'],
    'phone' => $a['phone'] ?? null,
    'qrToken' => (string)$a['qr_token'],
    'checkedInAt' => !empty($a['checked_in_at']) ? gmdate('c', strtotime($a['checked_in_at'])) : null,
    'createdAt' => !empty($a['created_at']) ? gmdate('c', strtotime($a['created_at'])) : null,
  ];
  $custom = decode_attendee_custom_fields($a['custom_fields_json'] ?? null);
  if ($custom !== null) $shape['customFields'] = $custom;
  $passId = attendee_pass_id_from_custom($a['custom_fields_json'] ?? null);
  if ($passId !== null) $shape['passId'] = $passId;
  if (isset($a['order_id'])) $shape['orderId'] = (string)$a['order_id'];
  return $shape;
}

function insert_attendees_for_order(
  PDO $pdo,
  int $orderId,
  int $eventId,
  array $attendees,
  string $defaultEmail,
  string $defaultPhone,
  string $defaultName,
  array $checkoutFields = []
): int {
  ensure_attendees_custom_fields_column($pdo);
  $attIns = $pdo->prepare(
    'INSERT INTO attendees (order_id, event_id, ticket_id, full_name, email, phone, qr_token, custom_fields_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  $created = 0;
  foreach ($attendees as $a) {
    if (!is_array($a)) continue;
    $ticketId = (int)($a['ticketId'] ?? 0);
    $fullName = trim((string)($a['fullName'] ?? $defaultName));
    $email = strtolower(trim((string)($a['email'] ?? $defaultEmail)));
    $phone = trim((string)($a['phone'] ?? $defaultPhone));
    if ($ticketId <= 0 || $fullName === '' || $email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
      throw new Exception('invalid_attendee');
    }
    validate_attendee_custom_fields($checkoutFields, $a['customFields'] ?? null);
    $customJson = sanitize_attendee_custom_fields($checkoutFields, $a['customFields'] ?? null);
    $customJson = merge_ticket_answers_json($customJson, $a['customFields'] ?? null);
    $systemFields = [];
    $passId = normalize_vip_pass_id($a['passId'] ?? null);
    if ($passId !== null) $systemFields['passId'] = $passId;
    $passReason = trim((string)($a['passReason'] ?? ''));
    if ($passReason !== '') {
      $systemFields['passReason'] = function_exists('mb_substr')
        ? mb_substr($passReason, 0, 80)
        : substr($passReason, 0, 80);
    }
    $customJson = merge_attendee_custom_fields_json($customJson, $systemFields);
    $qr = bin2hex(random_bytes(16));
    $attIns->execute([$orderId, $eventId, $ticketId, $fullName, $email, $phone !== '' ? $phone : null, $qr, $customJson]);
    $created++;
  }
  return $created;
}

function normalize_qr_token_lookup(string $raw): string {
  $token = trim($raw);
  if ($token === '') return '';

  if (str_starts_with($token, '{')) {
    $parsed = json_decode($token, true);
    if (is_array($parsed)) {
      $token = trim((string)($parsed['qrToken'] ?? $parsed['token'] ?? ''));
    }
  }

  if (preg_match('/[a-fA-F0-9]{32}/', $token, $m)) {
    return strtolower($m[0]);
  }

  $hex = strtolower(preg_replace('/[^a-fA-F0-9]/', '', $token));
  return strlen($hex) === 32 ? $hex : '';
}

function staff_checkin_public_url(int $eventId): string {
  $path = '/staff/checkin/' . $eventId;
  $base = canonical_public_app_origin(app_base_url());
  return $base . $path;
}

function normalize_volunteer_session_id(string $raw): string {
  $id = strtolower(trim($raw));
  if ($id === '') return '';
  if (!preg_match('/^[a-f0-9-]{8,64}$/', $id)) return '';
  return $id;
}

function ensure_checkin_scans_table(PDO $pdo): void {
  $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  if ($driver === 'sqlite') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS checkin_scans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER NOT NULL,
        volunteer_session_id TEXT NOT NULL,
        attendee_id INTEGER NULL,
        full_name TEXT NOT NULL DEFAULT "",
        ticket_name TEXT NOT NULL DEFAULT "",
        email TEXT NOT NULL DEFAULT "",
        outcome TEXT NOT NULL DEFAULT "success",
        scanned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec(
      'CREATE INDEX IF NOT EXISTS idx_checkin_scans_volunteer ON checkin_scans(event_id, volunteer_session_id, scanned_at DESC)'
    );
    return;
  }

  if ($driver === 'pgsql') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS checkin_scans (
        id BIGSERIAL PRIMARY KEY,
        event_id BIGINT NOT NULL,
        volunteer_session_id VARCHAR(64) NOT NULL,
        attendee_id BIGINT NULL,
        full_name VARCHAR(255) NOT NULL DEFAULT \'\',
        ticket_name VARCHAR(255) NOT NULL DEFAULT \'\',
        email VARCHAR(255) NOT NULL DEFAULT \'\',
        outcome VARCHAR(32) NOT NULL DEFAULT \'success\',
        scanned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec(
      'CREATE INDEX IF NOT EXISTS idx_checkin_scans_volunteer ON checkin_scans(event_id, volunteer_session_id, scanned_at DESC)'
    );
    return;
  }

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS checkin_scans (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_id BIGINT UNSIGNED NOT NULL,
      volunteer_session_id VARCHAR(64) NOT NULL,
      attendee_id BIGINT UNSIGNED NULL,
      full_name VARCHAR(255) NOT NULL DEFAULT '',
      ticket_name VARCHAR(255) NOT NULL DEFAULT '',
      email VARCHAR(255) NOT NULL DEFAULT '',
      outcome ENUM('success','already_checked_in') NOT NULL DEFAULT 'success',
      scanned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_checkin_scans_volunteer (event_id, volunteer_session_id, scanned_at),
      CONSTRAINT fk_checkin_scans_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
}

function log_volunteer_checkin_scan(
  PDO $pdo,
  int $eventId,
  string $volunteerSessionId,
  array $attendee,
  string $outcome
): void {
  $sessionId = normalize_volunteer_session_id($volunteerSessionId);
  if ($sessionId === '') return;

  ensure_checkin_scans_table($pdo);
  $outcome = $outcome === 'already_checked_in' ? 'already_checked_in' : 'success';
  $stmt = $pdo->prepare(
    'INSERT INTO checkin_scans (event_id, volunteer_session_id, attendee_id, full_name, ticket_name, email, outcome, scanned_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  $stmt->execute([
    $eventId,
    $sessionId,
    (int)($attendee['id'] ?? 0) ?: null,
    (string)($attendee['fullName'] ?? ''),
    (string)($attendee['ticketName'] ?? ''),
    (string)($attendee['email'] ?? ''),
    $outcome,
    date('Y-m-d H:i:s'),
  ]);
}

function fetch_volunteer_checkin_scans(PDO $pdo, int $eventId, string $volunteerSessionId, int $limit = 100, bool $organizerWide = false): array {
  $sessionId = normalize_volunteer_session_id($volunteerSessionId);
  if ($sessionId === '') return [];

  ensure_checkin_scans_table($pdo);
  if ($limit < 1) $limit = 1;
  if ($limit > 200) $limit = 200;

  if ($organizerWide) {
    $ownerStmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
    $ownerStmt->execute([$eventId]);
    $ownerRow = $ownerStmt->fetch();
    $ownerId = (int)($ownerRow['organizer_user_id'] ?? 0);
    if ($ownerId <= 0) return [];

    $stmt = $pdo->prepare(
      'SELECT s.id, s.event_id, s.attendee_id, s.full_name, s.ticket_name, s.email, s.outcome, s.scanned_at, e.title AS event_title
       FROM checkin_scans s
       INNER JOIN events e ON e.id = s.event_id
       WHERE e.organizer_user_id = ? AND s.volunteer_session_id = ?
       ORDER BY s.scanned_at DESC
       LIMIT ' . (int)$limit
    );
    $stmt->execute([$ownerId, $sessionId]);
  } else {
    $stmt = $pdo->prepare(
      'SELECT s.id, s.event_id, s.attendee_id, s.full_name, s.ticket_name, s.email, s.outcome, s.scanned_at, e.title AS event_title
       FROM checkin_scans s
       LEFT JOIN events e ON e.id = s.event_id
       WHERE s.event_id = ? AND s.volunteer_session_id = ?
       ORDER BY s.scanned_at DESC
       LIMIT ' . (int)$limit
    );
    $stmt->execute([$eventId, $sessionId]);
  }

  $rows = [];
  while ($r = $stmt->fetch()) {
    $rows[] = [
      'id' => (string)$r['id'],
      'eventId' => (string)($r['event_id'] ?? ''),
      'eventTitle' => (string)($r['event_title'] ?? ''),
      'attendeeId' => $r['attendee_id'] !== null ? (string)$r['attendee_id'] : null,
      'fullName' => (string)$r['full_name'],
      'ticketName' => (string)$r['ticket_name'],
      'email' => (string)$r['email'],
      'outcome' => (string)$r['outcome'],
      'scannedAt' => !empty($r['scanned_at']) ? gmdate('c', strtotime($r['scanned_at'])) : null,
    ];
  }
  return $rows;
}

function fetch_attendee_stats(PDO $pdo, int $eventId): array {
  $stmt = $pdo->prepare(
    'SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN checked_in_at IS NOT NULL THEN 1 ELSE 0 END) AS checked_in
     FROM attendees WHERE event_id = ?'
  );
  $stmt->execute([$eventId]);
  $row = $stmt->fetch() ?: ['total' => 0, 'checked_in' => 0];
  $total = (int)$row['total'];
  $checkedIn = (int)$row['checked_in'];
  return [
    'total' => $total,
    'checkedIn' => $checkedIn,
    'pending' => max(0, $total - $checkedIn),
  ];
}

/** Compact roster row for offline door scanners (no custom fields). */
function checkin_roster_row_shape(array $a, int $eventId): array {
  return [
    'id' => (string)$a['id'],
    'eventId' => (string)$eventId,
    'qrToken' => strtolower((string)$a['qr_token']),
    'fullName' => (string)$a['full_name'],
    'email' => (string)$a['email'],
    'ticketName' => (string)($a['ticket_name'] ?? ''),
    'checkedInAt' => !empty($a['checked_in_at']) ? gmdate('c', strtotime($a['checked_in_at'])) : null,
  ];
}

/**
 * Paginated offline roster download. Order by id ASC for stable cursors.
 * @return array{attendees: array, nextAfterId: ?string, hasMore: bool, total: int}
 */
function fetch_checkin_roster_page(PDO $pdo, int $eventId, int $afterId = 0, int $limit = 1000): array {
  if ($limit < 1) $limit = 1;
  if ($limit > 2000) $limit = 2000;
  if ($afterId < 0) $afterId = 0;

  $countStmt = $pdo->prepare('SELECT COUNT(*) FROM attendees WHERE event_id = ?');
  $countStmt->execute([$eventId]);
  $total = (int)$countStmt->fetchColumn();

  $stmt = $pdo->prepare(
    'SELECT a.id, a.full_name, a.email, a.qr_token, a.checked_in_at, t.name AS ticket_name
     FROM attendees a
     JOIN tickets t ON t.id = a.ticket_id
     WHERE a.event_id = ? AND a.id > ?
     ORDER BY a.id ASC
     LIMIT ' . (int)$limit
  );
  $stmt->execute([$eventId, $afterId]);

  $attendees = [];
  $lastId = $afterId;
  while ($row = $stmt->fetch()) {
    $attendees[] = checkin_roster_row_shape($row, $eventId);
    $lastId = (int)$row['id'];
  }

  $hasMore = count($attendees) >= $limit;
  return [
    'attendees' => $attendees,
    'nextAfterId' => $hasMore ? (string)$lastId : null,
    'hasMore' => $hasMore,
    'total' => $total,
  ];
}

/**
 * Delta of check-in status changes since a timestamp (for multi-device offline refresh).
 * @return array{updates: array, serverTime: string}
 */
function fetch_checkin_roster_delta(PDO $pdo, int $eventId, string $sinceIso): array {
  $sinceTs = strtotime($sinceIso);
  if ($sinceTs === false) {
    json_response(400, ['error' => 'invalid_since', 'message' => 'Provide a valid since timestamp.']);
  }
  // Look back 2 minutes to absorb clock skew / in-flight writes.
  $sinceSql = gmdate('Y-m-d H:i:s', max(0, $sinceTs - 120));

  $stmt = $pdo->prepare(
    'SELECT a.id, a.full_name, a.email, a.qr_token, a.checked_in_at, t.name AS ticket_name
     FROM attendees a
     JOIN tickets t ON t.id = a.ticket_id
     WHERE a.event_id = ? AND a.checked_in_at IS NOT NULL AND a.checked_in_at >= ?
     ORDER BY a.checked_in_at ASC
     LIMIT 5000'
  );
  $stmt->execute([$eventId, $sinceSql]);

  $updates = [];
  while ($row = $stmt->fetch()) {
    $updates[] = checkin_roster_row_shape($row, $eventId);
  }

  return [
    'updates' => $updates,
    'serverTime' => gmdate('c'),
  ];
}

function parse_offline_scanned_at(?string $raw): ?string {
  if ($raw === null) return null;
  $trimmed = trim($raw);
  if ($trimmed === '') return null;
  $ts = strtotime($trimmed);
  if ($ts === false) return null;
  $now = time();
  // Reject far-future or older than 14 days.
  if ($ts > $now + 300) return null;
  if ($ts < $now - (14 * 86400)) return null;
  return date('Y-m-d H:i:s', $ts);
}

/**
 * Apply one check-in (online or offline sync). First writer wins on checked_in_at.
 * @return array{ok: bool, alreadyCheckedIn: bool, message: string, attendee?: array, error?: string}
 */
function apply_attendee_checkin(
  PDO $pdo,
  int $eventId,
  string $rawToken,
  string $volunteerSessionId = '',
  ?string $scannedAtRaw = null
): array {
  $token = normalize_qr_token_lookup($rawToken);
  if ($token === '') {
    return ['ok' => false, 'alreadyCheckedIn' => false, 'error' => 'invalid_qr_token', 'message' => 'Scan a valid ticket QR code.'];
  }

  $stmt = $pdo->prepare(
    'SELECT a.id, a.ticket_id, a.full_name, a.email, a.phone, a.qr_token, a.checked_in_at, a.created_at, t.name AS ticket_name
     FROM attendees a
     JOIN tickets t ON t.id = a.ticket_id
     WHERE a.event_id = ? AND LOWER(a.qr_token) = ?
     LIMIT 1'
  );
  $stmt->execute([$eventId, $token]);
  $a = $stmt->fetch();
  if (!$a) {
    return ['ok' => false, 'alreadyCheckedIn' => false, 'error' => 'attendee_not_found', 'message' => 'Ticket not found. Check the QR code or token.'];
  }

  $attendee = attendee_api_shape($a, $eventId);
  $sessionId = normalize_volunteer_session_id($volunteerSessionId);

  if (!empty($a['checked_in_at'])) {
    if ($sessionId !== '') {
      log_volunteer_checkin_scan($pdo, $eventId, $sessionId, $attendee, 'already_checked_in');
    }
    return [
      'ok' => true,
      'alreadyCheckedIn' => true,
      'checkedInAt' => $attendee['checkedInAt'],
      'attendee' => $attendee,
      'message' => $attendee['fullName'] . ' was already checked in.',
    ];
  }

  $checkInAt = parse_offline_scanned_at($scannedAtRaw) ?? date('Y-m-d H:i:s');
  $upd = $pdo->prepare('UPDATE attendees SET checked_in_at = ? WHERE id = ? AND checked_in_at IS NULL');
  $upd->execute([$checkInAt, (int)$a['id']]);

  if ($upd->rowCount() < 1) {
    // Lost race — reload current state.
    $stmt->execute([$eventId, $token]);
    $a = $stmt->fetch() ?: $a;
    $attendee = attendee_api_shape($a, $eventId);
    if ($sessionId !== '') {
      log_volunteer_checkin_scan($pdo, $eventId, $sessionId, $attendee, 'already_checked_in');
    }
    return [
      'ok' => true,
      'alreadyCheckedIn' => true,
      'checkedInAt' => $attendee['checkedInAt'],
      'attendee' => $attendee,
      'message' => $attendee['fullName'] . ' was already checked in.',
    ];
  }

  $a['checked_in_at'] = $checkInAt;
  $attendee = attendee_api_shape($a, $eventId);
  if ($sessionId !== '') {
    log_volunteer_checkin_scan($pdo, $eventId, $sessionId, $attendee, 'success');
  }
  return [
    'ok' => true,
    'alreadyCheckedIn' => false,
    'checkedInAt' => $attendee['checkedInAt'],
    'attendee' => $attendee,
    'message' => 'Welcome, ' . $attendee['fullName'] . '!',
  ];
}

/**
 * Organizer-wide scan mode: resolve QR across accessible events, then apply check-in on the owning event.
 * Useful when one door scans combined tiers from sibling events.
 *
 * @return array<string,mixed>
 */
function apply_attendee_checkin_owner_wide(
  PDO $pdo,
  int $ownerUserId,
  int $fallbackEventId,
  string $rawToken,
  string $volunteerSessionId = '',
  ?string $scannedAtRaw = null
): array {
  $token = normalize_qr_token_lookup($rawToken);
  if ($token === '') {
    return ['ok' => false, 'alreadyCheckedIn' => false, 'error' => 'invalid_qr_token', 'message' => 'Scan a valid ticket QR code.'];
  }

  $scanStmt = $pdo->prepare(
    'SELECT a.event_id, e.title, e.organizer_user_id
     FROM attendees a
     INNER JOIN events e ON e.id = a.event_id
     WHERE LOWER(a.qr_token) = ?
     LIMIT 1'
  );
  $scanStmt->execute([$token]);
  $hit = $scanStmt->fetch();
  if (!$hit) {
    return ['ok' => false, 'alreadyCheckedIn' => false, 'error' => 'attendee_not_found', 'message' => 'Ticket not found. Check the QR code or token.'];
  }

  $resolvedEventId = (int)($hit['event_id'] ?? 0);
  if ($resolvedEventId <= 0) {
    return ['ok' => false, 'alreadyCheckedIn' => false, 'error' => 'event_not_found', 'message' => 'This ticket event could not be resolved.'];
  }
  $hitOwnerId = (int)($hit['organizer_user_id'] ?? 0);
  if ($ownerUserId <= 0 || $hitOwnerId !== $ownerUserId) {
    return ['ok' => false, 'alreadyCheckedIn' => false, 'error' => 'forbidden', 'message' => 'This ticket belongs to an event outside your workspace.'];
  }

  $result = apply_attendee_checkin($pdo, $resolvedEventId, $token, $volunteerSessionId, $scannedAtRaw);
  if (!empty($result['ok'])) {
    $result['scannedEvent'] = [
      'eventId' => (string)$resolvedEventId,
      'title' => (string)($hit['title'] ?? ''),
      'crossEvent' => $resolvedEventId !== $fallbackEventId,
    ];
  }
  return $result;
}
