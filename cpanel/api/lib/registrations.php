<?php

/**
 * Free ticket tiers with their own checkout questions and optional organizer approval.
 *
 * A registration is an order whose approval_status is set. It has no attendees, and so no QR code,
 * until an organizer approves it.
 */

const TICKET_QUESTION_PREFIX = 'tq_';
const TICKET_QUESTION_LIMIT = 12;
const TICKET_QUESTION_LABEL_MAX = 200;

function registration_column_types(string $driver): array {
  $timestamp = $driver === 'pgsql' ? 'TIMESTAMP NULL' : ($driver === 'sqlite' ? 'TEXT NULL' : 'DATETIME NULL');
  return [
    'tickets' => [
      'requires_approval' => 'SMALLINT NOT NULL DEFAULT 0',
      'checkout_questions_json' => 'TEXT NULL',
    ],
    'orders' => [
      'approval_status' => 'VARCHAR(16) NULL',
      'approval_questions_json' => 'TEXT NULL',
      'approval_decided_at' => $timestamp,
      'approval_decided_by' => 'BIGINT NULL',
      'approval_email_sent_at' => $timestamp,
      'approval_email_recipients_json' => 'TEXT NULL',
    ],
  ];
}

/** @return array<string, array<string, string>> Columns still to be added, by table. */
function registration_missing_columns(PDO $pdo): array {
  $driver = (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  $missing = registration_column_types($driver);
  if ($driver === 'sqlite') {
    foreach (array_keys($missing) as $table) {
      foreach ($pdo->query("PRAGMA table_info({$table})")->fetchAll(PDO::FETCH_ASSOC) as $col) {
        unset($missing[$table][(string)$col['name']]);
      }
    }
  } else {
    $schema = $driver === 'pgsql' ? 'current_schema()' : 'DATABASE()';
    $stmt = $pdo->query(
      "SELECT table_name AS t, column_name AS c FROM information_schema.columns
       WHERE table_schema = {$schema} AND table_name IN ('tickets', 'orders')"
    );
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $col) {
      unset($missing[(string)$col['t']][(string)$col['c']]);
    }
  }
  return array_filter($missing);
}

/** Preview deployments use the production database, so only production may change its tables. */
function registration_migration_allowed(): bool {
  $env = strtolower(trim((string)(getenv('VERCEL_ENV') ?: '')));
  if ($env !== '') return $env !== 'preview';
  $host = strtolower(trim((string)($_SERVER['HTTP_HOST'] ?? '')));
  return !str_ends_with(explode(':', $host)[0], '.vercel.app');
}

