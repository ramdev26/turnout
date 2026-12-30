<?php

/**
 * Files that buyers attach to a "file" checkout field or ticket question.
 *
 * These can be identity documents and the Blob store only has public URLs. Each file is therefore encrypted
 * with its own key before it is stored, and the key stays in the database. Files are only readable through
 * GET /events/{id}/checkout-files/{fileId}, by people who can already see the attendee's answers.
 *
 * The buyer's answer is the file's ref. A ref is a secret of the buyer who uploaded the file: organizers
 * get the file's id and name instead.
 */

const CHECKOUT_FILE_MAX_BYTES = 4 * 1024 * 1024; // Vercel Functions refuse request bodies over about 4.5 MB.
const CHECKOUT_FILE_REF_PATTERN = '/^file_[a-f0-9]{32}$/D';
const CHECKOUT_FILE_EXTENSIONS = [
  'image/jpeg' => 'jpg',
  'image/png' => 'png',
  'image/webp' => 'webp',
  'application/pdf' => 'pdf',
];
const CHECKOUT_FILE_UPLOADS_PER_HOUR = 60;
const CHECKOUT_FILE_UNSUBMITTED_BYTES_PER_DAY = 300 * 1024 * 1024;
const CHECKOUT_FILE_CIPHER = 'aes-256-gcm';

// ---- Table ----

function checkout_files_table_exists(PDO $pdo): bool {
  $driver = (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  if ($driver === 'sqlite') {
    $sql = "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'checkout_files'";
  } else {
    $schema = $driver === 'pgsql' ? 'current_schema()' : 'DATABASE()';
    $sql = "SELECT 1 FROM information_schema.tables WHERE table_schema = {$schema} AND table_name = 'checkout_files'";
  }
  return (bool)$pdo->query($sql)->fetchColumn();
}

/** Creates the table on first use. Returns false when it is not available yet. */
function ensure_checkout_files_table(PDO $pdo): bool {
  static $ready = false;
  if ($ready) return true;
  if (checkout_files_table_exists($pdo)) return $ready = true;
  if ($pdo->inTransaction() || !registration_migration_allowed()) return false;

  $driver = (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  $id = [
    'pgsql' => 'BIGSERIAL PRIMARY KEY',
    'sqlite' => 'INTEGER PRIMARY KEY AUTOINCREMENT',
  ][$driver] ?? 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY';
  $bigint = $driver === 'mysql' ? 'BIGINT UNSIGNED' : 'BIGINT';
  $timestamp = $driver === 'pgsql' ? 'TIMESTAMP' : 'DATETIME';

  $pdo->beginTransaction();
  try {
    if ($driver === 'pgsql') $pdo->exec("SET LOCAL lock_timeout = '3s'");
    $pdo->exec(
      "CREATE TABLE IF NOT EXISTS checkout_files (
        id {$id},
        event_id {$bigint} NOT NULL,
        field_key VARCHAR(32) NOT NULL,
        ref VARCHAR(40) NOT NULL UNIQUE,
        order_id {$bigint} NULL,
        file_name VARCHAR(160) NOT NULL,
        mime_type VARCHAR(40) NOT NULL,
        size_bytes INTEGER NOT NULL,
        storage_url TEXT NULL,
        encryption_key VARCHAR(64) NULL,
        uploader_hash VARCHAR(64) NOT NULL,
        created_at {$timestamp} NOT NULL,
        FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
      )"
    );
    $ifMissing = $driver === 'mysql' ? '' : 'IF NOT EXISTS ';
    $pdo->exec("CREATE INDEX {$ifMissing}idx_checkout_files_event ON checkout_files(event_id, created_at)");
    $pdo->exec("CREATE INDEX {$ifMissing}idx_checkout_files_uploader ON checkout_files(uploader_hash, created_at)");
    // Keeps the encryption keys out of Supabase's own data API. The API connects as the table's owner, which is exempt.
    if ($driver === 'pgsql') $pdo->exec('ALTER TABLE checkout_files ENABLE ROW LEVEL SECURITY');
    // MySQL commits by itself on CREATE TABLE.
    if ($pdo->inTransaction()) $pdo->commit();
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log('[turnout] checkout_files could not be created: ' . $e->getMessage());
  }
  return $ready = checkout_files_table_exists($pdo);
}

// ---- Checking a file ----

/** The type found in the file's contents, or null when it is not one we accept. */
function detect_checkout_file_type(string $bytes): ?string {
  if (str_starts_with($bytes, '%PDF-')) return 'application/pdf';
  $info = @getimagesizefromstring($bytes);
  $mime = is_array($info) ? (string)$info['mime'] : '';
  return isset(CHECKOUT_FILE_EXTENSIONS[$mime]) ? $mime : null;
}

/** A name that is safe in a page, a header and a spreadsheet, ending in the extension of the real type. */
function clean_checkout_file_name(string $raw, string $mime): string {
  $name = basename(str_replace('\\', '/', mb_scrub($raw, 'UTF-8')));
  $name = preg_replace('/\.[A-Za-z0-9]{1,8}$/', '', $name) ?? '';
  $name = preg_replace('/[\p{C}"<>|:*?\/]+/u', ' ', $name) ?? '';
  $name = preg_replace('/^[\s=+\-@.]+|[\s.]+$/u', '', $name) ?? '';
  $name = trim(mb_substr($name, 0, 100));
  return ($name !== '' ? $name : 'file') . '.' . CHECKOUT_FILE_EXTENSIONS[$mime];
}

// ---- Storage ----

function encrypt_checkout_file(string $bytes, string $key): string {
  $iv = random_bytes(12);
  $sealed = openssl_encrypt($bytes, CHECKOUT_FILE_CIPHER, $key, OPENSSL_RAW_DATA, $iv, $tag);
  if ($sealed === false) throw new RuntimeException('checkout_file_encrypt_failed');
  return $iv . $tag . $sealed;
}

function decrypt_checkout_file(string $sealed, string $key): ?string {
  $bytes = openssl_decrypt(
    substr($sealed, 28), CHECKOUT_FILE_CIPHER, $key, OPENSSL_RAW_DATA, substr($sealed, 0, 12), substr($sealed, 12, 16)
  );
  return $bytes === false ? null : $bytes;
}

function checkout_files_local_dir(): string {
  return dirname(__DIR__) . '/uploads/checkout-files';
}

/** @return array{status: int, body: string} */
function checkout_file_blob_request(string $method, string $url, array $headers = [], ?string $body = null): array {
  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 25,
    CURLOPT_HTTPHEADER => $headers,
  ]);
  if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
  $response = curl_exec($ch);
  $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  return ['status' => $status, 'body' => is_string($response) ? $response : ''];
}