/** Adds the registration columns when needed. Returns false when they are not available yet. */
function ensure_registration_columns(PDO $pdo): bool {
  static $ready = false;
  if ($ready) return true;

  $missing = registration_missing_columns($pdo);
  if ($missing === []) return $ready = true;
  if ($pdo->inTransaction() || !registration_migration_allowed()) return false;

  $driver = (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  $pdo->beginTransaction();
  try {
    if ($driver === 'pgsql') $pdo->exec("SET LOCAL lock_timeout = '3s'");
    foreach ($missing as $table => $columns) {
      foreach ($columns as $name => $type) {
        $ifMissing = $driver === 'pgsql' ? 'IF NOT EXISTS ' : '';
        $pdo->exec("ALTER TABLE {$table} ADD COLUMN {$ifMissing}{$name} {$type}");
      }
    }
    // MySQL commits by itself on ALTER TABLE.
    if ($pdo->inTransaction()) $pdo->commit();
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log('[turnout] registration columns could not be added: ' . $e->getMessage());
  }
  return $ready = registration_missing_columns($pdo) === [];
}

function require_registration_columns(PDO $pdo): void {
  if (ensure_registration_columns($pdo)) return;
  json_response(503, [
    'error' => 'registrations_unavailable',
    'message' => 'Ticket approval and ticket questions are not available right now. Please try again shortly.',
  ]);
}

// ---- Ticket settings ----

/** @return list<array<string, mixed>> */
function ticket_questions_from_row(array $ticketRow): array {
  if ((int)($ticketRow['price_cents'] ?? 0) > 0) return [];
  $raw = json_decode((string)($ticketRow['checkout_questions_json'] ?? ''), true);
  return normalize_checkout_fields($raw, TICKET_QUESTION_LABEL_MAX);
}

function ticket_requires_approval(array $ticketRow): bool {
  return !empty($ticketRow['requires_approval']) && (int)($ticketRow['price_cents'] ?? 0) <= 0;
}

/** Checks an organizer's questions and gives each one a stable key that cannot clash with event-level fields. */
function parse_ticket_questions(mixed $raw): array {
  if (!is_array($raw)) return [];
  if (count($raw) > TICKET_QUESTION_LIMIT) {
    json_response(400, [
      'error' => 'too_many_ticket_questions',
      'message' => 'A ticket can have at most ' . TICKET_QUESTION_LIMIT . ' questions.',
    ]);
  }
  $prepared = [];
  $used = [];
  foreach ($raw as $question) {
    $label = is_array($question) ? trim((string)($question['label'] ?? '')) : '';
    if ($label === '') {
      json_response(400, ['error' => 'invalid_ticket_question', 'message' => 'Every question needs some text.']);
    }
    $type = normalize_checkout_field_type($question['type'] ?? 'text');
    if (in_array($type, ['select', 'radio'], true) && count(normalize_checkout_field_options($question['options'] ?? [])) < 1) {
      json_response(400, [
        'error' => 'invalid_ticket_question',
        'message' => 'Add at least one option to “' . $label . '”.',
      ]);
    }
    $key = strtolower(trim((string)($question['key'] ?? '')));
    if (!preg_match('/^' . TICKET_QUESTION_PREFIX . '[a-z0-9_]{1,29}$/', $key) || isset($used[$key])) {
      $slug = trim(preg_replace('/[^a-z0-9]+/', '_', strtolower($label)) ?? '', '_');
      $base = TICKET_QUESTION_PREFIX . substr($slug !== '' ? $slug : 'question', 0, 26);
      $key = $base;
      for ($i = 2; isset($used[$key]); $i++) $key = $base . '_' . $i;
    }
    $used[$key] = true;
    $prepared[] = ['key' => $key, 'type' => $type] + $question;
  }
  return normalize_checkout_fields($prepared, TICKET_QUESTION_LABEL_MAX);
}

/**
 * Reads approval and questions from a ticket request. Settings left out of the request keep their saved value.
 *
 * @return array{requiresApproval: bool, questions: list<array<string, mixed>>}
 */
function parse_ticket_registration_settings(array $body, float $price, ?array $existingRow = null): array {
  $hasApproval = array_key_exists('requiresApproval', $body);
  $hasQuestions = array_key_exists('checkoutQuestions', $body);
  $requiresApproval = $hasApproval && !empty($body['requiresApproval']);
  $questions = $hasQuestions ? parse_ticket_questions($body['checkoutQuestions']) : [];

  if ((int)round($price * 100) > 0) {
    if ($requiresApproval) {
      json_response(400, [
        'error' => 'approval_requires_free_tier',
        'message' => 'Approval is only available on free tickets.',
      ]);
    }
    if ($questions !== []) {
      json_response(400, [
        'error' => 'questions_require_free_tier',
        'message' => 'Ticket questions are only available on free tickets.',
      ]);
    }
    return ['requiresApproval' => false, 'questions' => []];
  }

  if ($existingRow !== null) {
    if (!$hasApproval) $requiresApproval = ticket_requires_approval($existingRow);
    if (!$hasQuestions) $questions = ticket_questions_from_row($existingRow);
  }
  return ['requiresApproval' => $requiresApproval, 'questions' => $questions];
}

/** Call ensure_registration_columns() before the surrounding transaction starts. */
function save_ticket_registration_settings(PDO $pdo, int $ticketId, array $settings): void {
  if (!ensure_registration_columns($pdo)) {
    if (!$settings['requiresApproval'] && $settings['questions'] === []) return;
    require_registration_columns($pdo);
  }
  $stmt = $pdo->prepare('UPDATE tickets SET requires_approval = ?, checkout_questions_json = ? WHERE id = ?');
  $stmt->execute([
    $settings['requiresApproval'] ? 1 : 0,
    $settings['questions'] !== []
      ? json_encode($settings['questions'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)
      : null,
    $ticketId,
  ]);
}

/** @return array<int, array{id: int, name: string, requiresApproval: bool, questions: list<array<string, mixed>>}> */
function load_ticket_rules(PDO $pdo, int $eventId): array {
  $stmt = $pdo->prepare('SELECT * FROM tickets WHERE event_id = ? ORDER BY id ASC');
  $stmt->execute([$eventId]);
  $rules = [];
  while ($row = $stmt->fetch()) {
    $rules[(int)$row['id']] = [
      'id' => (int)$row['id'],
      'name' => (string)$row['name'],
      'requiresApproval' => ticket_requires_approval($row),
      'questions' => ticket_questions_from_row($row),
    ];
  }
  return $rules;
}

/** Every question used on an event's tickets, once per key, for labels and exports. */
function event_ticket_questions(PDO $pdo, int $eventId): array {
  $byKey = [];
  foreach (load_ticket_rules($pdo, $eventId) as $rule) {
    foreach ($rule['questions'] as $question) $byKey[$question['key']] ??= $question;
  }
  return array_values($byKey);
}

// ---- Checkout ----

/**
 * Checks each ticket holder's answers against their own ticket's questions and drops answers to anything else.
 * Paid orders are fulfilled later from the returned list, without checking it against the questions again.
 */
function validate_ticket_answers(array $rules, array $attendees, array $eventFields): array {
  $eventKeys = array_fill_keys(array_column($eventFields, 'key'), true);
  foreach ($attendees as $i => $attendee) {
    if (!is_array($attendee)) continue;
    $questions = $rules[(int)($attendee['ticketId'] ?? 0)]['questions'] ?? [];
    $allowed = $eventKeys + array_fill_keys(array_column($questions, 'key'), true);
    $answers = is_array($attendee['customFields'] ?? null) ? $attendee['customFields'] : [];
    $answers = array_filter(
      $answers,
      static fn ($value, $key) => is_scalar($value)
        && (isset($allowed[$key]) || !str_starts_with((string)$key, TICKET_QUESTION_PREFIX)),
      ARRAY_FILTER_USE_BOTH
    );
    validate_attendee_custom_fields($questions, $answers);
    if ($answers !== [] || isset($attendee['customFields'])) $attendees[$i]['customFields'] = $answers;
  }
  return $attendees;
}

/** Adds checked ticket answers to the custom fields saved with an attendee. */
function merge_ticket_answers_json(?string $customJson, mixed $customFields): ?string {
  $stored = $customJson !== null ? (json_decode($customJson, true) ?: []) : [];
  foreach (is_array($customFields) ? $customFields : [] as $key => $value) {
    if (!str_starts_with((string)$key, TICKET_QUESTION_PREFIX) || !is_scalar($value)) continue;
    $value = trim((string)$value);
    if ($value !== '') $stored[$key] = $value;
  }
  return $stored !== [] ? json_encode($stored, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) : null;
}

/** Returns the approval ticket in an order, or null. Stops when it is combined with another ticket. */
function approval_ticket_in_order(array $rules, array $normalizedItems): ?array {
  $ticketIds = array_unique(array_map(static fn ($item) => (int)($item['ticketId'] ?? 0), $normalizedItems));
  foreach ($ticketIds as $ticketId) {
    if (empty($rules[$ticketId]['requiresApproval'])) continue;
    if (count($ticketIds) > 1) {
      json_response(400, [
        'error' => 'approval_ticket_alone',
        'message' => $rules[$ticketId]['name'] . ' needs the organizer’s approval, so it must be requested on its own. '
          . 'Remove the other tickets and order them separately.',
      ]);
    }
    return $rules[$ticketId];
  }
  return null;
}

/** Payment endpoints must never take an approval ticket. */
function reject_approval_ticket_payment(array $rules, array $normalizedItems): void {
  $ticket = approval_ticket_in_order($rules, $normalizedItems);
  if ($ticket === null) return;
  json_response(400, [
    'error' => 'approval_required',
    'message' => $ticket['name'] . ' is free and needs the organizer’s approval. No payment is taken for it.',
  ]);
}

function order_approval_status(array $orderRow): ?string {
  $status = strtolower(trim((string)($orderRow['approval_status'] ?? '')));
  return in_array($status, ['pending', 'approved', 'rejected'], true) ? $status : null;
}

/** Last line of defence before tickets are issued through a payment. */
function assert_order_does_not_need_approval(PDO $pdo, int $orderId): void {
  $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
  $stmt->execute([$orderId]);
  $status = order_approval_status($stmt->fetch() ?: []);
  if ($status !== null && $status !== 'approved') throw new Exception('order_needs_approval');
}

/** @return list<string> */
function registration_emails(string $buyerEmail, array $attendees): array {
  $emails = [strtolower(trim($buyerEmail)) => true];
  foreach ($attendees as $attendee) {
    if (is_array($attendee)) $emails[strtolower(trim((string)($attendee['email'] ?? '')))] = true;
  }
  unset($emails['']);
  return array_map('strval', array_keys($emails));
}

/** Stops a second request while one is waiting, or when the person already holds this ticket. */
function reject_duplicate_registration(PDO $pdo, int $eventId, int $ticketId, array $emails): void {
  $marks = implode(',', array_fill(0, count($emails), '?'));
  $held = $pdo->prepare("SELECT email FROM attendees WHERE ticket_id = ? AND LOWER(email) IN ({$marks}) LIMIT 1");
  $held->execute([$ticketId, ...$emails]);
  $email = $held->fetchColumn();
  if ($email !== false) {
    json_response(409, [
      'error' => 'registration_already_approved',
      'message' => $email . ' already has this ticket. Check your email and SMS for it.',
    ]);
  }

  $pending = $pdo->prepare(
    "SELECT o.buyer_email, o.tickets_json, r.attendees_json
     FROM orders o INNER JOIN order_attendee_requests r ON r.order_id = o.id
     WHERE o.event_id = ? AND o.approval_status = 'pending'"
  );
  $pending->execute([$eventId]);
  while ($row = $pending->fetch()) {
    $items = json_decode((string)$row['tickets_json'], true) ?: [];
    if ((int)($items[0]['ticketId'] ?? 0) !== $ticketId) continue;
    $attendees = json_decode((string)$row['attendees_json'], true) ?: [];
    $match = array_values(array_intersect($emails, registration_emails((string)$row['buyer_email'], $attendees)));
    if ($match === []) continue;
    json_response(409, [
      'error' => 'registration_already_pending',
      'message' => 'We already have a request from ' . $match[0] . ' for this ticket. The organizer is reviewing it.',
    ]);
  }
}

/** Saves a request that waits for approval. No ticket, seat or payment record is created. */
function create_registration_request(
  PDO $pdo,
  int $eventId,
  array $ticket,
  array $normalizedItems,
  array $attendees,
  array $eventFields,
  array $buyer,
  array $body,
  array $fileRefs
): int {
  require_registration_columns($pdo);
  ensure_payhere_tables($pdo);

  $pdo->beginTransaction();
  try {
    // Requests for one ticket take turns, so two identical requests cannot both pass the check below.
    $pdo->prepare('UPDATE tickets SET sold = sold WHERE id = ?')->execute([$ticket['id']]);
    reject_duplicate_registration($pdo, $eventId, $ticket['id'], registration_emails($buyer['email'], $attendees));

    $ins = $pdo->prepare(
      "INSERT INTO orders (event_id, buyer_user_id, buyer_name, buyer_phone, buyer_email, tickets_json, total_amount_cents, status,
         approval_status, approval_questions_json)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'pending', 'pending', ?)"
    );
    $ins->execute([
      $eventId,
      $buyer['userId'],
      $buyer['name'] !== '' ? $buyer['name'] : null,
      $buyer['phone'],
      $buyer['email'],
      json_encode($normalizedItems, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
      json_encode(
        ['event' => $eventFields, 'ticket' => $ticket['questions']],
        JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE
      ),
    ]);
    $orderId = (int)$pdo->lastInsertId();
    mark_order_policy_acceptance($pdo, $orderId);
    set_order_payment_method($pdo, $orderId, 'free');
    attach_checkout_files($pdo, $orderId, $fileRefs);
    attach_tracked_link_code_from_body($pdo, $eventId, $orderId, $body);
    $pdo->prepare('INSERT INTO order_attendee_requests (order_id, attendees_json) VALUES (?, ?)')->execute([
      $orderId,
      json_encode($attendees, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
    ]);
    $pdo->commit();
    return $orderId;
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log('[turnout] registration request failed: ' . $e->getMessage());
    json_response(400, [
      'error' => 'registration_failed',
      'message' => 'We could not save your request. Please try again.',
    ]);
  }
}

function event_has_pending_registrations(PDO $pdo, int $eventId, int $ticketId): bool {
  if (!ensure_registration_columns($pdo)) return false;
  $stmt = $pdo->prepare("SELECT tickets_json FROM orders WHERE event_id = ? AND approval_status = 'pending'");
  $stmt->execute([$eventId]);
  while ($row = $stmt->fetch()) {
    $items = json_decode((string)$row['tickets_json'], true) ?: [];
    if ((int)($items[0]['ticketId'] ?? 0) === $ticketId) return true;
  }
  return false;
}

// ---- Organizer review ----

function registration_answer_text(array $field, string $value): string {
  $type = normalize_checkout_field_type($field['type'] ?? 'text');
  if ($type === 'yesno') return $value === 'yes' ? 'Yes' : 'No';
  foreach ($field['options'] ?? [] as $option) {
    if ((string)($option['value'] ?? '') === $value) return (string)$option['label'];
  }
  return $value;
}

/** @return array{event: list<array<string, mixed>>, ticket: list<array<string, mixed>>} The questions as they were asked. */
function registration_questions_asked(array $orderRow): array {
  $asked = json_decode((string)($orderRow['approval_questions_json'] ?? ''), true);
  return [
    'event' => is_array($asked['event'] ?? null) ? $asked['event'] : [],
    'ticket' => is_array($asked['ticket'] ?? null) ? $asked['ticket'] : [],
  ];
}

/** @param array<string, array<string, mixed>> $files Uploaded files by ref, from registration_files(). */
function registration_api_shape(array $row, array $files): array {
  $items = json_decode((string)$row['tickets_json'], true) ?: [];
  $asked = registration_questions_asked($row);
  $attendees = [];
  foreach (json_decode((string)($row['attendees_json'] ?? ''), true) ?: [] as $attendee) {
    $answers = [];
    foreach ([...$asked['event'], ...$asked['ticket']] as $field) {
      $value = trim((string)($attendee['customFields'][$field['key']] ?? ''));
      $file = ($files[$value]['field_key'] ?? null) === $field['key'] ? checkout_file_api_shape($files[$value]) : null;
      $answers[] = [
        'key' => (string)$field['key'],
        'label' => (string)$field['label'],
        'answer' => $file['name'] ?? ($value !== '' ? registration_answer_text($field, $value) : null),
      ] + ($file !== null ? ['file' => $file] : []);
    }
    $attendees[] = [
      'fullName' => (string)($attendee['fullName'] ?? ''),
      'email' => (string)($attendee['email'] ?? ''),
      'phone' => ($attendee['phone'] ?? '') !== '' ? (string)$attendee['phone'] : null,
      'answers' => $answers,
    ];
  }
  $iso = static fn ($raw) => !empty($raw) ? gmdate('c', strtotime((string)$raw)) : null;
  return [
    'id' => (string)$row['id'],
    'eventId' => (string)$row['event_id'],
    'ticketId' => (string)($items[0]['ticketId'] ?? ''),
    'ticketName' => (string)($items[0]['name'] ?? 'Ticket'),
    'quantity' => expected_attendee_count_from_items($items),
    'buyerName' => $row['buyer_name'] ?? null,
    'buyerEmail' => (string)$row['buyer_email'],
    'buyerPhone' => $row['buyer_phone'] ?? null,
    'approvalStatus' => order_approval_status($row),
    'attendees' => $attendees,
    'createdAt' => $iso($row['created_at']),
    'decidedAt' => $iso($row['approval_decided_at'] ?? null),
    'emailSent' => !empty($row['approval_email_sent_at']),
    'smsSent' => !empty($row['confirmation_sms_sent_at']),
  ];
}

/** @param list<array<string, mixed>> $rows Registrations of one event. */
function registration_files(PDO $pdo, array $rows): array {
  $values = [];
  foreach ($rows as $row) {
    foreach (json_decode((string)($row['attendees_json'] ?? ''), true) ?: [] as $attendee) {
      array_push($values, ...array_values($attendee['customFields'] ?? []));
    }
  }
  return $values !== [] ? find_checkout_files($pdo, (int)$rows[0]['event_id'], $values) : [];
}

function list_registrations(PDO $pdo, int $eventId, string $status, int $offset, int $limit = 50): array {
  $counts = ['pending' => 0, 'approved' => 0, 'rejected' => 0];
  if (!ensure_registration_columns($pdo)) {
    return ['registrations' => [], 'counts' => $counts, 'tickets' => [], 'hasMore' => false];
  }
  ensure_payhere_tables($pdo);
  ensure_order_confirmation_sms_column($pdo);

  $countStmt = $pdo->prepare(
    'SELECT approval_status, COUNT(*) AS n FROM orders WHERE event_id = ? AND approval_status IS NOT NULL GROUP BY approval_status'
  );
  $countStmt->execute([$eventId]);
  while ($row = $countStmt->fetch()) $counts[(string)$row['approval_status']] = (int)$row['n'];

  $sql = 'SELECT o.*, r.attendees_json FROM orders o
          LEFT JOIN order_attendee_requests r ON r.order_id = o.id
          WHERE o.event_id = ? AND ' . ($status === 'all' ? 'o.approval_status IS NOT NULL' : 'o.approval_status = ?');
  // Oldest first while waiting, so nobody is overlooked. Latest decision first afterwards.
  $sql .= $status === 'pending' ? ' ORDER BY o.id ASC' : ' ORDER BY o.approval_decided_at DESC, o.id DESC';
  $sql .= ' LIMIT ' . ($limit + 1) . ' OFFSET ' . max(0, $offset);
  $stmt = $pdo->prepare($sql);
  $stmt->execute($status === 'all' ? [$eventId] : [$eventId, $status]);
  $rows = $stmt->fetchAll();
  $page = array_slice($rows, 0, $limit);
  $files = registration_files($pdo, $page);

  $ticketStmt = $pdo->prepare('SELECT id, name, quantity, sold FROM tickets WHERE event_id = ? AND requires_approval = 1 ORDER BY id ASC');
  $ticketStmt->execute([$eventId]);

  return [
    'registrations' => array_map(static fn ($row) => registration_api_shape($row, $files), $page),
    'counts' => $counts,
    'tickets' => array_map(static fn ($t) => [
      'id' => (string)$t['id'],
      'name' => (string)$t['name'],
      'quantity' => (int)$t['quantity'],
      'sold' => (int)$t['sold'],
    ], $ticketStmt->fetchAll()),
    'hasMore' => count($rows) > $limit,
  ];
}

function load_registration(PDO $pdo, int $orderId): ?array {
  $stmt = $pdo->prepare(
    'SELECT o.*, r.attendees_json FROM orders o
     LEFT JOIN order_attendee_requests r ON r.order_id = o.id
     WHERE o.id = ? AND o.approval_status IS NOT NULL LIMIT 1'
  );
  $stmt->execute([$orderId]);
  return $stmt->fetch() ?: null;
}

/** Moves a waiting registration to its decision. Only one caller can win. */
function decide_registration(PDO $pdo, int $orderId, string $approvalStatus, string $orderStatus, int $uid): bool {
  $stmt = $pdo->prepare(
    "UPDATE orders SET approval_status = ?, status = ?, approval_decided_at = CURRENT_TIMESTAMP, approval_decided_by = ?
     WHERE id = ? AND approval_status = 'pending'"
  );
  $stmt->execute([$approvalStatus, $orderStatus, $uid, $orderId]);
  return $stmt->rowCount() === 1;
}

/** Issues the tickets. Returns false when the registration was already decided. */
function issue_registration_tickets(PDO $pdo, int $orderId, int $uid): bool {
  ensure_attendees_custom_fields_column($pdo);
  ensure_ticket_early_bird_columns($pdo);
  $pdo->beginTransaction();
  try {
    if (!decide_registration($pdo, $orderId, 'approved', 'paid', $uid)) {
      $pdo->rollBack();
      return false;
    }
    $order = load_registration($pdo, $orderId);
    $items = json_decode((string)$order['tickets_json'], true) ?: [];
    $take = $pdo->prepare('UPDATE tickets SET sold = sold + ? WHERE id = ? AND sold + ? <= quantity');
    foreach ($items as $item) {
      $qty = (int)$item['quantity'];
      $take->execute([$qty, (int)$item['ticketId'], $qty]);
      if ($take->rowCount() === 1) continue;
      $pdo->rollBack();
      json_response(409, [
        'error' => 'ticket_full',
        'message' => 'Not enough places left on ' . (string)$item['name'] . '. Increase its capacity to approve this request.',
      ]);
    }
    $created = insert_attendees_for_order(
      $pdo,
      $orderId,
      (int)$order['event_id'],
      json_decode((string)$order['attendees_json'], true) ?: [],
      (string)$order['buyer_email'],
      (string)($order['buyer_phone'] ?? ''),
      (string)($order['buyer_name'] ?? 'Attendee'),
      registration_questions_asked($order)['event']
    );
    if ($created < 1 || $created !== expected_attendee_count_from_items($items)) {
      throw new Exception('attendee_create_failed');
    }
    upsert_transaction(
      $pdo,
      (int)$order['event_id'],
      $order['buyer_user_id'] !== null ? (int)$order['buyer_user_id'] : null,
      $orderId,
      0,
      'paid',
      null
    );
    $pdo->commit();
    return true;
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log(sprintf('[turnout] registration approval failed order=%d: %s', $orderId, $e->getMessage()));
    json_response(500, ['error' => 'approve_failed', 'message' => 'Could not approve this registration. Please try again.']);
  }
}

/**
 * Sends the decision email at most once to each person. A failed send can be tried again, and
 * people who already received it are skipped.
 *
 * @param callable(PDO, int, list<string>): bool $send Appends each address it reaches to its third argument.
 */
function send_registration_email_once(PDO $pdo, int $orderId, callable $send): string {
  $claim = $pdo->prepare('UPDATE orders SET approval_email_sent_at = CURRENT_TIMESTAMP WHERE id = ? AND approval_email_sent_at IS NULL');
  $claim->execute([$orderId]);
  if ($claim->rowCount() !== 1) return 'already_sent';

  $stmt = $pdo->prepare('SELECT approval_email_recipients_json FROM orders WHERE id = ?');
  $stmt->execute([$orderId]);
  $reached = json_decode((string)$stmt->fetchColumn(), true) ?: [];
  $stmt->closeCursor();
  $ok = false;
  try {
    $ok = $send($pdo, $orderId, $reached);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] registration email failed order=%d: %s', $orderId, $e->getMessage()));
  }
  $pdo->prepare(
    'UPDATE orders SET approval_email_recipients_json = ?' . ($ok ? '' : ', approval_email_sent_at = NULL') . ' WHERE id = ?'
  )->execute([json_encode($reached, JSON_UNESCAPED_SLASHES), $orderId]);
  return $ok ? 'sent' : 'failed';
}

function send_registration_sms_once(PDO $pdo, int $orderId): string {
  if (!sms_enabled()) return 'not_configured';
  try {
    if (send_order_confirmation_sms($pdo, $orderId)) return 'sent';
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] registration sms failed order=%d: %s', $orderId, $e->getMessage()));
  }
  return !empty(load_registration($pdo, $orderId)['confirmation_sms_sent_at']) ? 'already_sent' : 'failed';
}