function checkout_file_blob_api(string $method, string $path, array $headers, string $body): array {
  $token = trim((string)(getenv('BLOB_READ_WRITE_TOKEN') ?: ''));
  $storeId = trim((string)(getenv('BLOB_STORE_ID') ?: '')) ?: parse_blob_store_id_from_token($token);
  $base = trim((string)(getenv('VERCEL_BLOB_API_URL') ?: '')) ?: 'https://vercel.com/api/blob';
  return checkout_file_blob_request($method, rtrim($base, '/') . $path, [
    'Authorization: Bearer ' . $token,
    'x-api-version: ' . (int)(getenv('VERCEL_BLOB_API_VERSION_OVERRIDE') ?: 12),
    'x-vercel-blob-store-id: ' . preg_replace('/^store_/', '', $storeId),
    ...$headers,
  ], $body);
}

/** Saves encrypted bytes and returns where they are, or null. */
function store_checkout_file(string $sealed): ?string {
  $name = bin2hex(random_bytes(16)) . '.bin';
  if (trim((string)(getenv('BLOB_READ_WRITE_TOKEN') ?: '')) !== '') {
    $res = checkout_file_blob_api('PUT', '/?' . http_build_query(['pathname' => 'checkout-files/' . $name]), [
      'x-vercel-blob-access: public',
      'x-content-type: application/octet-stream',
      'x-add-random-suffix: 1',
      'Content-Type: application/octet-stream',
    ], $sealed);
    $url = $res['status'] >= 200 && $res['status'] < 300
      ? trim((string)(json_decode($res['body'], true)['url'] ?? ''))
      : '';
    if ($url === '') error_log('[turnout] checkout file could not be stored, blob status ' . $res['status']);
    return $url !== '' ? $url : null;
  }
  // A Vercel function's disk is wiped, so a file saved there would be lost.
  if (getenv('VERCEL') || getenv('VERCEL_ENV')) return null;
  $dir = checkout_files_local_dir();
  if (!is_dir($dir)) @mkdir($dir, 0775, true);
  return @file_put_contents($dir . '/' . $name, $sealed) === strlen($sealed) ? 'local:' . $name : null;
}

function read_stored_checkout_file(string $location): ?string {
  if (str_starts_with($location, 'local:')) {
    $bytes = @file_get_contents(checkout_files_local_dir() . '/' . basename(substr($location, 6)));
    return $bytes === false ? null : $bytes;
  }
  $res = checkout_file_blob_request('GET', $location);
  return $res['status'] === 200 ? $res['body'] : null;
}

function delete_stored_checkout_file(string $location): bool {
  if (str_starts_with($location, 'local:')) {
    return @unlink(checkout_files_local_dir() . '/' . basename(substr($location, 6)));
  }
  $res = checkout_file_blob_api(
    'POST', '/delete', ['Content-Type: application/json'], json_encode(['urls' => [$location]], JSON_UNESCAPED_SLASHES)
  );
  return $res['status'] >= 200 && $res['status'] < 300;
}

// ---- Uploading, before the order ----

function event_has_file_field(PDO $pdo, array $eventRow, string $fieldKey): bool {
  $sets = [checkout_fields_from_event_row($eventRow), ...array_column(load_ticket_rules($pdo, (int)$eventRow['id']), 'questions')];
  foreach (array_merge(...$sets) as $field) {
    if ($field['key'] === $fieldKey && $field['type'] === 'file') return true;
  }
  return false;
}

/** Only counts uploads that did not become part of an order, so a busy event is not held back by its own sales. */
function enforce_checkout_file_limits(PDO $pdo, int $eventId, string $uploaderHash): void {
  $byUploader = $pdo->prepare(
    'SELECT COUNT(*) FROM checkout_files WHERE uploader_hash = ? AND created_at > ? AND order_id IS NULL'
  );
  $byUploader->execute([$uploaderHash, gmdate('Y-m-d H:i:s', time() - 3600)]);
  $byEvent = $pdo->prepare(
    'SELECT COALESCE(SUM(size_bytes), 0) FROM checkout_files
     WHERE event_id = ? AND created_at > ? AND order_id IS NULL AND storage_url IS NOT NULL'
  );
  $byEvent->execute([$eventId, gmdate('Y-m-d H:i:s', time() - 86400)]);
  if (
    (int)$byUploader->fetchColumn() < CHECKOUT_FILE_UPLOADS_PER_HOUR
    && (int)$byEvent->fetchColumn() < CHECKOUT_FILE_UNSUBMITTED_BYTES_PER_DAY
  ) {
    return;
  }
  json_response(429, [
    'error' => 'too_many_uploads',
    'message' => 'Too many files were uploaded in a short time. Please try again later.',
  ]);
}