/** Approves a registration and sends its tickets. Calling it again only retries messages that did not go out. */
function approve_registration(PDO $pdo, int $orderId, int $uid): array {
  $issued = issue_registration_tickets($pdo, $orderId, $uid);
  if (!$issued && order_approval_status(load_registration($pdo, $orderId) ?? []) !== 'approved') {
    json_response(409, [
      'error' => 'registration_already_rejected',
      'message' => 'This registration was already rejected. The person can send a new request.',
    ]);
  }
  $email = send_registration_email_once(
    $pdo,
    $orderId,
    static function (PDO $pdo, int $orderId, array &$reached): bool {
      return send_order_confirmation_email($pdo, $orderId, $reached);
    }
  );
  return ['issued' => $issued, 'email' => $email, 'sms' => send_registration_sms_once($pdo, $orderId)];
}

function reject_registration(PDO $pdo, int $orderId, int $uid): array {
  if (
    !decide_registration($pdo, $orderId, 'rejected', 'failed', $uid)
    && order_approval_status(load_registration($pdo, $orderId) ?? []) !== 'rejected'
  ) {
    json_response(409, [
      'error' => 'registration_already_approved',
      'message' => 'This registration was already approved and its ticket was issued.',
    ]);
  }
  $email = send_registration_email_once(
    $pdo,
    $orderId,
    static fn (PDO $pdo, int $orderId, array &$reached): bool => send_registration_rejected_email($pdo, $orderId)
  );
  return ['email' => $email];
}