function handle_checkout_file_upload(PDO $pdo, int $eventId): void {
  $uid = current_user_id();
  if ($uid !== null && user_can_access_event($pdo, $eventId, $uid, 'editor')) {
    $eventRow = load_event_row_or_404($pdo, $eventId);
  } else {
    $eventRow = require_publishable_event($pdo, $eventId);
    assert_event_ticket_sales_open($eventRow);
  }

  $tooLarge = [
    'error' => 'file_too_large',
    'message' => 'This file is too large. Choose one up to ' . (CHECKOUT_FILE_MAX_BYTES / 1024 / 1024) . ' MB.',
  ];
  $upload = $_FILES['file'] ?? null;
  $code = is_array($upload) && is_int($upload['error'] ?? null) ? $upload['error'] : UPLOAD_ERR_NO_FILE;
  // PHP drops the whole body, including the file, when it is over post_max_size.
  $bodyDropped = $upload === null && (int)($_SERVER['CONTENT_LENGTH'] ?? 0) > CHECKOUT_FILE_MAX_BYTES;
  if ($bodyDropped || in_array($code, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)) json_response(413, $tooLarge);
  if ($code !== UPLOAD_ERR_OK || (int)$upload['size'] < 1) {
    json_response(400, ['error' => 'file_missing', 'message' => 'The file did not arrive. Please choose it again.']);
  }
  if ((int)$upload['size'] > CHECKOUT_FILE_MAX_BYTES) json_response(413, $tooLarge);

  $fieldKey = is_string($_POST['fieldKey'] ?? null) ? $_POST['fieldKey'] : '';
  if (!event_has_file_field($pdo, $eventRow, $fieldKey)) {
    json_response(400, ['error' => 'not_a_file_field', 'message' => 'This question no longer takes a file. Refresh the page.']);
  }

  $bytes = (string)file_get_contents($upload['tmp_name']);
  $mime = detect_checkout_file_type($bytes);
  if ($mime === null) {
    json_response(415, [
      'error' => 'file_type_not_allowed',
      'message' => 'This is not a JPG, PNG, WebP or PDF file. Choose another file.',
    ]);
  }

  $unavailable = ['error' => 'uploads_unavailable', 'message' => 'Files cannot be uploaded right now. Please try again shortly.'];
  if (!ensure_checkout_files_table($pdo)) json_response(503, $unavailable);
  $uploaderHash = hash_hmac('sha256', (string)request_client_ip(), auth_signing_key());
  enforce_checkout_file_limits($pdo, $eventId, $uploaderHash);

  $key = random_bytes(32);
  $location = store_checkout_file(encrypt_checkout_file($bytes, $key));
  if ($location === null) json_response(503, $unavailable);

  $ref = 'file_' . bin2hex(random_bytes(16));
  $name = clean_checkout_file_name((string)$upload['name'], $mime);
  $pdo->prepare(
    'INSERT INTO checkout_files
       (event_id, field_key, ref, file_name, mime_type, size_bytes, storage_url, encryption_key, uploader_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )->execute([
    $eventId, $fieldKey, $ref, $name, $mime, strlen($bytes), $location, bin2hex($key), $uploaderHash, gmdate('Y-m-d H:i:s'),
  ]);
  json_response(201, ['file' => ['ref' => $ref, 'name' => $name, 'size' => strlen($bytes)]]);
}

/** Lets a buyer take back a file they have not submitted. The emptied row stays, so it still counts as an upload. */
function handle_checkout_file_remove(PDO $pdo, int $eventId, array $body): void {
  $ref = is_string($body['ref'] ?? null) ? $body['ref'] : '';
  if (preg_match(CHECKOUT_FILE_REF_PATTERN, $ref) && ensure_checkout_files_table($pdo)) {
    $find = $pdo->prepare('SELECT storage_url FROM checkout_files WHERE event_id = ? AND ref = ?');
    $find->execute([$eventId, $ref]);
    $location = (string)$find->fetchColumn();
    $find->closeCursor();
    $clear = $pdo->prepare(
      "UPDATE checkout_files SET storage_url = NULL, encryption_key = NULL, file_name = ''
       WHERE event_id = ? AND ref = ? AND order_id IS NULL AND storage_url IS NOT NULL"
    );
    $clear->execute([$eventId, $ref]);
    // Without its key the stored copy is unreadable, so a failed delete exposes nothing.
    if ($clear->rowCount() === 1 && !delete_stored_checkout_file($location)) {
      error_log('[turnout] a removed checkout file could not be deleted from storage');
    }
  }
  json_response(200, ['ok' => true]);
}

// ---- Submitting an order ----

/**
 * Stops the order unless every file answer is a ref issued for this event and field.
 *
 * @return list<string> The refs, for attach_checkout_files().
 */
function require_issued_checkout_files(PDO $pdo, int $eventId, array $attendees, array $eventFields, array $ticketRules = []): array {
  $given = array_map(static fn ($a) => array_values($a['customFields'] ?? []), $attendees);
  $files = find_checkout_files($pdo, $eventId, array_merge(...$given));
  foreach ($attendees as $attendee) {
    $questions = $ticketRules[(int)($attendee['ticketId'] ?? 0)]['questions'] ?? [];
    foreach ([...$eventFields, ...$questions] as $field) {
      $answer = trim((string)($attendee['customFields'][$field['key']] ?? ''));
      if ($field['type'] !== 'file' || $answer === '') continue;
      if (($files[$answer]['field_key'] ?? null) === $field['key']) continue;
      json_response(400, [
        'error' => 'invalid_custom_field',
        'message' => 'Please upload the file for “' . $field['label'] . '” again.',
        'field' => $field['key'],
      ]);
    }
  }
  return array_keys($files);
}

/** Call inside the order's transaction. A file reused for a second try at paying stays with the first order. */
function attach_checkout_files(PDO $pdo, int $orderId, array $refs): void {
  if ($refs === []) return; // The table only exists once a file was uploaded.
  $attach = $pdo->prepare('UPDATE checkout_files SET order_id = ? WHERE ref = ? AND order_id IS NULL');
  foreach ($refs as $ref) $attach->execute([$orderId, $ref]);
}

/** @return array<string, array<string, mixed>> Stored files by ref. Anything that is not a known ref is left out. */
function find_checkout_files(PDO $pdo, int $eventId, array $values): array {
  $refs = array_unique(array_filter($values, static fn ($v) => is_string($v) && preg_match(CHECKOUT_FILE_REF_PATTERN, $v)));
  if ($refs === [] || !ensure_checkout_files_table($pdo)) return [];
  $files = [];
  foreach (array_chunk($refs, 500) as $chunk) {
    $marks = implode(',', array_fill(0, count($chunk), '?'));
    $stmt = $pdo->prepare(
      "SELECT id, field_key, ref, file_name, mime_type, size_bytes FROM checkout_files
       WHERE event_id = ? AND storage_url IS NOT NULL AND ref IN ({$marks})"
    );
    $stmt->execute([$eventId, ...$chunk]);
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) $files[(string)$row['ref']] = $row;
  }
  return $files;
}

// ---- Showing answers ----

function checkout_file_api_shape(array $file): array {
  return [
    'id' => (string)$file['id'],
    'name' => (string)$file['file_name'],
    'size' => (int)$file['size_bytes'],
    'mimeType' => (string)$file['mime_type'],
  ];
}

/** Replaces refs with file names in organizer attendee lists, and adds what is needed to open each file. */
function describe_attendee_files(PDO $pdo, int $eventId, array $attendees): array {
  $values = array_merge(...array_map(static fn ($a) => array_values($a['customFields'] ?? []), $attendees));
  $files = find_checkout_files($pdo, $eventId, $values);
  if ($files === []) return $attendees;
  foreach ($attendees as &$attendee) {
    foreach ($attendee['customFields'] ?? [] as $key => $value) {
      $file = is_string($value) ? $files[$value] ?? null : null;
      if ($file === null || $file['field_key'] !== $key) continue;
      $attendee['customFields'][$key] = (string)$file['file_name'];
      $attendee['customFiles'][$key] = checkout_file_api_shape($file);
    }
  }
  return $attendees;
}

/** Answers for buyers and ticket links, which never mention files. */
function without_file_answers(array $customFields): array {
  return array_filter(
    $customFields,
    static fn ($value) => !is_string($value) || !preg_match(CHECKOUT_FILE_REF_PATTERN, $value)
  );
}

function handle_checkout_file_download(PDO $pdo, int $eventId, int $fileId): void {
  $uid = require_user_id();
  if ((load_user_profile($uid)['role'] ?? '') !== 'super_admin') require_event_access($pdo, $eventId, $uid, 'viewer');

  $file = null;
  if (ensure_checkout_files_table($pdo)) {
    $stmt = $pdo->prepare(
      'SELECT * FROM checkout_files WHERE id = ? AND event_id = ? AND order_id IS NOT NULL AND storage_url IS NOT NULL'
    );
    $stmt->execute([$fileId, $eventId]);
    $file = $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
  }
  if ($file === null) json_response(404, ['error' => 'file_not_found', 'message' => 'This file no longer exists.']);

  $sealed = read_stored_checkout_file((string)$file['storage_url']);
  $bytes = $sealed !== null ? decrypt_checkout_file($sealed, (string)hex2bin((string)$file['encryption_key'])) : null;
  if ($bytes === null) {
    error_log('[turnout] checkout file could not be read id=' . $fileId);
    json_response(502, ['error' => 'file_unavailable', 'message' => 'The file could not be opened. Please try again.']);
  }

  $name = (string)$file['file_name'];
  $ascii = preg_replace('/[^A-Za-z0-9._ -]/', '_', $name);
  header('Content-Type: ' . $file['mime_type']);
  header('Content-Length: ' . strlen($bytes));
  header('Content-Disposition: inline; filename="' . $ascii . '"; filename*=UTF-8\'\'' . rawurlencode($name));
  header('X-Content-Type-Options: nosniff');
  header("Content-Security-Policy: default-src 'none'");
  header('Cross-Origin-Resource-Policy: same-origin');
  header('Cache-Control: private, no-store');
  echo $bytes;
  exit;
}
