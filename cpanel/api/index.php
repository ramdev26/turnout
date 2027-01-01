<?php

require __DIR__ . '/lib/http.php';
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/auth.php';
require __DIR__ . '/lib/banners.php';
require __DIR__ . '/lib/mail.php';
require __DIR__ . '/lib/checkout.php';
require __DIR__ . '/lib/purchase_limits.php';
require __DIR__ . '/lib/domains.php';
require __DIR__ . '/lib/checkin.php';
require __DIR__ . '/lib/checkout_fields.php';
require __DIR__ . '/lib/arena_gallery.php';
require __DIR__ . '/lib/student_form.php';
require __DIR__ . '/lib/organizer_team.php';
require __DIR__ . '/lib/tickets.php';
require __DIR__ . '/lib/organizer_payment.php';
require __DIR__ . '/lib/organizer_paid_event.php';
require __DIR__ . '/lib/bank_transfer.php';
require __DIR__ . '/lib/registrations.php';
require __DIR__ . '/lib/checkout_files.php';
require __DIR__ . '/lib/user_migrations.php';
require __DIR__ . '/lib/email_verification.php';
require __DIR__ . '/lib/google_auth.php';
require __DIR__ . '/lib/organizer_agreement.php';
require __DIR__ . '/lib/super_admin.php';
require __DIR__ . '/lib/admin_analytics.php';
require __DIR__ . '/lib/core_schema.php';
require __DIR__ . '/lib/sms.php';
require __DIR__ . '/lib/event_reminders.php';
require __DIR__ . '/lib/coupons.php';
require __DIR__ . '/lib/event_extra_fee.php';
require __DIR__ . '/lib/access_codes.php';
require __DIR__ . '/lib/organizer_orders.php';
require __DIR__ . '/lib/tracked_links.php';
require __DIR__ . '/lib/organizer_earnings_statement.php';

set_cors_headers_for_same_domain();

// Basic preflight handling (safe even for same-domain; some setups might still send it).
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
  http_response_code(204);
  exit;
}

start_app_session();

$path = get_path();
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

// Expect API to be mounted at /api. If deployed as /api/index.php, requests will be /api/...
// Normalize by stripping leading /api.
if (str_starts_with($path, '/api')) {
  $path = substr($path, 4);
  if ($path === false || $path === '') $path = '';
}

// Recover short ticket links when Vercel rewrites /t/{code} → /api/index.php
if ($path === '' || $path === '/index.php' || !preg_match('#^/t/#', $path)) {
  $reqUri = (string)($_SERVER['REQUEST_URI'] ?? '');
  if (preg_match('#(?:^|/)t/([A-Za-z0-9]+)#', $reqUri, $uriShort)) {
    $path = '/t/' . $uriShort[1];
  }
}

function is_same_origin_request(): bool {
  return is_trusted_origin_request();
}

function enforce_write_request_integrity(string $path, string $method): void {
  if ($method !== 'POST') return;
  // Webhooks are cross-origin by design.
  if ($path === '/payhere/notify') return;
  if ($path === '/organizer/billing/notify') return;
  // Public auth bootstrap endpoints are intentionally available pre-session.
  if ($path === '/auth/login' || $path === '/auth/register' || $path === '/auth/register-attendee' || $path === '/auth/google' || $path === '/auth/forgot-password' || $path === '/auth/reset-password' || $path === '/auth/verify-email' || $path === '/auth/resend-verification' || $path === '/auth/check-email') return;
  // Mobile / API clients authenticate with Bearer tokens (no ambient cookie CSRF risk).
  if (bearer_token_from_request() !== '') return;
  // CSRF protection is required only for authenticated cookie sessions.
  if (current_user_id() === null) return;
  if (!is_same_origin_request()) {
    json_response(403, ['error' => 'csrf_origin_mismatch']);
  }
}

function require_organizer_user_id(): int {
  $uid = require_user_id();
  $user = load_user_profile($uid);
  if (($user['role'] ?? '') !== 'organizer') json_response(403, ['error' => 'forbidden']);
  return $uid;
}

function require_super_admin_user_id(): int {
  $uid = require_user_id();
  $user = load_user_profile($uid);
  if (($user['role'] ?? '') !== 'super_admin') json_response(403, ['error' => 'forbidden']);
  return $uid;
}

if (preg_match('#^/uploads/banners/([^/]+)$#', $path, $bannerMatch) && $method === 'GET') {
  serve_local_banner_file($bannerMatch[1]);
}

if (preg_match('#^/uploads/organizer-logos/([^/]+)$#', $path, $logoMatch) && $method === 'GET') {
  serve_local_organizer_logo_file($logoMatch[1]);
}
if (preg_match('#^/uploads/organizer-docs/([^/]+)$#', $path, $docMatch) && $method === 'GET') {
  serve_local_organizer_doc_file($docMatch[1]);
}
if (preg_match('#^/uploads/bank-transfer-slips/([^/]+)$#', $path, $slipMatch) && $method === 'GET') {
  serve_local_bank_transfer_slip_file($slipMatch[1]);
}

if ($path === '/uploads/banner' && $method === 'POST') {
  handle_banner_upload_post();
}

if ($path === '/uploads/organizer-logo' && $method === 'POST') {
  handle_organizer_logo_upload_post();
}
if ($path === '/uploads/organizer-document' && $method === 'POST') {
  $kind = trim((string)($_GET['kind'] ?? ''));
  handle_organizer_doc_upload_post($kind);
}

function slugify(string $s): string {
  $s = strtolower(trim($s));
  $s = preg_replace('/[^a-z0-9]+/', '-', $s);
  $s = preg_replace('/-+/', '-', $s);
  $s = trim($s, '-');
  if ($s === '') $s = 'event';
  return substr($s, 0, 160);
}

function unique_slug(PDO $pdo, string $base): string {
  $slug = $base;
  for ($i = 0; $i < 50; $i++) {
    $stmt = $pdo->prepare('SELECT id FROM events WHERE slug = ? LIMIT 1');
    $stmt->execute([$slug]);
    if (!$stmt->fetch()) return $slug;
    $slug = $base . '-' . substr(bin2hex(random_bytes(3)), 0, 6);
  }
  return $base . '-' . substr(bin2hex(random_bytes(5)), 0, 10);
}

function html_escape(string $value): string {
  return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function is_social_crawler_request(): bool {
  $ua = strtolower((string)($_SERVER['HTTP_USER_AGENT'] ?? ''));
  if ($ua === '') return false;

  // Real browsers (including WhatsApp/Facebook in-app) usually include these tokens.
  $looksLikeBrowser = str_contains($ua, 'mozilla')
    || str_contains($ua, 'applewebkit')
    || str_contains($ua, 'chrome')
    || str_contains($ua, 'safari');

  foreach ([
    'facebookexternalhit',
    'facebot',
    'twitterbot',
    'linkedinbot',
    'slackbot',
    'discordbot',
    'telegrambot',
    'skypeuripreview',
    'googlebot',
    'bingbot',
    'embedly',
    'quora link preview',
    'pinterest',
    'redditbot',
    'applebot',
  ] as $token) {
    if (str_contains($ua, $token)) return true;
  }

  // WhatsApp link-preview bots do not look like browsers; in-app browsers do.
  if (str_contains($ua, 'whatsapp') && !$looksLikeBrowser) return true;

  return false;
}

function absolute_public_url(string $url): string {
  $url = trim($url);
  if ($url === '') return '';
  if (preg_match('#^https?://#i', $url)) return $url;
  $host = trim((string)($_SERVER['HTTP_HOST'] ?? ''));
  if ($host === '') return $url;
  $https = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
    || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
  return ($https ? 'https' : 'http') . '://' . $host . '/' . ltrim($url, '/');
}

function share_meta_description(string $raw, string $fallbackTitle = 'this event'): string {
  $text = html_entity_decode(strip_tags($raw), ENT_QUOTES | ENT_HTML5, 'UTF-8');
  $text = preg_replace('/\s+/u', ' ', trim($text)) ?? '';
  if ($text === '') {
    return 'Get tickets for ' . trim($fallbackTitle) . '.';
  }
  if (mb_strlen($text) > 220) {
    return rtrim(mb_substr($text, 0, 217)) . '...';
  }
  return $text;
}

function render_share_meta_page(array $event, bool $brandedRoot = false): void {
  $eventTitle = trim((string)($event['title'] ?? 'Event'));
  $organizerName = trim((string)($event['organizerName'] ?? ''));
  $metaTitle = $eventTitle !== '' ? $eventTitle : 'Event';
  if ($organizerName !== '' && !str_contains(mb_strtolower($metaTitle), mb_strtolower($organizerName))) {
    $metaTitle = trim($eventTitle . ' · ' . $organizerName);
  }

  $customization = is_array($event['customization'] ?? null) ? $event['customization'] : [];
  $short = trim((string)($customization['heroSubtext'] ?? ''));
  $description = share_meta_description(
    $short !== '' ? $short : (string)($event['description'] ?? ''),
    $eventTitle
  );

  $imageUrl = absolute_public_url((string)($event['bannerUrl'] ?? ''));
  $slug = trim((string)($event['slug'] ?? ''));
  $host = trim((string)($_SERVER['HTTP_HOST'] ?? ''));
  $https = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
    || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
  $origin = $host !== '' ? (($https ? 'https' : 'http') . '://' . $host) : '';
  $customDomain = trim((string)($event['customDomain'] ?? ''));
  $requestHost = strtolower(preg_replace('#:\d+$#', '', $host) ?? $host);
  if (str_starts_with($requestHost, 'www.')) $requestHost = substr($requestHost, 4);
  $onBrandedHost = $brandedRoot
    || ($customDomain !== '' && strtolower($customDomain) === $requestHost);
  $canonical = '';
  if ($origin !== '') {
    $canonical = $onBrandedHost
      ? ($origin . '/')
      : ($slug !== '' ? ($origin . '/e/' . rawurlencode($slug)) : $origin);
  }
  $siteName = $organizerName !== '' ? $organizerName : $eventTitle;

  header('Content-Type: text/html; charset=utf-8');
  header('Cache-Control: public, max-age=60, s-maxage=300');
  echo '<!doctype html><html lang="en"><head>';
  echo '<meta charset="utf-8" />';
  echo '<meta name="viewport" content="width=device-width, initial-scale=1" />';
  echo '<title>' . html_escape($metaTitle) . '</title>';
  echo '<meta name="description" content="' . html_escape($description) . '" />';
  echo '<meta property="og:site_name" content="' . html_escape($siteName) . '" />';
  echo '<meta property="og:type" content="website" />';
  echo '<meta property="og:title" content="' . html_escape($metaTitle) . '" />';
  echo '<meta property="og:description" content="' . html_escape($description) . '" />';
  if ($canonical !== '') {
    echo '<meta property="og:url" content="' . html_escape($canonical) . '" />';
    echo '<link rel="canonical" href="' . html_escape($canonical) . '" />';
  }
  if ($imageUrl !== '') {
    echo '<meta property="og:image" content="' . html_escape($imageUrl) . '" />';
    echo '<meta property="og:image:secure_url" content="' . html_escape($imageUrl) . '" />';
    echo '<meta property="og:image:alt" content="' . html_escape($eventTitle) . '" />';
    echo '<meta name="twitter:image" content="' . html_escape($imageUrl) . '" />';
  }
  echo '<meta name="twitter:card" content="summary_large_image" />';
  echo '<meta name="twitter:title" content="' . html_escape($metaTitle) . '" />';
  echo '<meta name="twitter:description" content="' . html_escape($description) . '" />';
  echo '</head><body>';
  echo '<h1>' . html_escape($metaTitle) . '</h1>';
  echo '<p>' . html_escape($description) . '</p>';
  if ($canonical !== '') {
    echo '<p><a href="' . html_escape($canonical) . '">Open event</a></p>';
  }
  echo '</body></html>';
  exit;
}

function maybe_serve_event_share_preview(string $path, string $method): void {
  if ($method !== 'GET' && $method !== 'HEAD') return;

  $slug = trim((string)($_GET['share_slug'] ?? ''));
  $fromShareEndpoint = $slug !== '';
  if ($slug === '' && preg_match('#^/share/e/([^/]+)$#', $path, $m)) {
    $slug = rawurldecode((string)$m[1]);
    $fromShareEndpoint = true;
  } elseif ($slug === '' && preg_match('#^/e/([^/]+)$#', $path, $m)) {
    $slug = rawurldecode((string)$m[1]);
  }

  $slug = trim($slug);
  if ($slug === '') return;

  $isCrawler = is_social_crawler_request();
  // Never serve the crawler HTML document to a real browser — send them to the SPA.
  if ($fromShareEndpoint && !$isCrawler) {
    header('Location: /e/' . rawurlencode($slug), true, 302);
    exit;
  }
  if (!$isCrawler) return;

  try {
    $pdo = db();
    $stmt = $pdo->prepare('SELECT * FROM events WHERE slug = ? LIMIT 1');
    $stmt->execute([$slug]);
    $row = $stmt->fetch();
    if (!$row || !is_event_publicly_visible($row)) {
      http_response_code(404);
      header('Content-Type: text/plain; charset=utf-8');
      echo 'not_found';
      exit;
    }
    $event = map_public_event_row($row, $pdo);
    $brandedRoot = isset($_GET['share_branded']) && (string)$_GET['share_branded'] === '1';
    render_share_meta_page($event, $brandedRoot);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] share preview failed for %s: %s', $slug, $e->getMessage()));
    http_response_code(500);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'share_preview_error';
    exit;
  }
}

maybe_serve_event_share_preview($path, $method);

function ensure_event_runbook_table(PDO $pdo): void {
  $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  if ($driver === 'sqlite') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS event_runbook_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT "medium",
        status TEXT NOT NULL DEFAULT "open",
        due_at TEXT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_runbook_event_created ON event_runbook_items(event_id, created_at DESC)');
    return;
  }

  if ($driver === 'pgsql') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS event_runbook_items (
        id BIGSERIAL PRIMARY KEY,
        event_id BIGINT NOT NULL,
        title VARCHAR(255) NOT NULL,
        priority VARCHAR(16) NOT NULL DEFAULT \'medium\',
        status VARCHAR(16) NOT NULL DEFAULT \'open\',
        due_at TIMESTAMP NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_runbook_event_created ON event_runbook_items(event_id, created_at DESC)');
    return;
  }

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS event_runbook_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(255) NOT NULL,
      priority ENUM('low','medium','high') NOT NULL DEFAULT 'medium',
      status ENUM('open','done') NOT NULL DEFAULT 'open',
      due_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_runbook_event_created (event_id, created_at),
      CONSTRAINT fk_runbook_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
}

function ensure_user_profiles_table(PDO $pdo): void {
  $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  if ($driver === 'sqlite') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS user_profiles (
        user_id INTEGER PRIMARY KEY,
        avatar_url TEXT NULL,
        phone TEXT NULL,
        bio TEXT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    return;
  }

  if ($driver === 'pgsql') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS user_profiles (
        user_id BIGINT PRIMARY KEY,
        avatar_url TEXT NULL,
        phone VARCHAR(60) NULL,
        bio TEXT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    return;
  }

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS user_profiles (
      user_id BIGINT UNSIGNED NOT NULL,
      avatar_url TEXT NULL,
      phone VARCHAR(60) NULL,
      bio TEXT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id),
      CONSTRAINT fk_user_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
}

function ensure_payhere_tables(PDO $pdo): void {
  $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  if ($driver === 'sqlite') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS order_attendee_requests (
        order_id INTEGER PRIMARY KEY,
        attendees_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS payhere_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        payment_id TEXT NULL,
        status_code TEXT NOT NULL,
        payhere_amount TEXT NULL,
        payhere_currency TEXT NULL,
        method TEXT NULL,
        status_message TEXT NULL,
        raw_post_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_payhere_tx_order ON payhere_transactions(order_id, created_at DESC)');
    return;
  }

  if ($driver === 'pgsql') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS order_attendee_requests (
        order_id BIGINT PRIMARY KEY,
        attendees_json JSONB NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS payhere_transactions (
        id BIGSERIAL PRIMARY KEY,
        order_id BIGINT NOT NULL,
        payment_id VARCHAR(64) NULL,
        status_code VARCHAR(16) NOT NULL,
        payhere_amount VARCHAR(32) NULL,
        payhere_currency VARCHAR(16) NULL,
        method VARCHAR(32) NULL,
        status_message TEXT NULL,
        raw_post_json JSONB NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_payhere_tx_order ON payhere_transactions(order_id, created_at DESC)');
    return;
  }

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS order_attendee_requests (
      order_id BIGINT UNSIGNED NOT NULL,
      attendees_json JSON NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (order_id),
      CONSTRAINT fk_oar_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS payhere_transactions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      order_id BIGINT UNSIGNED NOT NULL,
      payment_id VARCHAR(64) NULL,
      status_code VARCHAR(16) NOT NULL,
      payhere_amount VARCHAR(32) NULL,
      payhere_currency VARCHAR(16) NULL,
      method VARCHAR(32) NULL,
      status_message TEXT NULL,
      raw_post_json JSON NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_payhere_tx_order (order_id, created_at),
      CONSTRAINT fk_payhere_tx_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
}

function ensure_finance_tables(PDO $pdo): void {
  static $checked = false;
  if ($checked) return;
  try {
    ensure_finance_tables_inner($pdo);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] ensure_finance_tables: %s', $e->getMessage()));
  }
  $checked = true;
}

function ensure_finance_tables_inner(PDO $pdo): void {
  $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  if ($driver === 'sqlite') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS admin_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id INTEGER NOT NULL,
        user_id INTEGER NULL,
        order_id INTEGER NULL,
        amount_cents INTEGER NOT NULL,
        platform_fee_cents INTEGER NOT NULL,
        organizer_amount_cents INTEGER NOT NULL,
        payment_status TEXT NOT NULL DEFAULT "pending",
        payhere_reference TEXT NULL,
        is_flagged INTEGER NOT NULL DEFAULT 0,
        admin_note TEXT NULL,
        refund_requested INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS payouts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        organizer_id INTEGER NOT NULL,
        total_amount_cents INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT "pending",
        method TEXT NOT NULL DEFAULT "bank_transfer",
        reference TEXT NULL,
        notes TEXT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at TEXT NULL
      )'
    );
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS global_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS payout_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payout_id INTEGER NOT NULL,
        admin_user_id INTEGER NULL,
        action TEXT NOT NULL,
        note TEXT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_user_id INTEGER NULL,
        actor_role TEXT NULL,
        action TEXT NOT NULL,
        target_type TEXT NULL,
        target_id TEXT NULL,
        details_json TEXT NULL,
        ip_address TEXT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )'
    );
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_tx_status_created ON transactions(payment_status, created_at DESC)");
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_payout_org ON payouts(organizer_id, created_at DESC)");
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_payout_logs_payout ON payout_logs(payout_id, created_at DESC)");
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_logs_action_created ON logs(action, created_at DESC)");
    try { $pdo->exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE users ADD COLUMN force_password_reset INTEGER NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE events ADD COLUMN event_status TEXT NOT NULL DEFAULT 'approved'"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE events ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE transactions ADD COLUMN is_flagged INTEGER NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE transactions ADD COLUMN admin_note TEXT NULL"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE transactions ADD COLUMN refund_requested INTEGER NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
    return;
  }
  if ($driver === 'pgsql') {
    $pdo->exec(
      "CREATE TABLE IF NOT EXISTS admin_settings (
        setting_key VARCHAR(120) PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )"
    );
    $pdo->exec(
      "CREATE TABLE IF NOT EXISTS transactions (
        id BIGSERIAL PRIMARY KEY,
        event_id BIGINT NOT NULL,
        user_id BIGINT NULL,
        order_id BIGINT NULL,
        amount_cents INTEGER NOT NULL,
        platform_fee_cents INTEGER NOT NULL,
        organizer_amount_cents INTEGER NOT NULL,
        payment_status VARCHAR(16) NOT NULL DEFAULT 'pending',
        payhere_reference VARCHAR(128) NULL,
        is_flagged SMALLINT NOT NULL DEFAULT 0,
        admin_note TEXT NULL,
        refund_requested SMALLINT NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )"
    );
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_tx_status_created ON transactions(payment_status, created_at DESC)");
    $pdo->exec(
      "CREATE TABLE IF NOT EXISTS payouts (
        id BIGSERIAL PRIMARY KEY,
        organizer_id BIGINT NOT NULL,
        total_amount_cents INTEGER NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        method VARCHAR(32) NOT NULL DEFAULT 'bank_transfer',
        reference VARCHAR(128) NULL,
        notes TEXT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at TIMESTAMP NULL
      )"
    );
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_payout_org ON payouts(organizer_id, created_at DESC)");
    $pdo->exec(
      "CREATE TABLE IF NOT EXISTS global_settings (
        setting_key VARCHAR(120) PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )"
    );
    $pdo->exec(
      "CREATE TABLE IF NOT EXISTS payout_logs (
        id BIGSERIAL PRIMARY KEY,
        payout_id BIGINT NOT NULL,
        admin_user_id BIGINT NULL,
        action VARCHAR(64) NOT NULL,
        note TEXT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )"
    );
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_payout_logs_payout ON payout_logs(payout_id, created_at DESC)");
    $pdo->exec(
      "CREATE TABLE IF NOT EXISTS logs (
        id BIGSERIAL PRIMARY KEY,
        actor_user_id BIGINT NULL,
        actor_role VARCHAR(40) NULL,
        action VARCHAR(120) NOT NULL,
        target_type VARCHAR(80) NULL,
        target_id VARCHAR(80) NULL,
        details_json JSONB NULL,
        ip_address VARCHAR(64) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )"
    );
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_logs_action_created ON logs(action, created_at DESC)");
    try { $pdo->exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE users ADD COLUMN force_password_reset SMALLINT NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE events ADD COLUMN event_status TEXT NOT NULL DEFAULT 'approved'"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE events ADD COLUMN is_featured SMALLINT NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE transactions ADD COLUMN is_flagged SMALLINT NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE transactions ADD COLUMN admin_note TEXT NULL"); } catch (Throwable $e) {}
    try { $pdo->exec("ALTER TABLE transactions ADD COLUMN refund_requested SMALLINT NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
    return;
  }

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS admin_settings (
      setting_key VARCHAR(120) NOT NULL,
      setting_value VARCHAR(255) NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (setting_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS transactions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NULL,
      order_id BIGINT UNSIGNED NULL,
      amount_cents INT UNSIGNED NOT NULL,
      platform_fee_cents INT UNSIGNED NOT NULL,
      organizer_amount_cents INT UNSIGNED NOT NULL,
      payment_status ENUM('pending','paid','failed') NOT NULL DEFAULT 'pending',
      payhere_reference VARCHAR(128) NULL,
      is_flagged TINYINT(1) NOT NULL DEFAULT 0,
      admin_note TEXT NULL,
      refund_requested TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_tx_event (event_id),
      KEY idx_tx_user (user_id),
      KEY idx_tx_status_created (payment_status, created_at),
      KEY idx_tx_order (order_id),
      CONSTRAINT fk_tx_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
      CONSTRAINT fk_tx_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_tx_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS payouts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      organizer_id BIGINT UNSIGNED NOT NULL,
      total_amount_cents INT UNSIGNED NOT NULL,
      status ENUM('pending','processing','completed') NOT NULL DEFAULT 'pending',
      method ENUM('bank_transfer') NOT NULL DEFAULT 'bank_transfer',
      reference VARCHAR(128) NULL,
      notes TEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at DATETIME NULL,
      PRIMARY KEY (id),
      KEY idx_payout_org (organizer_id, created_at),
      KEY idx_payout_status (status, created_at),
      CONSTRAINT fk_payout_org FOREIGN KEY (organizer_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS global_settings (
      setting_key VARCHAR(120) NOT NULL,
      setting_value TEXT NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (setting_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS payout_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      payout_id BIGINT UNSIGNED NOT NULL,
      admin_user_id BIGINT UNSIGNED NULL,
      action VARCHAR(64) NOT NULL,
      note TEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_payout_logs_payout (payout_id, created_at),
      CONSTRAINT fk_payout_logs_payout FOREIGN KEY (payout_id) REFERENCES payouts(id) ON DELETE CASCADE,
      CONSTRAINT fk_payout_logs_admin FOREIGN KEY (admin_user_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      actor_user_id BIGINT UNSIGNED NULL,
      actor_role VARCHAR(40) NULL,
      action VARCHAR(120) NOT NULL,
      target_type VARCHAR(80) NULL,
      target_id VARCHAR(80) NULL,
      details_json JSON NULL,
      ip_address VARCHAR(64) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_logs_action_created (action, created_at),
      KEY idx_logs_actor_created (actor_user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
  );
  try { $pdo->exec("ALTER TABLE users ADD COLUMN status ENUM('active','suspended','banned') NOT NULL DEFAULT 'active'"); } catch (Throwable $e) {}
  try { $pdo->exec("ALTER TABLE users ADD COLUMN force_password_reset TINYINT(1) NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
  try { $pdo->exec("ALTER TABLE events ADD COLUMN event_status ENUM('pending','approved','rejected','suspended') NOT NULL DEFAULT 'approved'"); } catch (Throwable $e) {}
  try { $pdo->exec("ALTER TABLE events ADD COLUMN is_featured TINYINT(1) NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
  try { $pdo->exec("ALTER TABLE transactions ADD COLUMN is_flagged TINYINT(1) NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
  try { $pdo->exec("ALTER TABLE transactions ADD COLUMN admin_note TEXT NULL"); } catch (Throwable $e) {}
  try { $pdo->exec("ALTER TABLE transactions ADD COLUMN refund_requested TINYINT(1) NOT NULL DEFAULT 0"); } catch (Throwable $e) {}
}

function boolish(mixed $value): bool {
  if (is_bool($value)) return $value;
  if (is_numeric($value)) return ((int)$value) === 1;
  if (is_string($value)) return in_array(strtolower(trim($value)), ['1', 'true', 'yes', 'on'], true);
  return false;
}

function write_log(PDO $pdo, ?int $actorUserId, ?string $actorRole, string $action, ?string $targetType = null, ?string $targetId = null, ?array $details = null): void {
  ensure_finance_tables($pdo);
  $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
  $stmt = $pdo->prepare('INSERT INTO logs (actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?)');
  $stmt->execute([
    $actorUserId,
    $actorRole,
    $action,
    $targetType,
    $targetId,
    $details ? json_encode($details, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) : null,
    $ip !== '' ? $ip : null,
  ]);
}

function get_platform_commission_pct(PDO $pdo): float {
  ensure_finance_tables($pdo);
  $stmt = $pdo->prepare('SELECT setting_value FROM admin_settings WHERE setting_key = ? LIMIT 1');
  $stmt->execute(['commission_pct']);
  $row = $stmt->fetch();
  $value = $row ? (float)$row['setting_value'] : 10.0;
  if ($value < 0) $value = 0;
  if ($value > 100) $value = 100;
  return $value;
}

/** Read a value from the global_settings table (empty/missing -> default). */
function get_global_setting(PDO $pdo, string $key, ?string $default = null): ?string {
  try {
    $stmt = $pdo->prepare('SELECT setting_value FROM global_settings WHERE setting_key = ? LIMIT 1');
    $stmt->execute([$key]);
    $row = $stmt->fetch();
    if ($row && $row['setting_value'] !== null && trim((string)$row['setting_value']) !== '') {
      return (string)$row['setting_value'];
    }
  } catch (Throwable $e) {
    // table may not exist yet — fall through to default
  }
  return $default;
}

/** Build the public base URL (scheme + host) of the current request. */
function payhere_request_base_url(): string {
  $host = trim((string)($_SERVER['HTTP_HOST'] ?? ''));
  if ($host === '') return '';
  $https = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
    || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
  return ($https ? 'https' : 'http') . '://' . $host;
}

/**
 * Cancel a VIP invite pass: delete attendee, release ticket inventory, fail the order.
 * @return array{attendeeId:string,orderId:string,fullName:string,email:string}
 */
function cancel_vip_invitee(PDO $pdo, int $eventId, int $attendeeId): array {
  ensure_order_bank_transfer_columns($pdo);
  ensure_ticket_early_bird_columns($pdo);

  $stmt = $pdo->prepare(
    'SELECT a.id, a.order_id, a.ticket_id, a.full_name, a.email, o.payment_method
     FROM attendees a
     INNER JOIN orders o ON o.id = a.order_id
     WHERE a.id = ? AND a.event_id = ?
     LIMIT 1'
  );
  $stmt->execute([$attendeeId, $eventId]);
  $row = $stmt->fetch();
  if (!$row) {
    json_response(404, ['error' => 'invitee_not_found', 'message' => 'Invitee not found.']);
  }
  if (trim((string)($row['payment_method'] ?? '')) !== 'vip_invite') {
    json_response(400, [
      'error' => 'not_vip_invitee',
      'message' => 'This attendee is not a VIP invite pass.',
    ]);
  }

  $orderId = (int)$row['order_id'];
  $ticketId = (int)$row['ticket_id'];

  $pdo->beginTransaction();
  try {
    $del = $pdo->prepare('DELETE FROM attendees WHERE id = ? AND event_id = ?');
    $del->execute([$attendeeId, $eventId]);
    if ($del->rowCount() < 1) {
      throw new Exception('attendee_not_deleted');
    }

    if ($ticketId > 0) {
      $dec = $pdo->prepare('UPDATE tickets SET sold = CASE WHEN sold >= 1 THEN sold - 1 ELSE 0 END WHERE id = ?');
      $dec->execute([$ticketId]);
    }

    // orders.status ENUM is pending|paid|failed.
    $upd = $pdo->prepare("UPDATE orders SET status = 'failed' WHERE id = ? AND event_id = ?");
    $upd->execute([$orderId, $eventId]);

    // transactions uses payment_status (not status).
    $txn = $pdo->prepare("UPDATE transactions SET payment_status = 'failed' WHERE order_id = ?");
    $txn->execute([$orderId]);

    $pdo->commit();
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log(sprintf('[turnout] vip invitee cancel failed id=%d: %s', $attendeeId, $e->getMessage()));
    json_response(500, [
      'error' => 'invitee_delete_failed',
      'message' => 'Could not cancel this invitation. Try again.',
    ]);
  }

  return [
    'attendeeId' => (string)$attendeeId,
    'orderId' => (string)$orderId,
    'fullName' => (string)$row['full_name'],
    'email' => (string)$row['email'],
  ];
}

function upsert_transaction(PDO $pdo, int $eventId, ?int $userId, int $orderId, int $amountCents, string $status, ?string $reference): array {
  $commissionPct = get_platform_commission_pct($pdo);

  $orgStmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $orgStmt->execute([$eventId]);
  $orgRow = $orgStmt->fetch();
  $organizerUserId = (int)($orgRow['organizer_user_id'] ?? 0);
  if ($organizerUserId <= 0) {
    json_response(400, ['error' => 'organizer_not_found']);
  }

  $ticketCount = 1;
  $orderStmt = $pdo->prepare('SELECT tickets_json FROM orders WHERE id = ? LIMIT 1');
  $orderStmt->execute([$orderId]);
  $orderRow = $orderStmt->fetch();
  if (is_array($orderRow)) {
    $items = json_decode((string)($orderRow['tickets_json'] ?? '[]'), true);
    if (is_array($items)) {
      $count = 0;
      foreach ($items as $it) {
        if (!is_array($it)) continue;
        $count += max(0, (int)($it['quantity'] ?? 0));
      }
      $ticketCount = max(1, $count);
    }
  }

  $commission = organizer_platform_fee_breakdown($pdo, $organizerUserId, $amountCents, $ticketCount, $commissionPct);
  $platformFeeCents = (int)$commission['platformFeeCents'];
  $organizerAmountCents = (int)$commission['organizerAmountCents'];

  $existingStmt = $pdo->prepare('SELECT id FROM transactions WHERE order_id = ? LIMIT 1');
  $existingStmt->execute([$orderId]);
  $existing = $existingStmt->fetch();
  if ($existing) {
    $upd = $pdo->prepare('UPDATE transactions SET amount_cents = ?, platform_fee_cents = ?, organizer_amount_cents = ?, payment_status = ?, payhere_reference = ? WHERE id = ?');
    $upd->execute([$amountCents, $platformFeeCents, $organizerAmountCents, $status, $reference, (int)$existing['id']]);
  } else {
    $ins = $pdo->prepare('INSERT INTO transactions (event_id, user_id, order_id, amount_cents, platform_fee_cents, organizer_amount_cents, payment_status, payhere_reference) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute([$eventId, $userId, $orderId, $amountCents, $platformFeeCents, $organizerAmountCents, $status, $reference]);
  }

  return [
    'commissionPct' => $commissionPct,
    'commissionMode' => (string)($commission['commissionMode'] ?? 'percentage'),
    'commissionValue' => (float)($commission['commissionValue'] ?? $commissionPct),
    'platformFeeCents' => $platformFeeCents,
    'organizerAmountCents' => $organizerAmountCents,
  ];
}

/**
 * Mark order paid, create attendees, update inventory, and send confirmation email.
 * Safe to call more than once (skips when attendees already exist).
 */
function payhere_fulfill_paid_order(PDO $pdo, int $orderId, ?string $paymentId = null, ?string $payhereAmount = null): void {
  $check = $pdo->prepare('SELECT id FROM attendees WHERE order_id = ? LIMIT 1');
  $check->execute([$orderId]);
  if ($check->fetch()) {
    return;
  }

  assert_order_does_not_need_approval($pdo, $orderId);

  $o = $pdo->prepare(
    'SELECT event_id, buyer_user_id, buyer_name, buyer_email, buyer_phone, tickets_json, total_amount_cents, status
     FROM orders WHERE id = ? LIMIT 1'
  );
  $o->execute([$orderId]);
  $orderRow = $o->fetch();
  if (!$orderRow) {
    throw new Exception('order_not_found');
  }

  if (
    $payhereAmount !== null &&
    $payhereAmount !== '' &&
    !payhere_amount_matches_order_cents((int)$orderRow['total_amount_cents'], $payhereAmount)
  ) {
    throw new Exception('amount_mismatch');
  }

  if ((string)$orderRow['status'] !== 'paid') {
    $upd = $pdo->prepare("UPDATE orders SET status = 'paid' WHERE id = ?");
    $upd->execute([$orderId]);
  }

  $eventId = (int)$orderRow['event_id'];
  $buyerUserId = $orderRow['buyer_user_id'] !== null ? (int)$orderRow['buyer_user_id'] : null;
  $orderTotalCents = (int)$orderRow['total_amount_cents'];
  $buyerEmail = (string)$orderRow['buyer_email'];
  $buyerPhone = (string)($orderRow['buyer_phone'] ?? '');

  $req = $pdo->prepare('SELECT attendees_json FROM order_attendee_requests WHERE order_id = ? LIMIT 1');
  $req->execute([$orderId]);
  $reqRow = $req->fetch();
  $attendeesReq = $reqRow ? json_decode($reqRow['attendees_json'], true) : [];
  if (!is_array($attendeesReq)) {
    $attendeesReq = [];
  }

  $items = json_decode($orderRow['tickets_json'], true);
  if (!is_array($items)) {
    $items = [];
  }
  $expected = expected_attendee_count_from_items($items);
  $evRow = load_event_row_or_404($pdo, $eventId);
  $checkoutFields = checkout_fields_from_event_row($evRow);
  $created = insert_attendees_for_order(
    $pdo,
    $orderId,
    $eventId,
    $attendeesReq,
    $buyerEmail,
    $buyerPhone,
    (string)($orderRow['buyer_name'] ?? 'Attendee'),
    $checkoutFields
  );
  if ($created !== $expected) {
    throw new Exception('attendee_create_failed');
  }

  increment_ticket_sold_counts($pdo, $items);

  upsert_transaction(
    $pdo,
    $eventId,
    $buyerUserId,
    $orderId,
    $orderTotalCents,
    'paid',
    $paymentId !== null && $paymentId !== '' ? $paymentId : null
  );
  send_order_confirmation_email($pdo, $orderId);
  // SMS is best-effort; payment fulfillment must not fail on SMS provider issues.
  try {
    send_order_confirmation_sms($pdo, $orderId);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] order sms failed order=%d: %s', $orderId, $e->getMessage()));
  }
}

/** Complete a pending order when PayHere logged a successful charge but notify fulfillment failed. */
function payhere_sync_order_from_transactions(PDO $pdo, int $orderId): void {
  ensure_payhere_tables($pdo);
  $txStmt = $pdo->prepare(
    "SELECT payment_id, payhere_amount FROM payhere_transactions WHERE order_id = ? AND status_code = '2' ORDER BY id DESC LIMIT 1"
  );
  $txStmt->execute([$orderId]);
  $tx = $txStmt->fetch();
  if (!$tx) {
    return;
  }

  $curStmt = $pdo->prepare('SELECT status FROM orders WHERE id = ? LIMIT 1');
  $curStmt->execute([$orderId]);
  $cur = $curStmt->fetch();
  if (!$cur) {
    return;
  }
  $status = (string)$cur['status'];
  if ($status === 'failed') {
    return;
  }

  try {
    if ($status === 'pending') {
      $pdo->beginTransaction();
      try {
        payhere_fulfill_paid_order(
          $pdo,
          $orderId,
          isset($tx['payment_id']) ? (string)$tx['payment_id'] : null,
          isset($tx['payhere_amount']) ? (string)$tx['payhere_amount'] : null
        );
        $pdo->commit();
      } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
      }
    } elseif ($status === 'paid') {
      payhere_fulfill_paid_order(
        $pdo,
        $orderId,
        isset($tx['payment_id']) ? (string)$tx['payment_id'] : null,
        isset($tx['payhere_amount']) ? (string)$tx['payhere_amount'] : null
      );
    }
  } catch (Throwable $e) {
    error_log('Turnout payhere_sync order ' . $orderId . ': ' . $e->getMessage());
  }
}

function payhere_cfg(): array {
  $cfg = get_config();
  $p = is_array($cfg['payhere'] ?? null) ? $cfg['payhere'] : [];

  $secretSource = 'environment';

  // Allow super-admin to override platform PayHere credentials at runtime.
  // Secrets are stored encrypted in global_settings.
  try {
    $pdo = db();
    ensure_finance_tables($pdo);
    $stmt = $pdo->prepare(
      'SELECT setting_key, setting_value
       FROM global_settings
       WHERE setting_key IN (?, ?, ?, ?)'
    );
    $stmt->execute([
      'payhere_merchant_id',
      'payhere_merchant_secret_enc',
      'payhere_app_base_url',
    ]);
    $overrides = [];
    while ($row = $stmt->fetch()) {
      $overrides[(string)$row['setting_key']] = (string)$row['setting_value'];
    }

    $overrideMerchantId = trim((string)($overrides['payhere_merchant_id'] ?? ''));
    if ($overrideMerchantId !== '') {
      $p['merchant_id'] = $overrideMerchantId;
    }

    $overrideSecretEnc = trim((string)($overrides['payhere_merchant_secret_enc'] ?? ''));
    if ($overrideSecretEnc !== '') {
      $overrideSecret = trim(decrypt_payment_secret($overrideSecretEnc));
      if ($overrideSecret !== '') {
        $p['merchant_secret'] = $overrideSecret;
        $secretSource = 'admin settings';
      }
    }

    $overrideBase = rtrim(trim((string)($overrides['payhere_app_base_url'] ?? '')), '/');
    if ($overrideBase !== '') {
      $p['app_base_url'] = $overrideBase;
    }
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] payhere_cfg overrides skipped: %s', $e->getMessage()));
  }

  $merchantId = trim((string)($p['merchant_id'] ?? ''));
  $merchantSecret = trim((string)($p['merchant_secret'] ?? ''));
  // Live-only mode: always use PayHere production checkout endpoint.
  $sandbox = false;

  if ($merchantId === '' || $merchantId === 'CHANGE_ME' || $merchantSecret === '' || $merchantSecret === 'CHANGE_ME') {
    json_response(500, [
      'error' => 'payhere_missing_credentials',
      'message' => 'PayHere live credentials are not set. Add them in Super Admin → System Settings, or set PAYHERE_MERCHANT_ID and PAYHERE_MERCHANT_SECRET.',
    ]);
  }

  // Merchant secrets are domain-specific in PayHere. Prefer configured APP_BASE_URL
  // (must match an approved domain in PayHere Integrations) over preview / custom hosts.
  $configuredBase = rtrim((string)($p['app_base_url'] ?? ''), '/');
  $requestBase = rtrim(payhere_request_base_url(), '/');
  $appBase = $configuredBase !== '' ? $configuredBase : $requestBase;
  if ($appBase === '') {
    $appBase = 'https://app.bigturnout.co';
  }
  // Apex bigturnout.co is the marketing site (Apache) — SPA + PayHere live on app.*.
  $appBase = payhere_normalize_spa_public_base($appBase);
  if ($appBase === '') {
    json_response(500, ['error' => 'payhere_missing_app_base_url']);
  }
  $notifyUrl = $appBase . '/api/payhere/notify';

  return [
    'sandbox' => $sandbox,
    'merchant_id' => $merchantId,
    'merchant_secret' => $merchantSecret,
    'secret_source' => $secretSource,
    'notify_url' => $notifyUrl,
    'app_base_url' => $appBase,
  ];
}

/**
 * Map marketing apex → SPA origin. Checkout must never launch on bigturnout.co
 * (Apache 404); PayHere works on app.bigturnout.co.
 */
function payhere_normalize_spa_public_base(string $base): string {
  $base = rtrim(trim($base), '/');
  if ($base === '') return 'https://app.bigturnout.co';
  if (function_exists('canonical_public_app_origin')) {
    return canonical_public_app_origin($base);
  }
  $host = strtolower((string)(parse_url($base, PHP_URL_HOST) ?: ''));
  if ($host === 'bigturnout.co' || $host === 'www.bigturnout.co') {
    return 'https://app.bigturnout.co';
  }
  return $base;
}

/** Public origin PayHere merchant credentials are registered against (platform Turnout Pay). */
function payhere_platform_public_base(array $cfg): string {
  $base = rtrim((string)($cfg['app_base_url'] ?? ''), '/');
  return payhere_normalize_spa_public_base($base);
}

function payhere_host_from_base(string $base): string {
  $host = parse_url($base, PHP_URL_HOST);
  return is_string($host) ? normalize_event_hostname($host) : '';
}

/**
 * Hosts allowed to start PayHere checkout with platform merchant credentials.
 * Custom event domains and the marketing apex are NOT included — those must hop
 * to app.bigturnout.co or PayHere returns PH-0013 / Apache 404.
 */
function payhere_platform_authorized_hosts(array $cfg): array {
  $hosts = [];
  $platformHost = payhere_host_from_base(payhere_platform_public_base($cfg));
  if ($platformHost !== '') $hosts[] = $platformHost;
  // Do not treat apex bigturnout.co as authorized — it is not the SPA.
  foreach (['app.bigturnout.co', 'localhost', '127.0.0.1'] as $h) {
    $hosts[] = normalize_event_hostname($h);
  }
  if (function_exists('domain_platform_hosts')) {
    foreach (domain_platform_hosts() as $h) {
      $normalized = normalize_event_hostname((string)$h);
      if ($normalized === 'bigturnout.co' || $normalized === 'www.bigturnout.co') {
        continue;
      }
      $hosts[] = $normalized;
    }
  }
  return array_values(array_unique(array_filter($hosts)));
}

function payhere_request_host_is_platform_authorized(array $cfg): bool {
  $requestHost = payhere_host_from_base(payhere_request_base_url());
  if ($requestHost === '') return false;
  return in_array($requestHost, payhere_platform_authorized_hosts($cfg), true);
}

/**
 * Build browser return/cancel bases + whether checkout must hop to the PayHere-approved origin.
 *
 * @return array{browser_base:string,checkout_origin:string,notify_url:string,requires_domain_hop:bool}
 */
function payhere_checkout_origin_plan(array $cfg): array {
  $platformBase = payhere_platform_public_base($cfg);
  $requestBase = rtrim(payhere_request_base_url(), '/');
  $gatewayMode = (string)($cfg['gateway_mode'] ?? 'turnout');

  // Own-gateway merchants register their own domains in PayHere — stay on the request host.
  if ($gatewayMode === 'own_payhere') {
    $browserBase = $requestBase !== '' ? $requestBase : $platformBase;
    return [
      'browser_base' => $browserBase,
      'checkout_origin' => $browserBase,
      'notify_url' => $browserBase . '/api/payhere/notify',
      'requires_domain_hop' => false,
    ];
  }

  // Turnout Pay: credentials belong to APP_BASE_URL. Start PayHere only from that origin.
  $browserBase = $requestBase !== '' ? $requestBase : $platformBase;
  $requiresHop = $requestBase !== '' && !payhere_request_host_is_platform_authorized($cfg);
  return [
    'browser_base' => $browserBase,
    'checkout_origin' => $platformBase,
    'notify_url' => $platformBase . '/api/payhere/notify',
    'requires_domain_hop' => $requiresHop,
  ];
}

/**
 * Bootstrapping migrations must never take down the API (login, health, etc.).
 * Log and continue so optional schema work cannot cause site-wide 500s.
 */
function run_boot_schema_guard(string $label, callable $fn): void {
  try {
    $fn();
  } catch (Throwable $e) {
    error_log(sprintf('[turnout][%s] boot schema %s failed: %s in %s:%d', request_id(), $label, $e->getMessage(), $e->getFile(), $e->getLine()));
  }
}

run_boot_schema_guard('ensure_core_schema', static fn () => ensure_core_schema(db()));
run_boot_schema_guard('ensure_users_role_support', static fn () => ensure_users_role_support(db()));
run_boot_schema_guard('ensure_email_verification_support', static fn () => ensure_email_verification_support(db()));
run_boot_schema_guard('ensure_default_super_admin', static fn () => ensure_default_super_admin(db()));
run_boot_schema_guard('ensure_finance_tables', static fn () => ensure_finance_tables(db()));
run_boot_schema_guard('ensure_events_custom_domain_column', static fn () => ensure_events_custom_domain_column(db()));
run_boot_schema_guard('ensure_attendees_custom_fields_column', static fn () => ensure_attendees_custom_fields_column(db()));
run_boot_schema_guard('ensure_organizer_workspace_tables', static fn () => ensure_organizer_workspace_tables(db()));
run_boot_schema_guard('ensure_organizer_payment_tables', static fn () => ensure_organizer_payment_tables(db()));
run_boot_schema_guard('ensure_event_reminders_table', static fn () => ensure_event_reminders_table(db()));
run_boot_schema_guard('ensure_order_extra_fee_columns', static fn () => ensure_order_extra_fee_columns(db()));
run_boot_schema_guard('ensure_organizer_agreement_acceptances_table', static fn () => ensure_organizer_agreement_acceptances_table(db()));
enforce_write_request_integrity($path, $method);

if ($path === '/health' && $method === 'GET') {
  $payload = [
    'ok' => true,
    'service' => 'turnout-api',
    'db' => false,
    'mailLayout' => function_exists('mail_layout_version') ? mail_layout_version() : 'unknown',
    'sms' => [
      'configured' => sms_enabled(),
      'senderId' => sms_enabled() ? (string)(sms_config()['sender_id'] ?? '') : null,
    ],
  ];
  try {
    $pdo = db();
    $pdo->query('SELECT 1');
    $payload['db'] = true;
    $payload['driver'] = (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
    // Keep virtual-event reminders moving even without a paid Vercel cron plan.
    $reminderResult = maybe_process_online_event_reminders($pdo, 180);
    if (is_array($reminderResult)) {
      $payload['reminders'] = [
        'ran' => true,
        'sent' => (int)($reminderResult['sent'] ?? 0),
        'emails' => (int)($reminderResult['emails'] ?? 0),
        'sms' => (int)($reminderResult['sms'] ?? 0),
      ];
    } else {
      $payload['reminders'] = ['ran' => false];
    }
    json_response(200, $payload);
  } catch (Throwable $e) {
    $payload['ok'] = false;
    $payload['error'] = 'db_unavailable';
    $payload['message'] = $e->getMessage();
    json_response(503, $payload);
  }
}

/** Cron: email + SMS reminders for virtual events starting in ~15 minutes. */
if ($path === '/cron/event-reminders' && ($method === 'GET' || $method === 'POST')) {
  require_cron_access();
  $pdo = db();
  try {
    $result = process_online_event_reminders($pdo, 10, 20);
    json_response(200, [
      'ok' => true,
      'reminder' => EVENT_REMINDER_ONLINE_15M,
      'windowMinutes' => ['from' => 10, 'to' => 20],
      'result' => $result,
    ]);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] event reminders cron failed: %s', $e->getMessage()));
    json_response(500, [
      'error' => 'reminder_cron_failed',
      'message' => 'Could not process event reminders.',
    ]);
  }
}

/** Short ticket link from SMS: /t/{code} or /api/t/{code} → full order success URL */
if (preg_match('#^/t/([A-Za-z0-9]+)$#', $path, $shortMatch) && $method === 'GET') {
  $wantsHtml = str_contains(strtolower((string)($_SERVER['HTTP_ACCEPT'] ?? '')), 'text/html');
  $ticketLinkHtmlError = static function (int $status, string $title, string $message) use ($wantsHtml): void {
    if (!$wantsHtml) {
      json_response($status, [
        'error' => $status === 503 ? 'db_unavailable' : 'invalid_ticket_link',
        'message' => $message,
      ]);
    }
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store, max-age=0');
    $safeTitle = htmlspecialchars($title, ENT_QUOTES, 'UTF-8');
    $safeMessage = htmlspecialchars($message, ENT_QUOTES, 'UTF-8');
    echo '<!doctype html><html lang="en"><head><meta charset="utf-8"/>'
      . '<meta name="viewport" content="width=device-width, initial-scale=1"/>'
      . '<title>' . $safeTitle . '</title>'
      . '<style>body{margin:0;font-family:system-ui,sans-serif;background:#0b1f1c;color:#f3ffe4;'
      . 'display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}'
      . '.card{max-width:420px;background:#12352f;border:1px solid rgba(184,242,90,.25);border-radius:16px;padding:28px}'
      . 'h1{font-size:1.35rem;margin:0 0 10px}p{margin:0;line-height:1.5;color:#cfe3d8}a{color:#b8f25a}</style>'
      . '</head><body><div class="card"><h1>' . $safeTitle . '</h1><p>' . $safeMessage . '</p>'
      . '<p style="margin-top:14px">Open the latest link from your confirmation SMS or email, '
      . 'or contact the event organizer for a new ticket link.</p></div></body></html>';
    exit;
  };

  $orderId = parse_order_short_code($shortMatch[1]);
  if ($orderId === null) {
    $ticketLinkHtmlError(
      404,
      'Ticket link unavailable',
      'This ticket link is invalid or has expired.'
    );
  }
  // Confirm the order still exists before minting a long-lived access token.
  try {
    $pdo = db();
    $chk = $pdo->prepare('SELECT id FROM orders WHERE id = ? LIMIT 1');
    $chk->execute([$orderId]);
    if (!$chk->fetch()) {
      $ticketLinkHtmlError(
        404,
        'Ticket link unavailable',
        'This ticket link is invalid or has expired.'
      );
    }
  } catch (Throwable $e) {
    $ticketLinkHtmlError(
      503,
      'Temporarily unavailable',
      'We could not open your tickets right now. Please try again in a moment.'
    );
  }

  $dest = mail_order_success_url($orderId);
  if ($dest === '') {
    $ticketLinkHtmlError(
      500,
      'Ticket link unavailable',
      'We could not build your ticket page link. Please use the link from your email.'
    );
  }
  header('Cache-Control: no-store, max-age=0');
  header('Location: ' . $dest, true, 302);
  exit;
}


function load_event_row_or_404(PDO $pdo, int $eventId): array {
  $stmt = $pdo->prepare('SELECT * FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  return $row;
}

function can_view_event_row(array $row, ?int $uid): bool {
  if (is_event_publicly_visible($row)) return true;
  if ($uid === null) return false;
  $pdo = db();
  if (user_can_access_event_row($pdo, $row, $uid, 'viewer')) return true;
  $roleStmt = $pdo->prepare('SELECT role FROM users WHERE id = ? LIMIT 1');
  $roleStmt->execute([$uid]);
  $roleRow = $roleStmt->fetch();
  return is_array($roleRow) && (string)($roleRow['role'] ?? '') === 'super_admin';
}

function payhere_amount_format(float $amount): string {
  return number_format($amount, 2, '.', '');
}

/**
 * PayHere checkout hash (mandatory on Checkout API).
 *
 * Same as PayHere Node sample:
 *   MD5(merchantId + orderId + amount + currency + MD5(merchantSecret).toUpperCase()).toUpperCase()
 *
 * `amount` must already be formatted to 2 decimals (e.g. "1500.00") and must match the
 * `amount` field posted to checkout.
 */
function payhere_hash(string $merchantId, string $orderId, string $amountFormatted, string $currency, string $merchantSecret): string {
  $merchantSecret = trim($merchantSecret);
  $secretDigest = strtoupper(md5($merchantSecret));
  return strtoupper(md5($merchantId . $orderId . $amountFormatted . $currency . $secretDigest));
}

/** Checkout fields for PayHere JS SDK / Checkout API (hash is mandatory). */
function payhere_checkout_payment(
  array $cfg,
  string $merchantId,
  string $merchantSecret,
  string $orderIdStr,
  int $totalCents,
  string $currency,
  string $itemsTitle,
  string $firstName,
  string $lastName,
  string $buyerEmail,
  string $buyerPhone,
  string $returnUrl,
  string $cancelUrl
): array {
  $amountFormatted = payhere_amount_format_cents($totalCents);
  $hash = payhere_hash($merchantId, $orderIdStr, $amountFormatted, $currency, $merchantSecret);
  if ($hash === '') {
    json_response(500, [
      'error' => 'payhere_hash_failed',
      'message' => 'Could not generate PayHere checkout hash.',
    ]);
  }

  return [
    'sandbox' => (bool)$cfg['sandbox'],
    'merchant_id' => (string)$merchantId,
    'return_url' => $returnUrl,
    'cancel_url' => $cancelUrl,
    'notify_url' => (string)$cfg['notify_url'],
    'order_id' => $orderIdStr,
    'items' => $itemsTitle,
    'currency' => $currency,
    'amount' => $amountFormatted,
    'first_name' => $firstName,
    'last_name' => $lastName,
    'email' => $buyerEmail,
    'phone' => $buyerPhone,
    'address' => 'N/A',
    'city' => 'N/A',
    'country' => 'Sri Lanka',
    'hash' => $hash,
    'custom_1' => 'turnout',
    'custom_2' => '',
  ];
}

/**
 * PayHere notify_url signature (md5sig) per official docs:
 * UPPER(MD5(merchant_id + order_id + payhere_amount + payhere_currency + status_code + UPPER(MD5(merchant_secret))))
 */
function payhere_local_md5sig(string $merchantId, string $orderId, string $payhereAmount, string $payhereCurrency, string $statusCode, string $merchantSecret): string {
  $secretDigest = strtoupper(md5(trim($merchantSecret)));
  return strtoupper(
    md5(
      $merchantId .
        $orderId .
        $payhereAmount .
        $payhereCurrency .
        $statusCode .
        $secretDigest
    )
  );
}

function payhere_notify_signature_valid(string $localMd5sig, string $receivedMd5sig): bool {
  return hash_equals(strtoupper($localMd5sig), strtoupper(trim($receivedMd5sig)));
}

/** Server-side probe: POST a test checkout to PayHere with current credentials. */
function payhere_sandbox_probe(array $cfg): array {
  $merchantId = $cfg['merchant_id'];
  $orderId = 'probe' . (string)time();
  $amount = '10.00';
  $currency = 'LKR';
  $hash = payhere_hash($merchantId, $orderId, $amount, $currency, $cfg['merchant_secret']);
  $base = $cfg['app_base_url'];
  $postFields = [
    'merchant_id' => $merchantId,
    'return_url' => $base . '/payhere/return',
    'cancel_url' => $base . '/payhere/cancel',
    'notify_url' => $cfg['notify_url'],
    'order_id' => $orderId,
    'items' => 'Turnout probe',
    'amount' => $amount,
    'currency' => $currency,
    'hash' => $hash,
    'first_name' => 'Test',
    'last_name' => 'User',
    'email' => 'test@example.com',
    'phone' => '0771234567',
    'address' => 'N/A',
    'city' => 'Colombo',
    'country' => 'Sri Lanka',
  ];
  $url = $cfg['sandbox'] ? 'https://sandbox.payhere.lk/pay/checkout' : 'https://www.payhere.lk/pay/checkout';
  // PayHere authorizes the domain that initiates checkout, so probe as that domain.
  $ctx = stream_context_create([
    'http' => [
      'method' => 'POST',
      'header' => "Content-Type: application/x-www-form-urlencoded\r\n"
        . 'Referer: ' . $base . "/\r\n"
        . 'Origin: ' . $base . "\r\n",
      'content' => http_build_query($postFields),
      'timeout' => 15,
      'ignore_errors' => true,
    ],
  ]);
  $resp = @file_get_contents($url, false, $ctx);
  $responseHeaders = isset($http_response_header) && is_array($http_response_header) ? $http_response_header : [];
  $statusLine = (string)($responseHeaders[0] ?? '');
  $httpStatus = 0;
  if (preg_match('#HTTP/\S+\s+(\d{3})#', $statusLine, $statusMatch)) {
    $httpStatus = (int)$statusMatch[1];
  }

  $accepted = is_string($resp) && str_contains($resp, '"status":1');
  $unauthorized = is_string($resp) && stripos($resp, 'unauthorized') !== false;
  // PayHere's checkout host sits behind a bot-protection layer that rejects
  // server-to-server posts, so a block here says nothing about the credentials.
  $blocked = !$accepted
    && !$unauthorized
    && (
      $resp === false
      || $httpStatus === 403
      || $httpStatus === 503
      || (is_string($resp) && (
        stripos($resp, 'Just a moment') !== false
        || stripos($resp, 'cf-browser-verification') !== false
        || stripos($resp, 'Enable JavaScript and cookies') !== false
      ))
    );
  $host = parse_url($base, PHP_URL_HOST) ?: $base;

  // Fingerprint only — lets us confirm which secret is loaded without exposing it.
  $secretFingerprint = substr(strtoupper(md5(trim((string)$cfg['merchant_secret']))), 0, 8);
  $responseSnippet = is_string($resp) ? trim((string)preg_replace('/\s+/', ' ', strip_tags($resp))) : '';
  if (strlen($responseSnippet) > 300) {
    $responseSnippet = substr($responseSnippet, 0, 300) . '…';
  }

  if ($accepted) {
    $message = "PayHere accepted a live probe checkout for merchant {$merchantId} on \"{$host}\".";
  } elseif ($unauthorized) {
    $message = "PayHere rejected merchant {$merchantId} for \"{$host}\" as unauthorized. In PayHere (LIVE) → Settings → Domains & Credentials, approve this exact domain and use the Merchant Secret issued for it. Approving \"bigturnout.co\" does not authorize \"app.bigturnout.co\".";
  } elseif ($blocked) {
    $message = "Inconclusive: PayHere's bot protection blocked this server-side probe (HTTP {$httpStatus}), so it cannot verify credentials. Verify by opening a real checkout in a browser. Loaded config — merchant {$merchantId}, domain \"{$host}\", secret fingerprint {$secretFingerprint} ({$cfg['secret_source']}).";
  } else {
    $message = "PayHere did not accept the probe for merchant {$merchantId} on \"{$host}\". Confirm the merchant ID and secret belong to the same LIVE account and that this exact domain is approved.";
  }

  return [
    'accepted' => $accepted,
    'unauthorized' => $unauthorized,
    'blocked' => $blocked,
    'conclusive' => $accepted || $unauthorized,
    'httpStatus' => $httpStatus,
    'sandbox' => (bool)$cfg['sandbox'],
    'merchantId' => $merchantId,
    'merchantSecretFingerprint' => $secretFingerprint,
    'merchantSecretLength' => strlen(trim((string)$cfg['merchant_secret'])),
    'credentialSource' => (string)($cfg['secret_source'] ?? 'unknown'),
    'checkoutUrl' => $url,
    'gatewayResponse' => $responseSnippet,
    'appBaseUrl' => $base,
    'notifyUrl' => $cfg['notify_url'],
    'message' => $message,
  ];
}

// ---- Auth ----
if ($path === '/auth/check-email' && $method === 'POST') {
  $body = read_json_body();
  $email = strtolower(trim((string)($body['email'] ?? '')));
  if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    json_response(400, [
      'error' => 'invalid_email',
      'message' => 'Enter a valid email address.',
      'ok' => false,
      'deliverable' => false,
    ]);
  }

  $result = plunk_verify_email($email);
  if (!empty($result['skipped'])) {
    json_response(200, [
      'ok' => true,
      'deliverable' => true,
      'skipped' => true,
      'email' => $email,
      'message' => 'Email format looks valid.',
    ]);
  }

  $deliverable = ($result['valid'] === true)
    && ($result['isDisposable'] !== true)
    && ($result['hasMxRecords'] !== false)
    && ($result['domainExists'] !== false)
    && !($result['isTypo'] === true && !empty($result['suggestedEmail']));

  $message = $deliverable
    ? 'Email looks deliverable.'
    : 'This email address does not look deliverable. Please check for typos.';
  if (!$deliverable && !empty($result['isDisposable'])) {
    $message = 'Temporary or disposable email addresses are not allowed.';
  }
  if (!$deliverable && !empty($result['suggestedEmail'])) {
    $message = 'Did you mean ' . $result['suggestedEmail'] . '?';
  }

  json_response(200, [
    'ok' => true,
    'deliverable' => $deliverable,
    'skipped' => false,
    'email' => $email,
    'suggestedEmail' => $result['suggestedEmail'],
    'verification' => [
      'valid' => $result['valid'],
      'isDisposable' => $result['isDisposable'],
      'isTypo' => $result['isTypo'],
      'hasMxRecords' => $result['hasMxRecords'],
      'domainExists' => $result['domainExists'],
      'isPersonalEmail' => $result['isPersonalEmail'],
      'reasons' => $result['reasons'],
    ],
    'message' => $message,
  ]);
}

if ($path === '/auth/register' && $method === 'POST') {
  $body = read_json_body();
  $email = require_deliverable_email((string)($body['email'] ?? ''));
  $password = (string)($body['password'] ?? '');
  $displayName = trim((string)($body['displayName'] ?? ''));
  $agreement = require_organizer_agreement_acceptance($body);

  if (strlen($password) < 8) json_response(400, ['error' => 'password_too_short']);
  if ($displayName === '') $displayName = 'User';

  $pdo = db();
  ensure_email_verification_support($pdo);
  $stmt = $pdo->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
  $stmt->execute([$email]);
  if ($stmt->fetch()) json_response(409, ['error' => 'email_taken', 'message' => 'An account with this email already exists.']);

  $hash = password_hash($password, PASSWORD_DEFAULT);
  $result = register_user_pending_verification($pdo, $email, $hash, $displayName, 'organizer');

  try {
    record_organizer_agreement_acceptance(
      $pdo,
      (int)$result['userId'],
      'email',
      (string)$agreement['agreementVersion']
    );
  } catch (Throwable $e) {
    error_log('[turnout] record organizer agreement: ' . $e->getMessage());
  }

  json_response(201, [
    'ok' => true,
    'requiresEmailVerification' => true,
    'email' => $email,
    'emailSent' => (bool)$result['emailSent'],
    'message' => (bool)$result['emailSent']
      ? 'We sent a verification link to your email. Confirm it to activate your account.'
      : 'Your account was created, but we could not send the verification email. Use Resend on the next screen.',
  ]);
}

if ($path === '/auth/register-attendee' && $method === 'POST') {
  $body = read_json_body();
  $email = require_deliverable_email((string)($body['email'] ?? ''));
  $password = (string)($body['password'] ?? '');
  $displayName = trim((string)($body['displayName'] ?? ''));

  if (strlen($password) < 8) json_response(400, ['error' => 'password_too_short']);
  if ($displayName === '') $displayName = 'Attendee';

  $pdo = db();
  ensure_email_verification_support($pdo);
  $stmt = $pdo->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
  $stmt->execute([$email]);
  if ($stmt->fetch()) json_response(409, ['error' => 'email_taken', 'message' => 'An account with this email already exists.']);

  $hash = password_hash($password, PASSWORD_DEFAULT);
  $result = register_user_pending_verification($pdo, $email, $hash, $displayName, 'attendee');

  json_response(201, [
    'ok' => true,
    'requiresEmailVerification' => true,
    'email' => $email,
    'emailSent' => (bool)$result['emailSent'],
    'message' => (bool)$result['emailSent']
      ? 'We sent a verification link to your email. Confirm it to activate your account.'
      : 'Your account was created, but we could not send the verification email. Use Resend on the next screen.',
  ]);
}

if ($path === '/auth/login' && $method === 'POST') {
  $body = read_json_body();
  $email = strtolower(trim((string)($body['email'] ?? '')));
  $password = (string)($body['password'] ?? '');

  if ($email === '' || $password === '') json_response(400, ['error' => 'missing_credentials']);

  try {
    $pdo = db();
    $stmt = $pdo->prepare('SELECT * FROM users WHERE email = ? LIMIT 1');
    $stmt->execute([$email]);
    $row = $stmt->fetch();
  } catch (Throwable $e) {
    error_log(sprintf('[turnout][%s] auth/login db: %s', request_id(), $e->getMessage()));
    json_response(503, [
      'error' => 'db_unavailable',
      'requestId' => request_id(),
      'message' => 'Sign-in is temporarily unavailable because the database is unreachable. Please try again shortly.',
    ]);
  }
  if (!$row) json_response(401, ['error' => 'invalid_credentials', 'message' => 'Invalid email or password.']);
  $passwordHash = (string)($row['password_hash'] ?? '');
  if ($passwordHash === '' || !password_verify($password, $passwordHash)) {
    json_response(401, ['error' => 'invalid_credentials', 'message' => 'Invalid email or password.']);
  }
  if ((int)($row['is_blocked'] ?? 0) === 1) json_response(403, ['error' => 'user_blocked']);
  if (in_array((string)($row['status'] ?? 'active'), ['suspended', 'banned'], true)) json_response(403, ['error' => 'user_suspended']);
  ensure_email_verification_support($pdo);
  // Re-read verification column in case it was just added; fall back to the fetched row.
  if (!array_key_exists('email_verified_at', $row)) {
    $vStmt = $pdo->prepare('SELECT email_verified_at FROM users WHERE id = ? LIMIT 1');
    $vStmt->execute([(int)$row['id']]);
    $vRow = $vStmt->fetch();
    if (is_array($vRow)) {
      $row['email_verified_at'] = $vRow['email_verified_at'] ?? null;
    }
  }
  if (!user_email_is_verified($row)) {
    json_response(403, [
      'error' => 'email_not_verified',
      'email' => (string)($row['email'] ?? $email),
      'message' => 'Please verify your email before signing in. Check your inbox for the confirmation link.',
    ]);
  }

  $userId = (int)$row['id'];
  regenerate_app_session();
  $_SESSION['user_id'] = $userId;
  issue_auth_cookie($userId);

  // Logging should never block a successful auth response.
  try {
    write_log($pdo, $userId, (string)($row['role'] ?? 'unknown'), 'user.login', 'user', (string)$userId, null);
  } catch (Throwable $e) {}
  $token = issue_auth_token($userId);
  $payload = auth_success_payload($userId, ['forcePasswordReset' => boolish($row['force_password_reset'] ?? 0)]);
  $payload['authToken'] = $token;
  $payload['sessionToken'] = $token;
  json_response(200, $payload);
}

if ($path === '/auth/google' && $method === 'POST') {
  if (!google_oauth_configured()) {
    json_response(503, [
      'error' => 'google_auth_not_configured',
      'message' => 'Google sign-in is not configured yet.',
    ]);
  }

  $body = read_json_body();
  $idToken = trim((string)($body['idToken'] ?? $body['credential'] ?? ''));
  $accessToken = trim((string)($body['accessToken'] ?? ''));
  $role = normalize_google_auth_role((string)($body['role'] ?? 'organizer'));

  if ($idToken === '' && $accessToken === '') {
    json_response(400, ['error' => 'missing_google_token', 'message' => 'Google sign-in token is missing. Try again.']);
  }

  $google = null;
  if ($accessToken !== '') {
    $google = verify_google_access_token($accessToken);
  }
  if ($google === null && $idToken !== '') {
    $google = verify_google_id_token($idToken);
  }
  if ($google === null) {
    json_response(401, [
      'error' => 'invalid_google_token',
      'message' => 'Google sign-in could not be verified. Please try again.',
    ]);
  }

  try {
    $pdo = db();
  } catch (Throwable $e) {
    error_log(sprintf('[turnout][%s] auth/google db: %s', request_id(), $e->getMessage()));
    json_response(503, [
      'error' => 'db_unavailable',
      'message' => 'Sign-in is temporarily unavailable. Please try again shortly.',
    ]);
  }

  ensure_google_auth_columns($pdo);

  // New organizer Google accounts require click-to-accept; existing logins do not.
  $needsAgreement = false;
  if ($role === 'organizer') {
    $sub = (string)($google['sub'] ?? '');
    $gEmail = (string)($google['email'] ?? '');
    $existing = null;
    if ($sub !== '') {
      $q = $pdo->prepare('SELECT id FROM users WHERE google_sub = ? LIMIT 1');
      $q->execute([$sub]);
      $existing = $q->fetch();
    }
    if (!$existing && $gEmail !== '') {
      $q = $pdo->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
      $q->execute([$gEmail]);
      $existing = $q->fetch();
    }
    $needsAgreement = !$existing;
    if ($needsAgreement) {
      require_organizer_agreement_acceptance($body);
    }
  }

  $googleResult = find_or_create_user_from_google($pdo, $google, $role);
  $userId = (int)$googleResult['userId'];
  $created = !empty($googleResult['created']);

  if ($created && $role === 'organizer') {
    try {
      $version = trim((string)(
        $body['organizerAgreementVersion']
          ?? $body['organiserAgreementVersion']
          ?? organizer_agreement_current_version()
      ));
      record_organizer_agreement_acceptance($pdo, $userId, 'google', $version !== '' ? $version : null);
    } catch (Throwable $e) {
      error_log('[turnout] record organizer google agreement: ' . $e->getMessage());
    }
  }

  $stmt = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
  $stmt->execute([$userId]);
  $row = $stmt->fetch();
  if (!$row) {
    json_response(500, ['error' => 'google_auth_failed', 'message' => 'Could not complete Google sign-in.']);
  }
  if ((int)($row['is_blocked'] ?? 0) === 1) json_response(403, ['error' => 'user_blocked']);
  if (in_array((string)($row['status'] ?? 'active'), ['suspended', 'banned'], true)) {
    json_response(403, ['error' => 'user_suspended']);
  }

  regenerate_app_session();
  $_SESSION['user_id'] = $userId;
  issue_auth_cookie($userId);

  try {
    write_log($pdo, $userId, (string)($row['role'] ?? $role), 'user.login.google', 'user', (string)$userId, null);
  } catch (Throwable $e) {}

  $token = issue_auth_token($userId);
  $payload = auth_success_payload($userId, [
    'forcePasswordReset' => boolish($row['force_password_reset'] ?? 0),
    'authProvider' => 'google',
  ]);
  $payload['authToken'] = $token;
  $payload['sessionToken'] = $token;
  json_response(200, $payload);
}

if ($path === '/auth/verify-email' && $method === 'POST') {
  $body = read_json_body();
  $token = trim((string)($body['token'] ?? ''));
  if ($token === '') json_response(400, ['error' => 'missing_token', 'message' => 'Verification token is required.']);

  $payload = email_verification_token_payload($token);
  if ($payload === null) {
    json_response(400, [
      'error' => 'invalid_or_expired_token',
      'message' => 'This verification link is invalid or has expired. Request a new one.',
    ]);
  }

  $pdo = db();
  ensure_email_verification_support($pdo);
  $stmt = $pdo->prepare('SELECT id, email, email_verified_at, is_blocked, status FROM users WHERE id = ? LIMIT 1');
  $stmt->execute([$payload['uid']]);
  $row = $stmt->fetch();
  if (!$row || strtolower(trim((string)($row['email'] ?? ''))) !== $payload['email']) {
    json_response(400, ['error' => 'invalid_or_expired_token', 'message' => 'This verification link is invalid or has expired.']);
  }
  if ((int)($row['is_blocked'] ?? 0) === 1) json_response(403, ['error' => 'user_blocked']);
  if (in_array((string)($row['status'] ?? 'active'), ['suspended', 'banned'], true)) {
    json_response(403, ['error' => 'user_suspended']);
  }

  if (!user_email_is_verified($row)) {
    mark_user_email_verified($pdo, (int)$row['id']);
  }

  json_response(200, [
    'ok' => true,
    'email' => $payload['email'],
    'message' => 'Your email is verified. You can sign in now.',
  ]);
}

if ($path === '/auth/resend-verification' && $method === 'POST') {
  $body = read_json_body();
  $email = strtolower(trim((string)($body['email'] ?? '')));
  if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    json_response(400, ['error' => 'invalid_email']);
  }

  $pdo = db();
  ensure_email_verification_support($pdo);
  $stmt = $pdo->prepare('SELECT id, email, display_name, email_verified_at, is_blocked, status FROM users WHERE email = ? LIMIT 1');
  $stmt->execute([$email]);
  $row = $stmt->fetch();

  // Always return a generic success to avoid account enumeration.
  $response = [
    'ok' => true,
    'email' => $email,
    'message' => 'If an unverified account exists for that email, we sent a new verification link.',
  ];

  if (is_array($row)
    && (int)($row['is_blocked'] ?? 0) !== 1
    && !in_array((string)($row['status'] ?? 'active'), ['suspended', 'banned'], true)
    && !user_email_is_verified($row)
  ) {
    $token = issue_email_verification_token((int)$row['id'], $email);
    if ($token !== '') {
      try {
        $sent = send_email_verification_email(
          $pdo,
          $email,
          $token,
          trim((string)($row['display_name'] ?? ''))
        );
        $response['emailSent'] = $sent;
        if (!$sent) {
          $response['message'] = 'We could not send the verification email right now. Please try again shortly.';
        }
      } catch (Throwable $e) {
        error_log('[turnout] resend verification: ' . $e->getMessage());
        $response['emailSent'] = false;
        $response['message'] = 'We could not send the verification email right now. Please try again shortly.';
      }
    }
  }

  json_response(200, $response);
}

if ($path === '/auth/forgot-password' && $method === 'POST') {
  $body = read_json_body();
  $email = strtolower(trim((string)($body['email'] ?? '')));
  if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    json_response(400, ['error' => 'invalid_email']);
  }

  $pdo = db();
  $stmt = $pdo->prepare('SELECT id, is_blocked, status, password_hash FROM users WHERE email = ? LIMIT 1');
  $stmt->execute([$email]);
  $row = $stmt->fetch();
  if ($row) {
    $blocked = (int)($row['is_blocked'] ?? 0) === 1;
    $status = (string)($row['status'] ?? 'active');
    $hasPassword = trim((string)($row['password_hash'] ?? '')) !== '';
    if (!$blocked && !in_array($status, ['suspended', 'banned'], true) && $hasPassword) {
      $userId = (int)$row['id'];
      $token = issue_password_reset_token($userId);
      if ($token !== '') {
        send_password_reset_email($pdo, $email, $token);
      }
    }
  }

  json_response(200, [
    'ok' => true,
    'message' => 'If an account exists for that email, we sent a link to reset your password.',
  ]);
}

if ($path === '/auth/reset-password' && $method === 'POST') {
  $body = read_json_body();
  $token = trim((string)($body['token'] ?? ''));
  $password = (string)($body['password'] ?? '');
  if ($token === '') json_response(400, ['error' => 'missing_token']);
  if (strlen($password) < 8) json_response(400, ['error' => 'password_too_short']);

  $userId = password_reset_token_user_id($token);
  if ($userId === null) {
    json_response(400, ['error' => 'invalid_or_expired_token', 'message' => 'This reset link is invalid or has expired. Request a new one.']);
  }

  $pdo = db();
  $stmt = $pdo->prepare('SELECT id, is_blocked, status FROM users WHERE id = ? LIMIT 1');
  $stmt->execute([$userId]);
  $row = $stmt->fetch();
  if (!$row) json_response(400, ['error' => 'invalid_or_expired_token']);
  if ((int)($row['is_blocked'] ?? 0) === 1) json_response(403, ['error' => 'user_blocked']);
  if (in_array((string)($row['status'] ?? 'active'), ['suspended', 'banned'], true)) {
    json_response(403, ['error' => 'user_suspended']);
  }

  $hash = password_hash($password, PASSWORD_DEFAULT);
  $upd = $pdo->prepare('UPDATE users SET password_hash = ?, force_password_reset = 0 WHERE id = ?');
  $upd->execute([$hash, $userId]);

  try {
    write_log($pdo, $userId, 'user', 'user.password_reset', 'user', (string)$userId, null);
  } catch (Throwable $e) {}

  json_response(200, ['ok' => true, 'message' => 'Your password has been updated. You can sign in now.']);
}

if ($path === '/auth/logout' && $method === 'POST') {
  $_SESSION = [];
  if (session_status() === PHP_SESSION_ACTIVE) {
    session_destroy();
  }
  clear_auth_cookie();
  json_response(200, ['ok' => true]);
}

if ($path === '/auth/me' && $method === 'GET') {
  $uid = current_user_id();
  if ($uid === null) {
    json_response(401, ['error' => 'unauthorized', 'message' => 'Please sign in again.']);
  }
  $profile = load_user_profile($uid);
  if (($profile['isBlocked'] ?? false) === true) {
    $_SESSION = [];
    if (session_status() === PHP_SESSION_ACTIVE) session_destroy();
    clear_auth_cookie();
    json_response(403, ['error' => 'user_blocked']);
  }
  $status = (string)($profile['status'] ?? 'active');
  if (in_array($status, ['suspended', 'banned'], true)) {
    $_SESSION = [];
    if (session_status() === PHP_SESSION_ACTIVE) session_destroy();
    clear_auth_cookie();
    json_response(403, ['error' => 'user_suspended']);
  }
  json_response(200, ['user' => $profile]);
}

if ($path === '/me/profile' && $method === 'GET') {
  $uid = require_user_id();
  $pdo = db();
  ensure_user_profiles_table($pdo);

  $u = load_user_profile($uid);
  $stmt = $pdo->prepare('SELECT avatar_url, phone, bio FROM user_profiles WHERE user_id = ? LIMIT 1');
  $stmt->execute([$uid]);
  $row = $stmt->fetch();

  json_response(200, [
    'profile' => [
      'displayName' => $u['displayName'],
      'email' => $u['email'],
      'avatarUrl' => $row['avatar_url'] ?? null,
      'phone' => $row['phone'] ?? null,
      'bio' => $row['bio'] ?? null,
    ],
  ]);
}

if ($path === '/me/profile' && $method === 'POST') {
  $uid = require_user_id();
  $body = read_json_body();
  $displayName = trim((string)($body['displayName'] ?? ''));
  $avatarUrl = trim((string)($body['avatarUrl'] ?? ''));
  $phone = trim((string)($body['phone'] ?? ''));
  $bio = trim((string)($body['bio'] ?? ''));

  if ($displayName === '') json_response(400, ['error' => 'invalid_display_name']);
  if ($avatarUrl !== '' && !filter_var($avatarUrl, FILTER_VALIDATE_URL)) json_response(400, ['error' => 'invalid_avatar_url']);

  $pdo = db();
  ensure_user_profiles_table($pdo);

  $updUser = $pdo->prepare('UPDATE users SET display_name = ? WHERE id = ?');
  $updUser->execute([$displayName, $uid]);

  $upsert = $pdo->prepare(
    'INSERT INTO user_profiles (user_id, avatar_url, phone, bio, updated_at)
     VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(user_id) DO UPDATE SET
       avatar_url = excluded.avatar_url,
       phone = excluded.phone,
       bio = excluded.bio,
       updated_at = CURRENT_TIMESTAMP'
  );
  try {
    $upsert->execute([
      $uid,
      $avatarUrl !== '' ? $avatarUrl : null,
      $phone !== '' ? $phone : null,
      $bio !== '' ? $bio : null,
    ]);
  } catch (Throwable $e) {
    // MySQL fallback (ON CONFLICT is SQLite-specific)
    $mysqlUpsert = $pdo->prepare(
      'INSERT INTO user_profiles (user_id, avatar_url, phone, bio)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         avatar_url = VALUES(avatar_url),
         phone = VALUES(phone),
         bio = VALUES(bio)'
    );
    $mysqlUpsert->execute([
      $uid,
      $avatarUrl !== '' ? $avatarUrl : null,
      $phone !== '' ? $phone : null,
      $bio !== '' ? $bio : null,
    ]);
  }

  json_response(200, ['ok' => true, 'user' => load_user_profile($uid)]);
}

if ($path === '/me/organizer-workspace' && $method === 'GET') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  $ownerUserId = (int)$ctx['ownerUserId'];
  json_response(200, [
    'workspace' => $ctx,
    'profile' => organizer_profile_api_shape($pdo, $ownerUserId),
  ]);
}

if ($path === '/me/organizer-profile' && $method === 'GET') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  if (!($ctx['isOwner'] ?? false)) {
    json_response(403, ['error' => 'forbidden', 'message' => 'Only the workspace owner can edit organization profile.']);
  }
  json_response(200, ['profile' => organizer_profile_api_shape($pdo, $uid)]);
}

if ($path === '/me/organizer-profile' && $method === 'POST') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  if (!($ctx['isOwner'] ?? false)) {
    json_response(403, ['error' => 'forbidden', 'message' => 'Only the workspace owner can edit organization profile.']);
  }
  $body = read_json_body();
  $organizationName = trim((string)($body['organizationName'] ?? ''));
  $logoUrl = trim((string)($body['logoUrl'] ?? ''));
  $website = trim((string)($body['website'] ?? ''));
  $phone = trim((string)($body['phone'] ?? ''));
  $displayName = trim((string)($body['displayName'] ?? ''));
  $businessAddress = trim((string)($body['businessAddress'] ?? ''));
  $businessRegistrationNo = trim((string)($body['businessRegistrationNo'] ?? ''));
  $bankAccountHolderName = trim((string)($body['bankAccountHolderName'] ?? ''));
  $bankName = trim((string)($body['bankName'] ?? ''));
  $bankBranch = trim((string)($body['bankBranch'] ?? ''));
  $bankAccountNumber = trim((string)($body['bankAccountNumber'] ?? ''));
  $bankAccountType = trim((string)($body['bankAccountType'] ?? ''));
  $bankAddress = trim((string)($body['bankAddress'] ?? ''));
  $bankCode = trim((string)($body['bankCode'] ?? ''));
  $bankBranchCode = trim((string)($body['bankBranchCode'] ?? ''));
  $bankSwiftCode = trim((string)($body['bankSwiftCode'] ?? ''));

  if ($organizationName === '') {
    $existingProfile = load_organizer_profile_row($pdo, $uid);
    $organizationName = trim((string)($existingProfile['organization_name'] ?? ''));
  }
  if ($organizationName === '') json_response(400, ['error' => 'invalid_organization_name']);
  if ($logoUrl !== '' && !filter_var($logoUrl, FILTER_VALIDATE_URL) && !str_starts_with($logoUrl, '/api/uploads/organizer-logos/')) {
    json_response(400, ['error' => 'invalid_logo_url']);
  }
  if ($website !== '' && !filter_var($website, FILTER_VALIDATE_URL)) {
    json_response(400, ['error' => 'invalid_website']);
  }
  if ($displayName !== '') {
    $pdo->prepare('UPDATE users SET display_name = ? WHERE id = ?')->execute([$displayName, $uid]);
  }

  $profileFields = [
    'organization_name' => $organizationName,
    'logo_url' => $logoUrl,
    'website' => $website,
    'phone' => $phone,
    'business_address' => $businessAddress,
    'business_registration_no' => $businessRegistrationNo,
    'bank_account_holder_name' => $bankAccountHolderName,
    'bank_name' => $bankName,
    'bank_branch' => $bankBranch,
    'bank_account_number' => $bankAccountNumber,
  ];
  if (array_key_exists('bankAccountType', $body)) {
    $profileFields['bank_account_type'] = $bankAccountType;
  }
  if (array_key_exists('bankAddress', $body)) {
    $profileFields['bank_address'] = $bankAddress;
  }
  if (array_key_exists('bankCode', $body)) {
    $profileFields['bank_code'] = $bankCode;
  }
  if (array_key_exists('bankBranchCode', $body)) {
    $profileFields['bank_branch_code'] = $bankBranchCode;
  }
  if (array_key_exists('bankSwiftCode', $body)) {
    $profileFields['bank_swift_code'] = $bankSwiftCode;
  }
  if (array_key_exists('bankAccountNote', $body)) {
    $profileFields['bank_account_note'] = trim((string)($body['bankAccountNote'] ?? ''));
  }
  upsert_organizer_profile_paid_event_fields($pdo, $uid, $profileFields);

  if (array_key_exists('termsHtml', $body)) {
    upsert_organizer_terms_html($pdo, $uid, (string)$body['termsHtml']);
  }

  if (
    array_key_exists('metaPixelId', $body)
    || array_key_exists('gaMeasurementId', $body)
    || array_key_exists('tiktokPixelId', $body)
    || array_key_exists('googleAdsId', $body)
    || array_key_exists('googleAdsConversionLabel', $body)
    || array_key_exists('customHeadHtml', $body)
  ) {
    $existingMarketing = load_organizer_profile_row($pdo, $uid);
    $metaRaw = array_key_exists('metaPixelId', $body)
      ? (string)($body['metaPixelId'] ?? '')
      : (string)($existingMarketing['meta_pixel_id'] ?? '');
    $gaRaw = array_key_exists('gaMeasurementId', $body)
      ? (string)($body['gaMeasurementId'] ?? '')
      : (string)($existingMarketing['ga_measurement_id'] ?? '');
    $tiktokRaw = array_key_exists('tiktokPixelId', $body)
      ? (string)($body['tiktokPixelId'] ?? '')
      : (string)($existingMarketing['tiktok_pixel_id'] ?? '');
    $adsIdRaw = array_key_exists('googleAdsId', $body)
      ? (string)($body['googleAdsId'] ?? '')
      : (string)($existingMarketing['google_ads_id'] ?? '');
    $adsLabelRaw = array_key_exists('googleAdsConversionLabel', $body)
      ? (string)($body['googleAdsConversionLabel'] ?? '')
      : (string)($existingMarketing['google_ads_conversion_label'] ?? '');
    $customHeadRaw = array_key_exists('customHeadHtml', $body)
      ? (string)($body['customHeadHtml'] ?? '')
      : (string)($existingMarketing['custom_head_html'] ?? '');

    $metaPixelId = normalize_meta_pixel_id($metaRaw);
    if ($metaPixelId === false) {
      json_response(400, [
        'error' => 'invalid_meta_pixel_id',
        'message' => 'Meta Pixel ID must be a numeric Pixel ID from Events Manager.',
      ]);
    }
    $gaMeasurementId = normalize_ga_measurement_id($gaRaw);
    if ($gaMeasurementId === false) {
      json_response(400, [
        'error' => 'invalid_ga_measurement_id',
        'message' => 'Google Analytics ID must look like G-XXXXXXXXXX.',
      ]);
    }
    $tiktokPixelId = normalize_tiktok_pixel_id($tiktokRaw);
    if ($tiktokPixelId === false) {
      json_response(400, [
        'error' => 'invalid_tiktok_pixel_id',
        'message' => 'TikTok Pixel ID must be the alphanumeric Pixel ID from TikTok Events Manager.',
      ]);
    }
    $googleAdsId = normalize_google_ads_id($adsIdRaw);
    if ($googleAdsId === false) {
      json_response(400, [
        'error' => 'invalid_google_ads_id',
        'message' => 'Google Ads ID must look like AW-123456789.',
      ]);
    }
    $googleAdsConversionLabel = normalize_google_ads_conversion_label($adsLabelRaw);
    if ($googleAdsConversionLabel === false) {
      json_response(400, [
        'error' => 'invalid_google_ads_conversion_label',
        'message' => 'Google Ads conversion label looks invalid.',
      ]);
    }
    $customHeadHtml = normalize_custom_head_html($customHeadRaw);
    if ($customHeadHtml === false) {
      json_response(400, [
        'error' => 'invalid_custom_head_html',
        'message' => 'Custom head code must be under 20KB and use head tags only (script, meta, link, style, noscript). Do not include html/body/iframe tags.',
      ]);
    }
    upsert_organizer_marketing_tags($pdo, $uid, [
      'metaPixelId' => $metaPixelId,
      'gaMeasurementId' => $gaMeasurementId,
      'tiktokPixelId' => $tiktokPixelId,
      'googleAdsId' => $googleAdsId,
      'googleAdsConversionLabel' => $googleAdsConversionLabel,
      'customHeadHtml' => $customHeadHtml,
    ]);
  }

  json_response(200, ['ok' => true, 'profile' => organizer_profile_api_shape($pdo, $uid), 'user' => load_user_profile($uid)]);
}

if ($path === '/organizer/paid-event-readiness' && $method === 'GET') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  $ownerUserId = (int)($ctx['ownerUserId'] ?? $uid);
  json_response(200, ['readiness' => organizer_paid_event_readiness_api_shape($pdo, $ownerUserId)]);
}

if (
  ($path === '/organizer/payment-settings' || $path === '/organizer/provider-settings')
  && $method === 'GET'
) {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  $ownerUserId = (int)($ctx['ownerUserId'] ?? $uid);
  json_response(200, [
    'settings' => organizer_payment_settings_api_shape($pdo, $ownerUserId),
    'readiness' => organizer_paid_event_readiness_api_shape($pdo, $ownerUserId),
  ]);
}

if (
  ($path === '/organizer/payment-settings' || $path === '/organizer/provider-settings')
  && $method === 'POST'
) {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  if (!($ctx['isOwner'] ?? false)) {
    json_response(403, ['error' => 'forbidden', 'message' => 'Only the workspace owner can manage payment settings.']);
  }
  $ownerUserId = (int)($ctx['ownerUserId'] ?? $uid);
  try {
    $body = read_json_body();
    $gatewayMode = normalize_organizer_gateway_mode((string)($body['gatewayMode'] ?? 'turnout'));
    $fields = ['gateway_mode' => $gatewayMode];

    if (array_key_exists('ownGateway', $body)) {
      $fields['own_gateway'] = $body['ownGateway'];
    } elseif ($gatewayMode === 'own_payhere') {
      $fields['own_gateway'] = 'payhere';
    } else {
      $fields['own_gateway'] = null;
    }

    if (array_key_exists('installmentMode', $body)) {
      $fields['installment_mode'] = (string)$body['installmentMode'];
    }
    if (array_key_exists('ownKokoEnabled', $body)) {
      $fields['own_koko_enabled'] = !empty($body['ownKokoEnabled']);
    }
    if (array_key_exists('ownMintpayEnabled', $body)) {
      $fields['own_mintpay_enabled'] = !empty($body['ownMintpayEnabled']);
    }

    if ($gatewayMode === 'own_payhere') {
      if (array_key_exists('ownPayhereMerchantId', $body)) {
        $fields['payhere_merchant_id'] = trim((string)$body['ownPayhereMerchantId']);
      }
      if (array_key_exists('ownPayhereMerchantSecret', $body)) {
        $fields['payhere_merchant_secret'] = trim((string)$body['ownPayhereMerchantSecret']);
      }
    }

    if (array_key_exists('ownKokoMerchantId', $body)) {
      $fields['koko_merchant_id'] = trim((string)$body['ownKokoMerchantId']);
    }
    if (array_key_exists('ownKokoMerchantSecret', $body)) {
      $fields['koko_merchant_secret'] = trim((string)$body['ownKokoMerchantSecret']);
    }
    if (array_key_exists('ownMintpayMerchantId', $body)) {
      $fields['mintpay_merchant_id'] = trim((string)$body['ownMintpayMerchantId']);
    }
    if (array_key_exists('ownMintpayMerchantSecret', $body)) {
      $fields['mintpay_merchant_secret'] = trim((string)$body['ownMintpayMerchantSecret']);
    }

    upsert_organizer_payment_settings($pdo, $ownerUserId, $fields);

    $bankFields = [];
    if (array_key_exists('bankAccountHolderName', $body)) {
      $bankFields['bank_account_holder_name'] = trim((string)$body['bankAccountHolderName']);
    }
    if (array_key_exists('bankName', $body)) {
      $bankFields['bank_name'] = trim((string)$body['bankName']);
    }
    if (array_key_exists('bankBranch', $body)) {
      $bankFields['bank_branch'] = trim((string)$body['bankBranch']);
    }
    if (array_key_exists('bankAccountNumber', $body)) {
      $bankFields['bank_account_number'] = trim((string)$body['bankAccountNumber']);
    }
    if (array_key_exists('bankAccountType', $body)) {
      $bankFields['bank_account_type'] = trim((string)$body['bankAccountType']);
    }
    if (array_key_exists('bankAddress', $body)) {
      $bankFields['bank_address'] = trim((string)$body['bankAddress']);
    }
    if (array_key_exists('bankCode', $body)) {
      $bankFields['bank_code'] = trim((string)$body['bankCode']);
    }
    if (array_key_exists('bankBranchCode', $body)) {
      $bankFields['bank_branch_code'] = trim((string)$body['bankBranchCode']);
    }
    if (array_key_exists('bankSwiftCode', $body)) {
      $bankFields['bank_swift_code'] = trim((string)$body['bankSwiftCode']);
    }
    if (array_key_exists('bankAccountNote', $body)) {
      $bankFields['bank_account_note'] = trim((string)$body['bankAccountNote']);
    }
    if ($bankFields !== []) {
      $holder = trim((string)($bankFields['bank_account_holder_name'] ?? ''));
      $bank = trim((string)($bankFields['bank_name'] ?? ''));
      $branch = trim((string)($bankFields['bank_branch'] ?? ''));
      $accountProvided = array_key_exists('bank_account_number', $bankFields);
      $account = $accountProvided ? trim((string)$bankFields['bank_account_number']) : '';
      $existingProfile = load_organizer_profile_row($pdo, $ownerUserId) ?: [];
      $existingAccount = trim((string)($existingProfile['bank_account_number'] ?? ''));
      $savingBankDetails = $holder !== '' || $bank !== '' || $branch !== '' || ($accountProvided && $account !== '');
      if ($savingBankDetails) {
        if ($holder === '' || $bank === '' || $branch === '') {
          json_response(400, [
            'error' => 'invalid_bank_details',
            'message' => 'Account holder name, bank name, and branch are required.',
          ]);
        }
        if (($accountProvided ? $account : $existingAccount) === '') {
          json_response(400, [
            'error' => 'invalid_bank_account_number',
            'message' => 'Enter your bank account number.',
          ]);
        }
      }
      upsert_organizer_profile_paid_event_fields($pdo, $ownerUserId, $bankFields);
    }

    json_response(200, [
      'ok' => true,
      'settings' => organizer_payment_settings_api_shape($pdo, $ownerUserId),
      'readiness' => organizer_paid_event_readiness_api_shape($pdo, $ownerUserId),
    ]);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] organizer provider-settings save failed: %s', $e->getMessage()));
    json_response(500, [
      'error' => 'provider_settings_save_failed',
      'message' => 'Could not save bank / provider settings. Please try again.',
    ]);
  }
}

if ($path === '/organizer/billing/preapprove' && $method === 'POST') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  if (!($ctx['isOwner'] ?? false)) {
    json_response(403, ['error' => 'forbidden', 'message' => 'Only the workspace owner can add a billing card.']);
  }
  $ownerUserId = (int)($ctx['ownerUserId'] ?? $uid);

  $profile = load_user_profile($ownerUserId);
  $email = trim((string)($profile['email'] ?? ''));
  $displayName = trim((string)($profile['displayName'] ?? 'Organizer'));
  if ($email === '') json_response(400, ['error' => 'missing_email']);

  $cfg = payhere_cfg();
  $setupOrderId = organizer_billing_setup_order_id($ownerUserId);
  create_organizer_billing_session($pdo, $ownerUserId, $setupOrderId);

  set_organizer_billing_setup_status($pdo, $ownerUserId, 'pending');

  $firstName = explode(' ', $displayName)[0] ?: 'Organizer';
  $lastName = trim(substr($displayName, strlen($firstName))) ?: ' ';
  $returnUrl = $cfg['app_base_url'] . '/organizer/billing/return?setup_order_id=' . rawurlencode($setupOrderId);
  $cancelUrl = $cfg['app_base_url'] . '/organizer/billing/cancel?setup_order_id=' . rawurlencode($setupOrderId);
  $notifyUrl = $cfg['app_base_url'] . '/api/organizer/billing/notify';

  $preapprove = payhere_preapprove_payment(
    $cfg,
    $cfg['merchant_id'],
    $cfg['merchant_secret'],
    $setupOrderId,
    'Turnout platform billing verification',
    $firstName,
    $lastName,
    $email,
    '0770000000',
    $returnUrl,
    $cancelUrl,
    $notifyUrl
  );

  $actionUrl = $cfg['sandbox']
    ? 'https://sandbox.payhere.lk/pay/preapprove'
    : 'https://www.payhere.lk/pay/preapprove';

  json_response(200, [
    'setupOrderId' => $setupOrderId,
    'actionUrl' => $actionUrl,
    'sandbox' => $cfg['sandbox'],
    'hash' => $preapprove['hash'],
    'fields' => $preapprove,
    'sdkPayment' => $preapprove,
  ]);
}

if ($path === '/organizer/billing/status' && $method === 'GET') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  $ownerUserId = (int)($ctx['ownerUserId'] ?? $uid);
  $setupOrderId = trim((string)($_GET['setup_order_id'] ?? ''));
  if ($setupOrderId === '') {
    json_response(200, ['settings' => organizer_payment_settings_api_shape($pdo, $ownerUserId)]);
  }

  ensure_organizer_payment_tables($pdo);
  $stmt = $pdo->prepare('SELECT status FROM organizer_billing_sessions WHERE setup_order_id = ? AND user_id = ? LIMIT 1');
  $stmt->execute([$setupOrderId, $ownerUserId]);
  $session = $stmt->fetch();
  $sessionStatus = is_array($session) ? (string)$session['status'] : 'pending';

  json_response(200, [
    'sessionStatus' => $sessionStatus,
    'settings' => organizer_payment_settings_api_shape($pdo, $ownerUserId),
  ]);
}

if ($path === '/organizer/billing/notify' && $method === 'POST') {
  $merchantId = (string)($_POST['merchant_id'] ?? '');
  $orderId = (string)($_POST['order_id'] ?? '');
  $payhereAmount = (string)($_POST['payhere_amount'] ?? '');
  $payhereCurrency = (string)($_POST['payhere_currency'] ?? '');
  $statusCode = (string)($_POST['status_code'] ?? '');
  $md5sig = (string)($_POST['md5sig'] ?? '');

  if ($merchantId === '' || $orderId === '' || $statusCode === '' || $md5sig === '') {
    http_response_code(400);
    echo 'bad_request';
    exit;
  }

  $pdo = db();
  $cfg = resolve_payhere_cfg_by_merchant_id($pdo, $merchantId);
  if ($cfg === null) {
    http_response_code(403);
    echo 'forbidden';
    exit;
  }

  $localMd5sig = payhere_local_md5sig(
    $merchantId,
    $orderId,
    $payhereAmount,
    $payhereCurrency,
    $statusCode,
    $cfg['merchant_secret']
  );
  if (!payhere_notify_signature_valid($localMd5sig, $md5sig)) {
    http_response_code(403);
    echo 'invalid_signature';
    exit;
  }

  if (!str_starts_with($orderId, 'bill')) {
    http_response_code(400);
    echo 'invalid_order';
    exit;
  }

  if (!preg_match('/^bill(\d+)t\d+$/', $orderId, $m)) {
    http_response_code(400);
    echo 'invalid_order';
    exit;
  }
  $userId = (int)$m[1];
  complete_organizer_billing_session($pdo, $userId, $orderId, $_POST);
  http_response_code(200);
  echo 'ok';
  exit;
}

if ($path === '/organizer/team' && $method === 'GET') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  $ownerUserId = (int)$ctx['ownerUserId'];
  if (!($ctx['canManageTeam'] ?? false)) {
    json_response(403, ['error' => 'forbidden']);
  }

  $members = [];
  $ownerProfile = load_user_profile($ownerUserId);
  $members[] = [
    'id' => 'owner',
    'memberUserId' => (string)$ownerUserId,
    'displayName' => (string)($ownerProfile['displayName'] ?? ''),
    'email' => (string)($ownerProfile['email'] ?? ''),
    'role' => 'owner',
    'createdAt' => null,
    'isOwner' => true,
  ];

  $stmt = $pdo->prepare(
    'SELECT m.id, m.member_user_id, m.role, m.created_at, u.display_name, u.email
     FROM organizer_team_members m
     JOIN users u ON u.id = m.member_user_id
     WHERE m.owner_user_id = ?
     ORDER BY m.created_at ASC'
  );
  $stmt->execute([$ownerUserId]);
  while ($row = $stmt->fetch()) {
    $members[] = [
      'id' => (string)$row['id'],
      'memberUserId' => (string)$row['member_user_id'],
      'displayName' => (string)$row['display_name'],
      'email' => (string)$row['email'],
      'role' => normalize_organizer_team_role((string)$row['role']),
      'createdAt' => gmdate('c', strtotime($row['created_at'])),
      'isOwner' => false,
    ];
  }

  $invStmt = $pdo->prepare(
    "SELECT id, email, role, status, expires_at, created_at
     FROM organizer_invites
     WHERE owner_user_id = ? AND status = 'pending' AND expires_at > CURRENT_TIMESTAMP
     ORDER BY created_at DESC"
  );
  $invStmt->execute([$ownerUserId]);
  $invites = [];
  while ($inv = $invStmt->fetch()) {
    $invites[] = [
      'id' => (string)$inv['id'],
      'email' => (string)$inv['email'],
      'role' => normalize_organizer_team_role((string)$inv['role']),
      'status' => (string)$inv['status'],
      'expiresAt' => gmdate('c', strtotime($inv['expires_at'])),
      'createdAt' => gmdate('c', strtotime($inv['created_at'])),
    ];
  }

  json_response(200, ['members' => $members, 'invites' => $invites, 'workspace' => $ctx]);
}

if ($path === '/organizer/team/invite' && $method === 'POST') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  $ownerUserId = (int)$ctx['ownerUserId'];
  if (!($ctx['canManageTeam'] ?? false)) {
    json_response(403, ['error' => 'forbidden']);
  }
  $body = read_json_body();
  $email = strtolower(trim((string)($body['email'] ?? '')));
  $role = normalize_organizer_team_role((string)($body['role'] ?? 'editor'));
  if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    json_response(400, ['error' => 'invalid_email']);
  }

  $ownerProfile = load_user_profile($ownerUserId);
  if (strtolower((string)($ownerProfile['email'] ?? '')) === $email) {
    json_response(400, ['error' => 'cannot_invite_owner']);
  }

  $existingUser = $pdo->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
  $existingUser->execute([$email]);
  $existingRow = $existingUser->fetch();
  if ($existingRow) {
    $memberId = (int)$existingRow['id'];
    $dup = $pdo->prepare('SELECT id FROM organizer_team_members WHERE owner_user_id = ? AND member_user_id = ? LIMIT 1');
    $dup->execute([$ownerUserId, $memberId]);
    if ($dup->fetch()) {
      json_response(400, ['error' => 'already_member']);
    }
  }

  $pdo->prepare(
    "UPDATE organizer_invites SET status = 'revoked' WHERE owner_user_id = ? AND email = ? AND status = 'pending'"
  )->execute([$ownerUserId, $email]);

  $token = bin2hex(random_bytes(16));
  $expiresAt = gmdate('Y-m-d H:i:s', time() + 7 * 86400);
  $ins = $pdo->prepare(
    'INSERT INTO organizer_invites (owner_user_id, email, role, token, invited_by_user_id, status, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  $ins->execute([$ownerUserId, $email, $role, $token, $uid, 'pending', $expiresAt]);

  $org = load_organizer_profile_row($pdo, $ownerUserId);
  $orgName = (string)($org['organization_name'] ?? $ownerProfile['displayName'] ?? '');
  send_organizer_team_invite_email(
    $pdo,
    $email,
    (string)($ownerProfile['displayName'] ?? 'An organizer'),
    $orgName,
    $role,
    $token
  );

  json_response(201, ['ok' => true, 'token' => $token]);
}

if (preg_match('#^/organizer/team/members/(\\d+)$#', $path, $m) && $method === 'DELETE') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  $ownerUserId = (int)$ctx['ownerUserId'];
  if (!($ctx['isOwner'] ?? false)) {
    json_response(403, ['error' => 'forbidden']);
  }
  $memberId = (int)$m[1];
  if ($memberId === $ownerUserId) json_response(400, ['error' => 'cannot_remove_owner']);
  $del = $pdo->prepare('DELETE FROM organizer_team_members WHERE owner_user_id = ? AND member_user_id = ?');
  $del->execute([$ownerUserId, $memberId]);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/organizer/team/invites/(\\d+)$#', $path, $m) && $method === 'DELETE') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ctx = organizer_workspace_context($pdo, $uid);
  $ownerUserId = (int)$ctx['ownerUserId'];
  if (!($ctx['canManageTeam'] ?? false)) {
    json_response(403, ['error' => 'forbidden']);
  }
  $inviteId = (int)$m[1];
  $pdo->prepare(
    "UPDATE organizer_invites SET status = 'revoked' WHERE id = ? AND owner_user_id = ?"
  )->execute([$inviteId, $ownerUserId]);
  json_response(200, ['ok' => true]);
}

if ($path === '/organizer/invites/accept' && $method === 'POST') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $body = read_json_body();
  $token = trim((string)($body['token'] ?? ''));
  if ($token === '') json_response(400, ['error' => 'missing_token']);

  $stmt = $pdo->prepare(
    "SELECT * FROM organizer_invites WHERE token = ? AND status = 'pending' LIMIT 1"
  );
  $stmt->execute([$token]);
  $invite = $stmt->fetch();
  if (!$invite) json_response(404, ['error' => 'invite_not_found']);
  if (strtotime((string)$invite['expires_at']) < time()) {
    json_response(400, ['error' => 'invite_expired']);
  }

  $user = load_user_profile($uid);
  $inviteEmail = strtolower((string)$invite['email']);
  if (strtolower((string)($user['email'] ?? '')) !== $inviteEmail) {
    json_response(403, ['error' => 'invite_email_mismatch', 'message' => 'Sign in with the email address that received the invite.']);
  }

  $ownerUserId = (int)$invite['owner_user_id'];
  $role = normalize_organizer_team_role((string)$invite['role']);
  $pdo->beginTransaction();
  try {
    $pdo->prepare('DELETE FROM organizer_team_members WHERE owner_user_id = ? AND member_user_id = ?')->execute([$ownerUserId, $uid]);
    $ins = $pdo->prepare('INSERT INTO organizer_team_members (owner_user_id, member_user_id, role) VALUES (?, ?, ?)');
    $ins->execute([$ownerUserId, $uid, $role]);
    $pdo->prepare("UPDATE organizer_invites SET status = 'accepted' WHERE id = ?")->execute([(int)$invite['id']]);
    $pdo->commit();
  } catch (Throwable $e) {
    $pdo->rollBack();
    json_response(400, ['error' => 'accept_failed']);
  }

  json_response(200, ['ok' => true, 'workspace' => organizer_workspace_context($pdo, $uid)]);
}

if ($path === '/organizer/invites/preview' && $method === 'GET') {
  $token = trim((string)($_GET['token'] ?? ''));
  if ($token === '') json_response(400, ['error' => 'missing_token']);
  $pdo = db();
  $stmt = $pdo->prepare(
    "SELECT i.email, i.role, i.expires_at, i.status, p.organization_name, u.display_name AS owner_name
     FROM organizer_invites i
     JOIN users u ON u.id = i.owner_user_id
     LEFT JOIN organizer_profiles p ON p.user_id = i.owner_user_id
     WHERE i.token = ? LIMIT 1"
  );
  $stmt->execute([$token]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'invite_not_found']);
  json_response(200, [
    'invite' => [
      'email' => (string)$row['email'],
      'role' => normalize_organizer_team_role((string)$row['role']),
      'status' => (string)$row['status'],
      'expiresAt' => gmdate('c', strtotime($row['expires_at'])),
      'organizationName' => (string)($row['organization_name'] ?? $row['owner_name'] ?? ''),
      'ownerName' => (string)($row['owner_name'] ?? ''),
    ],
  ]);
}

if ($path === '/me/password' && $method === 'POST') {
  $uid = require_user_id();
  $body = read_json_body();
  $currentPassword = (string)($body['currentPassword'] ?? '');
  $newPassword = (string)($body['newPassword'] ?? '');

  if ($currentPassword === '' || $newPassword === '') json_response(400, ['error' => 'missing_password_fields']);
  if (strlen($newPassword) < 8) json_response(400, ['error' => 'password_too_short']);

  $pdo = db();
  $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE id = ? LIMIT 1');
  $stmt->execute([$uid]);
  $row = $stmt->fetch();
  if (!$row) json_response(401, ['error' => 'unauthorized']);
  if (!password_verify($currentPassword, $row['password_hash'])) json_response(400, ['error' => 'invalid_current_password']);
  if (password_verify($newPassword, $row['password_hash'])) json_response(400, ['error' => 'password_same_as_current']);

  $newHash = password_hash($newPassword, PASSWORD_DEFAULT);
  $upd = $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?');
  $upd->execute([$newHash, $uid]);

  json_response(200, ['ok' => true]);
}

// ---- PayHere Checkout API ----
if ($path === '/payhere/initiate' && $method === 'POST') {
  $body = read_json_body();
  $eventId = (int)($body['eventId'] ?? 0);
  $buyerName = trim((string)($body['buyerName'] ?? ''));
  $buyerPhone = trim((string)($body['buyerPhone'] ?? ''));
  $buyerEmail = strtolower(trim((string)($body['buyerEmail'] ?? '')));
  $items = $body['tickets'] ?? [];
  $attendees = $body['attendees'] ?? [];

  if ($eventId <= 0) json_response(400, ['error' => 'invalid_event']);
  $buyerEmail = require_deliverable_email($buyerEmail, 'invalid_buyer_email');
  if (!is_array($items) || count($items) < 1) json_response(400, ['error' => 'invalid_order_items']);
  if (!is_array($attendees) || count($attendees) < 1) json_response(400, ['error' => 'invalid_attendees']);
  require_checkout_policy_acceptance($body);

  $pdo = db();
  ensure_payhere_tables($pdo);
  ensure_order_policy_acceptance_columns($pdo);
  ensure_order_bank_transfer_columns($pdo);

  $ev = require_publishable_event($pdo, $eventId);
  assert_event_ticket_sales_open($ev);

  if (!event_allows_payhere($ev)) {
    json_response(400, [
      'error' => 'payhere_not_enabled',
      'message' => 'Card / online payment is not enabled for this event. Choose another payment method.',
    ]);
  }

  $normalized = normalize_order_items_from_db($pdo, $eventId, $items);
  $checkoutFields = checkout_fields_from_event_row($ev);
  $ticketRules = load_ticket_rules($pdo, $eventId);
  reject_approval_ticket_payment($ticketRules, $normalized['items']);
  validate_attendees_for_order($normalized['items'], $attendees, $checkoutFields);
  $attendees = validate_ticket_answers($ticketRules, $attendees, $checkoutFields);
  $fileRefs = require_issued_checkout_files($pdo, $eventId, $attendees, $checkoutFields, $ticketRules);
  enforce_purchase_limits($pdo, $ev, $normalized['items'], $buyerEmail, $buyerPhone, $attendees);
  $subtotalCents = (int)$normalized['totalCents'];
  $normalizedItems = $normalized['items'];
  ensure_order_coupon_columns($pdo);
  ensure_order_extra_fee_columns($pdo);
  ensure_order_tracked_link_columns($pdo);
  $couponCode = isset($body['couponCode']) ? (string)$body['couponCode'] : '';
  $priced = apply_coupon_code_to_subtotal($pdo, $eventId, $subtotalCents, $couponCode);
  $discountCents = (int)$priced['discountCents'];
  $couponRow = $priced['coupon'];
  $feeApplied = apply_event_extra_fee_cents($ev, (int)$priced['totalCents']);
  $extraFeeCents = (int)$feeApplied['extraFeeCents'];
  $extraFeeLabel = (string)$feeApplied['label'];
  $totalCents = (int)$feeApplied['totalCents'];

  if ($totalCents <= 0) {
    json_response(400, ['error' => 'payhere_requires_positive_amount']);
  }

  $buyerId = current_user_id();
  $pdo->beginTransaction();
  try {
    $ins = $pdo->prepare('INSERT INTO orders (event_id, buyer_user_id, buyer_name, buyer_phone, buyer_email, tickets_json, total_amount_cents, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute([
      $eventId,
      $buyerId,
      $buyerName !== '' ? $buyerName : null,
      $buyerPhone !== '' ? $buyerPhone : null,
      $buyerEmail,
      json_encode($normalizedItems, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
      $totalCents,
      'pending',
    ]);
    $orderId = (int)$pdo->lastInsertId();
    mark_order_policy_acceptance($pdo, $orderId);
    set_order_payment_method($pdo, $orderId, 'payhere');
    attach_checkout_files($pdo, $orderId, $fileRefs);
    attach_coupon_to_order($pdo, $orderId, $couponRow, $discountCents);
    attach_extra_fee_to_order($pdo, $orderId, $extraFeeCents, $extraFeeLabel);
    if ($couponRow) {
      increment_coupon_used_count($pdo, (int)$couponRow['id']);
    }
    attach_tracked_link_code_from_body($pdo, $eventId, $orderId, $body);

    $attInsert = $pdo->prepare('INSERT INTO order_attendee_requests (order_id, attendees_json) VALUES (?, ?)');
    $attInsert->execute([
      $orderId,
      json_encode($attendees, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
    ]);
    upsert_transaction($pdo, $eventId, $buyerId, $orderId, $totalCents, 'pending', null);

    $pdo->commit();
  } catch (Exception $e) {
    $pdo->rollBack();
    json_response(400, ['error' => 'payhere_initiate_failed']);
  }

  $accessToken = issue_order_access_token($orderId);

  $organizerUserId = (int)($ev['organizer_user_id'] ?? 0);
  if ($organizerUserId <= 0) {
    json_response(400, ['error' => 'invalid_event_organizer']);
  }
  $cfg = payhere_cfg_for_organizer($pdo, $organizerUserId);
  $originPlan = payhere_checkout_origin_plan($cfg);
  $cfg['notify_url'] = $originPlan['notify_url'];
  $cfg['app_base_url'] = $originPlan['checkout_origin'];

  $merchantId = $cfg['merchant_id'];
  $merchantSecret = $cfg['merchant_secret'];
  $currency = 'LKR';
  $orderIdStr = (string)$orderId;
  $actionUrl = $cfg['sandbox'] ? 'https://sandbox.payhere.lk/pay/checkout' : 'https://www.payhere.lk/pay/checkout';
  // Return the buyer to the branded host after PayHere; start checkout on the approved origin.
  $returnUrl = $originPlan['browser_base'] . '/payhere/return?order_id=' . rawurlencode($orderIdStr) . '&token=' . rawurlencode($accessToken);
  $cancelUrl = $originPlan['browser_base'] . '/payhere/cancel?order_id=' . rawurlencode($orderIdStr) . '&token=' . rawurlencode($accessToken);

  // Best-effort name split
  $firstName = $buyerName !== '' ? explode(' ', $buyerName)[0] : 'Customer';
  $lastName = $buyerName !== '' ? trim(substr($buyerName, strlen($firstName))) : '';
  if ($lastName === '') $lastName = ' ';

  $checkout = payhere_checkout_payment(
    $cfg,
    $merchantId,
    $merchantSecret,
    $orderIdStr,
    $totalCents,
    $currency,
    (string)$ev['title'],
    $firstName,
    $lastName,
    $buyerEmail,
    $buyerPhone !== '' ? $buyerPhone : '0000000000',
    $returnUrl,
    $cancelUrl
  );

  $launchUrl = $originPlan['checkout_origin'] . '/payhere/launch?order_id=' . rawurlencode($orderIdStr)
    . '&token=' . rawurlencode($accessToken)
    . '&return_origin=' . rawurlencode($originPlan['browser_base']);

  json_response(200, [
    'orderId' => $orderIdStr,
    'accessToken' => $accessToken,
    'actionUrl' => $actionUrl,
    'sandbox' => $cfg['sandbox'],
    'hash' => $checkout['hash'],
    'fields' => $checkout,
    'sdkPayment' => $checkout,
    'checkoutOrigin' => $originPlan['checkout_origin'],
    'requiresDomainHop' => $originPlan['requires_domain_hop'],
    'launchUrl' => $launchUrl,
  ]);
}

/**
 * Rebuild PayHere checkout fields for a pending order (used after hopping to the approved domain).
 */
if (preg_match('#^/payhere/checkout/(\\d+)$#', $path, $m) && $method === 'GET') {
  $orderId = (int)$m[1];
  $accessToken = trim((string)($_GET['token'] ?? ''));
  if ($accessToken === '') {
    json_response(400, ['error' => 'missing_token', 'message' => 'Missing checkout token.']);
  }
  if (order_access_token_payload($accessToken, $orderId) === null) {
    json_response(403, ['error' => 'forbidden', 'message' => 'Invalid or expired checkout session.']);
  }

  $pdo = db();
  $stmt = $pdo->prepare(
    'SELECT o.*, e.title AS event_title, e.organizer_user_id
     FROM orders o
     INNER JOIN events e ON e.id = o.event_id
     WHERE o.id = ?
     LIMIT 1'
  );
  $stmt->execute([$orderId]);
  $order = $stmt->fetch();
  if (!$order) {
    json_response(404, ['error' => 'order_not_found']);
  }
  if (strtolower(trim((string)($order['status'] ?? ''))) !== 'pending' || order_approval_status($order) !== null) {
    json_response(400, [
      'error' => 'order_not_pending',
      'message' => 'This order is no longer awaiting payment.',
      'order' => ['id' => (string)$orderId, 'status' => (string)($order['status'] ?? '')],
    ]);
  }

  $organizerUserId = (int)($order['organizer_user_id'] ?? 0);
  if ($organizerUserId <= 0) {
    json_response(400, ['error' => 'invalid_event_organizer']);
  }

  $cfg = payhere_cfg_for_organizer($pdo, $organizerUserId);
  $originPlan = payhere_checkout_origin_plan($cfg);
  $cfg['notify_url'] = $originPlan['notify_url'];
  $cfg['app_base_url'] = $originPlan['checkout_origin'];

  $returnOrigin = rtrim(trim((string)($_GET['return_origin'] ?? '')), '/');
  if ($returnOrigin !== '' && preg_match('#^https://[a-z0-9.-]+$#i', $returnOrigin)) {
    $browserBase = $returnOrigin;
  } else {
    $browserBase = $originPlan['browser_base'];
  }

  $orderIdStr = (string)$orderId;
  $returnUrl = $browserBase . '/payhere/return?order_id=' . rawurlencode($orderIdStr) . '&token=' . rawurlencode($accessToken);
  $cancelUrl = $browserBase . '/payhere/cancel?order_id=' . rawurlencode($orderIdStr) . '&token=' . rawurlencode($accessToken);

  $buyerName = trim((string)($order['buyer_name'] ?? ''));
  $buyerEmail = strtolower(trim((string)($order['buyer_email'] ?? '')));
  $buyerPhone = trim((string)($order['buyer_phone'] ?? ''));
  $firstName = $buyerName !== '' ? explode(' ', $buyerName)[0] : 'Customer';
  $lastName = $buyerName !== '' ? trim(substr($buyerName, strlen($firstName))) : '';
  if ($lastName === '') $lastName = ' ';

  $checkout = payhere_checkout_payment(
    $cfg,
    (string)$cfg['merchant_id'],
    (string)$cfg['merchant_secret'],
    $orderIdStr,
    (int)$order['total_amount_cents'],
    'LKR',
    (string)($order['event_title'] ?? 'Event'),
    $firstName,
    $lastName,
    $buyerEmail,
    $buyerPhone !== '' ? $buyerPhone : '0000000000',
    $returnUrl,
    $cancelUrl
  );

  $actionUrl = $cfg['sandbox'] ? 'https://sandbox.payhere.lk/pay/checkout' : 'https://www.payhere.lk/pay/checkout';
  json_response(200, [
    'orderId' => $orderIdStr,
    'accessToken' => $accessToken,
    'actionUrl' => $actionUrl,
    'sandbox' => $cfg['sandbox'],
    'hash' => $checkout['hash'],
    'fields' => $checkout,
    'sdkPayment' => $checkout,
    'checkoutOrigin' => $originPlan['checkout_origin'],
    'requiresDomainHop' => false,
  ]);
}

if (preg_match('#^/payhere/status/(\\d+)$#', $path, $m) && $method === 'GET') {
  $orderId = (int)$m[1];
  $accessToken = trim((string)($_GET['token'] ?? ''));
  if ($accessToken === '') {
    json_response(400, ['error' => 'missing_token', 'message' => 'Missing checkout token. Close checkout and try again.']);
  }
  if (order_access_token_payload($accessToken, $orderId) === null) {
    json_response(403, ['error' => 'forbidden', 'message' => 'Invalid or expired checkout session.']);
  }

  $pdo = db();
  payhere_sync_order_from_transactions($pdo, $orderId);

  $stmt = $pdo->prepare('SELECT id, status FROM orders WHERE id = ? LIMIT 1');
  $stmt->execute([$orderId]);
  $row = $stmt->fetch();
  if (!$row) {
    json_response(404, ['error' => 'order_not_found']);
  }

  json_response(200, [
    'order' => [
      'id' => (string)$row['id'],
      'status' => (string)$row['status'],
    ],
  ]);
}

if ($path === '/payhere/notify' && $method === 'POST') {
  // PayHere sends application/x-www-form-urlencoded (not JSON).
  $merchantId = (string)($_POST['merchant_id'] ?? '');
  $orderId = (string)($_POST['order_id'] ?? '');
  $paymentId = (string)($_POST['payment_id'] ?? '');
  $payhereAmount = (string)($_POST['payhere_amount'] ?? '');
  $payhereCurrency = (string)($_POST['payhere_currency'] ?? '');
  $statusCode = (string)($_POST['status_code'] ?? '');
  $md5sig = (string)($_POST['md5sig'] ?? '');
  $methodSel = (string)($_POST['method'] ?? '');
  $statusMessage = (string)($_POST['status_message'] ?? '');

  if ($merchantId === '' || $orderId === '' || $statusCode === '' || $md5sig === '') {
    http_response_code(400);
    echo 'bad_request';
    exit;
  }

  $pdo = db();
  $cfg = resolve_payhere_cfg_by_merchant_id($pdo, $merchantId);
  if ($cfg === null) {
    http_response_code(403);
    echo 'forbidden';
    exit;
  }

  // Verify md5sig before trusting any payment status (PayHere security requirement).
  $localMd5sig = payhere_local_md5sig(
    $merchantId,
    $orderId,
    $payhereAmount,
    $payhereCurrency,
    $statusCode,
    $cfg['merchant_secret']
  );
  if (!payhere_notify_signature_valid($localMd5sig, $md5sig)) {
    http_response_code(403);
    echo 'invalid_signature';
    exit;
  }

  ensure_payhere_tables($pdo);

  // Log transaction (idempotent enough for MVP)
  $rawJson = json_encode($_POST, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
  $txIns = $pdo->prepare('INSERT INTO payhere_transactions (order_id, payment_id, status_code, payhere_amount, payhere_currency, method, status_message, raw_post_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  $txIns->execute([(int)$orderId, $paymentId !== '' ? $paymentId : null, $statusCode, $payhereAmount !== '' ? $payhereAmount : null, $payhereCurrency !== '' ? $payhereCurrency : null, $methodSel !== '' ? $methodSel : null, $statusMessage !== '' ? $statusMessage : null, $rawJson]);

  // Update order status
  $status = 'pending';
  if ($statusCode === '2') $status = 'paid';
  if ($statusCode === '-1') $status = 'failed';
  if ($statusCode === '-2' || $statusCode === '-3') $status = 'failed';

  $pdo->beginTransaction();
  try {
    $curStmt = $pdo->prepare('SELECT status FROM orders WHERE id = ? LIMIT 1');
    $curStmt->execute([(int)$orderId]);
    $cur = $curStmt->fetch();
    if (!$cur) {
      $pdo->rollBack();
      http_response_code(404);
      echo 'order_not_found';
      exit;
    }
    $currentStatus = (string)$cur['status'];
    $nextStatus = $status;
    if ($currentStatus === 'paid') $nextStatus = 'paid';

    $upd = $pdo->prepare('UPDATE orders SET status = ? WHERE id = ?');
    $upd->execute([$nextStatus, (int)$orderId]);

    if ($nextStatus === 'paid') {
      payhere_fulfill_paid_order(
        $pdo,
        (int)$orderId,
        $paymentId !== '' ? $paymentId : null,
        $payhereAmount !== '' ? $payhereAmount : null
      );
    } else {
      $o = $pdo->prepare('SELECT event_id, buyer_user_id, total_amount_cents FROM orders WHERE id = ? LIMIT 1');
      $o->execute([(int)$orderId]);
      $orderRow = $o->fetch();
      if ($orderRow) {
        upsert_transaction(
          $pdo,
          (int)$orderRow['event_id'],
          $orderRow['buyer_user_id'] !== null ? (int)$orderRow['buyer_user_id'] : null,
          (int)$orderId,
          (int)$orderRow['total_amount_cents'],
          $nextStatus,
          $paymentId !== '' ? $paymentId : null
        );
      }
    }

    $pdo->commit();
  } catch (Exception $e) {
    $pdo->rollBack();
    http_response_code(500);
    echo 'server_error';
    exit;
  }

  // PayHere expects 200 OK without echoing sensitive info
  http_response_code(200);
  echo 'ok';
  exit;
}

// Demo seed route removed for production hardening.

/** Actual paid order totals for an event (early bird / bulk offers included). Excludes VIP invite passes. */
function event_paid_revenue_cents(PDO $pdo, int $eventId): int {
  ensure_order_bank_transfer_columns($pdo);
  $stmt = $pdo->prepare(
    'SELECT COALESCE(SUM(total_amount_cents), 0) FROM orders
     WHERE event_id = ? AND status = ? AND ' . sql_order_excludes_vip_invite('orders')
  );
  $stmt->execute([$eventId, 'paid']);
  return (int)$stmt->fetchColumn();
}

function event_stats_api_shape(PDO $pdo, int $eventId): array {
  ensure_order_bank_transfer_columns($pdo);
  $attendeeStats = fetch_attendee_stats($pdo, $eventId);
  $ticketStmt = $pdo->prepare(
    'SELECT COALESCE(SUM(quantity), 0) AS total_capacity
     FROM tickets WHERE event_id = ?'
  );
  $ticketStmt->execute([$eventId]);
  $ticketRow = $ticketStmt->fetch() ?: ['total_capacity' => 0];

  $soldStmt = $pdo->prepare(
    'SELECT
       SUM(CASE WHEN ' . sql_order_excludes_vip_invite('o') . ' THEN 1 ELSE 0 END) AS paid_sold,
       SUM(CASE WHEN COALESCE(o.payment_method, \'\') = \'vip_invite\' THEN 1 ELSE 0 END) AS vip_passes
     FROM attendees a
     INNER JOIN orders o ON o.id = a.order_id
     WHERE a.event_id = ?'
  );
  $soldStmt->execute([$eventId]);
  $soldRow = $soldStmt->fetch() ?: ['paid_sold' => 0, 'vip_passes' => 0];

  return [
    'eventId' => (string)$eventId,
    'soldTickets' => (int)($soldRow['paid_sold'] ?? 0),
    'vipPassCount' => (int)($soldRow['vip_passes'] ?? 0),
    'totalRevenue' => event_paid_revenue_cents($pdo, $eventId) / 100,
    'totalCapacity' => (int)$ticketRow['total_capacity'],
    'attendeeTotal' => (int)($attendeeStats['total'] ?? 0),
    'checkedInCount' => (int)($attendeeStats['checkedIn'] ?? 0),
  ];
}

/**
 * Bulk dashboard stats for organizer events — revenue from paid orders, not list prices.
 * VIP invite passes are excluded from soldTickets / totalRevenue (shown separately as vipPassCount).
 *
 * @param list<int> $eventIds
 * @return array<string, array<string, mixed>>
 */
function organizer_event_stats_map(PDO $pdo, array $eventIds): array {
  $eventIds = array_values(array_unique(array_filter(array_map('intval', $eventIds), static fn (int $id) => $id > 0)));
  if ($eventIds === []) {
    return [];
  }

  ensure_order_bank_transfer_columns($pdo);
  $placeholders = implode(',', array_fill(0, count($eventIds), '?'));

  $revenueByEvent = [];
  $revStmt = $pdo->prepare(
    "SELECT o.event_id, COALESCE(SUM(o.total_amount_cents), 0) AS revenue_cents
     FROM orders o
     WHERE o.event_id IN ($placeholders)
       AND o.status = 'paid'
       AND " . sql_order_excludes_vip_invite('o') . "
       AND EXISTS (SELECT 1 FROM attendees a WHERE a.order_id = o.id)
     GROUP BY o.event_id"
  );
  $revStmt->execute($eventIds);
  while ($row = $revStmt->fetch()) {
    $revenueByEvent[(int)$row['event_id']] = (int)$row['revenue_cents'];
  }

  $ticketByEvent = [];
  $ticketStmt = $pdo->prepare(
    "SELECT event_id, COALESCE(SUM(quantity), 0) AS total_capacity
     FROM tickets
     WHERE event_id IN ($placeholders)
     GROUP BY event_id"
  );
  $ticketStmt->execute($eventIds);
  while ($row = $ticketStmt->fetch()) {
    $ticketByEvent[(int)$row['event_id']] = [
      'totalCapacity' => (int)$row['total_capacity'],
    ];
  }

  $attendeeByEvent = [];
  $attStmt = $pdo->prepare(
    "SELECT a.event_id,
            COUNT(*) AS attendee_total,
            SUM(CASE WHEN a.checked_in_at IS NOT NULL THEN 1 ELSE 0 END) AS checked_in_count,
            SUM(CASE WHEN " . sql_order_excludes_vip_invite('o') . " THEN 1 ELSE 0 END) AS paid_sold,
            SUM(CASE WHEN COALESCE(o.payment_method, '') = 'vip_invite' THEN 1 ELSE 0 END) AS vip_passes
     FROM attendees a
     INNER JOIN orders o ON o.id = a.order_id
     WHERE a.event_id IN ($placeholders)
     GROUP BY a.event_id"
  );
  $attStmt->execute($eventIds);
  while ($row = $attStmt->fetch()) {
    $attendeeByEvent[(int)$row['event_id']] = [
      'attendeeTotal' => (int)$row['attendee_total'],
      'checkedInCount' => (int)$row['checked_in_count'],
      'paidSold' => (int)$row['paid_sold'],
      'vipPassCount' => (int)$row['vip_passes'],
    ];
  }

  $map = [];
  foreach ($eventIds as $eventId) {
    $tickets = $ticketByEvent[$eventId] ?? ['totalCapacity' => 0];
    $attendees = $attendeeByEvent[$eventId] ?? [
      'attendeeTotal' => 0,
      'checkedInCount' => 0,
      'paidSold' => 0,
      'vipPassCount' => 0,
    ];
    $map[(string)$eventId] = [
      'eventId' => (string)$eventId,
      'soldTickets' => (int)$attendees['paidSold'],
      'vipPassCount' => (int)$attendees['vipPassCount'],
      'totalRevenue' => ((int)($revenueByEvent[$eventId] ?? 0)) / 100,
      'totalCapacity' => (int)$tickets['totalCapacity'],
      'attendeeTotal' => (int)$attendees['attendeeTotal'],
      'checkedInCount' => (int)$attendees['checkedInCount'],
    ];
  }

  return $map;
}

function organizer_earnings_api_shape(PDO $pdo, int $organizerUserId): array {
  ensure_finance_tables($pdo);
  ensure_order_bank_transfer_columns($pdo);
  $totals = organizer_earnings_totals($pdo, $organizerUserId);

  $payoutStmt = $pdo->prepare(
    "SELECT COALESCE(SUM(total_amount_cents), 0) AS paid_cents
     FROM payouts
     WHERE organizer_id = ? AND status IN ('processing', 'completed')"
  );
  $payoutStmt->execute([$organizerUserId]);
  $paidOutCents = (int)(($payoutStmt->fetch()['paid_cents'] ?? 0));

  $grossCents = (int)($totals['grossCents'] ?? 0);
  $feeCents = (int)($totals['feeCents'] ?? 0);
  $netCents = (int)($totals['netCents'] ?? 0);

  return [
    'grossRevenue' => $grossCents / 100,
    'platformFees' => $feeCents / 100,
    'netEarnings' => $netCents / 100,
    'paidOut' => $paidOutCents / 100,
    'availableBalance' => max(0, $netCents - $paidOutCents) / 100,
  ];
}

// ---- Events ----
if ($path === '/events' && $method === 'GET') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ownerIds = organizer_accessible_owner_ids($pdo, $uid);
  $placeholders = implode(',', array_fill(0, count($ownerIds), '?'));
  $stmt = $pdo->prepare("SELECT * FROM events WHERE organizer_user_id IN ($placeholders) ORDER BY created_at DESC");
  $stmt->execute($ownerIds);
  $events = [];
  while ($row = $stmt->fetch()) {
    $events[] = [
      'id' => (string)$row['id'],
      'slug' => $row['slug'],
      'organizerId' => (string)$row['organizer_user_id'],
      'title' => $row['title'],
      'description' => $row['description'],
      'date' => gmdate('c', strtotime($row['event_date'])),
      'location' => $row['location'],
      'bannerUrl' => $row['banner_url'],
      'templateId' => $row['template_id'],
      'customization' => json_decode($row['customization_json'], true),
      'status' => $row['status'],
      'createdAt' => gmdate('c', strtotime($row['created_at'])),
    ];
  }
  json_response(200, ['events' => $events]);
}

if ($path === '/events' && $method === 'POST') {
  $uid = require_organizer_user_id();
  $body = read_json_body();

  $requestedSlug = trim((string)($body['slug'] ?? ''));
  $title = trim((string)($body['title'] ?? ''));
  $description = trim((string)($body['description'] ?? ''));
  $date = (string)($body['date'] ?? '');
  $location = trim((string)($body['location'] ?? ''));
  $bannerUrl = (string)($body['bannerUrl'] ?? '');
  $templateId = (string)($body['templateId'] ?? 'template-2');
  $tickets = $body['tickets'] ?? [];

  if ($title === '' || strlen($title) < 3) json_response(400, ['error' => 'invalid_title']);
  if ($description === '' || strlen($description) < 10) json_response(400, ['error' => 'invalid_description']);
  if ($date === '') json_response(400, ['error' => 'invalid_date']);
  if ($location === '') json_response(400, ['error' => 'invalid_location']);
  if (!is_array($tickets) || count($tickets) < 1) json_response(400, ['error' => 'invalid_tickets']);

  $customization = $body['customization'] ?? null;
  if (!is_array($customization)) {
    $customization = [
      'primaryColor' => '#4f46e5',
      'secondaryColor' => '#10b981',
      'fontFamily' => 'Inter',
      'heroText' => $title,
      'heroSubtext' => mb_substr($description, 0, 100),
      'layout' => 'standard',
    ];
  }
  if (array_key_exists('studentFormUrl', $customization)) {
    $customization = apply_student_form_url($customization, $customization['studentFormUrl']);
  }

  $pdo = db();
  $eventOwnerId = resolve_event_owner_for_create($pdo, $uid);
  if ($eventOwnerId !== $uid) {
    $teamRole = organizer_team_role_for_owner($pdo, $uid, $eventOwnerId);
    if ($teamRole === null || organizer_role_rank($teamRole) < organizer_role_rank('editor')) {
      json_response(403, ['error' => 'forbidden']);
    }
  }
  assert_organizer_can_sell_paid_ticket_list($pdo, $eventOwnerId, $tickets);
  $baseSlug = $requestedSlug !== '' ? slugify($requestedSlug) : slugify($title);
  $slug = unique_slug($pdo, $baseSlug);
  ensure_registration_columns($pdo);
  ensure_ticket_active_column($pdo);
  $pdo->beginTransaction();
  try {
    $ins = $pdo->prepare('INSERT INTO events (organizer_user_id, slug, title, description, event_date, location, banner_url, template_id, customization_json, status, event_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute([
      $eventOwnerId,
      $slug,
      $title,
      $description,
      date('Y-m-d H:i:s', strtotime($date)),
      $location,
      $bannerUrl !== '' ? $bannerUrl : 'https://picsum.photos/seed/' . time() . '/1200/600',
      $templateId,
      json_encode($customization, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
      'published',
      'approved',
    ]);
    $eventId = (int)$pdo->lastInsertId();

    $ticketIns = $pdo->prepare(
      'INSERT INTO tickets (event_id, name, price_cents, quantity, sold, description, early_bird_price_cents, early_bird_end_at, early_bird_limit, early_bird_sold, bulk_offers_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
    );
    ensure_ticket_early_bird_columns($pdo);
    foreach ($tickets as $t) {
      if (!is_array($t)) continue;
      $name = trim((string)($t['name'] ?? ''));
      $price = (float)($t['price'] ?? 0);
      $quantity = (int)($t['quantity'] ?? 0);
      $desc = isset($t['description']) ? (string)$t['description'] : null;
      if ($name === '' || $quantity < 1) {
        throw new Exception('invalid_ticket');
      }
      $earlyBird = parse_early_bird_fields_from_body($t);
      validate_ticket_early_bird($price, $earlyBird, $quantity);
      $bulkOffers = parse_bulk_offers_from_body($t);
      validate_ticket_bulk_offers($price, $bulkOffers);
      $registration = parse_ticket_registration_settings($t, $price);
      [$ebPriceCents, $ebEndAt, $ebLimit] = ticket_early_bird_db_values($earlyBird);
      $ticketIns->execute([
        $eventId,
        $name,
        (int)round($price * 100),
        $quantity,
        0,
        $desc,
        $ebPriceCents,
        $ebEndAt,
        $ebLimit,
        bulk_offers_json_from_list($bulkOffers),
      ]);
      $createdTicketId = (int)$pdo->lastInsertId();
      save_ticket_registration_settings($pdo, $createdTicketId, $registration);
      save_ticket_active($pdo, $createdTicketId, parse_ticket_is_active($t));
    }

    write_log($pdo, $uid, 'organizer', 'event.created', 'event', (string)$eventId, ['title' => $title]);

    $customDomain = '';
    if (is_array($customization) && !empty($customization['customDomain'])) {
      $customDomain = (string)$customization['customDomain'];
    }
    if ($customDomain !== '') {
      sync_event_custom_domain($pdo, $eventId, $customDomain);
      if (vercel_domain_credentials() !== null) {
        vercel_add_project_domain(normalize_event_hostname($customDomain));
      }
    }

    $pdo->commit();
  } catch (Exception $e) {
    $pdo->rollBack();
    json_response(400, ['error' => 'event_create_failed']);
  }

  json_response(201, ['eventId' => (string)$eventId, 'slug' => $slug]);
}

if (preg_match('#^/events/(\\d+)/duplicate$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];

  $pdo = db();
  $stmt = $pdo->prepare('SELECT * FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $ticketsStmt = $pdo->prepare(
    'SELECT * FROM tickets WHERE event_id = ? ORDER BY id ASC'
  );
  $ticketsStmt->execute([$eventId]);
  $sourceTickets = $ticketsStmt->fetchAll();

  $baseSlug = slugify($row['slug'] . '-copy');
  $newSlug = unique_slug($pdo, $baseSlug);
  $newTitle = $row['title'] . ' (Copy)';

  $customizationCopy = json_decode((string)$row['customization_json'], true);
  if (!is_array($customizationCopy)) $customizationCopy = [];
  unset($customizationCopy['customDomain'], $customizationCopy['dnsConfigured']);

  ensure_registration_columns($pdo);
  $pdo->beginTransaction();
  try {
    ensure_events_custom_domain_column($pdo);
    $ins = $pdo->prepare('INSERT INTO events (organizer_user_id, slug, title, description, event_date, location, banner_url, template_id, customization_json, status, event_status, custom_domain) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute([
      $uid,
      $newSlug,
      $newTitle,
      $row['description'],
      $row['event_date'],
      $row['location'],
      $row['banner_url'],
      $row['template_id'],
      json_encode($customizationCopy, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
      'draft',
      'pending',
      null,
    ]);
    $newEventId = (int)$pdo->lastInsertId();

    ensure_ticket_early_bird_columns($pdo);
    ensure_ticket_active_column($pdo);
    $insTicket = $pdo->prepare(
      'INSERT INTO tickets (event_id, name, price_cents, quantity, sold, description, early_bird_price_cents, early_bird_end_at, early_bird_limit, early_bird_sold, bulk_offers_json)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?)'
    );
    foreach ($sourceTickets as $t) {
      $insTicket->execute([
        $newEventId,
        $t['name'],
        (int)$t['price_cents'],
        (int)$t['quantity'],
        $t['description'],
        $t['early_bird_price_cents'] ?? null,
        $t['early_bird_end_at'] ?? null,
        $t['early_bird_limit'] ?? null,
        $t['bulk_offers_json'] ?? null,
      ]);
      $copiedId = (int)$pdo->lastInsertId();
      save_ticket_registration_settings($pdo, $copiedId, [
        'requiresApproval' => ticket_requires_approval($t),
        'questions' => ticket_questions_from_row($t),
      ]);
      save_ticket_active($pdo, $copiedId, ticket_is_active($t));
    }
    $pdo->commit();
  } catch (Exception $e) {
    $pdo->rollBack();
    json_response(400, ['error' => 'event_duplicate_failed']);
  }

  json_response(201, ['eventId' => (string)$newEventId, 'slug' => $newSlug]);
}

// Domain setup metadata (public)
if ($path === '/domain/config' && $method === 'GET') {
  $creds = vercel_domain_credentials();
  json_response(200, [
    'cnameTarget' => domain_cname_target(),
    'apexIp' => domain_apex_ip(),
    'platformHosts' => domain_platform_hosts(),
    'vercelAutoProvision' => $creds !== null,
    'docsUrl' => 'https://vercel.com/docs/projects/domains/add-a-domain',
  ]);
}

// Public runtime config for the SPA (keys safe to expose in browser)
if ($path === '/public/config' && $method === 'GET') {
  $mapsKey = trim((string)(getenv('GOOGLE_MAPS_API_KEY') ?: getenv('VITE_GOOGLE_MAPS_API_KEY') ?: ''));
  $googleClientId = google_oauth_client_id();
  json_response(200, [
    'googleMapsApiKey' => $mapsKey,
    'googleMapsConfigured' => $mapsKey !== '',
    'googleOAuthClientId' => $googleClientId,
    'googleAuthConfigured' => $googleClientId !== '',
    'appBaseUrl' => canonical_public_app_origin(app_base_url()),
  ]);
}

// Resolve custom hostname → event slug (+ optional /tmb, /cc path aliases)
if (preg_match('#^/events/by-host/(.+)$#', $path, $m) && $method === 'GET') {
  $host = normalize_event_hostname(urldecode($m[1]));
  if ($host === '' || is_reserved_platform_host($host)) {
    json_response(404, ['error' => 'host_not_mapped']);
  }
  $map = lookup_host_event_map(db(), $host);
  if ($map === null) json_response(404, ['error' => 'host_not_mapped']);
  $alias = strtolower(trim((string)($_GET['path'] ?? ''), '/'));
  $slug = $map['slug'];
  if ($alias !== '' && isset($map['paths'][$alias])) {
    $slug = $map['paths'][$alias];
  }
  json_response(200, [
    'host' => $host,
    'slug' => $slug,
    'path' => '/e/' . $slug,
    'paths' => $map['paths'],
  ]);
}

// Public published events list
if ($path === '/public/events' && $method === 'GET') {
  $limit = min(24, max(1, (int)($_GET['limit'] ?? 12)));
  $pdo = db();
  $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  $sql = "SELECT * FROM events WHERE status = 'published' AND COALESCE(event_status, 'approved') = 'approved' ORDER BY created_at DESC LIMIT " . (int)$limit;
  if ($driver === 'mysql') {
    $sql = "SELECT * FROM events WHERE status = 'published' AND event_status = 'approved' ORDER BY created_at DESC LIMIT " . (int)$limit;
  }
  $stmt = $pdo->query($sql);
  $events = [];
  while ($row = $stmt->fetch()) {
    if (event_private_access_enabled($row)) continue;
    $events[] = map_public_event_row($row, $pdo);
  }
  json_response(200, ['events' => $events]);
}

// Public event details (organizer/admin can view drafts)
if (preg_match('#^/events/(\\d+)$#', $path, $m) && $method === 'GET') {
  $eventId = (int)$m[1];
  $pdo = db();
  $row = load_event_row_or_404($pdo, $eventId);
  if (!can_view_event_row($row, current_user_id())) json_response(404, ['error' => 'event_not_found']);

  // Private events: organizers see full payload; public needs a valid access token/code.
  if (event_private_access_enabled($row) && !viewer_has_event_access($pdo, $row)) {
    $code = trim((string)($_GET['code'] ?? ''));
    if ($code !== '') {
      $unlocked = try_unlock_event_access($pdo, $row, $code, true);
      if (!empty($unlocked['ok'])) {
        json_response(200, [
          'event' => map_public_event_row($row, $pdo),
          'accessToken' => $unlocked['token'] ?? null,
          'accessRequired' => false,
        ]);
      }
    }
    json_response(200, [
      'event' => map_private_event_stub($row),
      'accessRequired' => true,
    ]);
  }

  json_response(200, ['event' => map_public_event_row($row, $pdo), 'accessRequired' => false]);
}

// Public by slug
if (preg_match('#^/events/slug/([a-z0-9-]+)$#', $path, $m) && $method === 'GET') {
  $slug = $m[1];
  $pdo = db();
  $stmt = $pdo->prepare('SELECT * FROM events WHERE slug = ? LIMIT 1');
  $stmt->execute([$slug]);
  $row = $stmt->fetch();
  if (!$row || !is_event_publicly_visible($row)) json_response(404, ['error' => 'event_not_found']);

  if (event_private_access_enabled($row) && !viewer_has_event_access($pdo, $row)) {
    $code = trim((string)($_GET['code'] ?? ''));
    if ($code !== '') {
      $unlocked = try_unlock_event_access($pdo, $row, $code, true);
      if (!empty($unlocked['ok'])) {
        json_response(200, [
          'event' => map_public_event_row($row, $pdo),
          'accessToken' => $unlocked['token'] ?? null,
          'accessRequired' => false,
        ]);
      }
    }
    json_response(200, [
      'event' => map_private_event_stub($row),
      'accessRequired' => true,
    ]);
  }

  json_response(200, ['event' => map_public_event_row($row, $pdo), 'accessRequired' => false]);
}

// Organizer: update slug
if (preg_match('#^/events/(\\d+)/slug$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $newSlugRaw = trim((string)($body['slug'] ?? ''));
  if ($newSlugRaw === '') json_response(400, ['error' => 'invalid_slug']);
  $newSlug = slugify($newSlugRaw);

  $pdo = db();
  $stmt = $pdo->prepare('SELECT id, organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $stmt2 = $pdo->prepare('SELECT id FROM events WHERE slug = ? AND id <> ? LIMIT 1');
  $stmt2->execute([$newSlug, $eventId]);
  if ($stmt2->fetch()) json_response(409, ['error' => 'slug_taken']);

  $upd = $pdo->prepare('UPDATE events SET slug = ? WHERE id = ?');
  $upd->execute([$newSlug, $eventId]);
  json_response(200, ['slug' => $newSlug]);
}

// Organizer: custom domain management
if (preg_match('#^/events/(\\d+)/domain$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  $row = load_event_row_or_404($pdo, $eventId);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  try {
    ensure_events_custom_domain_column($pdo);
    $customization = event_customization_array($row);
    $domain = trim((string)($row['custom_domain'] ?? ''));
    if ($domain === '') $domain = normalize_event_hostname((string)($customization['customDomain'] ?? ''));
    $domainPath = event_row_domain_path($row);
    $dns = $domain !== '' ? domain_dns_instructions($domain) : null;
    $vercel = $domain !== '' ? vercel_get_project_domain($domain) : ['ok' => false, 'skipped' => true];
    $publicUrl = null;
    if ($domain !== '') {
      $publicUrl = 'https://' . $domain . ($domainPath ? ('/' . $domainPath) : '');
    }

    json_response(200, [
      'customDomain' => $domain !== '' ? $domain : null,
      'customDomainPath' => $domainPath,
      'publicUrl' => $publicUrl,
      'defaultUrl' => '/e/' . $row['slug'],
      'dns' => $dns,
      'vercel' => $vercel,
      'cnameTarget' => domain_cname_target(),
      'apexIp' => domain_apex_ip(),
    ]);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] domain GET failed event=%d: %s', $eventId, $e->getMessage()));
    json_response(500, [
      'error' => 'domain_load_failed',
      'message' => 'Could not load custom domain settings. Please try again in a moment.',
      'requestId' => request_id(),
      'debug' => is_debug_mode_enabled() ? $e->getMessage() : null,
    ]);
  }
}

if (preg_match('#^/events/(\\d+)/domain$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $domainRaw = trim((string)($body['domain'] ?? ''));
  if ($domainRaw === '') json_response(400, ['error' => 'invalid_domain']);
  $pathRaw = array_key_exists('path', $body) ? trim((string)$body['path']) : null;

  // Allow pasting "tickets.example.com/cc" into the domain field.
  $domainRaw = preg_replace('#^https?://#i', '', $domainRaw) ?? $domainRaw;
  // Use ~ delimiters: # appears in the character class and would end the pattern early.
  if (($pathRaw === null || $pathRaw === '') && preg_match('~^([^/?#]+)/([a-z0-9][a-z0-9-]{0,30}[a-z0-9]?)$~i', $domainRaw, $dm)) {
    $domainRaw = $dm[1];
    $pathRaw = $dm[2];
  }

  $pdo = db();
  $row = load_event_row_or_404($pdo, $eventId);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $domain = normalize_event_hostname($domainRaw);
  if (!is_valid_event_hostname($domain)) json_response(400, ['error' => 'invalid_domain', 'message' => 'Enter a valid domain like tickets.yourbrand.com']);
  if (is_reserved_platform_host($domain)) json_response(400, ['error' => 'domain_reserved']);

  try {
    $pathToSave = ($pathRaw !== null && $pathRaw !== '') ? $pathRaw : null;
    sync_event_custom_domain($pdo, $eventId, $domain, $pathToSave);
    $vercel = vercel_add_project_domain($domain);
    $dns = domain_dns_instructions($domain);
    $fresh = load_event_row_or_404($pdo, $eventId);
    $domainPath = event_row_domain_path($fresh);
    $publicUrl = 'https://' . $domain . ($domainPath ? ('/' . $domainPath) : '');

    json_response(200, [
      'ok' => true,
      'customDomain' => $domain,
      'customDomainPath' => $domainPath,
      'publicUrl' => $publicUrl,
      'dns' => $dns,
      'vercel' => $vercel,
    ]);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] domain connect failed event=%d: %s', $eventId, $e->getMessage()));
    json_response(500, [
      'error' => 'domain_connect_failed',
      'message' => 'Could not connect this domain path. Please try again, or use a different path like tmb or cc.',
      'requestId' => request_id(),
      'debug' => is_debug_mode_enabled() ? $e->getMessage() : null,
    ]);
  }
}

if (preg_match('#^/events/(\\d+)/domain$#', $path, $m) && $method === 'DELETE') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  $row = load_event_row_or_404($pdo, $eventId);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');
  sync_event_custom_domain($pdo, $eventId, null);
  json_response(200, ['ok' => true, 'customDomain' => null]);
}

if (preg_match('#^/events/(\\d+)/domain/verify$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  $row = load_event_row_or_404($pdo, $eventId);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');
  $customization = event_customization_array($row);
  $domain = trim((string)($row['custom_domain'] ?? ''));
  if ($domain === '') {
    $domain = normalize_event_hostname((string)($customization['customDomain'] ?? ''));
  }
  if ($domain === '') json_response(400, ['error' => 'domain_not_set']);

  try {
    $vercel = vercel_get_project_domain($domain);
    $dnsOk = false;
    $records = @dns_get_record($domain, DNS_CNAME);
    if (is_array($records)) {
      foreach ($records as $rec) {
        $val = strtolower((string)($rec['target'] ?? ''));
        if (domain_cname_points_to_platform($val)) {
          $dnsOk = true;
          break;
        }
      }
    }
    if (!$dnsOk) {
      $aRecords = @dns_get_record($domain, DNS_A);
      if (is_array($aRecords)) {
        foreach ($aRecords as $rec) {
          if ((string)($rec['ip'] ?? '') === domain_apex_ip()) {
            $dnsOk = true;
            break;
          }
        }
      }
    }

    if ($vercel['verified'] ?? false) {
      $customization['dnsConfigured'] = true;
      $pdo->prepare('UPDATE events SET customization_json = ? WHERE id = ?')->execute([
        encode_event_customization($customization),
        $eventId,
      ]);
    }

    $platformVerified = (bool)($vercel['verified'] ?? false);
    $platformSkipped = (bool)($vercel['skipped'] ?? false);
    $configured = $platformVerified || ($platformSkipped && $dnsOk);

    json_response(200, [
      'dnsDetected' => $dnsOk,
      'vercel' => $vercel,
      'configured' => $configured,
      'platformVerified' => $platformVerified,
    ]);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] domain verify failed event=%d: %s', $eventId, $e->getMessage()));
    json_response(500, [
      'error' => 'domain_verify_failed',
      'message' => 'Could not check DNS for this domain. Please try again in a moment.',
      'requestId' => request_id(),
      'debug' => is_debug_mode_enabled() ? $e->getMessage() : null,
    ]);
  }
}

// Organizer: publish/unpublish/cancel own event
if (preg_match('#^/events/(\\d+)/status$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $status = (string)($body['status'] ?? '');
  if (!in_array($status, ['draft', 'published', 'cancelled'], true)) {
    json_response(400, ['error' => 'invalid_status']);
  }

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $upd = $pdo->prepare('UPDATE events SET status = ? WHERE id = ?');
  $upd->execute([$status, $eventId]);
  write_log($pdo, $uid, 'organizer', 'event.status_changed', 'event', (string)$eventId, ['status' => $status]);
  json_response(200, ['ok' => true, 'status' => $status]);
}

if (preg_match('#^/events/(\\d+)/branding$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  $row = load_event_row_or_404($pdo, $eventId);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $customization = json_decode((string)$row['customization_json'], true);
  if (!is_array($customization)) $customization = [];

  $themeId = trim((string)($body['themeId'] ?? ''));
  if ($themeId !== '' && is_event_theme_id($themeId)) {
    $theme = event_theme_catalog()[$themeId];
    $customization['themeId'] = $themeId;
    $customization['primaryColor'] = $theme['primary'];
    $customization['secondaryColor'] = $theme['secondary'];
  }

  // Explicit landing design overrides (applied after theme defaults so custom
  // colour/style/font/display chosen by the organizer always win).
  if (array_key_exists('primaryColor', $body)) {
    $primaryColor = strtolower(trim((string)$body['primaryColor']));
    if (preg_match('/^#([0-9a-f]{6})$/', $primaryColor)) {
      $customization['primaryColor'] = $primaryColor;
    }
  }
  if (array_key_exists('secondaryColor', $body)) {
    $secondaryColor = strtolower(trim((string)$body['secondaryColor']));
    if (preg_match('/^#([0-9a-f]{6})$/', $secondaryColor)) {
      $customization['secondaryColor'] = $secondaryColor;
    }
  }
  $allowedFonts = [
    'fraunces',
    'playfair',
    'sora',
    'space-grotesk',
    'dm-serif',
    'poppins',
    'manrope',
    'outfit',
    'figtree',
    'libre-baskerville',
    'archivo',
    'raleway',
    'rubik',
    'syne',
    'instrument-serif',
  ];
  if (array_key_exists('fontFamily', $body)) {
    $fontFamily = trim((string)$body['fontFamily']);
    if (in_array($fontFamily, $allowedFonts, true)) {
      $customization['fontFamily'] = $fontFamily;
    }
  }
  if (array_key_exists('displayMode', $body)) {
    $displayMode = trim((string)$body['displayMode']);
    if (in_array($displayMode, ['auto', 'light', 'dark'], true)) {
      $customization['displayMode'] = $displayMode;
    }
  }
  if (array_key_exists('landingStyle', $body)) {
    $landingStyle = trim((string)$body['landingStyle']);
    if (in_array($landingStyle, ['glass', 'minimal', 'bold'], true)) {
      $customization['landingStyle'] = $landingStyle;
    }
  }
  foreach (['buttonColor', 'headingColor', 'bodyTextColor', 'mutedTextColor', 'pageBackgroundColor', 'surfaceColor', 'surfaceMutedColor', 'borderColor', 'headerBgColor', 'footerBgColor', 'h2Color', 'h3Color', 'buttonTextColor', 'iconColor', 'linkColor', 'bannerOutlineColor', 'buttonOutlineColor'] as $deepColorKey) {
    if (!array_key_exists($deepColorKey, $body)) {
      continue;
    }
    $raw = $body[$deepColorKey];
    if ($raw === null || $raw === '') {
      unset($customization[$deepColorKey]);
      continue;
    }
    $hex = strtolower(trim((string)$raw));
    if (preg_match('/^#([0-9a-f]{6})$/', $hex)) {
      $customization[$deepColorKey] = $hex;
    }
  }
  foreach ([
    'h1FontFamily',
    'h2FontFamily',
    'h3FontFamily',
    'bodyFontFamily',
    'buttonFontFamily',
  ] as $roleFontKey) {
    if (!array_key_exists($roleFontKey, $body)) {
      continue;
    }
    $raw = $body[$roleFontKey];
    if ($raw === null || $raw === '') {
      unset($customization[$roleFontKey]);
      continue;
    }
    $fontFamily = trim((string)$raw);
    if (in_array($fontFamily, $allowedFonts, true)) {
      $customization[$roleFontKey] = $fontFamily;
    }
  }
  foreach ([
    'h1FontSize' => [20, 96],
    'h2FontSize' => [14, 64],
    'bodyFontSize' => [12, 28],
    'smallFontSize' => [10, 20],
    'h1FontSizeMobile' => [16, 72],
    'h2FontSizeMobile' => [12, 48],
    'h3FontSize' => [10, 40],
    'h3FontSizeMobile' => [10, 32],
    'bodyFontSizeMobile' => [11, 24],
    'buttonFontSize' => [10, 28],
    'buttonFontSizeMobile' => [10, 24],
    'bannerOutlineWidth' => [0, 24],
    'buttonRadius' => [0, 999],
    'buttonOutlineWidth' => [0, 12],
  ] as $fontSizeKey => $fontSizeRange) {
    if (!array_key_exists($fontSizeKey, $body)) {
      continue;
    }
    $raw = $body[$fontSizeKey];
    if ($raw === null || $raw === '') {
      unset($customization[$fontSizeKey]);
      continue;
    }
    if (!is_numeric($raw)) {
      continue;
    }
    $px = (int)round((float)$raw);
    if ($px >= $fontSizeRange[0] && $px <= $fontSizeRange[1]) {
      $customization[$fontSizeKey] = $px;
    }
  }
  foreach ([
    'h1Bold',
    'h1Italic',
    'h1Underline',
    'h2Bold',
    'h2Italic',
    'h2Underline',
    'bodyBold',
    'bodyItalic',
    'bodyUnderline',
    'smallBold',
    'smallItalic',
    'smallUnderline',
    'h3Bold',
    'h3Italic',
    'h3Underline',
    'buttonTextBold',
    'buttonTextItalic',
    'buttonTextUnderline',
  ] as $typeStyleKey) {
    if (!array_key_exists($typeStyleKey, $body)) {
      continue;
    }
    $raw = $body[$typeStyleKey];
    if ($raw === null || $raw === '') {
      unset($customization[$typeStyleKey]);
      continue;
    }
    $customization[$typeStyleKey] = (bool)$raw;
  }
  if (array_key_exists('buttonShadow', $body)) {
    $rawShadow = $body['buttonShadow'];
    if ($rawShadow === null || $rawShadow === '') {
      unset($customization['buttonShadow']);
    } else {
      $shadow = trim((string)$rawShadow);
      if (in_array($shadow, ['none', 'soft', 'medium', 'strong'], true)) {
        $customization['buttonShadow'] = $shadow;
      }
    }
  }
  if (array_key_exists('eventCategory', $body)) {
    $eventCategory = trim((string)$body['eventCategory']);
    $allowedCategories = ['default', 'music', 'sports', 'business', 'arts', 'wellness', 'nightlife', 'tech'];
    if (in_array($eventCategory, $allowedCategories, true)) {
      $customization['eventCategory'] = $eventCategory;
    }
  }
  if (array_key_exists('scheduleTba', $body)) {
    $customization['scheduleTba'] = (bool)$body['scheduleTba'];
  }
  if (array_key_exists('locationTba', $body)) {
    $customization['locationTba'] = (bool)$body['locationTba'];
  }
  if (array_key_exists('locationMode', $body)) {
    $locationMode = trim((string)$body['locationMode']);
    if ($locationMode === 'physical' || $locationMode === 'online') {
      $customization['locationMode'] = $locationMode;
    }
  }
  if (array_key_exists('onlinePlatform', $body)) {
    $rawPlatform = $body['onlinePlatform'];
    if ($rawPlatform === null || $rawPlatform === '') {
      unset($customization['onlinePlatform']);
    } else {
      $platform = trim((string)$rawPlatform);
      $allowedPlatforms = ['google_meet', 'zoom', 'youtube', 'other'];
      if (in_array($platform, $allowedPlatforms, true)) {
        $customization['onlinePlatform'] = $platform;
      }
    }
  }
  if (array_key_exists('onlineUrl', $body)) {
    $rawUrl = $body['onlineUrl'];
    if ($rawUrl === null || $rawUrl === '') {
      unset($customization['onlineUrl']);
    } else {
      $onlineUrl = trim((string)$rawUrl);
      if ($onlineUrl !== '' && filter_var($onlineUrl, FILTER_VALIDATE_URL) && preg_match('#^https?://#i', $onlineUrl)) {
        $customization['onlineUrl'] = mb_substr($onlineUrl, 0, 500);
      } else {
        json_response(400, [
          'error' => 'invalid_online_url',
          'message' => 'Enter a valid meeting or stream link (https://…).',
        ]);
      }
    }
  }
  if (!empty($customization['locationTba'])) {
    $customization['locationMode'] = 'physical';
    unset($customization['onlinePlatform'], $customization['onlineUrl']);
  } elseif (($customization['locationMode'] ?? 'physical') !== 'online') {
    unset($customization['onlinePlatform'], $customization['onlineUrl']);
  }
  if (($customization['locationMode'] ?? 'physical') === 'online') {
    $customization['locationTba'] = false;
  }
  if (array_key_exists('checkoutFields', $body)) {
    $customization['checkoutFields'] = normalize_checkout_fields($body['checkoutFields']);
  }
  if (array_key_exists('eventPolicyHtml', $body)) {
    $rawPolicy = (string)($body['eventPolicyHtml'] ?? '');
    // Allow basic formatting tags only; strip scripts/events.
    $clean = strip_tags($rawPolicy, '<p><br><br/><strong><b><em><i><u><ul><ol><li><h3><h4><a><span>');
    $clean = preg_replace('/\son\w+="[^"]*"/i', '', $clean) ?? $clean;
    $clean = preg_replace("/\son\w+='[^']*'/i", '', $clean) ?? $clean;
    $clean = preg_replace('/javascript:/i', '', $clean) ?? $clean;
    $clean = trim($clean);
    if ($clean === '') {
      unset($customization['eventPolicyHtml']);
    } else {
      $customization['eventPolicyHtml'] = mb_substr($clean, 0, 20000);
    }
  }
  if (array_key_exists('arenaGalleryImages', $body)) {
    $customization['arenaGalleryImages'] = normalize_arena_gallery_images($body['arenaGalleryImages']);
  }
  if (array_key_exists('allowBankTransfer', $body) || array_key_exists('paymentMethods', $body) || array_key_exists('allowPayhere', $body)) {
    $currentMethods = event_payment_methods_from_customization($customization);
    $wantPayhere = $currentMethods['payhere'];
    $wantBank = $currentMethods['bankTransfer'];

    if (array_key_exists('paymentMethods', $body) && is_array($body['paymentMethods'])) {
      if (array_key_exists('payhere', $body['paymentMethods'])) {
        $wantPayhere = (bool)$body['paymentMethods']['payhere'];
      }
      if (array_key_exists('bankTransfer', $body['paymentMethods'])) {
        $wantBank = (bool)$body['paymentMethods']['bankTransfer'];
      }
    }
    if (array_key_exists('allowPayhere', $body)) {
      $wantPayhere = (bool)$body['allowPayhere'];
    }
    if (array_key_exists('allowBankTransfer', $body)) {
      $wantBank = (bool)$body['allowBankTransfer'];
    }

    if (!$wantPayhere && !$wantBank) {
      json_response(400, [
        'error' => 'payment_method_required',
        'message' => 'Enable at least one payment method (PayHere or bank transfer) for paid tickets.',
      ]);
    }

    if ($wantBank) {
      $ownerId = (int)($row['organizer_user_id'] ?? 0);
      $profileRow = load_organizer_profile_row($pdo, $ownerId);
      if (!organizer_receiving_bank_complete($profileRow)) {
        json_response(400, [
          'error' => 'bank_account_required',
          'message' => 'Add your bank account details in Organization settings before enabling bank transfer for this event.',
        ]);
      }
    }

    $customization = apply_event_payment_methods_to_customization($customization, $wantPayhere, $wantBank);
  }

  if (array_key_exists('extraFee', $body)) {
    $sanitizedFee = sanitize_event_extra_fee_for_customization($body['extraFee']);
    if ($sanitizedFee === null) {
      unset($customization['extraFee']);
    } else {
      $customization['extraFee'] = $sanitizedFee;
    }
  }

  if (array_key_exists('bannerUrl', $body)) {
    $nextBanner = trim((string)$body['bannerUrl']);
    if ($nextBanner !== '') $row['banner_url'] = $nextBanner;
  }

  if (array_key_exists('title', $body)) {
    $title = trim((string)$body['title']);
    if (strlen($title) >= 3) $row['title'] = $title;
    else json_response(400, ['error' => 'invalid_title']);
  }
  if (array_key_exists('description', $body)) {
    $row['description'] = trim((string)$body['description']);
  }
  if (array_key_exists('location', $body)) {
    $location = trim((string)$body['location']);
    if ($location === '') json_response(400, ['error' => 'invalid_location']);
    $row['location'] = $location;
  }
  if (array_key_exists('date', $body)) {
    $date = trim((string)$body['date']);
    if ($date === '') json_response(400, ['error' => 'invalid_date']);
    $row['event_date'] = date('Y-m-d H:i:s', strtotime($date));
  }

  $templateId = trim((string)($body['templateId'] ?? ''));
  $allowedTemplates = ['template-2', 'template-5', 'template-6', 'template-7', 'template-8', 'template-10', 'template-11', 'template-12', 'template-13', 'template-14', 'template-canvas'];
  $legacyTemplates = ['template-1', 'template-3', 'template-4'];
  if ($templateId !== '' && in_array($templateId, $allowedTemplates, true)) {
    $row['template_id'] = $templateId;
  } elseif ($templateId !== '' && in_array($templateId, $legacyTemplates, true)) {
    $row['template_id'] = 'template-2';
  } elseif ($templateId === '' && $themeId !== '' && is_event_theme_id($themeId)) {
    // Only apply theme-catalog template when the client did not send a layout template.
    // Otherwise unknown/new layout IDs were silently overwritten to Showcase (template-2).
    $row['template_id'] = event_theme_catalog()[$themeId]['templateId'];
  }

  $customization['heroText'] = $row['title'];
  if (array_key_exists('heroSubtext', $body)) {
    // Organizer-provided short description wins (empty string clears it).
    $customization['heroSubtext'] = mb_substr(trim((string)$body['heroSubtext']), 0, 160);
  } elseif (empty($customization['heroSubtext']) && !empty($row['description'])) {
    // Backfill only when never set, so legacy events still show a subtitle.
    $customization['heroSubtext'] = mb_substr((string)$row['description'], 0, 100);
  }
  if (array_key_exists('pulseHeaderLinkLabel', $body)) {
    $label = mb_substr(trim((string)$body['pulseHeaderLinkLabel']), 0, 80);
    if ($label === '') unset($customization['pulseHeaderLinkLabel']);
    else $customization['pulseHeaderLinkLabel'] = $label;
  }
  if (array_key_exists('pulseHeaderLink', $body)) {
    $link = trim((string)$body['pulseHeaderLink']);
    if ($link === '') {
      unset($customization['pulseHeaderLink']);
    } elseif (preg_match('#^(https?:\/\/|\/)[^\s]+$#i', $link)) {
      $customization['pulseHeaderLink'] = mb_substr($link, 0, 500);
    } else {
      json_response(400, [
        'error' => 'invalid_pulse_header_link',
        'message' => 'Enter a valid link (https://… or a path starting with /).',
      ]);
    }
  }
  if (array_key_exists('studentFormUrl', $body)) {
    $customization = apply_student_form_url($customization, $body['studentFormUrl']);
  }

  $upd = $pdo->prepare(
    'UPDATE events SET title = ?, description = ?, event_date = ?, location = ?, banner_url = ?, template_id = ?, customization_json = ? WHERE id = ?'
  );
  $upd->execute([
    $row['title'],
    $row['description'],
    $row['event_date'],
    $row['location'],
    $row['banner_url'],
    $row['template_id'],
    json_encode($customization, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
    $eventId,
  ]);

  $fresh = load_event_row_or_404($pdo, $eventId);
  json_response(200, ['event' => map_public_event_row($fresh, $pdo)]);
}

if (preg_match('#^/events/(\\d+)/ticket-design$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();

  $templateId = trim((string)($body['templateId'] ?? 'classic'));
  $primary = trim((string)($body['primaryColor'] ?? '#4f46e5'));
  $accent = trim((string)($body['accentColor'] ?? '#10b981'));
  $badgeText = trim((string)($body['badgeText'] ?? 'VIP ACCESS'));
  $footerNote = trim((string)($body['footerNote'] ?? 'Please bring this ticket and a valid ID.'));

  $allowed = ['classic', 'midnight', 'sunset'];
  if (!in_array($templateId, $allowed, true)) json_response(400, ['error' => 'invalid_template']);
  if (!preg_match('/^#[0-9a-fA-F]{6}$/', $primary)) json_response(400, ['error' => 'invalid_primary_color']);
  if (!preg_match('/^#[0-9a-fA-F]{6}$/', $accent)) json_response(400, ['error' => 'invalid_accent_color']);
  if (mb_strlen($badgeText) > 40) json_response(400, ['error' => 'invalid_badge_text']);
  if (mb_strlen($footerNote) > 160) json_response(400, ['error' => 'invalid_footer_note']);

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id, customization_json FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $customization = json_decode((string)$row['customization_json'], true);
  if (!is_array($customization)) $customization = [];
  $customization['ticketPdfTemplateId'] = $templateId;
  $customization['ticketPdfPrimaryColor'] = strtolower($primary);
  $customization['ticketPdfAccentColor'] = strtolower($accent);
  $customization['ticketPdfBadgeText'] = $badgeText !== '' ? $badgeText : 'VIP ACCESS';
  $customization['ticketPdfFooterNote'] = $footerNote !== '' ? $footerNote : 'Please bring this ticket and a valid ID.';

  $upd = $pdo->prepare('UPDATE events SET customization_json = ? WHERE id = ?');
  $upd->execute([json_encode($customization, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), $eventId]);

  json_response(200, ['customization' => $customization]);
}

if (preg_match('#^/events/(\\d+)/stats$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  $row = load_event_row_or_404($pdo, $eventId);
  deny_unless_event_row_access($pdo, $row, $uid, 'viewer');
  json_response(200, ['stats' => event_stats_api_shape($pdo, $eventId)]);
}

if (preg_match('#^/events/(\\d+)/tickets$#', $path, $m) && $method === 'GET') {
  $eventId = (int)$m[1];
  $pdo = db();
  ensure_ticket_early_bird_columns($pdo);
  ensure_ticket_active_column($pdo);
  $row = load_event_row_or_404($pdo, $eventId);
  if (!can_view_event_row($row, current_user_id())) json_response(404, ['error' => 'event_not_found']);
  require_event_public_access($pdo, $row);
  $includeInactive = !empty($_GET['includeInactive']);
  $viewerId = current_user_id();
  $canManage = $viewerId !== null && user_can_access_event_row($pdo, $row, $viewerId, 'viewer');
  $stmt = $pdo->prepare('SELECT * FROM tickets WHERE event_id = ? ORDER BY id ASC');
  $stmt->execute([$eventId]);
  $tickets = [];
  while ($ticketRow = $stmt->fetch()) {
    if (!$includeInactive || !$canManage) {
      if (!ticket_is_active($ticketRow)) continue;
    }
    $tickets[] = ticket_to_api_shape($ticketRow);
  }
  json_response(200, ['tickets' => $tickets]);
}

if (preg_match('#^/events/(\\d+)/tickets$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();

  $name = trim((string)($body['name'] ?? ''));
  $price = (float)($body['price'] ?? 0);
  $quantity = (int)($body['quantity'] ?? 0);
  $description = isset($body['description']) ? trim((string)$body['description']) : null;

  if ($name === '') json_response(400, ['error' => 'invalid_ticket_name']);
  if ($price < 0) json_response(400, ['error' => 'invalid_ticket_price']);
  if ($quantity < 1) json_response(400, ['error' => 'invalid_ticket_quantity']);

  $pdo = db();
  ensure_ticket_early_bird_columns($pdo);
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');
  $earlyBird = parse_early_bird_fields_from_body($body);
  validate_ticket_early_bird($price, $earlyBird, $quantity);
  assert_organizer_can_sell_paid_tickets($pdo, (int)$row['organizer_user_id'], max($price, ($earlyBird['priceCents'] ?? 0) / 100));

  [$ebPriceCents, $ebEndAt, $ebLimit] = ticket_early_bird_db_values($earlyBird);
  $bulkOffers = parse_bulk_offers_from_body($body);
  validate_ticket_bulk_offers($price, $bulkOffers);
  $registration = parse_ticket_registration_settings($body, $price);
  $isActive = parse_ticket_is_active($body);
  ensure_registration_columns($pdo);
  ensure_ticket_active_column($pdo);
  $pdo->beginTransaction();
  $ins = $pdo->prepare(
    'INSERT INTO tickets (event_id, name, price_cents, quantity, sold, description, early_bird_price_cents, early_bird_end_at, early_bird_limit, early_bird_sold, bulk_offers_json)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?)'
  );
  $ins->execute([
    $eventId,
    $name,
    (int)round($price * 100),
    $quantity,
    $description !== '' ? $description : null,
    $ebPriceCents,
    $ebEndAt,
    $ebLimit,
    bulk_offers_json_from_list($bulkOffers),
  ]);
  $ticketId = (int)$pdo->lastInsertId();
  save_ticket_registration_settings($pdo, $ticketId, $registration);
  save_ticket_active($pdo, $ticketId, $isActive);
  $pdo->commit();

  $created = $pdo->prepare('SELECT * FROM tickets WHERE id = ? LIMIT 1');
  $created->execute([$ticketId]);
  json_response(201, ['ticket' => ticket_to_api_shape($created->fetch())]);
}

if (preg_match('#^/events/(\\d+)/tickets/(\\d+)$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $ticketId = (int)$m[2];
  $body = read_json_body();

  $name = trim((string)($body['name'] ?? ''));
  $price = (float)($body['price'] ?? 0);
  $quantity = (int)($body['quantity'] ?? 0);
  $description = isset($body['description']) ? trim((string)$body['description']) : null;

  if ($name === '') json_response(400, ['error' => 'invalid_ticket_name']);
  if ($price < 0) json_response(400, ['error' => 'invalid_ticket_price']);
  if ($quantity < 1) json_response(400, ['error' => 'invalid_ticket_quantity']);

  $pdo = db();
  ensure_ticket_early_bird_columns($pdo);
  $owner = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $owner->execute([$eventId]);
  $row = $owner->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $existing = $pdo->prepare('SELECT * FROM tickets WHERE id = ? AND event_id = ? LIMIT 1');
  $existing->execute([$ticketId, $eventId]);
  $ticket = $existing->fetch();
  if (!$ticket) json_response(404, ['error' => 'ticket_not_found']);
  if ($quantity < (int)$ticket['sold']) json_response(400, ['error' => 'quantity_below_sold']);
  $earlyBird = parse_early_bird_fields_from_body($body);
  validate_ticket_early_bird($price, $earlyBird, $quantity, (int)($ticket['early_bird_sold'] ?? 0));
  $bulkOffers = parse_bulk_offers_from_body($body);
  validate_ticket_bulk_offers($price, $bulkOffers);
  assert_organizer_can_sell_paid_tickets($pdo, (int)$row['organizer_user_id'], max($price, ($earlyBird['priceCents'] ?? 0) / 100));

  [$ebPriceCents, $ebEndAt, $ebLimit] = ticket_early_bird_db_values($earlyBird);
  $registration = parse_ticket_registration_settings($body, $price, $ticket);
  $isActive = parse_ticket_is_active($body, $ticket);
  ensure_registration_columns($pdo);
  ensure_ticket_active_column($pdo);
  $pdo->beginTransaction();
  $upd = $pdo->prepare(
    'UPDATE tickets SET name = ?, price_cents = ?, quantity = ?, description = ?, early_bird_price_cents = ?, early_bird_end_at = ?, early_bird_limit = ?, bulk_offers_json = ? WHERE id = ? AND event_id = ?'
  );
  $upd->execute([
    $name,
    (int)round($price * 100),
    $quantity,
    $description !== '' ? $description : null,
    $ebPriceCents,
    $ebEndAt,
    $ebLimit,
    bulk_offers_json_from_list($bulkOffers),
    $ticketId,
    $eventId,
  ]);
  save_ticket_registration_settings($pdo, $ticketId, $registration);
  save_ticket_active($pdo, $ticketId, $isActive);
  $pdo->commit();

  $updated = $pdo->prepare('SELECT * FROM tickets WHERE id = ? LIMIT 1');
  $updated->execute([$ticketId]);
  json_response(200, ['ticket' => ticket_to_api_shape($updated->fetch())]);
}

if (preg_match('#^/events/(\\d+)/tickets/(\\d+)/delete$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $ticketId = (int)$m[2];
  $pdo = db();

  $owner = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $owner->execute([$eventId]);
  $row = $owner->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $ticket = $pdo->prepare('SELECT sold FROM tickets WHERE id = ? AND event_id = ? LIMIT 1');
  $ticket->execute([$ticketId, $eventId]);
  $r = $ticket->fetch();
  if (!$r) json_response(404, ['error' => 'ticket_not_found']);
  if ((int)$r['sold'] > 0) json_response(400, ['error' => 'ticket_has_sales']);
  if (event_has_pending_registrations($pdo, $eventId, $ticketId)) {
    json_response(400, [
      'error' => 'ticket_has_requests',
      'message' => 'Approve or reject the waiting registrations for this ticket before you delete it.',
    ]);
  }

  $del = $pdo->prepare('DELETE FROM tickets WHERE id = ? AND event_id = ?');
  $del->execute([$ticketId, $eventId]);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/events/(\\d+)/tickets/(\\d+)/active$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $ticketId = (int)$m[2];
  $body = read_json_body();
  if (!array_key_exists('isActive', $body)) {
    json_response(400, ['error' => 'invalid_ticket_active', 'message' => 'Choose whether this ticket is on or off.']);
  }

  $pdo = db();
  $owner = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $owner->execute([$eventId]);
  $row = $owner->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $existing = $pdo->prepare('SELECT * FROM tickets WHERE id = ? AND event_id = ? LIMIT 1');
  $existing->execute([$ticketId, $eventId]);
  $ticket = $existing->fetch();
  if (!$ticket) json_response(404, ['error' => 'ticket_not_found']);

  require_ticket_active_column($pdo);
  save_ticket_active($pdo, $ticketId, !empty($body['isActive']));

  $updated = $pdo->prepare('SELECT * FROM tickets WHERE id = ? LIMIT 1');
  $updated->execute([$ticketId]);
  json_response(200, ['ticket' => ticket_to_api_shape($updated->fetch())]);
}

// ---- Private event access codes ----
if (preg_match('#^/events/(\\d+)/access-codes$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'viewer');
  $row = load_event_row_or_404($pdo, $eventId);
  json_response(200, [
    'privateAccess' => event_private_access_enabled($row),
    'codes' => list_event_access_codes($pdo, $eventId),
  ]);
}

if (preg_match('#^/events/(\\d+)/access-codes/settings$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  $enabled = !empty($body['privateAccess']);
  set_event_private_access($pdo, $eventId, $enabled);
  json_response(200, [
    'ok' => true,
    'privateAccess' => $enabled,
  ]);
}

if (preg_match('#^/events/(\\d+)/access-codes$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');

  $customCode = isset($body['code']) ? normalize_access_code((string)$body['code']) : '';
  $count = (int)($body['count'] ?? ($customCode !== '' ? 1 : 1));
  if ($customCode !== '') $count = 1;
  // Always single-use: one successful unlock expires the code for further tries.
  $maxUses = 1;
  $label = isset($body['label']) ? trim((string)$body['label']) : null;
  $expiresAt = parse_access_expires_at(isset($body['expiresAt']) ? (string)$body['expiresAt'] : null);

  $created = create_event_access_codes(
    $pdo,
    $eventId,
    $count,
    $maxUses,
    $expiresAt,
    $label,
    $uid,
    $customCode !== '' ? $customCode : null
  );
  json_response(201, ['ok' => true, 'codes' => $created, 'created' => count($created)]);
}

if (preg_match('#^/events/(\\d+)/access-codes/bulk$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');

  // Always single-use: one successful unlock expires the code for further tries.
  $maxUses = 1;
  $expiresAt = parse_access_expires_at(isset($body['expiresAt']) ? (string)$body['expiresAt'] : null);
  $labelPrefix = isset($body['label']) ? trim((string)$body['label']) : null;

  // Mode A: generate N random codes
  if (isset($body['count']) && !isset($body['codes'])) {
    $count = (int)$body['count'];
    $created = create_event_access_codes($pdo, $eventId, $count, $maxUses, $expiresAt, $labelPrefix, $uid, null);
    json_response(201, ['ok' => true, 'codes' => $created, 'created' => count($created)]);
  }

  // Mode B: explicit code list (optional labels)
  $rawCodes = $body['codes'] ?? null;
  if (!is_array($rawCodes) || count($rawCodes) < 1) {
    json_response(400, ['error' => 'empty_codes', 'message' => 'Provide count or a list of codes.']);
  }
  if (count($rawCodes) > 500) {
    json_response(400, ['error' => 'too_many_codes', 'message' => 'Upload at most 500 codes at a time.']);
  }

  $created = [];
  $failed = [];
  foreach ($rawCodes as $item) {
    $code = '';
    $label = $labelPrefix;
    if (is_string($item)) {
      $code = normalize_access_code($item);
    } elseif (is_array($item)) {
      $code = normalize_access_code((string)($item['code'] ?? ''));
      if (isset($item['label']) && trim((string)$item['label']) !== '') {
        $label = trim((string)$item['label']);
      }
    }
    if ($code === '' || strlen($code) < 4) {
      $failed[] = ['code' => is_string($item) ? $item : ($item['code'] ?? ''), 'error' => 'invalid_access_code'];
      continue;
    }
    try {
      $batch = create_event_access_codes($pdo, $eventId, 1, $maxUses, $expiresAt, $label, $uid, $code, true);
      if (count($batch) < 1) {
        $failed[] = ['code' => $code, 'error' => 'code_exists'];
      } else {
        $created = array_merge($created, $batch);
      }
    } catch (Throwable $e) {
      $failed[] = ['code' => $code, 'error' => 'create_failed'];
    }
  }

  json_response(201, [
    'ok' => true,
    'codes' => $created,
    'created' => count($created),
    'failed' => $failed,
  ]);
}

if (preg_match('#^/events/(\\d+)/access-codes/(\\d+)/revoke$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $codeId = (int)$m[2];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  $ok = revoke_event_access_code($pdo, $eventId, $codeId);
  if (!$ok) json_response(404, ['error' => 'access_code_not_found', 'message' => 'Code not found or already revoked.']);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/events/(\\d+)/access/unlock$#', $path, $m) && $method === 'POST') {
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  $row = load_event_row_or_404($pdo, $eventId);
  if (!is_event_publicly_visible($row) && !can_view_event_row($row, current_user_id())) {
    json_response(404, ['error' => 'event_not_found']);
  }
  if (!event_private_access_enabled($row)) {
    json_response(200, [
      'ok' => true,
      'accessRequired' => false,
      'event' => map_public_event_row($row, $pdo),
    ]);
  }
  $code = (string)($body['code'] ?? '');
  $unlocked = try_unlock_event_access($pdo, $row, $code, true);
  if (empty($unlocked['ok'])) {
    json_response(403, [
      'error' => $unlocked['error'] ?? 'invalid_access_code',
      'message' => $unlocked['message'] ?? 'Invalid access code.',
    ]);
  }
  json_response(200, [
    'ok' => true,
    'accessRequired' => false,
    'accessToken' => $unlocked['token'] ?? null,
    'event' => map_public_event_row($row, $pdo),
  ]);
}

if (preg_match('#^/events/slug/([a-z0-9-]+)/access/unlock$#', $path, $m) && $method === 'POST') {
  $slug = $m[1];
  $body = read_json_body();
  $pdo = db();
  $stmt = $pdo->prepare('SELECT * FROM events WHERE slug = ? LIMIT 1');
  $stmt->execute([$slug]);
  $row = $stmt->fetch();
  if (!$row || (!is_event_publicly_visible($row) && !can_view_event_row($row, current_user_id()))) {
    json_response(404, ['error' => 'event_not_found']);
  }
  if (!event_private_access_enabled($row)) {
    json_response(200, [
      'ok' => true,
      'accessRequired' => false,
      'event' => map_public_event_row($row, $pdo),
    ]);
  }
  $code = (string)($body['code'] ?? '');
  $unlocked = try_unlock_event_access($pdo, $row, $code, true);
  if (empty($unlocked['ok'])) {
    json_response(403, [
      'error' => $unlocked['error'] ?? 'invalid_access_code',
      'message' => $unlocked['message'] ?? 'Invalid access code.',
    ]);
  }
  json_response(200, [
    'ok' => true,
    'accessRequired' => false,
    'accessToken' => $unlocked['token'] ?? null,
    'event' => map_public_event_row($row, $pdo),
  ]);
}

// ---- Event coupons ----
if (preg_match('#^/events/(\\d+)/coupons$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'viewer');
  ensure_event_coupons_table($pdo);

  $stmt = $pdo->prepare('SELECT * FROM event_coupons WHERE event_id = ? ORDER BY id DESC');
  $stmt->execute([$eventId]);
  $coupons = [];
  while ($row = $stmt->fetch()) {
    $coupons[] = coupon_api_shape($row);
  }
  json_response(200, ['coupons' => $coupons]);
}

if (preg_match('#^/events/(\\d+)/coupons$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_event_coupons_table($pdo);

  $code = normalize_coupon_code((string)($body['code'] ?? ''));
  $discountType = strtolower(trim((string)($body['discountType'] ?? 'percent')));
  if (!in_array($discountType, ['percent', 'fixed'], true)) {
    json_response(400, ['error' => 'invalid_discount_type', 'message' => 'Choose percent or fixed discount.']);
  }
  if ($code === '' || !preg_match('/^[A-Z0-9_-]{2,64}$/', $code)) {
    json_response(400, [
      'error' => 'invalid_coupon_code',
      'message' => 'Code must be 2–64 characters (letters, numbers, _ or -).',
    ]);
  }

  $discountPercent = 0.0;
  $discountValueCents = 0;
  if ($discountType === 'percent') {
    $discountPercent = (float)($body['discountPercent'] ?? $body['discountValue'] ?? 0);
    if ($discountPercent <= 0 || $discountPercent > 100) {
      json_response(400, ['error' => 'invalid_discount', 'message' => 'Percent discount must be between 1 and 100.']);
    }
  } else {
    $amount = (float)($body['discountValue'] ?? 0);
    if ($amount <= 0) {
      json_response(400, ['error' => 'invalid_discount', 'message' => 'Fixed discount must be greater than 0.']);
    }
    $discountValueCents = (int)round($amount * 100);
  }

  $maxUses = array_key_exists('maxUses', $body) && $body['maxUses'] !== null && $body['maxUses'] !== ''
    ? (int)$body['maxUses']
    : null;
  if ($maxUses !== null && $maxUses < 1) {
    json_response(400, ['error' => 'invalid_max_uses', 'message' => 'Max uses must be at least 1, or leave blank for unlimited.']);
  }

  $minOrderAmount = array_key_exists('minOrderAmount', $body) && $body['minOrderAmount'] !== null && $body['minOrderAmount'] !== ''
    ? (float)$body['minOrderAmount']
    : null;
  $minOrderCents = $minOrderAmount !== null ? (int)round(max(0, $minOrderAmount) * 100) : null;

  $startsAt = parse_optional_datetime_input($body['startsAt'] ?? null);
  $endsAt = parse_optional_datetime_input($body['endsAt'] ?? null);
  if ($startsAt && $endsAt && strtotime($endsAt) < strtotime($startsAt)) {
    json_response(400, ['error' => 'invalid_date_range', 'message' => 'End date must be after start date.']);
  }

  $active = !array_key_exists('active', $body) || !empty($body['active']);

  try {
    $ins = $pdo->prepare(
      'INSERT INTO event_coupons
        (event_id, code, discount_type, discount_value_cents, discount_percent, max_uses, min_order_cents, starts_at, ends_at, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $ins->execute([
      $eventId,
      $code,
      $discountType,
      $discountValueCents,
      $discountPercent,
      $maxUses,
      $minOrderCents,
      $startsAt,
      $endsAt,
      $active ? 1 : 0,
    ]);
    $id = (int)$pdo->lastInsertId();
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] coupon create failed: %s', $e->getMessage()));
    json_response(400, [
      'error' => 'coupon_create_failed',
      'message' => 'Could not create coupon. That code may already exist for this event.',
    ]);
  }

  $stmt = $pdo->prepare('SELECT * FROM event_coupons WHERE id = ? AND event_id = ? LIMIT 1');
  $stmt->execute([$id, $eventId]);
  $row = $stmt->fetch();
  json_response(201, ['coupon' => coupon_api_shape($row)]);
}

if (preg_match('#^/events/(\\d+)/coupons/(\\d+)$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $couponId = (int)$m[2];
  $body = read_json_body();
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_event_coupons_table($pdo);

  $stmt = $pdo->prepare('SELECT * FROM event_coupons WHERE id = ? AND event_id = ? LIMIT 1');
  $stmt->execute([$couponId, $eventId]);
  $existing = $stmt->fetch();
  if (!$existing) {
    json_response(404, ['error' => 'coupon_not_found', 'message' => 'Coupon not found.']);
  }

  $code = array_key_exists('code', $body)
    ? normalize_coupon_code((string)$body['code'])
    : (string)$existing['code'];
  if ($code === '' || !preg_match('/^[A-Z0-9_-]{2,64}$/', $code)) {
    json_response(400, [
      'error' => 'invalid_coupon_code',
      'message' => 'Code must be 2–64 characters (letters, numbers, _ or -).',
    ]);
  }

  $discountType = array_key_exists('discountType', $body)
    ? strtolower(trim((string)$body['discountType']))
    : strtolower(trim((string)$existing['discount_type']));
  if (!in_array($discountType, ['percent', 'fixed'], true)) {
    json_response(400, ['error' => 'invalid_discount_type', 'message' => 'Choose percent or fixed discount.']);
  }

  $discountPercent = (float)($existing['discount_percent'] ?? 0);
  $discountValueCents = (int)($existing['discount_value_cents'] ?? 0);
  if ($discountType === 'percent') {
    if (array_key_exists('discountPercent', $body) || array_key_exists('discountValue', $body)) {
      $discountPercent = (float)($body['discountPercent'] ?? $body['discountValue'] ?? 0);
    }
    $discountValueCents = 0;
    if ($discountPercent <= 0 || $discountPercent > 100) {
      json_response(400, ['error' => 'invalid_discount', 'message' => 'Percent discount must be between 1 and 100.']);
    }
  } else {
    if (array_key_exists('discountValue', $body)) {
      $discountValueCents = (int)round(((float)$body['discountValue']) * 100);
    }
    $discountPercent = 0;
    if ($discountValueCents <= 0) {
      json_response(400, ['error' => 'invalid_discount', 'message' => 'Fixed discount must be greater than 0.']);
    }
  }

  $maxUses = $existing['max_uses'];
  if (array_key_exists('maxUses', $body)) {
    $maxUses = $body['maxUses'] === null || $body['maxUses'] === '' ? null : (int)$body['maxUses'];
    if ($maxUses !== null && $maxUses < 1) {
      json_response(400, ['error' => 'invalid_max_uses', 'message' => 'Max uses must be at least 1, or leave blank for unlimited.']);
    }
  }

  $minOrderCents = $existing['min_order_cents'];
  if (array_key_exists('minOrderAmount', $body)) {
    $minOrderCents = $body['minOrderAmount'] === null || $body['minOrderAmount'] === ''
      ? null
      : (int)round(max(0, (float)$body['minOrderAmount']) * 100);
  }

  $startsAt = array_key_exists('startsAt', $body)
    ? parse_optional_datetime_input($body['startsAt'])
    : ($existing['starts_at'] ?: null);
  $endsAt = array_key_exists('endsAt', $body)
    ? parse_optional_datetime_input($body['endsAt'])
    : ($existing['ends_at'] ?: null);
  if ($startsAt && $endsAt && strtotime((string)$endsAt) < strtotime((string)$startsAt)) {
    json_response(400, ['error' => 'invalid_date_range', 'message' => 'End date must be after start date.']);
  }

  $active = array_key_exists('active', $body) ? (!empty($body['active']) ? 1 : 0) : (int)(bool)$existing['active'];

  try {
    $upd = $pdo->prepare(
      'UPDATE event_coupons
       SET code = ?, discount_type = ?, discount_value_cents = ?, discount_percent = ?,
           max_uses = ?, min_order_cents = ?, starts_at = ?, ends_at = ?, active = ?
       WHERE id = ? AND event_id = ?'
    );
    $upd->execute([
      $code,
      $discountType,
      $discountValueCents,
      $discountPercent,
      $maxUses,
      $minOrderCents,
      $startsAt,
      $endsAt,
      $active,
      $couponId,
      $eventId,
    ]);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] coupon update failed: %s', $e->getMessage()));
    json_response(400, [
      'error' => 'coupon_update_failed',
      'message' => 'Could not update coupon. That code may already exist for this event.',
    ]);
  }

  $stmt = $pdo->prepare('SELECT * FROM event_coupons WHERE id = ? AND event_id = ? LIMIT 1');
  $stmt->execute([$couponId, $eventId]);
  json_response(200, ['coupon' => coupon_api_shape($stmt->fetch())]);
}

if (preg_match('#^/events/(\\d+)/coupons/(\\d+)/delete$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $couponId = (int)$m[2];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_event_coupons_table($pdo);

  $del = $pdo->prepare('DELETE FROM event_coupons WHERE id = ? AND event_id = ?');
  $del->execute([$couponId, $eventId]);
  if ($del->rowCount() < 1) {
    json_response(404, ['error' => 'coupon_not_found', 'message' => 'Coupon not found.']);
  }
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/events/(\\d+)/coupons/apply$#', $path, $m) && $method === 'POST') {
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  ensure_event_coupons_table($pdo);
  $ev = require_publishable_event($pdo, $eventId);

  $items = $body['tickets'] ?? [];
  if (!is_array($items) || count($items) < 1) {
    json_response(400, ['error' => 'invalid_order_items', 'message' => 'Add tickets before applying a coupon.']);
  }
  $code = (string)($body['code'] ?? $body['couponCode'] ?? '');
  $normalized = normalize_order_items_from_db($pdo, $eventId, $items);
  $subtotalCents = (int)$normalized['totalCents'];
  $priced = apply_coupon_code_to_subtotal($pdo, $eventId, $subtotalCents, $code);
  $coupon = $priced['coupon'];
  if (!$coupon) {
    json_response(400, ['error' => 'invalid_coupon_code', 'message' => 'Enter a coupon code.']);
  }
  $feeApplied = apply_event_extra_fee_cents($ev, (int)$priced['totalCents']);

  json_response(200, [
    'ok' => true,
    'code' => (string)$coupon['code'],
    'discountType' => strtolower((string)$coupon['discount_type']) === 'fixed' ? 'fixed' : 'percent',
    'discountPercent' => (float)($coupon['discount_percent'] ?? 0),
    'discountValue' => ((int)($coupon['discount_value_cents'] ?? 0)) / 100,
    'subtotal' => $subtotalCents / 100,
    'discountAmount' => ((int)$priced['discountCents']) / 100,
    'extraFeeAmount' => ((int)$feeApplied['extraFeeCents']) / 100,
    'extraFeeLabel' => (string)$feeApplied['label'],
    'total' => ((int)$feeApplied['totalCents']) / 100,
  ]);
}

// ---- Event tracked links (artist / ad attribution) ----
if (preg_match('#^/events/(\\d+)/tracked-links$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'viewer');
  ensure_event_tracked_links_table($pdo);
  ensure_order_tracked_link_columns($pdo);

  $statsById = tracked_link_sales_stats_by_id($pdo, $eventId);
  $stmt = $pdo->prepare('SELECT * FROM event_tracked_links WHERE event_id = ? ORDER BY id DESC');
  $stmt->execute([$eventId]);
  $links = [];
  while ($row = $stmt->fetch()) {
    $id = (int)$row['id'];
    $links[] = tracked_link_api_shape($row, $statsById[$id] ?? []);
  }
  json_response(200, ['links' => $links]);
}

if (preg_match('#^/events/(\\d+)/tracked-links$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_event_tracked_links_table($pdo);

  $code = normalize_tracked_link_code((string)($body['code'] ?? ''));
  $label = trim((string)($body['label'] ?? ''));
  if ($code === '' || !preg_match('/^[A-Z0-9_-]{2,64}$/', $code)) {
    json_response(400, [
      'error' => 'invalid_tracked_link_code',
      'message' => 'Code must be 2–64 characters (letters, numbers, _ or -).',
    ]);
  }
  if ($label === '') {
    json_response(400, [
      'error' => 'invalid_tracked_link_label',
      'message' => 'Add a label (artist name, ad campaign, etc.).',
    ]);
  }
  if (mb_strlen($label) > 160) {
    json_response(400, [
      'error' => 'invalid_tracked_link_label',
      'message' => 'Label must be 160 characters or fewer.',
    ]);
  }

  $active = !array_key_exists('active', $body) || !empty($body['active']);

  try {
    $ins = $pdo->prepare(
      'INSERT INTO event_tracked_links (event_id, code, label, active) VALUES (?, ?, ?, ?)'
    );
    $ins->execute([$eventId, $code, $label, $active ? 1 : 0]);
    $id = (int)$pdo->lastInsertId();
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] tracked link create failed: %s', $e->getMessage()));
    json_response(400, [
      'error' => 'tracked_link_create_failed',
      'message' => 'Could not create link. That code may already exist for this event.',
    ]);
  }

  $stmt = $pdo->prepare('SELECT * FROM event_tracked_links WHERE id = ? AND event_id = ? LIMIT 1');
  $stmt->execute([$id, $eventId]);
  json_response(201, ['link' => tracked_link_api_shape($stmt->fetch())]);
}

if (preg_match('#^/events/(\\d+)/tracked-links/(\\d+)$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $linkId = (int)$m[2];
  $body = read_json_body();
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_event_tracked_links_table($pdo);

  $stmt = $pdo->prepare('SELECT * FROM event_tracked_links WHERE id = ? AND event_id = ? LIMIT 1');
  $stmt->execute([$linkId, $eventId]);
  $existing = $stmt->fetch();
  if (!$existing) {
    json_response(404, ['error' => 'tracked_link_not_found', 'message' => 'Tracked link not found.']);
  }

  $code = array_key_exists('code', $body)
    ? normalize_tracked_link_code((string)$body['code'])
    : (string)$existing['code'];
  if ($code === '' || !preg_match('/^[A-Z0-9_-]{2,64}$/', $code)) {
    json_response(400, [
      'error' => 'invalid_tracked_link_code',
      'message' => 'Code must be 2–64 characters (letters, numbers, _ or -).',
    ]);
  }

  $label = array_key_exists('label', $body)
    ? trim((string)$body['label'])
    : (string)($existing['label'] ?? '');
  if ($label === '') {
    json_response(400, [
      'error' => 'invalid_tracked_link_label',
      'message' => 'Add a label (artist name, ad campaign, etc.).',
    ]);
  }
  if (mb_strlen($label) > 160) {
    json_response(400, [
      'error' => 'invalid_tracked_link_label',
      'message' => 'Label must be 160 characters or fewer.',
    ]);
  }

  $active = array_key_exists('active', $body)
    ? (!empty($body['active']) ? 1 : 0)
    : (int)(bool)$existing['active'];

  try {
    $upd = $pdo->prepare(
      'UPDATE event_tracked_links SET code = ?, label = ?, active = ? WHERE id = ? AND event_id = ?'
    );
    $upd->execute([$code, $label, $active, $linkId, $eventId]);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] tracked link update failed: %s', $e->getMessage()));
    json_response(400, [
      'error' => 'tracked_link_update_failed',
      'message' => 'Could not update link. That code may already exist for this event.',
    ]);
  }

  $statsById = tracked_link_sales_stats_by_id($pdo, $eventId);
  $stmt = $pdo->prepare('SELECT * FROM event_tracked_links WHERE id = ? AND event_id = ? LIMIT 1');
  $stmt->execute([$linkId, $eventId]);
  json_response(200, [
    'link' => tracked_link_api_shape($stmt->fetch(), $statsById[$linkId] ?? []),
  ]);
}

if (preg_match('#^/events/(\\d+)/tracked-links/(\\d+)/delete$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $linkId = (int)$m[2];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_event_tracked_links_table($pdo);

  $del = $pdo->prepare('DELETE FROM event_tracked_links WHERE id = ? AND event_id = ?');
  $del->execute([$linkId, $eventId]);
  if ($del->rowCount() < 1) {
    json_response(404, ['error' => 'tracked_link_not_found', 'message' => 'Tracked link not found.']);
  }
  json_response(200, ['ok' => true]);
}

/** Public: record a landing click for an active tracked link (no auth). */
if (preg_match('#^/events/(\\d+)/tracked-links/click$#', $path, $m) && $method === 'POST') {
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  ensure_event_tracked_links_table($pdo);
  try {
    require_publishable_event($pdo, $eventId);
  } catch (Throwable $e) {
    json_response(200, ['ok' => true]);
  }

  $code = normalize_tracked_link_code((string)($body['code'] ?? $body['ref'] ?? $body['via'] ?? ''));
  $link = $code !== '' ? load_active_tracked_link($pdo, $eventId, $code) : null;
  if ($link) {
    increment_tracked_link_click_count($pdo, (int)$link['id']);
  }
  json_response(200, ['ok' => true]);
}

// ---- Orders ----
if ($path === '/orders' && $method === 'POST') {
  $body = read_json_body();
  $eventId = (int)($body['eventId'] ?? 0);
  $buyerName = trim((string)($body['buyerName'] ?? ''));
  $buyerPhone = trim((string)($body['buyerPhone'] ?? ''));
  $buyerEmail = strtolower(trim((string)($body['buyerEmail'] ?? '')));
  $items = $body['tickets'] ?? [];
  $attendees = $body['attendees'] ?? [];

  if ($eventId <= 0) json_response(400, ['error' => 'invalid_event']);
  $buyerEmail = require_deliverable_email($buyerEmail, 'invalid_buyer_email');
  if (!is_array($items) || count($items) < 1) json_response(400, ['error' => 'invalid_order_items']);
  require_checkout_policy_acceptance($body);

  $pdo = db();
  ensure_order_policy_acceptance_columns($pdo);
  ensure_order_bank_transfer_columns($pdo);
  ensure_order_coupon_columns($pdo);
  ensure_order_extra_fee_columns($pdo);
  ensure_order_tracked_link_columns($pdo);
  $ev = require_publishable_event($pdo, $eventId);
  assert_event_ticket_sales_open($ev);
  $normalized = normalize_order_items_from_db($pdo, $eventId, $items);
  $subtotalCents = (int)$normalized['totalCents'];
  $normalizedItems = $normalized['items'];
  $ticketRules = load_ticket_rules($pdo, $eventId);
  $checkoutFields = checkout_fields_from_event_row($ev);
  $approvalTicket = approval_ticket_in_order($ticketRules, $normalizedItems);
  if ($approvalTicket !== null) {
    if (sms_normalize_contact($buyerPhone) === null) {
      json_response(400, [
        'error' => 'invalid_buyer_phone',
        'message' => 'Enter a valid mobile number. We send the ticket by SMS once it is approved.',
      ]);
    }
    if (!is_array($attendees)) json_response(400, ['error' => 'invalid_attendees']);
    validate_attendees_for_order($normalizedItems, $attendees, $checkoutFields);
    $attendees = validate_ticket_answers($ticketRules, $attendees, $checkoutFields);
    $fileRefs = require_issued_checkout_files($pdo, $eventId, $attendees, $checkoutFields, $ticketRules);
    enforce_purchase_limits($pdo, $ev, $normalizedItems, $buyerEmail, $buyerPhone, $attendees);
    $orderId = create_registration_request($pdo, $eventId, $approvalTicket, $normalizedItems, $attendees, $checkoutFields, [
      'userId' => current_user_id(),
      'name' => $buyerName,
      'phone' => $buyerPhone,
      'email' => $buyerEmail,
    ], $body, $fileRefs);
    json_response(201, [
      'orderId' => (string)$orderId,
      'accessToken' => issue_order_access_token($orderId),
      'approvalStatus' => 'pending',
    ]);
  }
  $couponCode = isset($body['couponCode']) ? (string)$body['couponCode'] : '';
  $priced = apply_coupon_code_to_subtotal($pdo, $eventId, $subtotalCents, $couponCode);
  $discountCents = (int)$priced['discountCents'];
  $couponRow = $priced['coupon'];
  $feeApplied = apply_event_extra_fee_cents($ev, (int)$priced['totalCents']);
  $extraFeeCents = (int)$feeApplied['extraFeeCents'];
  $extraFeeLabel = (string)$feeApplied['label'];
  $totalCents = (int)$feeApplied['totalCents'];
  // Paid tickets (or free tickets with an extra fee) must use PayHere / bank transfer.
  if ($totalCents > 0) {
    json_response(400, ['error' => 'paid_orders_use_payhere', 'message' => 'Use PayHere checkout for paid tickets.']);
  }

  $expectedAttendees = expected_attendee_count_from_items($normalizedItems);
  if ($expectedAttendees < 1) json_response(400, ['error' => 'invalid_order_items']);
  if (!is_array($attendees) || count($attendees) < 1) json_response(400, ['error' => 'invalid_attendees']);
  validate_attendees_for_order($normalizedItems, $attendees, $checkoutFields);
  $attendees = validate_ticket_answers($ticketRules, $attendees, $checkoutFields);
  $fileRefs = require_issued_checkout_files($pdo, $eventId, $attendees, $checkoutFields, $ticketRules);
  enforce_purchase_limits($pdo, $ev, $normalizedItems, $buyerEmail, $buyerPhone, $attendees);

  $buyerId = current_user_id();
  $pdo->beginTransaction();
  try {
    $ins = $pdo->prepare('INSERT INTO orders (event_id, buyer_user_id, buyer_name, buyer_phone, buyer_email, tickets_json, total_amount_cents, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute([
      $eventId,
      $buyerId,
      $buyerName !== '' ? $buyerName : null,
      $buyerPhone !== '' ? $buyerPhone : null,
      $buyerEmail,
      json_encode($normalizedItems, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
      $totalCents,
      'paid',
    ]);
    $orderId = (int)$pdo->lastInsertId();
    mark_order_policy_acceptance($pdo, $orderId);
    set_order_payment_method($pdo, $orderId, 'free');
    attach_checkout_files($pdo, $orderId, $fileRefs);
    attach_coupon_to_order($pdo, $orderId, $couponRow, $discountCents);
    attach_extra_fee_to_order($pdo, $orderId, $extraFeeCents, $extraFeeLabel);
    if ($couponRow) {
      increment_coupon_used_count($pdo, (int)$couponRow['id']);
    }
    attach_tracked_link_code_from_body($pdo, $eventId, $orderId, $body);
    upsert_transaction($pdo, $eventId, $buyerId, $orderId, $totalCents, 'paid', null);
    increment_ticket_sold_counts($pdo, $normalizedItems);

    $createdCount = insert_attendees_for_order(
      $pdo,
      $orderId,
      $eventId,
      $attendees,
      $buyerEmail,
      $buyerPhone,
      $buyerName !== '' ? $buyerName : 'Attendee',
      $checkoutFields
    );
    if ($createdCount !== $expectedAttendees) {
      throw new Exception('invalid_attendee');
    }
    $pdo->commit();

    send_order_confirmation_email($pdo, $orderId);
    try {
      send_order_confirmation_sms($pdo, $orderId);
    } catch (Throwable $e) {
      error_log(sprintf('[turnout] free order sms failed order=%d: %s', $orderId, $e->getMessage()));
    }

    json_response(201, [
      'orderId' => (string)$orderId,
      'accessToken' => issue_order_access_token($orderId),
      'discountAmount' => $discountCents / 100,
      'couponCode' => $couponRow ? (string)$couponRow['code'] : null,
    ]);
  } catch (Exception $e) {
    $pdo->rollBack();
    json_response(400, ['error' => 'order_create_failed']);
  }
}

// ---- Bank transfer checkout ----
if ($path === '/orders/bank-transfer' && $method === 'POST') {
  $body = read_json_body();
  $eventId = (int)($body['eventId'] ?? 0);
  $buyerName = trim((string)($body['buyerName'] ?? ''));
  $buyerPhone = trim((string)($body['buyerPhone'] ?? ''));
  $buyerEmail = strtolower(trim((string)($body['buyerEmail'] ?? '')));
  $items = $body['tickets'] ?? [];
  $attendees = $body['attendees'] ?? [];

  if ($eventId <= 0) json_response(400, ['error' => 'invalid_event']);
  $buyerEmail = require_deliverable_email($buyerEmail, 'invalid_buyer_email');
  if (!is_array($items) || count($items) < 1) json_response(400, ['error' => 'invalid_order_items']);
  if (!is_array($attendees) || count($attendees) < 1) json_response(400, ['error' => 'invalid_attendees']);
  require_checkout_policy_acceptance($body);

  $pdo = db();
  ensure_order_policy_acceptance_columns($pdo);
  ensure_order_bank_transfer_columns($pdo);
  ensure_payhere_tables($pdo);

  $ev = require_publishable_event($pdo, $eventId);
  assert_event_ticket_sales_open($ev);
  if (!event_allows_bank_transfer($ev)) {
    json_response(400, [
      'error' => 'bank_transfer_not_enabled',
      'message' => 'Bank transfer is not enabled for this event.',
    ]);
  }

  $organizerUserId = (int)($ev['organizer_user_id'] ?? 0);
  $profileRow = load_organizer_profile_row($pdo, $organizerUserId);
  $bankDetails = organizer_receiving_bank_api_shape($profileRow);
  if ($bankDetails === null) {
    json_response(400, [
      'error' => 'bank_account_unavailable',
      'message' => 'Organizer bank details are not available for transfer.',
    ]);
  }

  $normalized = normalize_order_items_from_db($pdo, $eventId, $items);
  $checkoutFields = checkout_fields_from_event_row($ev);
  $ticketRules = load_ticket_rules($pdo, $eventId);
  reject_approval_ticket_payment($ticketRules, $normalized['items']);
  validate_attendees_for_order($normalized['items'], $attendees, $checkoutFields);
  $attendees = validate_ticket_answers($ticketRules, $attendees, $checkoutFields);
  $fileRefs = require_issued_checkout_files($pdo, $eventId, $attendees, $checkoutFields, $ticketRules);
  enforce_purchase_limits($pdo, $ev, $normalized['items'], $buyerEmail, $buyerPhone, $attendees);
  $subtotalCents = (int)$normalized['totalCents'];
  $normalizedItems = $normalized['items'];
  ensure_order_coupon_columns($pdo);
  ensure_order_extra_fee_columns($pdo);
  ensure_order_tracked_link_columns($pdo);
  $couponCode = isset($body['couponCode']) ? (string)$body['couponCode'] : '';
  $priced = apply_coupon_code_to_subtotal($pdo, $eventId, $subtotalCents, $couponCode);
  $discountCents = (int)$priced['discountCents'];
  $couponRow = $priced['coupon'];
  $feeApplied = apply_event_extra_fee_cents($ev, (int)$priced['totalCents']);
  $extraFeeCents = (int)$feeApplied['extraFeeCents'];
  $extraFeeLabel = (string)$feeApplied['label'];
  $totalCents = (int)$feeApplied['totalCents'];

  if ($totalCents <= 0) {
    json_response(400, ['error' => 'bank_transfer_requires_positive_amount']);
  }

  $buyerId = current_user_id();
  $pdo->beginTransaction();
  try {
    $ins = $pdo->prepare('INSERT INTO orders (event_id, buyer_user_id, buyer_name, buyer_phone, buyer_email, tickets_json, total_amount_cents, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $ins->execute([
      $eventId,
      $buyerId,
      $buyerName !== '' ? $buyerName : null,
      $buyerPhone !== '' ? $buyerPhone : null,
      $buyerEmail,
      json_encode($normalizedItems, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
      $totalCents,
      'pending',
    ]);
    $orderId = (int)$pdo->lastInsertId();
    mark_order_policy_acceptance($pdo, $orderId);
    set_order_payment_method($pdo, $orderId, 'bank_transfer');
    attach_checkout_files($pdo, $orderId, $fileRefs);
    attach_coupon_to_order($pdo, $orderId, $couponRow, $discountCents);
    attach_extra_fee_to_order($pdo, $orderId, $extraFeeCents, $extraFeeLabel);
    if ($couponRow) {
      increment_coupon_used_count($pdo, (int)$couponRow['id']);
    }
    attach_tracked_link_code_from_body($pdo, $eventId, $orderId, $body);

    $attInsert = $pdo->prepare('INSERT INTO order_attendee_requests (order_id, attendees_json) VALUES (?, ?)');
    $attInsert->execute([
      $orderId,
      json_encode($attendees, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
    ]);
    upsert_transaction($pdo, $eventId, $buyerId, $orderId, $totalCents, 'pending', null);
    $pdo->commit();
  } catch (Exception $e) {
    $pdo->rollBack();
    json_response(400, ['error' => 'bank_transfer_order_failed']);
  }

  $accessToken = issue_order_access_token($orderId);

  try {
    send_bank_transfer_pending_email($pdo, $orderId, $bankDetails);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] bank transfer pending email failed order=%d: %s', $orderId, $e->getMessage()));
  }

  json_response(201, [
    'orderId' => (string)$orderId,
    'accessToken' => $accessToken,
    'paymentMethod' => 'bank_transfer',
    'bankTransfer' => $bankDetails,
    'totalAmount' => $totalCents / 100,
    'discountAmount' => $discountCents / 100,
    'extraFeeAmount' => $extraFeeCents / 100,
    'extraFeeLabel' => $extraFeeCents > 0 ? $extraFeeLabel : null,
    'couponCode' => $couponRow ? (string)$couponRow['code'] : null,
  ]);
}

if (preg_match('#^/orders/(\\d+)/bank-transfer-slip$#', $path, $m) && $method === 'POST') {
  $orderId = (int)$m[1];
  $accessToken = trim((string)($_GET['token'] ?? $_POST['token'] ?? ''));
  $pdo = db();
  ensure_order_bank_transfer_columns($pdo);

  $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
  $stmt->execute([$orderId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'order_not_found']);

  $uid = current_user_id();
  $tokenOk = $accessToken !== '' && order_access_token_payload($accessToken, $orderId) !== null;
  $isBuyer = false;
  if ($uid !== null) {
    if ((int)($row['buyer_user_id'] ?? 0) === $uid) {
      $isBuyer = true;
    } else {
      $buyerUser = load_user_profile($uid);
      $buyerEmailNorm = strtolower(trim((string)($row['buyer_email'] ?? '')));
      $userEmailNorm = strtolower(trim((string)($buyerUser['email'] ?? '')));
      if ($buyerEmailNorm !== '' && $userEmailNorm !== '' && $buyerEmailNorm === $userEmailNorm) {
        $isBuyer = true;
      }
    }
  }
  if (!$isBuyer && !$tokenOk) {
    json_response(403, ['error' => 'forbidden']);
  }

  $paymentMethod = trim((string)($row['payment_method'] ?? ''));
  if ($paymentMethod !== 'bank_transfer') {
    json_response(400, ['error' => 'not_bank_transfer_order']);
  }
  if ((string)$row['status'] !== 'pending') {
    json_response(400, ['error' => 'order_not_pending', 'message' => 'This order is no longer awaiting a transfer slip.']);
  }

  if (!isset($_FILES['file'])) {
    json_response(400, ['error' => 'missing_file']);
  }
  $file = $_FILES['file'];
  if (!is_array($file) || (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK)) {
    json_response(400, ['error' => 'upload_failed']);
  }
  $tmpPath = (string)($file['tmp_name'] ?? '');
  if ($tmpPath === '' || !is_uploaded_file($tmpPath)) {
    json_response(400, ['error' => 'invalid_upload']);
  }
  $size = (int)($file['size'] ?? 0);
  if ($size <= 0 || $size > (8 * 1024 * 1024)) {
    json_response(400, ['error' => 'file_too_large', 'message' => 'Maximum file size is 8MB']);
  }
  $mime = detect_banner_mime($tmpPath, $file);
  $allowed = organizer_doc_allowed_mime_types();
  $ext = $allowed[$mime] ?? null;
  if ($ext === null) {
    json_response(400, ['error' => 'unsupported_file_type', 'message' => 'Upload PDF, JPG, PNG, or WEBP files only.']);
  }

  $slipUrl = try_upload_bank_transfer_slip_to_vercel_blob($tmpPath, $mime, $ext);
  if ($slipUrl === null) {
    $name = save_bank_transfer_slip_locally($tmpPath, $ext);
    if ($name === null) {
      json_response(500, ['error' => 'upload_storage_unavailable']);
    }
    $slipUrl = public_api_url('/api/uploads/bank-transfer-slips/' . $name);
  }

  $upd = $pdo->prepare(
    'UPDATE orders
     SET bank_transfer_slip_url = ?, bank_transfer_slip_uploaded_at = CURRENT_TIMESTAMP
     WHERE id = ? AND status = ? AND payment_method = ?'
  );
  $upd->execute([$slipUrl, $orderId, 'pending', 'bank_transfer']);
  if ($upd->rowCount() < 1) {
    json_response(400, ['error' => 'slip_update_failed']);
  }

  json_response(200, [
    'ok' => true,
    'bankTransferSlipUrl' => $slipUrl,
    'orderId' => (string)$orderId,
  ]);
}

if (preg_match('#^/orders/(\\d+)/confirm-bank-transfer$#', $path, $m) && $method === 'POST') {
  $orderId = (int)$m[1];
  $uid = require_organizer_user_id();
  $pdo = db();
  ensure_order_bank_transfer_columns($pdo);
  ensure_payhere_tables($pdo);

  $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
  $stmt->execute([$orderId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'order_not_found']);

  $ev = load_event_row_or_404($pdo, (int)$row['event_id']);
  deny_unless_event_row_access($pdo, $ev, $uid, 'editor');

  if (trim((string)($row['payment_method'] ?? '')) !== 'bank_transfer') {
    json_response(400, ['error' => 'not_bank_transfer_order']);
  }
  if ((string)$row['status'] !== 'pending') {
    json_response(400, ['error' => 'order_not_pending']);
  }
  if (trim((string)($row['bank_transfer_slip_url'] ?? '')) === '') {
    json_response(400, [
      'error' => 'slip_required',
      'message' => 'Wait for the attendee to upload a transfer slip before confirming.',
    ]);
  }

  $pdo->beginTransaction();
  try {
    payhere_fulfill_paid_order($pdo, $orderId, 'bank_transfer:' . $orderId, null);
    $mark = $pdo->prepare(
      'UPDATE orders
       SET bank_transfer_confirmed_at = CURRENT_TIMESTAMP, bank_transfer_confirmed_by = ?
       WHERE id = ?'
    );
    $mark->execute([$uid, $orderId]);
    $pdo->commit();
  } catch (Throwable $e) {
    $pdo->rollBack();
    json_response(400, ['error' => 'confirm_failed', 'message' => 'Could not confirm this bank transfer order.']);
  }

  json_response(200, ['ok' => true, 'orderId' => (string)$orderId, 'status' => 'paid']);
}

if (preg_match('#^/orders/(\\d+)/mark-paid$#', $path, $m) && $method === 'POST') {
  $orderId = (int)$m[1];
  $uid = require_organizer_user_id();
  $pdo = db();
  ensure_order_bank_transfer_columns($pdo);
  ensure_payhere_tables($pdo);

  $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
  $stmt->execute([$orderId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'order_not_found']);

  $ev = load_event_row_or_404($pdo, (int)$row['event_id']);
  deny_unless_event_row_access($pdo, $ev, $uid, 'editor');

  if ((string)$row['status'] !== 'pending') {
    json_response(400, [
      'error' => 'order_not_pending',
      'message' => 'Only a pending order can be marked paid.',
    ]);
  }

  $approval = order_approval_status($row);
  if ($approval !== null && $approval !== 'approved') {
    json_response(400, [
      'error' => 'order_needs_approval',
      'message' => 'Approve this registration before marking it paid.',
    ]);
  }

  $paymentMethod = trim((string)($row['payment_method'] ?? ''));
  if ($paymentMethod === 'bank_transfer') {
    json_response(400, [
      'error' => 'not_payhere_order',
      'message' => 'Confirm a bank transfer from the bank transfer review on this order.',
    ]);
  }

  $pdo->beginTransaction();
  try {
    $curStmt = $pdo->prepare('SELECT status FROM orders WHERE id = ? LIMIT 1');
    $curStmt->execute([$orderId]);
    $cur = $curStmt->fetch();
    if (!$cur || (string)$cur['status'] !== 'pending') {
      $pdo->rollBack();
      json_response(400, [
        'error' => 'order_not_pending',
        'message' => 'Only a pending order can be marked paid.',
      ]);
    }

    payhere_fulfill_paid_order($pdo, $orderId, 'organizer_mark_paid:' . $orderId, null);

    $paidStmt = $pdo->prepare('SELECT status FROM orders WHERE id = ? LIMIT 1');
    $paidStmt->execute([$orderId]);
    $paidRow = $paidStmt->fetch();
    if (!$paidRow || (string)$paidRow['status'] !== 'paid') {
      throw new Exception('mark_paid_incomplete');
    }

    $user = load_user_profile($uid);
    write_log(
      $pdo,
      $uid,
      (string)($user['role'] ?? 'organizer'),
      'order.marked_paid',
      'order',
      (string)$orderId,
      [
        'previousStatus' => 'pending',
        'paymentMethod' => $paymentMethod !== '' ? $paymentMethod : null,
      ]
    );
    $pdo->commit();
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) {
      $pdo->rollBack();
    }
    json_response(400, [
      'error' => 'mark_paid_failed',
      'message' => 'Could not mark this order as paid.',
    ]);
  }

  json_response(200, ['ok' => true, 'orderId' => (string)$orderId, 'status' => 'paid']);
}

if (preg_match('#^/orders/(\\d+)/reject-bank-transfer$#', $path, $m) && $method === 'POST') {
  $orderId = (int)$m[1];
  $uid = require_organizer_user_id();
  $pdo = db();
  ensure_order_bank_transfer_columns($pdo);

  $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
  $stmt->execute([$orderId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'order_not_found']);

  $ev = load_event_row_or_404($pdo, (int)$row['event_id']);
  deny_unless_event_row_access($pdo, $ev, $uid, 'editor');

  if (trim((string)($row['payment_method'] ?? '')) !== 'bank_transfer') {
    json_response(400, ['error' => 'not_bank_transfer_order']);
  }
  if ((string)$row['status'] !== 'pending') {
    json_response(400, ['error' => 'order_not_pending']);
  }

  $upd = $pdo->prepare("UPDATE orders SET status = 'failed' WHERE id = ? AND status = 'pending'");
  $upd->execute([$orderId]);
  upsert_transaction(
    $pdo,
    (int)$row['event_id'],
    $row['buyer_user_id'] !== null ? (int)$row['buyer_user_id'] : null,
    $orderId,
    (int)$row['total_amount_cents'],
    'failed',
    null
  );

  json_response(200, ['ok' => true, 'orderId' => (string)$orderId, 'status' => 'failed']);
}

// ---- Files attached to checkout questions ----
if (preg_match('#^/events/(\\d+)/checkout-files$#', $path, $m) && $method === 'POST') {
  handle_checkout_file_upload(db(), (int)$m[1]);
}
if (preg_match('#^/events/(\\d+)/checkout-files/remove$#', $path, $m) && $method === 'POST') {
  handle_checkout_file_remove(db(), (int)$m[1], read_json_body());
}
if (preg_match('#^/events/(\\d+)/checkout-files/(\\d+)$#', $path, $m) && $method === 'GET') {
  handle_checkout_file_download(db(), (int)$m[1], (int)$m[2]);
}

// ---- Free ticket registrations that need approval ----
if (preg_match('#^/events/(\\d+)/registrations$#', $path, $m) && $method === 'GET') {
  $eventId = (int)$m[1];
  $uid = require_organizer_user_id();
  $pdo = db();
  require_event_access($pdo, $eventId, $uid, 'viewer');

  $status = trim((string)($_GET['status'] ?? 'pending'));
  if (!in_array($status, ['pending', 'approved', 'rejected', 'all'], true)) $status = 'pending';
  $stmt = $pdo->prepare('SELECT * FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  json_response(200, list_registrations($pdo, $eventId, $status, (int)($_GET['offset'] ?? 0)) + [
    'canDecide' => user_can_access_event_row($pdo, $stmt->fetch(), $uid, 'editor'),
  ]);
}

if (preg_match('#^/orders/(\\d+)/(approve|reject)-registration$#', $path, $m) && $method === 'POST') {
  $orderId = (int)$m[1];
  $uid = require_organizer_user_id();
  $pdo = db();
  require_registration_columns($pdo);
  $registration = load_registration($pdo, $orderId);
  if ($registration === null) json_response(404, ['error' => 'registration_not_found']);
  require_event_access($pdo, (int)$registration['event_id'], $uid, 'editor');

  $result = $m[2] === 'approve'
    ? approve_registration($pdo, $orderId, $uid)
    : reject_registration($pdo, $orderId, $uid);
  $registration = load_registration($pdo, $orderId);
  json_response(200, $result + [
    'ok' => true,
    'registration' => registration_api_shape($registration, registration_files($pdo, [$registration])),
  ]);
}

/** Organizer: mint a fresh shareable ticket link for WhatsApp / manual send. */
if (preg_match('#^/orders/(\\d+)/ticket-link$#', $path, $m) && $method === 'GET') {
  $orderId = (int)$m[1];
  $uid = require_organizer_user_id();
  $pdo = db();
  $passParam = (int)($_GET['pass'] ?? 0);

  $stmt = $pdo->prepare('SELECT id, event_id, status FROM orders WHERE id = ? LIMIT 1');
  $stmt->execute([$orderId]);
  $row = $stmt->fetch();
  if (!$row) {
    json_response(404, ['error' => 'order_not_found']);
  }

  $ev = load_event_row_or_404($pdo, (int)$row['event_id']);
  deny_unless_event_row_access($pdo, $ev, $uid, 'viewer');

  if ((string)($row['status'] ?? '') !== 'paid') {
    json_response(400, [
      'error' => 'order_not_paid',
      'message' => 'Ticket links are available after the order is paid or confirmed.',
    ]);
  }

  $attendeeIds = null;
  if ($passParam > 0) {
    $passStmt = $pdo->prepare('SELECT id FROM attendees WHERE id = ? AND order_id = ? LIMIT 1');
    $passStmt->execute([$passParam, $orderId]);
    if (!$passStmt->fetch()) {
      json_response(404, [
        'error' => 'pass_not_found',
        'message' => 'That pass is not on this order.',
      ]);
    }
    $attendeeIds = [$passParam];
  }

  $url = mail_order_success_url($orderId, null, $attendeeIds);
  $shortUrl = mail_order_short_ticket_url($orderId);
  if ($url === '') {
    json_response(500, [
      'error' => 'ticket_link_failed',
      'message' => 'Could not create a shareable ticket link.',
    ]);
  }

  json_response(200, [
    'ok' => true,
    'url' => $url,
    'shortUrl' => $shortUrl !== '' ? $shortUrl : $url,
    'orderId' => (string)$orderId,
    'attendeeId' => $passParam > 0 ? (string)$passParam : null,
  ]);
}

if (preg_match('#^/events/(\\d+)/bank-transfer-orders$#', $path, $m) && $method === 'GET') {
  $eventId = (int)$m[1];
  $uid = require_organizer_user_id();
  $pdo = db();
  ensure_order_bank_transfer_columns($pdo);
  $ev = load_event_row_or_404($pdo, $eventId);
  deny_unless_event_row_access($pdo, $ev, $uid, 'viewer');

  $statusFilter = trim((string)($_GET['status'] ?? 'pending'));
  if (!in_array($statusFilter, ['pending', 'paid', 'failed', 'all'], true)) {
    $statusFilter = 'pending';
  }

  $sql =
    "SELECT * FROM orders
     WHERE event_id = ? AND payment_method = 'bank_transfer'";
  $params = [$eventId];
  if ($statusFilter !== 'all') {
    $sql .= ' AND status = ?';
    $params[] = $statusFilter;
  }
  $sql .= ' ORDER BY created_at DESC LIMIT 100';
  $stmt = $pdo->prepare($sql);
  $stmt->execute($params);

  $orders = [];
  while ($row = $stmt->fetch()) {
    $items = json_decode($row['tickets_json'], true);
    if (!is_array($items)) $items = [];
    $orders[] = array_merge([
      'id' => (string)$row['id'],
      'eventId' => (string)$row['event_id'],
      'buyerName' => $row['buyer_name'] ?? null,
      'buyerEmail' => $row['buyer_email'],
      'buyerPhone' => $row['buyer_phone'] ?? null,
      'tickets' => $items,
      'totalAmount' => ((int)$row['total_amount_cents']) / 100,
      'status' => $row['status'],
      'createdAt' => gmdate('c', strtotime($row['created_at'])),
    ], map_order_payment_fields($row));
  }

  json_response(200, ['orders' => $orders]);
}

if (preg_match('#^/orders/(\\d+)$#', $path, $m) && $method === 'GET') {
  $orderId = (int)$m[1];
  $uid = current_user_id();
  $accessToken = trim((string)($_GET['token'] ?? ''));
  $pdo = db();
  $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
  $stmt->execute([$orderId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'order_not_found']);

  $eventOwnerStmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $eventOwnerStmt->execute([(int)$row['event_id']]);
  $eventOwner = $eventOwnerStmt->fetch();
  $buyerEmailNorm = strtolower(trim((string)($row['buyer_email'] ?? '')));
  $isBuyer = false;
  if ($uid !== null) {
    if ((int)($row['buyer_user_id'] ?? 0) === $uid) {
      $isBuyer = true;
    } else {
      $buyerUser = load_user_profile($uid);
      $userEmailNorm = strtolower(trim((string)($buyerUser['email'] ?? '')));
      if ($buyerEmailNorm !== '' && $userEmailNorm !== '' && $buyerEmailNorm === $userEmailNorm) {
        $isBuyer = true;
      }
    }
  }
  $isOrganizerAccess = ($uid !== null) && user_can_access_event($pdo, (int)$row['event_id'], $uid, 'viewer');
  $tokenPayload = $accessToken !== '' ? order_access_token_payload($accessToken, $orderId) : null;
  $hasAccessToken = $tokenPayload !== null;
  if (!$isBuyer && !$isOrganizerAccess && !$hasAccessToken) {
    json_response(403, [
      'error' => 'forbidden',
      'message' => 'This confirmation link is invalid or expired. Open the latest link from your SMS or email.',
    ]);
  }

  if ($hasAccessToken && (string)$row['status'] === 'pending') {
    $pm = trim((string)($row['payment_method'] ?? ''));
    if ($pm !== 'bank_transfer') {
      payhere_sync_order_from_transactions($pdo, $orderId);
      $stmt = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1');
      $stmt->execute([$orderId]);
      $row = $stmt->fetch();
      if (!$row) json_response(404, ['error' => 'order_not_found']);
    }
  }

  // Scoped ticket links always limit visibility — even if organizer/buyer is logged in.
  $attendeeFilterIds = null;
  $passParam = (int)($_GET['pass'] ?? 0);
  if ($hasAccessToken) {
    $scopedIds = order_access_token_attendee_ids($tokenPayload);
    if ($scopedIds !== null) {
      $attendeeFilterIds = $scopedIds;
      if ($passParam > 0) {
        if (!in_array($passParam, $attendeeFilterIds, true)) {
          json_response(403, ['error' => 'forbidden', 'message' => 'This ticket link is not valid for that pass.']);
        }
        $attendeeFilterIds = [$passParam];
      }
    } elseif ($passParam > 0) {
      // Purchaser token + ?pass= — share a single QR without re-issuing a scoped token.
      $attendeeFilterIds = [$passParam];
    }
  }

  $items = json_decode($row['tickets_json'], true);
  if (!is_array($items)) $items = [];
  $stmt2 = $pdo->prepare(
    'SELECT a.id, a.ticket_id, a.full_name, a.email, a.phone, a.qr_token, a.checked_in_at, a.custom_fields_json, t.name AS ticket_name
     FROM attendees a
     LEFT JOIN tickets t ON t.id = a.ticket_id
     WHERE a.order_id = ?
     ORDER BY a.id ASC'
  );
  $stmt2->execute([$orderId]);
  $att = [];
  while ($a = $stmt2->fetch()) {
    $attendeeRowId = (int)$a['id'];
    if ($attendeeFilterIds !== null && !in_array($attendeeRowId, $attendeeFilterIds, true)) {
      continue;
    }
    $rowShape = [
      'id' => (string)$a['id'],
      'ticketId' => (string)$a['ticket_id'],
      'ticketName' => $a['ticket_name'] ?? null,
      'fullName' => $a['full_name'],
      'email' => $a['email'],
      'phone' => $a['phone'],
      'qrToken' => $a['qr_token'],
      'checkedInAt' => $a['checked_in_at'] ? gmdate('c', strtotime($a['checked_in_at'])) : null,
    ];
    $custom = decode_attendee_custom_fields($a['custom_fields_json'] ?? null);
    if ($custom !== null) $rowShape['customFields'] = without_file_answers($custom);
    $att[] = $rowShape;
  }

  if ($attendeeFilterIds !== null && count($att) === 0 && (string)$row['status'] === 'paid') {
    payhere_sync_order_from_transactions($pdo, $orderId);
    $stmt2->execute([$orderId]);
    $att = [];
    while ($a = $stmt2->fetch()) {
      $attendeeRowId = (int)$a['id'];
      if ($attendeeFilterIds !== null && !in_array($attendeeRowId, $attendeeFilterIds, true)) {
        continue;
      }
      $retryShape = [
        'id' => (string)$a['id'],
        'ticketId' => (string)$a['ticket_id'],
        'ticketName' => $a['ticket_name'] ?? null,
        'fullName' => $a['full_name'],
        'email' => $a['email'],
        'phone' => $a['phone'],
        'qrToken' => $a['qr_token'],
        'checkedInAt' => $a['checked_in_at'] ? gmdate('c', strtotime($a['checked_in_at'])) : null,
      ];
      $customRetry = decode_attendee_custom_fields($a['custom_fields_json'] ?? null);
      if ($customRetry !== null) $retryShape['customFields'] = without_file_answers($customRetry);
      $att[] = $retryShape;
    }
  }

  if ($attendeeFilterIds !== null && count($att) === 0) {
    json_response(403, ['error' => 'forbidden', 'message' => 'Ticket pass not found for this order.']);
  }

  $viewScope = $attendeeFilterIds !== null ? 'attendee' : 'order';

  ensure_order_bank_transfer_columns($pdo);
  $paymentFields = map_order_payment_fields($row);
  $bankTransferDetails = null;
  if (($paymentFields['paymentMethod'] ?? '') === 'bank_transfer') {
    $organizerId = (int)($eventOwner['organizer_user_id'] ?? 0);
    $profileRow = load_organizer_profile_row($pdo, $organizerId);
    $bankTransferDetails = organizer_receiving_bank_api_shape($profileRow);
  }

  $eventPayload = null;
  if ($hasAccessToken || $isBuyer || $isOrganizerAccess) {
    $evStmt = $pdo->prepare('SELECT * FROM events WHERE id = ? LIMIT 1');
    $evStmt->execute([(int)$row['event_id']]);
    $evRow = $evStmt->fetch();
    if ($evRow) {
      $eventPayload = map_public_event_row($evRow, $pdo);
    }
  }

  if (function_exists('ensure_order_coupon_columns')) {
    ensure_order_coupon_columns($pdo);
    // Reload coupon fields if the SELECT * above ran before migration.
    if (!array_key_exists('coupon_code', $row)) {
      $reload = $pdo->prepare('SELECT coupon_code, discount_amount_cents FROM orders WHERE id = ? LIMIT 1');
      $reload->execute([$orderId]);
      $extra = $reload->fetch() ?: [];
      $row = array_merge($row, $extra);
    }
  }
  if (function_exists('ensure_order_extra_fee_columns')) {
    ensure_order_extra_fee_columns($pdo);
    if (!array_key_exists('extra_fee_cents', $row)) {
      $reloadFee = $pdo->prepare('SELECT extra_fee_cents, extra_fee_label FROM orders WHERE id = ? LIMIT 1');
      $reloadFee->execute([$orderId]);
      $feeExtra = $reloadFee->fetch() ?: [];
      $row = array_merge($row, $feeExtra);
    }
  }
  $couponCode = trim((string)($row['coupon_code'] ?? ''));
  $discountCents = (int)($row['discount_amount_cents'] ?? 0);
  $extraFeeCents = (int)($row['extra_fee_cents'] ?? 0);
  $extraFeeLabel = trim((string)($row['extra_fee_label'] ?? ''));

  json_response(200, [
    'order' => array_merge([
      'id' => (string)$row['id'],
      'eventId' => (string)$row['event_id'],
      'buyerId' => $row['buyer_user_id'] !== null ? (string)$row['buyer_user_id'] : null,
      'buyerName' => $row['buyer_name'] ?? null,
      'buyerPhone' => $row['buyer_phone'] ?? null,
      'buyerEmail' => $row['buyer_email'],
      'tickets' => $viewScope === 'attendee' ? [] : $items,
      'totalAmount' => ((int)$row['total_amount_cents']) / 100,
      'status' => $row['status'],
      'approvalStatus' => order_approval_status($row),
      'createdAt' => gmdate('c', strtotime($row['created_at'])),
      'attendees' => $att,
      'viewScope' => $viewScope,
      'bankTransfer' => $bankTransferDetails,
      'couponCode' => $couponCode !== '' ? $couponCode : null,
      'discountAmount' => $discountCents > 0 ? $discountCents / 100 : 0,
      'extraFeeAmount' => $extraFeeCents > 0 ? $extraFeeCents / 100 : 0,
      'extraFeeLabel' => $extraFeeCents > 0 && $extraFeeLabel !== '' ? $extraFeeLabel : null,
    ], $paymentFields),
    'event' => $eventPayload,
  ]);
}

if ($path === '/me/orders' && $method === 'GET') {
  $uid = require_user_id();
  $user = load_user_profile($uid);
  $pdo = db();

  $stmt = $pdo->prepare(
    'SELECT o.*
     FROM orders o
     WHERE o.buyer_user_id = ?
        OR o.buyer_email = ?
     ORDER BY o.created_at DESC'
  );
  $stmt->execute([$uid, $user['email']]);

  $orders = [];
  while ($row = $stmt->fetch()) {
    $items = json_decode($row['tickets_json'], true);
    if (!is_array($items)) $items = [];

    $eventStmt = $pdo->prepare(
      'SELECT e.id, e.slug, e.title, e.event_date, e.location, e.banner_url, u.email AS organizer_email, u.display_name AS organizer_name
       FROM events e
       JOIN users u ON u.id = e.organizer_user_id
       WHERE e.id = ?
       LIMIT 1'
    );
    $eventStmt->execute([(int)$row['event_id']]);
    $event = $eventStmt->fetch();

    $attStmt = $pdo->prepare('SELECT id, ticket_id, full_name, email, phone, qr_token, checked_in_at FROM attendees WHERE order_id = ? ORDER BY id ASC');
    $attStmt->execute([(int)$row['id']]);
    $attendees = [];
    while ($a = $attStmt->fetch()) {
      $attendees[] = [
        'id' => (string)$a['id'],
        'ticketId' => (string)$a['ticket_id'],
        'fullName' => $a['full_name'],
        'email' => $a['email'],
        'phone' => $a['phone'],
        'qrToken' => $a['qr_token'],
        'checkedInAt' => $a['checked_in_at'] ? gmdate('c', strtotime($a['checked_in_at'])) : null,
      ];
    }

    $orders[] = [
      'id' => (string)$row['id'],
      'eventId' => (string)$row['event_id'],
      'buyerId' => $row['buyer_user_id'] !== null ? (string)$row['buyer_user_id'] : null,
      'buyerName' => $row['buyer_name'] ?? null,
      'buyerPhone' => $row['buyer_phone'] ?? null,
      'buyerEmail' => $row['buyer_email'],
      'tickets' => $items,
      'totalAmount' => ((int)$row['total_amount_cents']) / 100,
      'status' => $row['status'],
      'approvalStatus' => order_approval_status($row),
      'createdAt' => gmdate('c', strtotime($row['created_at'])),
      'attendees' => $attendees,
      'event' => $event ? [
        'id' => (string)$event['id'],
        'slug' => $event['slug'],
        'title' => $event['title'],
        'date' => gmdate('c', strtotime($event['event_date'])),
        'location' => $event['location'],
        'bannerUrl' => $event['banner_url'],
        'organizerEmail' => $event['organizer_email'],
        'organizerName' => $event['organizer_name'],
      ] : null,
    ];
  }

  json_response(200, ['orders' => $orders]);
}

// ---- Speakers ----
if (preg_match('#^/events/(\\d+)/speakers$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $stmt2 = db()->prepare('SELECT * FROM speakers WHERE event_id = ? ORDER BY id DESC');
  $stmt2->execute([$eventId]);
  $speakers = [];
  while ($s = $stmt2->fetch()) {
    $speakers[] = [
      'id' => (string)$s['id'],
      'eventId' => (string)$s['event_id'],
      'name' => $s['name'],
      'title' => $s['title'],
      'company' => $s['company'],
      'bio' => $s['bio'],
      'avatarUrl' => $s['avatar_url'],
      'createdAt' => gmdate('c', strtotime($s['created_at'])),
    ];
  }
  json_response(200, ['speakers' => $speakers]);
}

if (preg_match('#^/events/(\\d+)/speakers$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();

  $name = trim((string)($body['name'] ?? ''));
  $title = trim((string)($body['title'] ?? ''));
  $company = trim((string)($body['company'] ?? ''));
  $bio = trim((string)($body['bio'] ?? ''));
  $avatarUrl = trim((string)($body['avatarUrl'] ?? ''));
  if ($name === '') json_response(400, ['error' => 'invalid_name']);

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $ins = $pdo->prepare('INSERT INTO speakers (event_id, name, title, company, bio, avatar_url) VALUES (?, ?, ?, ?, ?, ?)');
  $ins->execute([
    $eventId,
    $name,
    $title !== '' ? $title : null,
    $company !== '' ? $company : null,
    $bio !== '' ? $bio : null,
    $avatarUrl !== '' ? $avatarUrl : null,
  ]);
  json_response(201, ['speakerId' => (string)$pdo->lastInsertId()]);
}

if (preg_match('#^/events/(\\d+)/speakers/(\\d+)$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $speakerId = (int)$m[2];
  $body = read_json_body();

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $stmt2 = $pdo->prepare('SELECT id FROM speakers WHERE id = ? AND event_id = ? LIMIT 1');
  $stmt2->execute([$speakerId, $eventId]);
  if (!$stmt2->fetch()) json_response(404, ['error' => 'speaker_not_found']);

  $name = trim((string)($body['name'] ?? ''));
  if ($name === '') json_response(400, ['error' => 'invalid_name']);
  $title = trim((string)($body['title'] ?? ''));
  $company = trim((string)($body['company'] ?? ''));
  $bio = trim((string)($body['bio'] ?? ''));
  $avatarUrl = trim((string)($body['avatarUrl'] ?? ''));

  $upd = $pdo->prepare('UPDATE speakers SET name = ?, title = ?, company = ?, bio = ?, avatar_url = ? WHERE id = ? AND event_id = ?');
  $upd->execute([
    $name,
    $title !== '' ? $title : null,
    $company !== '' ? $company : null,
    $bio !== '' ? $bio : null,
    $avatarUrl !== '' ? $avatarUrl : null,
    $speakerId,
    $eventId,
  ]);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/events/(\\d+)/speakers/(\\d+)/delete$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $speakerId = (int)$m[2];

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $del = $pdo->prepare('DELETE FROM speakers WHERE id = ? AND event_id = ?');
  $del->execute([$speakerId, $eventId]);
  json_response(200, ['ok' => true]);
}

// ---- Sessions (Agenda) ----
if (preg_match('#^/events/(\\d+)/sessions$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $stmt2 = db()->prepare('SELECT * FROM sessions WHERE event_id = ? ORDER BY starts_at ASC');
  $stmt2->execute([$eventId]);
  $sessions = [];
  while ($s = $stmt2->fetch()) {
    $speakerIds = json_decode($s['speaker_ids_json'], true);
    if (!is_array($speakerIds)) $speakerIds = [];
    $sessions[] = [
      'id' => (string)$s['id'],
      'eventId' => (string)$s['event_id'],
      'title' => $s['title'],
      'description' => $s['description'],
      'startsAt' => gmdate('c', strtotime($s['starts_at'])),
      'endsAt' => gmdate('c', strtotime($s['ends_at'])),
      'location' => $s['location'],
      'speakerIds' => array_map('strval', $speakerIds),
      'createdAt' => gmdate('c', strtotime($s['created_at'])),
    ];
  }
  json_response(200, ['sessions' => $sessions]);
}

if (preg_match('#^/events/(\\d+)/sessions$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();

  $title = trim((string)($body['title'] ?? ''));
  $description = trim((string)($body['description'] ?? ''));
  $startsAt = (string)($body['startsAt'] ?? '');
  $endsAt = (string)($body['endsAt'] ?? '');
  $location = trim((string)($body['location'] ?? ''));
  $speakerIds = $body['speakerIds'] ?? [];

  if ($title === '' || $startsAt === '' || $endsAt === '') json_response(400, ['error' => 'invalid_session']);
  if (!is_array($speakerIds)) $speakerIds = [];

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $ins = $pdo->prepare('INSERT INTO sessions (event_id, title, description, starts_at, ends_at, location, speaker_ids_json) VALUES (?, ?, ?, ?, ?, ?, ?)');
  $ins->execute([
    $eventId,
    $title,
    $description !== '' ? $description : null,
    date('Y-m-d H:i:s', strtotime($startsAt)),
    date('Y-m-d H:i:s', strtotime($endsAt)),
    $location !== '' ? $location : null,
    json_encode(array_values($speakerIds), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
  ]);
  json_response(201, ['sessionId' => (string)$pdo->lastInsertId()]);
}

if (preg_match('#^/events/(\\d+)/sessions/(\\d+)$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $sessionId = (int)$m[2];
  $body = read_json_body();

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $stmt2 = $pdo->prepare('SELECT id FROM sessions WHERE id = ? AND event_id = ? LIMIT 1');
  $stmt2->execute([$sessionId, $eventId]);
  if (!$stmt2->fetch()) json_response(404, ['error' => 'session_not_found']);

  $title = trim((string)($body['title'] ?? ''));
  $description = trim((string)($body['description'] ?? ''));
  $startsAt = (string)($body['startsAt'] ?? '');
  $endsAt = (string)($body['endsAt'] ?? '');
  $location = trim((string)($body['location'] ?? ''));
  $speakerIds = $body['speakerIds'] ?? [];
  if ($title === '' || $startsAt === '' || $endsAt === '') json_response(400, ['error' => 'invalid_session']);
  if (!is_array($speakerIds)) $speakerIds = [];

  $upd = $pdo->prepare('UPDATE sessions SET title = ?, description = ?, starts_at = ?, ends_at = ?, location = ?, speaker_ids_json = ? WHERE id = ? AND event_id = ?');
  $upd->execute([
    $title,
    $description !== '' ? $description : null,
    date('Y-m-d H:i:s', strtotime($startsAt)),
    date('Y-m-d H:i:s', strtotime($endsAt)),
    $location !== '' ? $location : null,
    json_encode(array_values($speakerIds), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
    $sessionId,
    $eventId,
  ]);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/events/(\\d+)/sessions/(\\d+)/delete$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $sessionId = (int)$m[2];

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $del = $pdo->prepare('DELETE FROM sessions WHERE id = ? AND event_id = ?');
  $del->execute([$sessionId, $eventId]);
  json_response(200, ['ok' => true]);
}

// Public: speakers + sessions by event id
if (preg_match('#^/public/events/(\\d+)/speakers$#', $path, $m) && $method === 'GET') {
  $eventId = (int)$m[1];
  require_publishable_event(db(), $eventId);
  $stmt = db()->prepare('SELECT * FROM speakers WHERE event_id = ? ORDER BY id DESC');
  $stmt->execute([$eventId]);
  $speakers = [];
  while ($s = $stmt->fetch()) {
    $speakers[] = [
      'id' => (string)$s['id'],
      'name' => $s['name'],
      'title' => $s['title'],
      'company' => $s['company'],
      'bio' => $s['bio'],
      'avatarUrl' => $s['avatar_url'],
    ];
  }
  json_response(200, ['speakers' => $speakers]);
}

if (preg_match('#^/public/events/(\\d+)/sessions$#', $path, $m) && $method === 'GET') {
  $eventId = (int)$m[1];
  require_publishable_event(db(), $eventId);
  $stmt = db()->prepare('SELECT * FROM sessions WHERE event_id = ? ORDER BY starts_at ASC');
  $stmt->execute([$eventId]);
  $sessions = [];
  while ($s = $stmt->fetch()) {
    $speakerIds = json_decode($s['speaker_ids_json'], true);
    if (!is_array($speakerIds)) $speakerIds = [];
    $sessions[] = [
      'id' => (string)$s['id'],
      'title' => $s['title'],
      'description' => $s['description'],
      'startsAt' => gmdate('c', strtotime($s['starts_at'])),
      'endsAt' => gmdate('c', strtotime($s['ends_at'])),
      'location' => $s['location'],
      'speakerIds' => array_map('strval', $speakerIds),
    ];
  }
  json_response(200, ['sessions' => $sessions]);
}

// ---- Event visitor tracking (Meta Pixel / GA overrides) ----
if (preg_match('#^/events/(\\d+)/tracking$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'viewer');
  $row = load_event_row_or_404($pdo, $eventId);
  $mapped = map_public_event_row($row, $pdo);
  json_response(200, [
    'metaPixelId' => $mapped['eventMetaPixelId'] ?? null,
    'gaMeasurementId' => $mapped['eventGaMeasurementId'] ?? null,
    'tiktokPixelId' => $mapped['eventTiktokPixelId'] ?? null,
    'googleAdsId' => $mapped['eventGoogleAdsId'] ?? null,
    'googleAdsConversionLabel' => $mapped['eventGoogleAdsConversionLabel'] ?? null,
    'customHeadHtml' => $mapped['eventCustomHeadHtml'] ?? null,
    'organizationMetaPixelId' => $mapped['organizationMetaPixelId'] ?? null,
    'organizationGaMeasurementId' => $mapped['organizationGaMeasurementId'] ?? null,
    'organizationTiktokPixelId' => $mapped['organizationTiktokPixelId'] ?? null,
    'organizationGoogleAdsId' => $mapped['organizationGoogleAdsId'] ?? null,
    'organizationGoogleAdsConversionLabel' => $mapped['organizationGoogleAdsConversionLabel'] ?? null,
    'organizationCustomHeadHtml' => $mapped['organizationCustomHeadHtml'] ?? null,
    'effectiveMetaPixelId' => $mapped['metaPixelId'] ?? null,
    'effectiveGaMeasurementId' => $mapped['gaMeasurementId'] ?? null,
    'effectiveTiktokPixelId' => $mapped['tiktokPixelId'] ?? null,
    'effectiveGoogleAdsId' => $mapped['googleAdsId'] ?? null,
    'effectiveGoogleAdsConversionLabel' => $mapped['googleAdsConversionLabel'] ?? null,
    'effectiveCustomHeadHtml' => $mapped['customHeadHtml'] ?? null,
  ]);
}

if (preg_match('#^/events/(\\d+)/tracking$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  $row = load_event_row_or_404($pdo, $eventId);
  $existing = event_marketing_overrides_from_row($row);

  $metaRaw = array_key_exists('metaPixelId', $body)
    ? (string)($body['metaPixelId'] ?? '')
    : (string)($existing['metaPixelId'] ?? '');
  $gaRaw = array_key_exists('gaMeasurementId', $body)
    ? (string)($body['gaMeasurementId'] ?? '')
    : (string)($existing['gaMeasurementId'] ?? '');
  $tiktokRaw = array_key_exists('tiktokPixelId', $body)
    ? (string)($body['tiktokPixelId'] ?? '')
    : (string)($existing['tiktokPixelId'] ?? '');
  $adsIdRaw = array_key_exists('googleAdsId', $body)
    ? (string)($body['googleAdsId'] ?? '')
    : (string)($existing['googleAdsId'] ?? '');
  $adsLabelRaw = array_key_exists('googleAdsConversionLabel', $body)
    ? (string)($body['googleAdsConversionLabel'] ?? '')
    : (string)($existing['googleAdsConversionLabel'] ?? '');
  $customHeadRaw = array_key_exists('customHeadHtml', $body)
    ? (string)($body['customHeadHtml'] ?? '')
    : (string)($existing['customHeadHtml'] ?? '');

  $metaPixelId = normalize_meta_pixel_id($metaRaw);
  if ($metaPixelId === false) {
    json_response(400, [
      'error' => 'invalid_meta_pixel_id',
      'message' => 'Meta Pixel ID must be a numeric Pixel ID from Events Manager.',
    ]);
  }
  $gaMeasurementId = normalize_ga_measurement_id($gaRaw);
  if ($gaMeasurementId === false) {
    json_response(400, [
      'error' => 'invalid_ga_measurement_id',
      'message' => 'Google Analytics ID must look like G-XXXXXXXXXX.',
    ]);
  }
  $tiktokPixelId = normalize_tiktok_pixel_id($tiktokRaw);
  if ($tiktokPixelId === false) {
    json_response(400, [
      'error' => 'invalid_tiktok_pixel_id',
      'message' => 'TikTok Pixel ID must be the alphanumeric Pixel ID from TikTok Events Manager.',
    ]);
  }
  $googleAdsId = normalize_google_ads_id($adsIdRaw);
  if ($googleAdsId === false) {
    json_response(400, [
      'error' => 'invalid_google_ads_id',
      'message' => 'Google Ads ID must look like AW-123456789.',
    ]);
  }
  $googleAdsConversionLabel = normalize_google_ads_conversion_label($adsLabelRaw);
  if ($googleAdsConversionLabel === false) {
    json_response(400, [
      'error' => 'invalid_google_ads_conversion_label',
      'message' => 'Google Ads conversion label looks invalid.',
    ]);
  }
  $customHeadHtml = normalize_custom_head_html($customHeadRaw);
  if ($customHeadHtml === false) {
    json_response(400, [
      'error' => 'invalid_custom_head_html',
      'message' => 'Custom head code must be under 20KB and use head tags only (script, meta, link, style, noscript). Do not include html/body/iframe tags.',
    ]);
  }

  $overrides = set_event_marketing_overrides($pdo, $eventId, [
    'metaPixelId' => $metaPixelId,
    'gaMeasurementId' => $gaMeasurementId,
    'tiktokPixelId' => $tiktokPixelId,
    'googleAdsId' => $googleAdsId,
    'googleAdsConversionLabel' => $googleAdsConversionLabel,
    'customHeadHtml' => $customHeadHtml,
  ]);
  $fresh = load_event_row_or_404($pdo, $eventId);
  $mapped = map_public_event_row($fresh, $pdo);
  json_response(200, [
    'ok' => true,
    'metaPixelId' => $overrides['metaPixelId'],
    'gaMeasurementId' => $overrides['gaMeasurementId'],
    'tiktokPixelId' => $overrides['tiktokPixelId'],
    'googleAdsId' => $overrides['googleAdsId'],
    'googleAdsConversionLabel' => $overrides['googleAdsConversionLabel'],
    'customHeadHtml' => $overrides['customHeadHtml'],
    'organizationMetaPixelId' => $mapped['organizationMetaPixelId'] ?? null,
    'organizationGaMeasurementId' => $mapped['organizationGaMeasurementId'] ?? null,
    'organizationTiktokPixelId' => $mapped['organizationTiktokPixelId'] ?? null,
    'organizationGoogleAdsId' => $mapped['organizationGoogleAdsId'] ?? null,
    'organizationGoogleAdsConversionLabel' => $mapped['organizationGoogleAdsConversionLabel'] ?? null,
    'organizationCustomHeadHtml' => $mapped['organizationCustomHeadHtml'] ?? null,
    'effectiveMetaPixelId' => $mapped['metaPixelId'] ?? null,
    'effectiveGaMeasurementId' => $mapped['gaMeasurementId'] ?? null,
    'effectiveTiktokPixelId' => $mapped['tiktokPixelId'] ?? null,
    'effectiveGoogleAdsId' => $mapped['googleAdsId'] ?? null,
    'effectiveGoogleAdsConversionLabel' => $mapped['googleAdsConversionLabel'] ?? null,
    'effectiveCustomHeadHtml' => $mapped['customHeadHtml'] ?? null,
    'event' => $mapped,
  ]);
}

// ---- Purchase limits (ticket restrictions) ----
if (preg_match('#^/events/(\\d+)/purchase-limits$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'viewer');
  $row = load_event_row_or_404($pdo, $eventId);
  $limits = event_purchase_limits_from_row($row);
  json_response(200, [
    'maxTicketsPerOrder' => $limits['maxTicketsPerOrder'],
    'maxTicketsPerCustomer' => $limits['maxTicketsPerCustomer'],
    'enabled' => $limits['enabled'],
  ]);
}

if (preg_match('#^/events/(\\d+)/purchase-limits$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  $row = load_event_row_or_404($pdo, $eventId);
  $existing = event_purchase_limits_from_row($row);

  $maxPerOrder = array_key_exists('maxTicketsPerOrder', $body)
    ? parse_optional_positive_limit($body['maxTicketsPerOrder'])
    : $existing['maxTicketsPerOrder'];
  $maxPerCustomer = array_key_exists('maxTicketsPerCustomer', $body)
    ? parse_optional_positive_limit($body['maxTicketsPerCustomer'])
    : $existing['maxTicketsPerCustomer'];

  $limits = set_event_purchase_limits($pdo, $eventId, $maxPerOrder, $maxPerCustomer);
  json_response(200, [
    'ok' => true,
    'maxTicketsPerOrder' => $limits['maxTicketsPerOrder'],
    'maxTicketsPerCustomer' => $limits['maxTicketsPerCustomer'],
    'enabled' => $limits['enabled'],
  ]);
}

// ---- Attendees + Check-in ----
if (preg_match('#^/events/(\\d+)/checkin-config$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid);
  $pin = get_event_checkin_pin($pdo, $eventId);
  if ($pin === null) {
    $pin = set_event_checkin_pin($pdo, $eventId, null);
  }
  json_response(200, [
    'staffPin' => $pin,
    'staffUrl' => staff_checkin_public_url($eventId),
  ]);
}

if (preg_match('#^/events/(\\d+)/checkin-config$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid);
  $regenerate = !empty($body['regenerate']);
  $customPin = isset($body['pin']) ? (string)$body['pin'] : null;
  if ($regenerate) {
    $pin = set_event_checkin_pin($pdo, $eventId, null);
  } elseif ($customPin !== null && $customPin !== '') {
    $pin = set_event_checkin_pin($pdo, $eventId, $customPin);
  } else {
    $pin = get_event_checkin_pin($pdo, $eventId);
    if ($pin === null) $pin = set_event_checkin_pin($pdo, $eventId, null);
  }
  json_response(200, [
    'ok' => true,
    'staffPin' => $pin,
    'staffUrl' => staff_checkin_public_url($eventId),
  ]);
}

if (preg_match('#^/events/(\\d+)/checkin/verify-pin$#', $path, $m) && $method === 'POST') {
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pin = normalize_checkin_pin((string)($body['staffPin'] ?? ''));
  if ($pin === '') json_response(400, ['error' => 'invalid_staff_pin']);
  $pdo = db();
  $stmt = $pdo->prepare('SELECT id, title, status FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $ev = $stmt->fetch();
  if (!$ev) json_response(404, ['error' => 'event_not_found']);
  if ((string)$ev['status'] !== 'published') {
    json_response(403, [
      'error' => 'event_not_live',
      'message' => 'This event is not published yet. Publish the event in the dashboard, then try again.',
    ]);
  }
  if (!verify_event_checkin_pin($pdo, $eventId, $pin)) {
    json_response(403, ['error' => 'invalid_staff_pin', 'message' => 'Incorrect PIN for this event.']);
  }
  json_response(200, ['ok' => true, 'eventTitle' => (string)$ev['title']]);
}

if (preg_match('#^/events/(\\d+)/checkin/scans$#', $path, $m) && $method === 'GET') {
  $eventId = (int)$m[1];
  $pin = normalize_checkin_pin((string)($_GET['staffPin'] ?? ''));
  $volunteerSessionId = normalize_volunteer_session_id((string)($_GET['volunteerSessionId'] ?? ''));
  $organizerWide = !empty($_GET['organizerWide']);
  if ($pin === '') json_response(401, ['error' => 'checkin_unauthorized']);
  if ($volunteerSessionId === '') json_response(400, ['error' => 'invalid_volunteer_session']);

  $pdo = db();
  if (!verify_event_checkin_pin($pdo, $eventId, $pin)) {
    json_response(403, ['error' => 'invalid_staff_pin', 'message' => 'Incorrect PIN for this event.']);
  }

  $limit = min(200, max(1, (int)($_GET['limit'] ?? 100)));
  $scans = fetch_volunteer_checkin_scans($pdo, $eventId, $volunteerSessionId, $limit, $organizerWide);
  json_response(200, ['scans' => $scans, 'total' => count($scans)]);
}

if (preg_match('#^/events/(\\d+)/attendees$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];

  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'viewer');

  $q = trim((string)($_GET['q'] ?? ''));
  $status = trim((string)($_GET['status'] ?? 'all'));
  $limit = (int)($_GET['limit'] ?? 500);
  if ($limit < 1) $limit = 1;
  if ($limit > 2000) $limit = 2000;

  $where = 'a.event_id = ?';
  $params = [$eventId];
  if ($status === 'checked_in') {
    $where .= ' AND a.checked_in_at IS NOT NULL';
  } elseif ($status === 'pending') {
    $where .= ' AND a.checked_in_at IS NULL';
  }
  if ($q !== '') {
    $like = '%' . $q . '%';
    $where .= ' AND (a.full_name LIKE ? OR a.email LIKE ? OR a.qr_token LIKE ? OR t.name LIKE ?)';
    array_push($params, $like, $like, $like, $like);
  }

  $sql =
    'SELECT a.id, a.ticket_id, a.full_name, a.email, a.phone, a.qr_token, a.checked_in_at, a.created_at, a.custom_fields_json, t.name AS ticket_name
     FROM attendees a
     JOIN tickets t ON t.id = a.ticket_id
     WHERE ' . $where . '
     ORDER BY a.checked_in_at IS NULL DESC, a.created_at DESC
     LIMIT ?';
  $params[] = $limit;

  $stmt2 = $pdo->prepare($sql);
  $stmt2->execute($params);

  $attendees = [];
  while ($a = $stmt2->fetch()) {
    $attendees[] = attendee_api_shape($a, $eventId);
  }

  // Opportunistic reminder pass while organizers are in the attendee module.
  try {
    maybe_process_online_event_reminders($pdo, 180);
  } catch (Throwable $e) {
    // Never block attendee listing on reminder failures.
  }

  json_response(200, ['attendees' => describe_attendee_files($pdo, $eventId, $attendees), 'stats' => fetch_attendee_stats($pdo, $eventId)]);
}

if (preg_match('#^/events/(\\d+)/attendees$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();

  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_order_policy_acceptance_columns($pdo);
  ensure_order_bank_transfer_columns($pdo);
  ensure_attendees_custom_fields_column($pdo);

  $ev = load_event_row_or_404($pdo, $eventId);
  $ticketId = (int)($body['ticketId'] ?? 0);
  $fullName = trim((string)($body['fullName'] ?? ''));
  $email = strtolower(trim((string)($body['email'] ?? '')));
  $phone = trim((string)($body['phone'] ?? ''));
  $customFields = $body['customFields'] ?? [];
  $sendEmail = !array_key_exists('sendEmail', $body) || !empty($body['sendEmail']);

  if ($ticketId <= 0) json_response(400, ['error' => 'invalid_ticket', 'message' => 'Select a ticket type.']);
  if ($fullName === '') json_response(400, ['error' => 'invalid_full_name', 'message' => 'Attendee name is required.']);
  if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    json_response(400, ['error' => 'invalid_email', 'message' => 'Enter a valid email address.']);
  }

  $checkoutFields = checkout_fields_from_event_row($ev);
  validate_attendee_custom_fields($checkoutFields, is_array($customFields) ? $customFields : []);

  $normalized = normalize_order_items_from_db($pdo, $eventId, [
    ['ticketId' => $ticketId, 'quantity' => 1],
  ], true);
  $normalizedItems = $normalized['items'];
  $ticketPriceCents = (int)$normalized['totalCents'];

  $paymentMode = strtolower(trim((string)($body['paymentMode'] ?? 'complimentary')));
  if (!in_array($paymentMode, ['complimentary', 'paid'], true)) {
    json_response(400, [
      'error' => 'invalid_payment_mode',
      'message' => 'Choose complimentary or paid for this registration.',
    ]);
  }

  $manualMethod = strtolower(trim((string)($body['manualPaymentMethod'] ?? 'cash')));
  $allowedManualMethods = ['cash', 'bank_transfer', 'card', 'other'];
  if ($paymentMode === 'paid' && !in_array($manualMethod, $allowedManualMethods, true)) {
    json_response(400, [
      'error' => 'invalid_manual_payment_method',
      'message' => 'Select how payment was collected (cash, bank transfer, card, or other).',
    ]);
  }

  if ($paymentMode === 'complimentary') {
    $totalCents = 0;
    $orderPaymentMethod = 'complimentary';
    $txnReference = 'manual_complimentary';
  } else {
    if (array_key_exists('amount', $body) && $body['amount'] !== null && $body['amount'] !== '') {
      $amountLkr = (float)$body['amount'];
      if ($amountLkr < 0) {
        json_response(400, ['error' => 'invalid_amount', 'message' => 'Payment amount cannot be negative.']);
      }
      $totalCents = (int)round($amountLkr * 100);
    } else {
      $totalCents = $ticketPriceCents;
    }
    if ($totalCents <= 0 && $ticketPriceCents > 0) {
      json_response(400, [
        'error' => 'invalid_amount',
        'message' => 'Enter the amount collected, or choose complimentary.',
      ]);
    }
    $orderPaymentMethod = 'manual_' . $manualMethod;
    $txnReference = 'manual_' . $manualMethod;
  }

  $attendees = [[
    'ticketId' => (string)$ticketId,
    'fullName' => $fullName,
    'email' => $email,
    'phone' => $phone,
    'customFields' => is_array($customFields) ? $customFields : [],
  ]];
  validate_attendees_for_order($normalizedItems, $attendees, $checkoutFields);
  $attendees = validate_ticket_answers([], $attendees, $checkoutFields);
  $fileRefs = require_issued_checkout_files($pdo, $eventId, $attendees, $checkoutFields);

  $pdo->beginTransaction();
  try {
    $ins = $pdo->prepare(
      'INSERT INTO orders (event_id, buyer_user_id, buyer_name, buyer_phone, buyer_email, tickets_json, total_amount_cents, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $ins->execute([
      $eventId,
      $uid,
      $fullName,
      $phone !== '' ? $phone : null,
      $email,
      json_encode($normalizedItems, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
      $totalCents,
      'paid',
    ]);
    $orderId = (int)$pdo->lastInsertId();
    mark_order_policy_acceptance($pdo, $orderId);
    set_order_payment_method($pdo, $orderId, $orderPaymentMethod);
    attach_checkout_files($pdo, $orderId, $fileRefs);
    upsert_transaction($pdo, $eventId, $uid, $orderId, $totalCents, 'paid', $txnReference);
    increment_ticket_sold_counts($pdo, $normalizedItems);

    $createdCount = insert_attendees_for_order(
      $pdo,
      $orderId,
      $eventId,
      $attendees,
      $email,
      $phone,
      $fullName,
      $checkoutFields
    );
    if ($createdCount !== 1) {
      throw new Exception('invalid_attendee');
    }

    $attStmt = $pdo->prepare(
      'SELECT a.id, a.ticket_id, a.full_name, a.email, a.phone, a.qr_token, a.checked_in_at, a.created_at, a.custom_fields_json, t.name AS ticket_name
       FROM attendees a
       JOIN tickets t ON t.id = a.ticket_id
       WHERE a.order_id = ? AND a.event_id = ?
       ORDER BY a.id DESC
       LIMIT 1'
    );
    $attStmt->execute([$orderId, $eventId]);
    $attRow = $attStmt->fetch();
    if (!$attRow) {
      throw new Exception('attendee_missing');
    }

    $pdo->commit();
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log(sprintf('[turnout] manual attendee register failed: %s', $e->getMessage()));
    json_response(400, [
      'error' => 'attendee_create_failed',
      'message' => 'Could not register attendee. Check ticket availability and try again.',
    ]);
  }

  if ($sendEmail) {
    try {
      send_order_confirmation_email($pdo, $orderId);
    } catch (Throwable $e) {
      error_log(sprintf('[turnout] manual attendee email failed order=%d: %s', $orderId, $e->getMessage()));
    }
    try {
      send_order_confirmation_sms($pdo, $orderId);
    } catch (Throwable $e) {
      error_log(sprintf('[turnout] manual attendee sms failed order=%d: %s', $orderId, $e->getMessage()));
    }
  }

  json_response(201, [
    'ok' => true,
    'orderId' => (string)$orderId,
    'attendee' => describe_attendee_files($pdo, $eventId, [attendee_api_shape($attRow, $eventId)])[0],
    'stats' => fetch_attendee_stats($pdo, $eventId),
    'emailSent' => $sendEmail,
    'payment' => [
      'mode' => $paymentMode,
      'method' => $paymentMode === 'paid' ? $manualMethod : null,
      'amount' => $totalCents / 100,
      'paymentMethod' => $orderPaymentMethod,
    ],
  ]);
}

if (preg_match('#^/events/(\\d+)/invitees$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_order_bank_transfer_columns($pdo);
  ensure_attendees_custom_fields_column($pdo);

  $stmt = $pdo->prepare(
    'SELECT a.id, a.order_id, a.ticket_id, a.full_name, a.email, a.phone, a.qr_token, a.checked_in_at, a.created_at,
            a.custom_fields_json, t.name AS ticket_name
     FROM attendees a
     INNER JOIN orders o ON o.id = a.order_id
     LEFT JOIN tickets t ON t.id = a.ticket_id
     WHERE a.event_id = ? AND o.payment_method = ?
     ORDER BY a.id DESC
     LIMIT 2000'
  );
  $stmt->execute([$eventId, 'vip_invite']);
  $invitees = [];
  while ($row = $stmt->fetch()) {
    $shape = attendee_api_shape($row, $eventId);
    $shape['orderId'] = (string)$row['order_id'];
    $invitees[] = $shape;
  }
  json_response(200, ['invitees' => describe_attendee_files($pdo, $eventId, $invitees)]);
}

if (preg_match('#^/events/(\\d+)/invitees/bulk$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();

  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_order_policy_acceptance_columns($pdo);
  ensure_order_bank_transfer_columns($pdo);
  ensure_attendees_custom_fields_column($pdo);

  $ticketId = (int)($body['ticketId'] ?? 0);
  $sendEmail = !array_key_exists('sendEmail', $body) || !empty($body['sendEmail']);
  $rawInvitees = $body['invitees'] ?? null;

  if ($ticketId <= 0) {
    json_response(400, ['error' => 'invalid_ticket', 'message' => 'Select a ticket type for VIP passes.']);
  }
  if (!is_array($rawInvitees) || count($rawInvitees) < 1) {
    json_response(400, ['error' => 'empty_invitees', 'message' => 'Add at least one invitee.']);
  }
  if (count($rawInvitees) > 200) {
    json_response(400, ['error' => 'too_many_invitees', 'message' => 'Upload at most 200 invitees at a time.']);
  }

  $ticketStmt = $pdo->prepare('SELECT id, name, price_cents, quantity, sold FROM tickets WHERE id = ? AND event_id = ? LIMIT 1');
  $ticketStmt->execute([$ticketId, $eventId]);
  $ticketRow = $ticketStmt->fetch();
  if (!$ticketRow) {
    json_response(400, ['error' => 'ticket_not_found', 'message' => 'Selected ticket type was not found.']);
  }

  $results = [];
  $created = 0;
  $failed = 0;
  $emailed = 0;
  $seenEmails = [];
  $seenPassIds = [];
  $seatRows = [];

  // Expand sheet rows (optional passId + quantity) into one VIP seat each.
  foreach ($rawInvitees as $raw) {
    if (!is_array($raw)) {
      $failed++;
      $results[] = [
        'fullName' => '',
        'email' => '',
        'passId' => null,
        'ok' => false,
        'error' => 'Invalid invitee row.',
      ];
      continue;
    }

    $fullName = trim((string)($raw['fullName'] ?? $raw['name'] ?? ''));
    $emailRaw = strtolower(trim((string)($raw['email'] ?? '')));
    $phone = trim((string)($raw['phone'] ?? ''));
    $passReason = trim((string)($raw['passReason'] ?? $raw['reason'] ?? ''));
    $basePassId = normalize_vip_pass_id($raw['passId'] ?? $raw['id'] ?? null);
    $qty = (int)($raw['quantity'] ?? $raw['tickets'] ?? 1);
    if ($qty < 1) $qty = 1;
    if ($qty > 20) $qty = 20;

    if ($fullName === '') {
      $failed++;
      $results[] = [
        'fullName' => '',
        'email' => $emailRaw,
        'passId' => $basePassId,
        'ok' => false,
        'error' => 'Name is required.',
      ];
      continue;
    }

    if ($emailRaw !== '' && !filter_var($emailRaw, FILTER_VALIDATE_EMAIL)) {
      $failed++;
      $results[] = [
        'fullName' => $fullName,
        'email' => $emailRaw,
        'passId' => $basePassId,
        'ok' => false,
        'error' => 'Enter a valid email, or leave email blank for QR-only passes.',
      ];
      continue;
    }

    if ($basePassId === null && $emailRaw === '') {
      $failed++;
      $results[] = [
        'fullName' => $fullName,
        'email' => '',
        'passId' => null,
        'ok' => false,
        'error' => 'Provide an email or a pass ID (e.g. TMBCC0001).',
      ];
      continue;
    }

    for ($seat = 1; $seat <= $qty; $seat++) {
      $passId = $basePassId;
      if ($passId !== null && $qty > 1) {
        $passId = $seat === 1 ? $passId : ($basePassId . '-' . $seat);
        $passId = normalize_vip_pass_id($passId);
      }
      $email = $emailRaw;
      if ($email === '') {
        if ($passId === null) {
          $failed++;
          $results[] = [
            'fullName' => $fullName,
            'email' => '',
            'passId' => null,
            'ok' => false,
            'error' => 'Provide an email or a pass ID (e.g. TMBCC0001).',
          ];
          continue;
        }
        $email = synthetic_vip_pass_email($passId);
      } elseif ($qty > 1 && $seat > 1) {
        // Unique synthetic mailbox per extra seat when one email covers multiple tickets.
        $local = explode('@', $email, 2);
        $email = $local[0] . '+p' . $seat . '@' . ($local[1] ?? 'pass.turnout.local');
      }

      $seatRows[] = [
        'fullName' => $fullName,
        'email' => $email,
        'phone' => $phone,
        'passId' => $passId,
        'passReason' => $passReason,
        'hasRealEmail' => $emailRaw !== '' && $seat === 1 && !is_synthetic_vip_pass_email($email),
      ];
    }
  }

  if (count($seatRows) > 200) {
    json_response(400, [
      'error' => 'too_many_invitees',
      'message' => 'Upload at most 200 VIP passes at a time (after expanding ticket quantities).',
    ]);
  }

  foreach ($seatRows as $seat) {
    $fullName = (string)$seat['fullName'];
    $email = (string)$seat['email'];
    $phone = (string)$seat['phone'];
    $passId = $seat['passId'] !== null ? (string)$seat['passId'] : null;
    $passReason = (string)$seat['passReason'];
    $hasRealEmail = !empty($seat['hasRealEmail']);

    if (isset($seenEmails[$email])) {
      $failed++;
      $results[] = [
        'fullName' => $fullName,
        'email' => $email,
        'passId' => $passId,
        'ok' => false,
        'error' => 'Duplicate email in this upload.',
      ];
      continue;
    }
    $seenEmails[$email] = true;

    if ($passId !== null) {
      if (isset($seenPassIds[$passId]) || event_has_vip_pass_id($pdo, $eventId, $passId)) {
        $failed++;
        $results[] = [
          'fullName' => $fullName,
          'email' => $email,
          'passId' => $passId,
          'ok' => false,
          'error' => 'Pass ID ' . $passId . ' is already used on this event.',
        ];
        continue;
      }
      $seenPassIds[$passId] = true;
    }

    $orderId = 0;
    $attRow = null;
    $rowOk = false;
    $rowError = 'Could not create VIP pass.';

    try {
      $pdo->beginTransaction();

      $driver = (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
      $lockSql = 'SELECT id, name, price_cents, quantity, sold FROM tickets WHERE id = ? AND event_id = ? LIMIT 1';
      if ($driver === 'mysql' || $driver === 'pgsql') {
        $lockSql .= ' FOR UPDATE';
      }
      $lockStmt = $pdo->prepare($lockSql);
      $lockStmt->execute([$ticketId, $eventId]);
      $lockedTicket = $lockStmt->fetch();
      if (!$lockedTicket) {
        throw new Exception('ticket_not_found');
      }
      $available = max(0, (int)$lockedTicket['quantity'] - (int)$lockedTicket['sold']);
      if ($available < 1) {
        throw new Exception('ticket_sold_out');
      }

      $normalizedItems = [[
        'ticketId' => (string)$ticketId,
        'name' => (string)$lockedTicket['name'],
        'quantity' => 1,
        'price' => ((int)$lockedTicket['price_cents']) / 100,
      ]];
      $attendees = [[
        'ticketId' => (string)$ticketId,
        'fullName' => $fullName,
        'email' => $email,
        'phone' => $phone,
        'passId' => $passId,
        'passReason' => $passReason,
        'customFields' => [],
      ]];

      $ins = $pdo->prepare(
        'INSERT INTO orders (event_id, buyer_user_id, buyer_name, buyer_phone, buyer_email, tickets_json, total_amount_cents, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      );
      $ins->execute([
        $eventId,
        $uid,
        $fullName,
        $phone !== '' ? $phone : null,
        $email,
        json_encode($normalizedItems, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        0,
        'paid',
      ]);
      $orderId = (int)$pdo->lastInsertId();
      mark_order_policy_acceptance($pdo, $orderId);
      set_order_payment_method($pdo, $orderId, 'vip_invite');
      upsert_transaction($pdo, $eventId, $uid, $orderId, 0, 'paid', 'vip_invite');
      increment_ticket_sold_counts($pdo, $normalizedItems);

      $createdCount = insert_attendees_for_order(
        $pdo,
        $orderId,
        $eventId,
        $attendees,
        $email,
        $phone,
        $fullName,
        []
      );
      if ($createdCount !== 1) {
        throw new Exception('invalid_attendee');
      }

      $attStmt = $pdo->prepare(
        'SELECT a.id, a.order_id, a.ticket_id, a.full_name, a.email, a.phone, a.qr_token, a.checked_in_at, a.created_at, a.custom_fields_json, t.name AS ticket_name
         FROM attendees a
         JOIN tickets t ON t.id = a.ticket_id
         WHERE a.order_id = ? AND a.event_id = ?
         ORDER BY a.id DESC
         LIMIT 1'
      );
      $attStmt->execute([$orderId, $eventId]);
      $attRow = $attStmt->fetch();
      if (!$attRow) {
        throw new Exception('attendee_missing');
      }
      $pdo->commit();
      $rowOk = true;
    } catch (Throwable $e) {
      if ($pdo->inTransaction()) $pdo->rollBack();
      error_log(sprintf('[turnout] vip invitee create failed event=%d email=%s: %s', $eventId, $email, $e->getMessage()));
      $msg = $e->getMessage();
      if (strpos($msg, 'sold_out') !== false) {
        $rowError = 'Ticket type is sold out or unavailable.';
      } elseif (strpos($msg, 'ticket_not_found') !== false) {
        $rowError = 'Selected ticket type is invalid or unavailable.';
      } else {
        $rowError = 'Could not create VIP pass. Check ticket availability and try again.';
      }
    }

    if (!$rowOk) {
      $failed++;
      $results[] = [
        'fullName' => $fullName,
        'email' => $email,
        'passId' => $passId,
        'ok' => false,
        'error' => $rowError,
      ];
      continue;
    }

    $created++;
    $emailSent = false;
    if ($sendEmail && $hasRealEmail && $orderId > 0) {
      try {
        $emailSent = send_vip_invite_pass_email($pdo, $orderId);
        if ($emailSent) $emailed++;
      } catch (Throwable $e) {
        error_log(sprintf('[turnout] vip invite email failed order=%d: %s', $orderId, $e->getMessage()));
      }
    }

    $shape = attendee_api_shape($attRow, $eventId);
    $results[] = [
      'fullName' => $fullName,
      'email' => $email,
      'passId' => $shape['passId'] ?? $passId,
      'ok' => true,
      'attendeeId' => $shape['id'],
      'orderId' => (string)$orderId,
      'qrToken' => $shape['qrToken'] ?? null,
      'emailSent' => $emailSent,
    ];
  }

  json_response(200, [
    'ok' => true,
    'created' => $created,
    'failed' => $failed,
    'emailed' => $emailed,
    'results' => $results,
    'stats' => fetch_attendee_stats($pdo, $eventId),
  ]);
}

if (preg_match('#^/events/(\\d+)/invitees/(\\d+)/resend$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $attendeeId = (int)$m[2];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_order_bank_transfer_columns($pdo);

  $stmt = $pdo->prepare(
    'SELECT a.id, a.order_id, o.payment_method
     FROM attendees a
     INNER JOIN orders o ON o.id = a.order_id
     WHERE a.id = ? AND a.event_id = ?
     LIMIT 1'
  );
  $stmt->execute([$attendeeId, $eventId]);
  $row = $stmt->fetch();
  if (!$row) {
    json_response(404, ['error' => 'invitee_not_found', 'message' => 'Invitee not found.']);
  }
  if (trim((string)($row['payment_method'] ?? '')) !== 'vip_invite') {
    json_response(400, [
      'error' => 'not_vip_invitee',
      'message' => 'This attendee is not a VIP invite pass.',
    ]);
  }

  $orderId = (int)$row['order_id'];
  $sent = false;
  try {
    $sent = send_vip_invite_pass_email($pdo, $orderId);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] vip invite resend failed order=%d: %s', $orderId, $e->getMessage()));
  }
  if (!$sent) {
    json_response(500, [
      'error' => 'email_send_failed',
      'message' => 'Could not send the VIP pass email. Check the guest email and try again.',
    ]);
  }
  json_response(200, ['ok' => true, 'emailSent' => true]);
}

if (preg_match('#^/events/(\\d+)/invitees/(\\d+)$#', $path, $m) && $method === 'DELETE') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $attendeeId = (int)$m[2];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  $cancelled = cancel_vip_invitee($pdo, $eventId, $attendeeId);
  json_response(200, [
    'ok' => true,
    'cancelled' => true,
    'attendeeId' => $cancelled['attendeeId'],
    'orderId' => $cancelled['orderId'],
    'fullName' => $cancelled['fullName'],
    'email' => $cancelled['email'],
    'stats' => fetch_attendee_stats($pdo, $eventId),
  ]);
}

if (preg_match('#^/events/(\\d+)/invitees/(\\d+)/cancel$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $attendeeId = (int)$m[2];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  $cancelled = cancel_vip_invitee($pdo, $eventId, $attendeeId);
  json_response(200, [
    'ok' => true,
    'cancelled' => true,
    'attendeeId' => $cancelled['attendeeId'],
    'orderId' => $cancelled['orderId'],
    'fullName' => $cancelled['fullName'],
    'email' => $cancelled['email'],
    'stats' => fetch_attendee_stats($pdo, $eventId),
  ]);
}

if (preg_match('#^/events/(\\d+)/invitees/(\\d+)/pass-link$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $attendeeId = (int)$m[2];
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid, 'editor');
  ensure_order_bank_transfer_columns($pdo);

  $stmt = $pdo->prepare(
    'SELECT a.id, a.order_id, a.full_name, a.email, a.qr_token, a.custom_fields_json, o.payment_method, o.status AS order_status,
            e.title AS event_title, e.event_date, e.location, e.banner_url, t.name AS ticket_name
     FROM attendees a
     INNER JOIN orders o ON o.id = a.order_id
     INNER JOIN events e ON e.id = a.event_id
     LEFT JOIN tickets t ON t.id = a.ticket_id
     WHERE a.id = ? AND a.event_id = ?
     LIMIT 1'
  );
  $stmt->execute([$attendeeId, $eventId]);
  $row = $stmt->fetch();
  if (!$row) {
    json_response(404, ['error' => 'invitee_not_found', 'message' => 'Invitee not found.']);
  }
  if (trim((string)($row['payment_method'] ?? '')) !== 'vip_invite') {
    json_response(400, [
      'error' => 'not_vip_invitee',
      'message' => 'This attendee is not a VIP invite pass.',
    ]);
  }
  if (trim((string)($row['order_status'] ?? '')) === 'failed') {
    json_response(400, [
      'error' => 'invite_cancelled',
      'message' => 'This invitation was cancelled.',
    ]);
  }

  $orderId = (int)$row['order_id'];
  $passUrl = mail_order_success_url($orderId, null, [$attendeeId]);
  $shortUrl = mail_order_short_ticket_url($orderId);
  if ($passUrl === '') {
    json_response(500, [
      'error' => 'pass_link_failed',
      'message' => 'Could not create a shareable pass link.',
    ]);
  }

  json_response(200, [
    'ok' => true,
    'url' => $passUrl,
    'shortUrl' => $shortUrl !== '' ? $shortUrl : $passUrl,
    'orderId' => (string)$orderId,
    'attendeeId' => (string)$attendeeId,
    'invitee' => [
      'id' => (string)$row['id'],
      'fullName' => (string)$row['full_name'],
      'email' => (string)$row['email'],
      'qrToken' => (string)$row['qr_token'],
      'passId' => attendee_pass_id_from_custom($row['custom_fields_json'] ?? null),
      'ticketName' => (string)($row['ticket_name'] ?? 'VIP Pass'),
    ],
    'event' => [
      'title' => (string)($row['event_title'] ?? ''),
      'date' => !empty($row['event_date']) ? gmdate('c', strtotime((string)$row['event_date'])) : null,
      'location' => (string)($row['location'] ?? ''),
      'bannerUrl' => (string)($row['banner_url'] ?? ''),
    ],
  ]);
}

if (preg_match('#^/events/(\\d+)/attendees\\.csv$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  $evRow = load_event_row_or_404($pdo, $eventId);
  $checkoutFields = [...checkout_fields_from_event_row($evRow), ...event_ticket_questions($pdo, $eventId)];

  header('Content-Type: text/csv; charset=utf-8');
  header('Content-Disposition: attachment; filename="attendees-event-' . $eventId . '.csv"');
  header('Cache-Control: no-store, max-age=0');

  $out = fopen('php://output', 'w');
  $header = ['attendee_id', 'ticket_name', 'full_name', 'email', 'phone'];
  foreach ($checkoutFields as $field) {
    $header[] = (string)($field['label'] ?? $field['key']);
  }
  array_push($header, 'qr_token', 'checked_in_at', 'created_at');
  fputcsv($out, $header);

  $stmt2 = $pdo->prepare(
    'SELECT a.id, t.name AS ticket_name, a.full_name, a.email, a.phone, a.qr_token, a.checked_in_at, a.created_at, a.custom_fields_json
     FROM attendees a
     JOIN tickets t ON t.id = a.ticket_id
     WHERE a.event_id = ?
     ORDER BY a.created_at DESC'
  );
  $stmt2->execute([$eventId]);
  $rows = $stmt2->fetchAll();
  $answers = describe_attendee_files($pdo, $eventId, array_map(
    static fn ($a) => ['customFields' => decode_attendee_custom_fields($a['custom_fields_json'] ?? null) ?? []],
    $rows
  ));
  foreach ($rows as $i => $a) {
    $custom = $answers[$i]['customFields'];
    $row = [
      (string)$a['id'],
      $a['ticket_name'],
      $a['full_name'],
      $a['email'],
      $a['phone'],
    ];
    foreach ($checkoutFields as $field) {
      $key = (string)($field['key'] ?? '');
      $row[] = $key !== '' ? (string)($custom[$key] ?? '') : '';
    }
    array_push($row, $a['qr_token'], $a['checked_in_at'], $a['created_at']);
    fputcsv($out, $row);
  }
  fclose($out);
  exit;
}

if (preg_match('#^/events/(\\d+)/checkin/undo$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $token = normalize_qr_token_lookup((string)($body['qrToken'] ?? ''));
  if ($token === '') json_response(400, ['error' => 'invalid_qr_token']);
  $pdo = db();
  require_event_owner($pdo, $eventId, $uid);

  $stmt2 = $pdo->prepare(
    'SELECT a.id, a.ticket_id, a.full_name, a.email, a.phone, a.qr_token, a.checked_in_at, a.created_at, t.name AS ticket_name
     FROM attendees a
     JOIN tickets t ON t.id = a.ticket_id
     WHERE a.event_id = ? AND LOWER(a.qr_token) = ?
     LIMIT 1'
  );
  $stmt2->execute([$eventId, $token]);
  $a = $stmt2->fetch();
  if (!$a) json_response(404, ['error' => 'attendee_not_found', 'message' => 'No ticket found for this code.']);

  $upd = $pdo->prepare('UPDATE attendees SET checked_in_at = NULL WHERE id = ?');
  $upd->execute([(int)$a['id']]);
  $a['checked_in_at'] = null;
  json_response(200, ['ok' => true, 'attendee' => attendee_api_shape($a, $eventId)]);
}

if (preg_match('#^/events/(\\d+)/checkin/roster$#', $path, $m) && $method === 'POST') {
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_checkin_access($pdo, $eventId, $body);

  $afterId = (int)($body['afterId'] ?? 0);
  $limit = (int)($body['limit'] ?? 1000);
  $page = fetch_checkin_roster_page($pdo, $eventId, $afterId, $limit);
  json_response(200, [
    'ok' => true,
    'attendees' => $page['attendees'],
    'nextAfterId' => $page['nextAfterId'],
    'hasMore' => $page['hasMore'],
    'total' => $page['total'],
    'downloadedAt' => gmdate('c'),
  ]);
}

if (preg_match('#^/events/(\\d+)/checkin/roster/delta$#', $path, $m) && $method === 'POST') {
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_checkin_access($pdo, $eventId, $body);

  $since = trim((string)($body['since'] ?? ''));
  if ($since === '') {
    json_response(400, ['error' => 'invalid_since', 'message' => 'Provide since timestamp from last roster download.']);
  }
  $delta = fetch_checkin_roster_delta($pdo, $eventId, $since);
  json_response(200, [
    'ok' => true,
    'updates' => $delta['updates'],
    'serverTime' => $delta['serverTime'],
  ]);
}

if (preg_match('#^/events/(\\d+)/checkin/batch$#', $path, $m) && $method === 'POST') {
  $eventId = (int)$m[1];
  $body = read_json_body();
  $pdo = db();
  require_checkin_access($pdo, $eventId, $body);

  $scans = $body['scans'] ?? null;
  if (!is_array($scans) || count($scans) < 1) {
    json_response(400, ['error' => 'invalid_scans', 'message' => 'Provide at least one queued scan.']);
  }
  if (count($scans) > 200) {
    json_response(400, ['error' => 'too_many_scans', 'message' => 'Sync at most 200 scans per request.']);
  }

  $volunteerSessionId = normalize_volunteer_session_id((string)($body['volunteerSessionId'] ?? ''));
  $results = [];
  $synced = 0;
  $failed = 0;

  foreach ($scans as $scan) {
    if (!is_array($scan)) {
      $results[] = [
        'clientScanId' => null,
        'ok' => false,
        'error' => 'invalid_scan',
        'message' => 'Invalid scan payload.',
      ];
      $failed++;
      continue;
    }

    $clientScanId = trim((string)($scan['clientScanId'] ?? ''));
    $qrToken = (string)($scan['qrToken'] ?? '');
    $scannedAt = isset($scan['scannedAt']) ? (string)$scan['scannedAt'] : null;
    $applied = apply_attendee_checkin($pdo, $eventId, $qrToken, $volunteerSessionId, $scannedAt);

    if (!empty($applied['ok'])) {
      $synced++;
      $results[] = [
        'clientScanId' => $clientScanId !== '' ? $clientScanId : null,
        'ok' => true,
        'alreadyCheckedIn' => !empty($applied['alreadyCheckedIn']),
        'checkedInAt' => $applied['checkedInAt'] ?? null,
        'attendee' => $applied['attendee'] ?? null,
        'message' => $applied['message'] ?? null,
      ];
    } else {
      $failed++;
      $results[] = [
        'clientScanId' => $clientScanId !== '' ? $clientScanId : null,
        'ok' => false,
        'error' => $applied['error'] ?? 'checkin_failed',
        'message' => $applied['message'] ?? 'Check-in failed',
      ];
    }
  }

  json_response(200, [
    'ok' => true,
    'results' => $results,
    'synced' => $synced,
    'failed' => $failed,
  ]);
}

if (preg_match('#^/events/(\\d+)/checkin$#', $path, $m) && $method === 'POST') {
  $eventId = (int)$m[1];
  $body = read_json_body();
  $token = (string)($body['qrToken'] ?? '');
  $organizerWide = !empty($body['organizerWide']);
  if (normalize_qr_token_lookup($token) === '') {
    json_response(400, ['error' => 'invalid_qr_token', 'message' => 'Scan a valid ticket QR code.']);
  }

  $pdo = db();
  $accessUid = require_checkin_access($pdo, $eventId, $body);
  $ownerStmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $ownerStmt->execute([$eventId]);
  $ownerRow = $ownerStmt->fetch();
  if (!$ownerRow) {
    json_response(404, ['error' => 'event_not_found']);
  }
  $ownerUserId = (int)($ownerRow['organizer_user_id'] ?? 0);

  $volunteerSessionId = (string)($body['volunteerSessionId'] ?? '');
  $scannedAt = isset($body['scannedAt']) ? (string)$body['scannedAt'] : null;
  $result = ($organizerWide && $ownerUserId > 0)
    ? apply_attendee_checkin_owner_wide($pdo, $ownerUserId, $eventId, $token, $volunteerSessionId, $scannedAt)
    : apply_attendee_checkin($pdo, $eventId, $token, $volunteerSessionId, $scannedAt);

  if (empty($result['ok'])) {
    $status = ($result['error'] ?? '') === 'attendee_not_found' ? 404 : 400;
    json_response($status, [
      'error' => $result['error'] ?? 'checkin_failed',
      'message' => $result['message'] ?? 'Check-in failed',
    ]);
  }

  json_response(200, [
    'ok' => true,
    'alreadyCheckedIn' => !empty($result['alreadyCheckedIn']),
    'checkedInAt' => $result['checkedInAt'] ?? null,
    'attendee' => $result['attendee'] ?? null,
    'scannedEvent' => $result['scannedEvent'] ?? null,
    'message' => $result['message'] ?? 'Checked in',
  ]);
}

// ---- Organizer runbook (private event checklist) ----
if (preg_match('#^/events/(\\d+)/runbook$#', $path, $m) && $method === 'GET') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $pdo = db();

  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  ensure_event_runbook_table($pdo);
  $stmt2 = $pdo->prepare('SELECT id, title, priority, status, due_at, created_at FROM event_runbook_items WHERE event_id = ? ORDER BY status ASC, created_at DESC');
  $stmt2->execute([$eventId]);
  $items = [];
  while ($r = $stmt2->fetch()) {
    $items[] = [
      'id' => (string)$r['id'],
      'eventId' => (string)$eventId,
      'title' => $r['title'],
      'priority' => $r['priority'],
      'status' => $r['status'],
      'dueAt' => $r['due_at'] ? gmdate('c', strtotime($r['due_at'])) : null,
      'createdAt' => gmdate('c', strtotime($r['created_at'])),
    ];
  }
  json_response(200, ['items' => $items]);
}

if (preg_match('#^/events/(\\d+)/runbook$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $title = trim((string)($body['title'] ?? ''));
  $priority = trim((string)($body['priority'] ?? 'medium'));
  $dueAt = trim((string)($body['dueAt'] ?? ''));
  if ($title === '') json_response(400, ['error' => 'invalid_title']);
  if (!in_array($priority, ['low', 'medium', 'high'], true)) $priority = 'medium';

  $pdo = db();
  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  ensure_event_runbook_table($pdo);
  $ins = $pdo->prepare('INSERT INTO event_runbook_items (event_id, title, priority, status, due_at) VALUES (?, ?, ?, ?, ?)');
  $ins->execute([
    $eventId,
    $title,
    $priority,
    'open',
    $dueAt !== '' ? date('Y-m-d H:i:s', strtotime($dueAt)) : null,
  ]);
  json_response(201, ['id' => (string)$pdo->lastInsertId()]);
}

if (preg_match('#^/events/(\\d+)/runbook/(\\d+)/toggle$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $itemId = (int)$m[2];
  $pdo = db();

  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  ensure_event_runbook_table($pdo);
  $s = $pdo->prepare('SELECT status FROM event_runbook_items WHERE id = ? AND event_id = ? LIMIT 1');
  $s->execute([$itemId, $eventId]);
  $r = $s->fetch();
  if (!$r) json_response(404, ['error' => 'item_not_found']);
  $next = $r['status'] === 'done' ? 'open' : 'done';
  $u = $pdo->prepare('UPDATE event_runbook_items SET status = ? WHERE id = ?');
  $u->execute([$next, $itemId]);
  json_response(200, ['status' => $next]);
}

if (preg_match('#^/events/(\\d+)/runbook/(\\d+)/delete$#', $path, $m) && $method === 'POST') {
  $uid = require_organizer_user_id();
  $eventId = (int)$m[1];
  $itemId = (int)$m[2];
  $pdo = db();

  $stmt = $pdo->prepare('SELECT organizer_user_id FROM events WHERE id = ? LIMIT 1');
  $stmt->execute([$eventId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'event_not_found']);
  deny_unless_event_row_access($pdo, $row, $uid, 'editor');

  ensure_event_runbook_table($pdo);
  $d = $pdo->prepare('DELETE FROM event_runbook_items WHERE id = ? AND event_id = ?');
  $d->execute([$itemId, $eventId]);
  json_response(200, ['ok' => true]);
}

if ($path === '/admin/summary' && $method === 'GET') {
  require_super_admin_user_id();
  $pdo = db();
  ensure_finance_tables($pdo);

  $sumTx = $pdo->query(
    "SELECT
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN amount_cents ELSE 0 END), 0) AS total_revenue,
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN platform_fee_cents ELSE 0 END), 0) AS total_platform_fee,
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN organizer_amount_cents ELSE 0 END), 0) AS total_organizer_amount,
      COALESCE(SUM(CASE WHEN payment_status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_count,
      COALESCE(SUM(CASE WHEN refund_requested = 1 THEN 1 ELSE 0 END), 0) AS refund_requests,
      COUNT(*) AS tx_count,
      COALESCE(SUM(CASE WHEN payment_status = 'paid' AND date(created_at) = date('now') THEN amount_cents ELSE 0 END), 0) AS today_revenue
     FROM transactions"
  )->fetch();
  $dbDriver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  if ($dbDriver === 'mysql' || $dbDriver === 'pgsql') {
    $sumTx = $pdo->query(
      "SELECT
        COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN amount_cents ELSE 0 END), 0) AS total_revenue,
        COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN platform_fee_cents ELSE 0 END), 0) AS total_platform_fee,
        COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN organizer_amount_cents ELSE 0 END), 0) AS total_organizer_amount,
        COALESCE(SUM(CASE WHEN payment_status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_count,
        COALESCE(SUM(CASE WHEN refund_requested = 1 THEN 1 ELSE 0 END), 0) AS refund_requests,
        COUNT(*) AS tx_count,
        COALESCE(SUM(CASE WHEN payment_status = 'paid' AND DATE(created_at) = CURRENT_DATE THEN amount_cents ELSE 0 END), 0) AS today_revenue
      FROM transactions"
    )->fetch();
  }
  $sumPayouts = $pdo->query(
    "SELECT
      COALESCE(SUM(CASE WHEN status = 'completed' THEN total_amount_cents ELSE 0 END), 0) AS total_paid_out,
      COALESCE(SUM(CASE WHEN status IN ('pending','processing') THEN total_amount_cents ELSE 0 END), 0) AS pending_amount,
      COALESCE(SUM(CASE WHEN status IN ('pending','processing') THEN 1 ELSE 0 END), 0) AS pending_count
     FROM payouts"
  )->fetch();

  $counts = $pdo->query("SELECT
      (SELECT COUNT(*) FROM users) AS total_users,
      (SELECT COUNT(*) FROM events) AS total_events,
      (SELECT COUNT(*) FROM events WHERE status = 'published') AS active_events
    ")->fetch();
  $topEvents = $pdo->query(
    "SELECT e.id, e.title, COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.amount_cents ELSE 0 END),0) AS revenue_cents
     FROM events e
     LEFT JOIN transactions t ON t.event_id = e.id
     GROUP BY e.id, e.title
     ORDER BY revenue_cents DESC
     LIMIT 5"
  )->fetchAll();
  $topOrganizers = $pdo->query(
    "SELECT u.id, u.display_name, COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.organizer_amount_cents ELSE 0 END),0) AS earnings_cents
     FROM users u
     LEFT JOIN events e ON e.organizer_user_id = u.id
     LEFT JOIN transactions t ON t.event_id = e.id
     WHERE u.role = 'organizer'
     GROUP BY u.id, u.display_name
     ORDER BY earnings_cents DESC
     LIMIT 5"
  )->fetchAll();
  json_response(200, [
    'summary' => [
      'totalRevenue' => ((int)($sumTx['total_revenue'] ?? 0)) / 100,
      'todayRevenue' => ((int)($sumTx['today_revenue'] ?? 0)) / 100,
      'totalPlatformFees' => ((int)($sumTx['total_platform_fee'] ?? 0)) / 100,
      'totalOrganizerEarnings' => ((int)($sumTx['total_organizer_amount'] ?? 0)) / 100,
      'totalPaidOut' => ((int)($sumPayouts['total_paid_out'] ?? 0)) / 100,
      'pendingPayoutAmount' => ((int)($sumPayouts['pending_amount'] ?? 0)) / 100,
      'pendingPayoutCount' => (int)($sumPayouts['pending_count'] ?? 0),
      'transactionCount' => (int)($sumTx['tx_count'] ?? 0),
      'failedPayments' => (int)($sumTx['failed_count'] ?? 0),
      'refundRequests' => (int)($sumTx['refund_requests'] ?? 0),
      'totalUsers' => (int)($counts['total_users'] ?? 0),
      'totalEvents' => (int)($counts['total_events'] ?? 0),
      'activeEvents' => (int)($counts['active_events'] ?? 0),
      'topEvents' => array_map(fn($r) => ['id' => (string)$r['id'], 'title' => $r['title'], 'revenue' => ((int)$r['revenue_cents']) / 100], $topEvents ?: []),
      'topOrganizers' => array_map(fn($r) => ['id' => (string)$r['id'], 'name' => $r['display_name'], 'earnings' => ((int)$r['earnings_cents']) / 100], $topOrganizers ?: []),
      'charts' => admin_build_chart_payload($pdo),
    ],
  ]);
}

if ($path === '/admin/users' && $method === 'GET') {
  require_super_admin_user_id();
  $pdo = db();
  $q = trim((string)($_GET['q'] ?? ''));
  $role = trim((string)($_GET['role'] ?? ''));
  $status = trim((string)($_GET['status'] ?? ''));
  $sql = 'SELECT id, email, display_name, role, is_blocked, status, force_password_reset, created_at FROM users WHERE 1=1';
  $params = [];
  if ($q !== '') {
    $sql .= ' AND (LOWER(email) LIKE ? OR LOWER(display_name) LIKE ?)';
    $like = '%' . strtolower($q) . '%';
    $params[] = $like;
    $params[] = $like;
  }
  if (in_array($role, ['organizer', 'attendee', 'super_admin'], true)) {
    $sql .= ' AND role = ?';
    $params[] = $role;
  }
  if (in_array($status, ['active', 'suspended', 'banned'], true)) {
    $sql .= ' AND status = ?';
    $params[] = $status;
  }
  $sql .= ' ORDER BY created_at DESC LIMIT 500';
  $stmt = $pdo->prepare($sql);
  $stmt->execute($params);
  $users = [];
  while ($u = $stmt->fetch()) {
    $users[] = [
      'id' => (string)$u['id'],
      'email' => $u['email'],
      'displayName' => $u['display_name'],
      'role' => $u['role'],
      'isBlocked' => (int)($u['is_blocked'] ?? 0) === 1,
      'status' => (string)($u['status'] ?? 'active'),
      'forcePasswordReset' => boolish($u['force_password_reset'] ?? 0),
      'createdAt' => gmdate('c', strtotime($u['created_at'])),
    ];
  }
  json_response(200, ['users' => $users]);
}

if (preg_match('#^/admin/users/(\\d+)/status$#', $path, $m) && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $admin = load_user_profile($adminId);
  $userId = (int)$m[1];
  $body = read_json_body();
  $status = (string)($body['status'] ?? (boolish($body['blocked'] ?? false) ? 'banned' : 'active'));
  if (!in_array($status, ['active', 'suspended', 'banned'], true)) json_response(400, ['error' => 'invalid_user_status']);
  $blocked = $status !== 'active';
  $upd = db()->prepare('UPDATE users SET status = ?, is_blocked = ? WHERE id = ?');
  $upd->execute([$status, $blocked ? 1 : 0, $userId]);
  write_log(db(), $adminId, (string)$admin['role'], 'admin.user.status_changed', 'user', (string)$userId, ['status' => $status]);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/admin/users/(\\d+)/role$#', $path, $m) && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $userId = (int)$m[1];
  if ($adminId === $userId) json_response(400, ['error' => 'cannot_change_own_role']);
  $role = (string)(read_json_body()['role'] ?? '');
  if (!in_array($role, ['attendee', 'organizer', 'super_admin'], true)) json_response(400, ['error' => 'invalid_role']);
  $upd = db()->prepare('UPDATE users SET role = ? WHERE id = ?');
  $upd->execute([$role, $userId]);
  write_log(db(), $adminId, 'super_admin', 'admin.user.role_changed', 'user', (string)$userId, ['role' => $role]);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/admin/users/(\\d+)/force-password-reset$#', $path, $m) && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $userId = (int)$m[1];
  $upd = db()->prepare('UPDATE users SET force_password_reset = 1 WHERE id = ?');
  $upd->execute([$userId]);
  write_log(db(), $adminId, 'super_admin', 'admin.user.force_password_reset', 'user', (string)$userId, null);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/admin/users/(\\d+)$#', $path, $m) && $method === 'GET') {
  require_super_admin_user_id();
  $userId = (int)$m[1];
  $pdo = db();
  $u = $pdo->prepare('SELECT id, email, display_name, role, status, created_at FROM users WHERE id = ? LIMIT 1');
  $u->execute([$userId]);
  $user = $u->fetch();
  if (!$user) json_response(404, ['error' => 'user_not_found']);
  $stats = $pdo->prepare("SELECT
      (SELECT COUNT(*) FROM events WHERE organizer_user_id = ?) AS events_count,
      (SELECT COUNT(*) FROM orders WHERE buyer_user_id = ?) AS orders_count,
      (SELECT COALESCE(SUM(amount_cents),0) FROM transactions WHERE user_id = ? AND payment_status='paid') AS paid_amount_cents");
  $stats->execute([$userId, $userId, $userId]);
  $s = $stats->fetch();
  json_response(200, ['user' => [
    'id' => (string)$user['id'],
    'email' => $user['email'],
    'displayName' => $user['display_name'],
    'role' => $user['role'],
    'status' => $user['status'],
    'createdAt' => gmdate('c', strtotime($user['created_at'])),
    'stats' => [
      'eventsCount' => (int)($s['events_count'] ?? 0),
      'ordersCount' => (int)($s['orders_count'] ?? 0),
      'paidAmount' => ((int)($s['paid_amount_cents'] ?? 0)) / 100,
    ],
  ]]);
}

if ($path === '/admin/events' && $method === 'GET') {
  require_super_admin_user_id();
  $pdo = db();
  $status = trim((string)($_GET['status'] ?? ''));
  $q = trim((string)($_GET['q'] ?? ''));
  $sql = 'SELECT e.id, e.slug, e.title, e.status, e.event_status, e.is_featured, e.created_at, u.display_name AS organizer_name,
    (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_total,
    (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id AND a.checked_in_at IS NOT NULL) AS attendee_checked_in
    FROM events e JOIN users u ON u.id = e.organizer_user_id WHERE 1=1';
  $params = [];
  if (in_array($status, ['pending', 'approved', 'rejected', 'suspended'], true)) {
    $sql .= ' AND e.event_status = ?';
    $params[] = $status;
  }
  if ($q !== '') {
    $sql .= ' AND (LOWER(e.title) LIKE ? OR LOWER(e.slug) LIKE ?)';
    $like = '%' . strtolower($q) . '%';
    $params[] = $like;
    $params[] = $like;
  }
  $sql .= ' ORDER BY e.created_at DESC LIMIT 500';
  $stmt = $pdo->prepare($sql);
  $stmt->execute($params);
  $events = [];
  while ($e = $stmt->fetch()) {
    $attendeeTotal = (int)($e['attendee_total'] ?? 0);
    $attendeeCheckedIn = (int)($e['attendee_checked_in'] ?? 0);
    $events[] = [
      'id' => (string)$e['id'],
      'slug' => $e['slug'],
      'title' => $e['title'],
      'status' => $e['status'],
      'eventStatus' => (string)($e['event_status'] ?? 'approved'),
      'isFeatured' => boolish($e['is_featured'] ?? 0),
      'organizerName' => $e['organizer_name'],
      'createdAt' => gmdate('c', strtotime($e['created_at'])),
      'attendeeStats' => [
        'total' => $attendeeTotal,
        'checkedIn' => $attendeeCheckedIn,
        'pending' => max(0, $attendeeTotal - $attendeeCheckedIn),
      ],
    ];
  }
  json_response(200, ['events' => $events]);
}

if (preg_match('#^/admin/events/(\\d+)/status$#', $path, $m) && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $status = (string)($body['status'] ?? '');
  if (!in_array($status, ['draft', 'published', 'cancelled', 'blocked'], true)) json_response(400, ['error' => 'invalid_status']);
  $upd = db()->prepare('UPDATE events SET status = ? WHERE id = ?');
  $upd->execute([$status, $eventId]);
  write_log(db(), $adminId, 'super_admin', 'admin.event.status_changed', 'event', (string)$eventId, ['status' => $status]);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/admin/events/(\\d+)/moderate$#', $path, $m) && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $eventId = (int)$m[1];
  $body = read_json_body();
  $eventStatus = (string)($body['eventStatus'] ?? '');
  $isFeatured = array_key_exists('isFeatured', $body) ? (boolish($body['isFeatured']) ? 1 : 0) : null;
  if ($eventStatus !== '' && !in_array($eventStatus, ['pending', 'approved', 'rejected', 'suspended'], true)) {
    json_response(400, ['error' => 'invalid_event_status']);
  }
  $set = [];
  $params = [];
  if ($eventStatus !== '') {
    $set[] = 'event_status = ?';
    $params[] = $eventStatus;
  }
  if ($isFeatured !== null) {
    $set[] = 'is_featured = ?';
    $params[] = $isFeatured;
  }
  if (!$set) json_response(400, ['error' => 'no_changes']);
  $params[] = $eventId;
  $upd = db()->prepare('UPDATE events SET ' . implode(', ', $set) . ' WHERE id = ?');
  $upd->execute($params);
  write_log(db(), $adminId, 'super_admin', 'admin.event.moderated', 'event', (string)$eventId, ['eventStatus' => $eventStatus, 'isFeatured' => $isFeatured === 1]);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/admin/events/(\\d+)$#', $path, $m) && $method === 'GET') {
  require_super_admin_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  $stmt = $pdo->prepare(
    'SELECT e.*, u.display_name AS organizer_name, u.email AS organizer_email
     FROM events e
     JOIN users u ON u.id = e.organizer_user_id
     WHERE e.id = ?
     LIMIT 1'
  );
  $stmt->execute([$eventId]);
  $e = $stmt->fetch();
  if (!$e) json_response(404, ['error' => 'event_not_found']);

  $orderStmt = $pdo->prepare(
    "SELECT
       COUNT(*) AS orders_count,
       COALESCE(SUM(total_amount_cents), 0) AS revenue_cents
     FROM orders
     WHERE event_id = ? AND status = 'paid'"
  );
  $orderStmt->execute([$eventId]);
  $orders = $orderStmt->fetch() ?: ['orders_count' => 0, 'revenue_cents' => 0];

  $ticketStmt = $pdo->prepare(
    'SELECT t.id, t.name, t.price_cents, t.quantity,
       (SELECT COUNT(*) FROM attendees a WHERE a.ticket_id = t.id) AS sold
     FROM tickets t
     WHERE t.event_id = ?
     ORDER BY t.id ASC'
  );
  $ticketStmt->execute([$eventId]);
  $tickets = [];
  while ($t = $ticketStmt->fetch()) {
    $tickets[] = [
      'id' => (string)$t['id'],
      'name' => (string)$t['name'],
      'price' => ((int)$t['price_cents']) / 100,
      'quantity' => $t['quantity'] !== null ? (int)$t['quantity'] : null,
      'sold' => (int)$t['sold'],
    ];
  }

  json_response(200, [
    'event' => [
      'id' => (string)$e['id'],
      'slug' => (string)$e['slug'],
      'title' => (string)$e['title'],
      'status' => (string)$e['status'],
      'eventStatus' => (string)($e['event_status'] ?? 'approved'),
      'isFeatured' => boolish($e['is_featured'] ?? 0),
      'date' => !empty($e['date']) ? gmdate('c', strtotime($e['date'])) : null,
      'location' => $e['location'] ?? null,
      'createdAt' => gmdate('c', strtotime($e['created_at'])),
      'organizerName' => (string)$e['organizer_name'],
      'organizerEmail' => (string)$e['organizer_email'],
    ],
    'attendeeStats' => fetch_attendee_stats($pdo, $eventId),
    'orders' => [
      'paidCount' => (int)$orders['orders_count'],
      'revenue' => ((int)$orders['revenue_cents']) / 100,
    ],
    'tickets' => $tickets,
  ]);
}

if (preg_match('#^/admin/events/(\\d+)/attendees$#', $path, $m) && $method === 'GET') {
  require_super_admin_user_id();
  $eventId = (int)$m[1];
  $pdo = db();
  $exists = $pdo->prepare('SELECT id FROM events WHERE id = ? LIMIT 1');
  $exists->execute([$eventId]);
  if (!$exists->fetch()) json_response(404, ['error' => 'event_not_found']);

  $q = trim((string)($_GET['q'] ?? ''));
  $status = trim((string)($_GET['status'] ?? 'all'));
  $limit = (int)($_GET['limit'] ?? 500);
  if ($limit < 1) $limit = 1;
  if ($limit > 2000) $limit = 2000;

  $where = 'a.event_id = ?';
  $params = [$eventId];
  if ($status === 'checked_in') {
    $where .= ' AND a.checked_in_at IS NOT NULL';
  } elseif ($status === 'pending') {
    $where .= ' AND a.checked_in_at IS NULL';
  }
  if ($q !== '') {
    $like = '%' . $q . '%';
    $where .= ' AND (a.full_name LIKE ? OR a.email LIKE ? OR a.qr_token LIKE ? OR t.name LIKE ?)';
    array_push($params, $like, $like, $like, $like);
  }

  $sql =
    'SELECT a.id, a.ticket_id, a.full_name, a.email, a.phone, a.qr_token, a.checked_in_at, a.created_at, a.custom_fields_json, t.name AS ticket_name
     FROM attendees a
     JOIN tickets t ON t.id = a.ticket_id
     WHERE ' . $where . '
     ORDER BY a.checked_in_at IS NULL DESC, a.created_at DESC
     LIMIT ?';
  $params[] = $limit;

  $stmt2 = $pdo->prepare($sql);
  $stmt2->execute($params);

  $attendees = [];
  while ($a = $stmt2->fetch()) {
    $attendees[] = attendee_api_shape($a, $eventId);
  }

  json_response(200, ['attendees' => describe_attendee_files($pdo, $eventId, $attendees), 'stats' => fetch_attendee_stats($pdo, $eventId)]);
}

if ($path === '/admin/transactions' && $method === 'GET') {
  require_super_admin_user_id();
  $pdo = db();
  ensure_finance_tables($pdo);
  $qStatus = trim((string)($_GET['status'] ?? ''));
  $qEventId = (int)($_GET['eventId'] ?? 0);
  $qOrganizerId = (int)($_GET['organizerId'] ?? 0);
  $qFrom = trim((string)($_GET['from'] ?? ''));
  $qTo = trim((string)($_GET['to'] ?? ''));
  $sql = 'SELECT t.id, t.event_id, t.user_id, t.amount_cents, t.platform_fee_cents, t.organizer_amount_cents, t.payment_status, t.payhere_reference, t.is_flagged, t.admin_note, t.refund_requested, t.created_at
     FROM transactions t
     JOIN events e ON e.id = t.event_id
     WHERE 1=1';
  $params = [];
  if (in_array($qStatus, ['pending', 'paid', 'failed'], true)) {
    $sql .= ' AND t.payment_status = ?';
    $params[] = $qStatus;
  }
  if ($qEventId > 0) {
    $sql .= ' AND t.event_id = ?';
    $params[] = $qEventId;
  }
  if ($qOrganizerId > 0) {
    $sql .= ' AND e.organizer_user_id = ?';
    $params[] = $qOrganizerId;
  }
  if ($qFrom !== '') {
    $sql .= ' AND date(t.created_at) >= date(?)';
    $params[] = $qFrom;
  }
  if ($qTo !== '') {
    $sql .= ' AND date(t.created_at) <= date(?)';
    $params[] = $qTo;
  }
  $sql .= ' ORDER BY t.created_at DESC LIMIT 500';
  $stmt = $pdo->prepare($sql);
  $stmt->execute($params);
  $tx = [];
  while ($r = $stmt->fetch()) {
    $tx[] = [
      'id' => (string)$r['id'],
      'eventId' => (string)$r['event_id'],
      'userId' => $r['user_id'] !== null ? (string)$r['user_id'] : null,
      'amount' => ((int)$r['amount_cents']) / 100,
      'platformFee' => ((int)$r['platform_fee_cents']) / 100,
      'organizerAmount' => ((int)$r['organizer_amount_cents']) / 100,
      'paymentStatus' => $r['payment_status'],
      'payhereReference' => $r['payhere_reference'],
      'isFlagged' => boolish($r['is_flagged'] ?? 0),
      'adminNote' => $r['admin_note'],
      'refundRequested' => boolish($r['refund_requested'] ?? 0),
      'createdAt' => gmdate('c', strtotime($r['created_at'])),
    ];
  }
  json_response(200, ['transactions' => $tx]);
}

if (preg_match('#^/admin/transactions/(\\d+)$#', $path, $m) && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $txId = (int)$m[1];
  $body = read_json_body();
  $isFlagged = boolish($body['isFlagged'] ?? false) ? 1 : 0;
  $adminNote = trim((string)($body['adminNote'] ?? ''));
  $refundRequested = boolish($body['refundRequested'] ?? false) ? 1 : 0;
  $upd = db()->prepare('UPDATE transactions SET is_flagged = ?, admin_note = ?, refund_requested = ? WHERE id = ?');
  $upd->execute([$isFlagged, $adminNote !== '' ? $adminNote : null, $refundRequested, $txId]);
  write_log(db(), $adminId, 'super_admin', 'admin.transaction.updated', 'transaction', (string)$txId, ['isFlagged' => $isFlagged === 1, 'refundRequested' => $refundRequested === 1]);
  json_response(200, ['ok' => true]);
}

if ($path === '/admin/organizers' && $method === 'GET') {
  require_super_admin_user_id();
  $pdo = db();
  ensure_finance_tables($pdo);
  ensure_organizer_profile_paid_event_columns($pdo);
  $q = trim((string)($_GET['q'] ?? ''));
  $sql = "SELECT u.id, u.display_name, u.email, u.status, u.created_at FROM users u WHERE u.role = 'organizer'";
  $params = [];
  if ($q !== '') {
    $sql .= ' AND (LOWER(u.display_name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(COALESCE((SELECT organization_name FROM organizer_profiles p WHERE p.user_id = u.id LIMIT 1), \'\')) LIKE ?)';
    $like = '%' . strtolower($q) . '%';
    $params[] = $like;
    $params[] = $like;
    $params[] = $like;
  }
  $sql .= ' ORDER BY u.created_at DESC LIMIT 500';
  $stmt = $pdo->prepare($sql);
  $stmt->execute($params);
  $organizers = [];
  while ($u = $stmt->fetch()) {
    $oid = (int)$u['id'];
    $profile = organizer_profile_api_shape($pdo, $oid);
    $readiness = organizer_paid_event_readiness_api_shape($pdo, $oid);
    $commission = organizer_commission_config($pdo, $oid);
    $balStmt = $pdo->prepare(
      "SELECT
        COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.amount_cents ELSE 0 END),0) AS gross_cents,
        COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.organizer_amount_cents ELSE 0 END),0) AS net_cents,
        COALESCE((SELECT SUM(p.total_amount_cents) FROM payouts p WHERE p.organizer_id = ? AND p.status IN ('processing','completed')),0) AS paid_cents,
        (SELECT COUNT(*) FROM events e WHERE e.organizer_user_id = ?) AS events_count
       FROM events e
       LEFT JOIN transactions t ON t.event_id = e.id
       WHERE e.organizer_user_id = ?"
    );
    $balStmt->execute([$oid, $oid, $oid]);
    $b = $balStmt->fetch() ?: ['gross_cents' => 0, 'net_cents' => 0, 'paid_cents' => 0, 'events_count' => 0];
    $net = (int)$b['net_cents'];
    $paid = (int)$b['paid_cents'];
    $organizers[] = [
      'organizerId' => (string)$oid,
      'displayName' => (string)$u['display_name'],
      'email' => (string)$u['email'],
      'status' => (string)$u['status'],
      'createdAt' => gmdate('c', strtotime($u['created_at'])),
      'organizationName' => $profile['organizationName'],
      'phone' => $profile['phone'],
      'businessAddress' => $profile['businessAddress'],
      'businessRegistrationNo' => $profile['businessRegistrationNo'],
      'businessRegistrationDocUploaded' => $profile['businessRegistrationDocUploaded'],
      'bankStatementDocUploaded' => $profile['bankStatementDocUploaded'],
      'bankAccountConfigured' => $profile['bankAccountConfigured'],
      'bankName' => $profile['bankName'],
      'bankBranch' => $profile['bankBranch'],
      'bankAccountHolderName' => $profile['bankAccountHolderName'],
      'bankAccountNumberLast4' => $profile['bankAccountNumberLast4'],
      'paidEventReady' => (bool)($readiness['isReady'] ?? false),
      'gatewayMode' => (string)($readiness['gatewayMode'] ?? 'turnout'),
      'commissionMode' => (string)($commission['mode'] ?? 'percentage'),
      'commissionValue' => (float)($commission['value'] ?? get_platform_commission_pct($pdo)),
      'eventsCount' => (int)($b['events_count'] ?? 0),
      'grossRevenue' => ((int)$b['gross_cents']) / 100,
      'netEarnings' => $net / 100,
      'paidOut' => $paid / 100,
      'availableBalance' => max(0, $net - $paid) / 100,
    ];
  }
  json_response(200, ['organizers' => $organizers]);
}

if (preg_match('#^/admin/organizers/(\\d+)$#', $path, $m) && $method === 'GET') {
  require_super_admin_user_id();
  $organizerId = (int)$m[1];
  $pdo = db();
  ensure_finance_tables($pdo);
  ensure_organizer_profile_paid_event_columns($pdo);
  $u = $pdo->prepare('SELECT id, email, display_name, role, status, created_at FROM users WHERE id = ? AND role = ? LIMIT 1');
  $u->execute([$organizerId, 'organizer']);
  $user = $u->fetch();
  if (!$user) json_response(404, ['error' => 'organizer_not_found']);

  $balStmt = $pdo->prepare(
    "SELECT
      COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.amount_cents ELSE 0 END),0) AS gross_cents,
      COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.platform_fee_cents ELSE 0 END),0) AS fees_cents,
      COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.organizer_amount_cents ELSE 0 END),0) AS net_cents,
      COALESCE((SELECT SUM(p.total_amount_cents) FROM payouts p WHERE p.organizer_id = ? AND p.status IN ('processing','completed')),0) AS paid_cents
     FROM events e
     LEFT JOIN transactions t ON t.event_id = e.id
     WHERE e.organizer_user_id = ?"
  );
  $balStmt->execute([$organizerId, $organizerId]);
  $b = $balStmt->fetch() ?: ['gross_cents' => 0, 'fees_cents' => 0, 'net_cents' => 0, 'paid_cents' => 0];
  $net = (int)$b['net_cents'];
  $paid = (int)$b['paid_cents'];

  $evStmt = $pdo->prepare('SELECT id, slug, title, status, event_status, created_at FROM events WHERE organizer_user_id = ? ORDER BY created_at DESC LIMIT 50');
  $evStmt->execute([$organizerId]);
  $events = [];
  while ($e = $evStmt->fetch()) {
    $events[] = [
      'id' => (string)$e['id'],
      'slug' => (string)$e['slug'],
      'title' => (string)$e['title'],
      'status' => (string)$e['status'],
      'eventStatus' => (string)($e['event_status'] ?? 'approved'),
      'createdAt' => gmdate('c', strtotime($e['created_at'])),
    ];
  }

  $payStmt = $pdo->prepare('SELECT id, total_amount_cents, status, reference, notes, created_at, completed_at FROM payouts WHERE organizer_id = ? ORDER BY created_at DESC LIMIT 20');
  $payStmt->execute([$organizerId]);
  $payouts = [];
  while ($p = $payStmt->fetch()) {
    $payouts[] = [
      'id' => (string)$p['id'],
      'totalAmount' => ((int)$p['total_amount_cents']) / 100,
      'status' => (string)$p['status'],
      'reference' => $p['reference'],
      'notes' => $p['notes'],
      'createdAt' => gmdate('c', strtotime($p['created_at'])),
      'completedAt' => $p['completed_at'] ? gmdate('c', strtotime($p['completed_at'])) : null,
    ];
  }

  $agreementAcceptances = [];
  try {
    $agreementAcceptances = fetch_organizer_agreement_acceptances($pdo, $organizerId);
  } catch (Throwable $e) {
    error_log('[turnout] fetch organizer agreement acceptances: ' . $e->getMessage());
  }

  json_response(200, [
    'user' => [
      'id' => (string)$user['id'],
      'email' => (string)$user['email'],
      'displayName' => (string)$user['display_name'],
      'status' => (string)$user['status'],
      'createdAt' => gmdate('c', strtotime($user['created_at'])),
    ],
    'profile' => organizer_profile_api_shape($pdo, $organizerId),
    'readiness' => organizer_paid_event_readiness_api_shape($pdo, $organizerId),
    'commission' => organizer_commission_config($pdo, $organizerId),
    'balance' => [
      'grossRevenue' => ((int)$b['gross_cents']) / 100,
      'platformFees' => ((int)$b['fees_cents']) / 100,
      'netEarnings' => $net / 100,
      'paidOut' => $paid / 100,
      'availableBalance' => max(0, $net - $paid) / 100,
    ],
    'events' => $events,
    'payouts' => $payouts,
    'agreementAcceptances' => $agreementAcceptances,
  ]);
}

if (preg_match('#^/admin/organizers/(\d+)/commission$#', $path, $m) && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $organizerId = (int)$m[1];
  $pdo = db();
  $exists = $pdo->prepare('SELECT id FROM users WHERE id = ? AND role = ? LIMIT 1');
  $exists->execute([$organizerId, 'organizer']);
  if (!$exists->fetch()) json_response(404, ['error' => 'organizer_not_found']);

  $body = read_json_body();
  $mode = (string)($body['commissionMode'] ?? 'percentage');
  $value = $body['commissionValue'] ?? null;
  $commission = set_organizer_commission_config($pdo, $organizerId, $mode, $value);

  write_log($pdo, $adminId, 'super_admin', 'admin.organizer.commission_updated', 'user', (string)$organizerId, [
    'commissionMode' => $commission['mode'],
    'commissionValue' => $commission['value'],
  ]);

  json_response(200, ['commission' => $commission]);
}

if (preg_match('#^/admin/organizers/(\d+)/turnout-pay-override$#', $path, $m) && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $organizerId = (int)$m[1];
  $pdo = db();
  $exists = $pdo->prepare('SELECT id FROM users WHERE id = ? AND role = ? LIMIT 1');
  $exists->execute([$organizerId, 'organizer']);
  if (!$exists->fetch()) json_response(404, ['error' => 'organizer_not_found']);

  $body = read_json_body();
  $enabled = !empty($body['enabled']);
  set_organizer_turnout_pay_docs_override($pdo, $organizerId, $enabled);
  $readiness = organizer_paid_event_readiness_api_shape($pdo, $organizerId);

  write_log($pdo, $adminId, 'super_admin', 'admin.organizer.turnout_pay_override', 'user', (string)$organizerId, [
    'enabled' => $enabled,
  ]);

  json_response(200, [
    'ok' => true,
    'enabled' => $enabled,
    'readiness' => $readiness,
  ]);
}

if ($path === '/admin/organizers/balances' && $method === 'GET') {
  require_super_admin_user_id();
  $pdo = db();
  ensure_finance_tables($pdo);
  $stmt = $pdo->query(
    "SELECT
      u.id AS organizer_id,
      u.display_name,
      u.email,
      COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.amount_cents ELSE 0 END),0) AS gross_cents,
      COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.platform_fee_cents ELSE 0 END),0) AS fees_cents,
      COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.organizer_amount_cents ELSE 0 END),0) AS net_cents,
      COALESCE((SELECT SUM(p.total_amount_cents) FROM payouts p WHERE p.organizer_id = u.id AND p.status IN ('processing','completed')),0) AS paid_cents
     FROM users u
     LEFT JOIN events e ON e.organizer_user_id = u.id
     LEFT JOIN transactions t ON t.event_id = e.id
     WHERE u.role = 'organizer'
     GROUP BY u.id, u.display_name, u.email
     ORDER BY net_cents DESC"
  );
  $rows = [];
  while ($r = $stmt->fetch()) {
    $net = (int)$r['net_cents'];
    $paid = (int)$r['paid_cents'];
    $available = max(0, $net - $paid);
    $rows[] = [
      'organizerId' => (string)$r['organizer_id'],
      'displayName' => $r['display_name'],
      'email' => $r['email'],
      'grossRevenue' => ((int)$r['gross_cents']) / 100,
      'platformFees' => ((int)$r['fees_cents']) / 100,
      'netEarnings' => $net / 100,
      'paidOut' => $paid / 100,
      'availableBalance' => $available / 100,
    ];
  }
  json_response(200, ['organizers' => $rows]);
}

if ($path === '/admin/payouts' && $method === 'GET') {
  require_super_admin_user_id();
  $pdo = db();
  ensure_finance_tables($pdo);
  $stmt = $pdo->query(
    'SELECT p.id, p.organizer_id, p.total_amount_cents, p.status, p.method, p.reference, p.notes, p.created_at, p.completed_at, u.display_name
     FROM payouts p
     JOIN users u ON u.id = p.organizer_id
     ORDER BY p.created_at DESC
     LIMIT 300'
  );
  $payouts = [];
  while ($r = $stmt->fetch()) {
    $payouts[] = [
      'id' => (string)$r['id'],
      'organizerId' => (string)$r['organizer_id'],
      'organizerName' => $r['display_name'],
      'totalAmount' => ((int)$r['total_amount_cents']) / 100,
      'status' => $r['status'],
      'method' => $r['method'],
      'reference' => $r['reference'],
      'notes' => $r['notes'],
      'createdAt' => gmdate('c', strtotime($r['created_at'])),
      'completedAt' => $r['completed_at'] ? gmdate('c', strtotime($r['completed_at'])) : null,
    ];
  }
  json_response(200, ['payouts' => $payouts]);
}

if ($path === '/admin/payouts' && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $pdo = db();
  ensure_finance_tables($pdo);
  $body = read_json_body();
  $organizerId = (int)($body['organizerId'] ?? 0);
  $amount = (float)($body['totalAmount'] ?? 0);
  $notes = trim((string)($body['notes'] ?? ''));
  if ($organizerId <= 0 || $amount <= 0) json_response(400, ['error' => 'invalid_payout']);
  $amountCents = (int)round($amount * 100);

  $balStmt = $pdo->prepare(
    "SELECT
      COALESCE(SUM(CASE WHEN t.payment_status='paid' THEN t.organizer_amount_cents ELSE 0 END),0) AS net_cents,
      COALESCE((SELECT SUM(p.total_amount_cents) FROM payouts p WHERE p.organizer_id = ? AND p.status IN ('processing','completed')),0) AS paid_cents
     FROM events e
     LEFT JOIN transactions t ON t.event_id = e.id
     WHERE e.organizer_user_id = ?"
  );
  $balStmt->execute([$organizerId, $organizerId]);
  $bal = $balStmt->fetch();
  $available = max(0, ((int)($bal['net_cents'] ?? 0)) - ((int)($bal['paid_cents'] ?? 0)));
  if ($amountCents > $available) json_response(400, ['error' => 'insufficient_available_balance']);

  $dupStmt = $pdo->prepare("SELECT id FROM payouts WHERE organizer_id = ? AND total_amount_cents = ? AND status IN ('pending','processing') LIMIT 1");
  $dupStmt->execute([$organizerId, $amountCents]);
  if ($dupStmt->fetch()) json_response(409, ['error' => 'duplicate_pending_payout']);

  $ins = $pdo->prepare('INSERT INTO payouts (organizer_id, total_amount_cents, status, method, notes) VALUES (?, ?, ?, ?, ?)');
  $ins->execute([$organizerId, $amountCents, 'pending', 'bank_transfer', $notes !== '' ? $notes : null]);
  $payoutId = (int)$pdo->lastInsertId();
  $logStmt = $pdo->prepare('INSERT INTO payout_logs (payout_id, admin_user_id, action, note) VALUES (?, ?, ?, ?)');
  $logStmt->execute([$payoutId, $adminId, 'created', $notes !== '' ? $notes : null]);
  write_log($pdo, $adminId, 'super_admin', 'admin.payout.created', 'payout', (string)$payoutId, ['organizerId' => $organizerId, 'amount' => $amount]);
  json_response(201, ['payoutId' => (string)$payoutId]);
}

if (preg_match('#^/admin/payouts/(\\d+)/mark-paid$#', $path, $m) && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $payoutId = (int)$m[1];
  $body = read_json_body();
  $reference = trim((string)($body['reference'] ?? ''));
  $notes = trim((string)($body['notes'] ?? ''));
  $pdo = db();
  ensure_finance_tables($pdo);
  $stmt = $pdo->prepare('SELECT status FROM payouts WHERE id = ? LIMIT 1');
  $stmt->execute([$payoutId]);
  $row = $stmt->fetch();
  if (!$row) json_response(404, ['error' => 'payout_not_found']);
  if ((string)$row['status'] === 'completed') json_response(400, ['error' => 'already_completed']);

  $upd = $pdo->prepare('UPDATE payouts SET status = ?, reference = ?, notes = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?');
  $upd->execute(['completed', $reference !== '' ? $reference : null, $notes !== '' ? $notes : null, $payoutId]);
  $logStmt = $pdo->prepare('INSERT INTO payout_logs (payout_id, admin_user_id, action, note) VALUES (?, ?, ?, ?)');
  $logStmt->execute([$payoutId, $adminId, 'completed', $notes !== '' ? $notes : null]);
  write_log($pdo, $adminId, 'super_admin', 'admin.payout.completed', 'payout', (string)$payoutId, ['reference' => $reference]);
  json_response(200, ['ok' => true]);
}

if (preg_match('#^/admin/payouts/(\\d+)/status$#', $path, $m) && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $payoutId = (int)$m[1];
  $body = read_json_body();
  $status = (string)($body['status'] ?? '');
  $reference = trim((string)($body['reference'] ?? ''));
  $note = trim((string)($body['note'] ?? ''));
  if (!in_array($status, ['pending', 'processing', 'completed'], true)) json_response(400, ['error' => 'invalid_status']);
  $upd = db()->prepare('UPDATE payouts SET status = ?, reference = ?, notes = ?, completed_at = CASE WHEN ? = \'completed\' THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE id = ?');
  $upd->execute([$status, $reference !== '' ? $reference : null, $note !== '' ? $note : null, $status, $payoutId]);
  $logStmt = db()->prepare('INSERT INTO payout_logs (payout_id, admin_user_id, action, note) VALUES (?, ?, ?, ?)');
  $logStmt->execute([$payoutId, $adminId, $status, $note !== '' ? $note : null]);
  write_log(db(), $adminId, 'super_admin', 'admin.payout.status_changed', 'payout', (string)$payoutId, ['status' => $status]);
  json_response(200, ['ok' => true]);
}

if ($path === '/admin/payouts/export-csv' && $method === 'GET') {
  require_super_admin_user_id();
  $pdo = db();
  ensure_finance_tables($pdo);
  $stmt = $pdo->query('SELECT p.id, p.organizer_id, u.display_name, p.total_amount_cents, p.status, p.method, p.reference, p.created_at, p.completed_at
     FROM payouts p
     JOIN users u ON u.id = p.organizer_id
     ORDER BY p.created_at DESC');
  $rows = [];
  while ($r = $stmt->fetch()) {
    $rows[] = [
      'id' => (string)$r['id'],
      'organizerId' => (string)$r['organizer_id'],
      'organizerName' => $r['display_name'],
      'amount' => ((int)$r['total_amount_cents']) / 100,
      'status' => $r['status'],
      'method' => $r['method'],
      'reference' => $r['reference'] ?? '',
      'createdAt' => $r['created_at'],
      'completedAt' => $r['completed_at'] ?? '',
    ];
  }
  json_response(200, ['rows' => $rows]);
}

if ($path === '/admin/payhere/check' && $method === 'GET') {
  require_super_admin_user_id();
  json_response(200, payhere_sandbox_probe(payhere_cfg()));
}

if ($path === '/admin/settings' && $method === 'GET') {
  require_super_admin_user_id();
  $pdo = db();
  ensure_finance_tables($pdo);
  $rows = $pdo->query('SELECT setting_key, setting_value FROM global_settings')->fetchAll();
  $settings = [];
  foreach ($rows ?: [] as $row) $settings[(string)$row['setting_key']] = $row['setting_value'];
  $settings['commission_pct'] = (string)get_platform_commission_pct($pdo);
  $settings['payhere_secret_configured'] = !empty($settings['payhere_merchant_secret_enc']) ? 'true' : 'false';
  unset($settings['payhere_merchant_secret_enc']);
  json_response(200, ['settings' => $settings]);
}

if ($path === '/admin/settings' && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $pdo = db();
  ensure_finance_tables($pdo);
  $body = read_json_body();
  $allowed = [
    'platform_name',
    'platform_logo_url',
    'commission_pct',
    'email_from',
    'maintenance_mode',
    'payhere_merchant_id',
    'payhere_app_base_url',
  ];
  foreach ($allowed as $key) {
    if (!array_key_exists($key, $body)) continue;
    $value = (string)$body[$key];
    $stmt = $pdo->prepare('INSERT INTO global_settings (setting_key, setting_value) VALUES (?, ?) ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value');
    try {
      $stmt->execute([$key, $value]);
    } catch (Throwable $e) {
      $stmt2 = $pdo->prepare('INSERT INTO global_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
      $stmt2->execute([$key, $value]);
    }
    if ($key === 'commission_pct') {
      $c = max(0, min(100, (float)$value));
      $stmt3 = $pdo->prepare('INSERT INTO admin_settings (setting_key, setting_value) VALUES (?, ?) ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value');
      try {
        $stmt3->execute(['commission_pct', (string)$c]);
      } catch (Throwable $e) {
        $stmt4 = $pdo->prepare('INSERT INTO admin_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
        $stmt4->execute(['commission_pct', (string)$c]);
      }
    }
  }

  if (array_key_exists('payhere_merchant_secret', $body)) {
    $secretPlain = trim((string)$body['payhere_merchant_secret']);
    if ($secretPlain !== '') {
      $secretEnc = encrypt_payment_secret($secretPlain);
      $stmt = $pdo->prepare('INSERT INTO global_settings (setting_key, setting_value) VALUES (?, ?) ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value');
      try {
        $stmt->execute(['payhere_merchant_secret_enc', $secretEnc]);
      } catch (Throwable $e) {
        $stmt2 = $pdo->prepare('INSERT INTO global_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
        $stmt2->execute(['payhere_merchant_secret_enc', $secretEnc]);
      }
    }
  }

  write_log($pdo, $adminId, 'super_admin', 'admin.settings.updated', 'setting', null, ['keys' => array_keys($body)]);
  json_response(200, ['ok' => true]);
}

if ($path === '/admin/system/cleanup-demo-data' && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $pdo = db();
  $demoEmails = ['demo@turnout.local', 'superadmin@turnout.local'];
  $deletedUsers = 0;
  $deletedEvents = 0;
  foreach ($demoEmails as $email) {
    $eventStmt = $pdo->prepare("SELECT COUNT(*) AS c FROM events WHERE organizer_user_id IN (SELECT id FROM users WHERE email = ?)");
    $eventStmt->execute([$email]);
    $deletedEvents += (int)(($eventStmt->fetch())['c'] ?? 0);
    $delStmt = $pdo->prepare('DELETE FROM users WHERE email = ?');
    $delStmt->execute([$email]);
    $deletedUsers += $delStmt->rowCount();
  }
  write_log($pdo, $adminId, 'super_admin', 'admin.system.cleanup_demo_data', 'system', null, ['deletedUsers' => $deletedUsers, 'deletedEvents' => $deletedEvents]);
  json_response(200, ['ok' => true, 'deletedUsers' => $deletedUsers, 'deletedEvents' => $deletedEvents]);
}

if ($path === '/admin/settings/commission' && $method === 'GET') {
  require_super_admin_user_id();
  $pdo = db();
  $pct = get_platform_commission_pct($pdo);
  json_response(200, ['commissionPct' => $pct]);
}

if ($path === '/admin/settings/commission' && $method === 'POST') {
  require_super_admin_user_id();
  $body = read_json_body();
  $pct = (float)($body['commissionPct'] ?? -1);
  if ($pct < 0 || $pct > 100) json_response(400, ['error' => 'invalid_commission_pct']);
  $pdo = db();
  ensure_finance_tables($pdo);
  $stmt = $pdo->prepare('INSERT INTO admin_settings (setting_key, setting_value) VALUES (?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value');
  try {
    $stmt->execute(['commission_pct', (string)$pct]);
  } catch (Throwable $e) {
    $stmt2 = $pdo->prepare('INSERT INTO admin_settings (setting_key, setting_value) VALUES (?, ?)
      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
    $stmt2->execute(['commission_pct', (string)$pct]);
  }
  json_response(200, ['commissionPct' => $pct]);
}

if ($path === '/admin/logs' && $method === 'GET') {
  require_super_admin_user_id();
  $action = trim((string)($_GET['action'] ?? ''));
  $sql = 'SELECT id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at FROM logs WHERE 1=1';
  $params = [];
  if ($action !== '') {
    $sql .= ' AND action = ?';
    $params[] = $action;
  }
  $sql .= ' ORDER BY created_at DESC LIMIT 500';
  $stmt = db()->prepare($sql);
  $stmt->execute($params);
  $logs = [];
  while ($row = $stmt->fetch()) {
    $logs[] = [
      'id' => (string)$row['id'],
      'actorUserId' => $row['actor_user_id'] ? (string)$row['actor_user_id'] : null,
      'actorRole' => $row['actor_role'],
      'action' => $row['action'],
      'targetType' => $row['target_type'],
      'targetId' => $row['target_id'],
      'details' => $row['details_json'] ? json_decode((string)$row['details_json'], true) : null,
      'ipAddress' => $row['ip_address'],
      'createdAt' => gmdate('c', strtotime($row['created_at'])),
    ];
  }
  json_response(200, ['logs' => $logs]);
}

if ($path === '/admin/dashboard' && $method === 'GET') {
  require_super_admin_user_id();
  json_response(200, ['ok' => true]);
}

if ($path === '/admin/events/override' && $method === 'POST') {
  $adminId = require_super_admin_user_id();
  $body = read_json_body();
  $eventId = (int)($body['eventId'] ?? 0);
  if ($eventId <= 0) json_response(400, ['error' => 'invalid_event']);
  $fields = ['title', 'description', 'location', 'banner_url', 'status'];
  $set = [];
  $params = [];
  foreach ($fields as $field) {
    if (!array_key_exists($field, $body)) continue;
    $set[] = $field . ' = ?';
    $params[] = (string)$body[$field];
  }
  if (!$set) json_response(400, ['error' => 'no_changes']);
  $params[] = $eventId;
  $upd = db()->prepare('UPDATE events SET ' . implode(', ', $set) . ' WHERE id = ?');
  $upd->execute($params);
  write_log(db(), $adminId, 'super_admin', 'admin.event.overridden', 'event', (string)$eventId, ['fields' => array_keys($body)]);
  json_response(200, ['ok' => true]);
}

if ($path === '/organizer/dashboard-stats' && $method === 'GET') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ownerIds = organizer_accessible_owner_ids($pdo, $uid);
  $placeholders = implode(',', array_fill(0, count($ownerIds), '?'));
  $stmt = $pdo->prepare("SELECT id FROM events WHERE organizer_user_id IN ($placeholders) ORDER BY created_at DESC");
  $stmt->execute($ownerIds);
  $eventIds = [];
  while ($row = $stmt->fetch()) {
    $eventIds[] = (int)$row['id'];
  }

  $byEvent = organizer_event_stats_map($pdo, $eventIds);
  $totals = [
    'soldTickets' => 0,
    'vipPassCount' => 0,
    'totalRevenue' => 0.0,
    'checkedInCount' => 0,
  ];
  foreach ($byEvent as $stats) {
    $totals['soldTickets'] += (int)($stats['soldTickets'] ?? 0);
    $totals['vipPassCount'] += (int)($stats['vipPassCount'] ?? 0);
    $totals['totalRevenue'] += (float)($stats['totalRevenue'] ?? 0);
    $totals['checkedInCount'] += (int)($stats['checkedInCount'] ?? 0);
  }

  $earnings = null;
  try {
    // Earnings are for the signed-in organizer account; don't fail the whole dashboard if this errors.
    $earnings = organizer_earnings_api_shape($pdo, $uid);
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] dashboard earnings failed uid=%d: %s', $uid, $e->getMessage()));
  }

  json_response(200, [
    'totals' => $totals,
    'byEvent' => $byEvent,
    'earnings' => $earnings,
  ]);
}

if ($path === '/organizer/orders' && $method === 'GET') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ownerIds = organizer_accessible_owner_ids($pdo, $uid);
  $result = organizer_orders_query($pdo, $ownerIds, [
    'status' => trim((string)($_GET['status'] ?? 'all')),
    'eventId' => (int)($_GET['eventId'] ?? 0),
    'paymentMethod' => trim((string)($_GET['paymentMethod'] ?? '')),
    'q' => trim((string)($_GET['q'] ?? '')),
    'from' => trim((string)($_GET['from'] ?? '')),
    'to' => trim((string)($_GET['to'] ?? '')),
    'limit' => (int)($_GET['limit'] ?? 20),
    'offset' => (int)($_GET['offset'] ?? 0),
  ]);

  $events = [];
  if ($ownerIds !== []) {
    $eventsStmt = $pdo->prepare(
      'SELECT id, title, slug FROM events WHERE organizer_user_id IN (' .
      implode(',', array_fill(0, count($ownerIds), '?')) .
      ') ORDER BY created_at DESC'
    );
    $eventsStmt->execute($ownerIds);
    while ($ev = $eventsStmt->fetch()) {
      $events[] = [
        'id' => (string)$ev['id'],
        'title' => (string)$ev['title'],
        'slug' => (string)$ev['slug'],
      ];
    }
  }

  json_response(200, [
    'orders' => $result['orders'],
    'total' => $result['total'],
    'counts' => $result['counts'],
    'limit' => $result['limit'] ?? 20,
    'offset' => $result['offset'] ?? 0,
    'from' => $result['from'] ?? null,
    'to' => $result['to'] ?? null,
    'events' => $events,
  ]);
}

/** CSV export — same filters as /organizer/orders (status, event, method, search, dates). */
if ($path === '/organizer/orders.csv' && $method === 'GET') {
  $uid = require_organizer_user_id();
  $pdo = db();
  $ownerIds = organizer_accessible_owner_ids($pdo, $uid);
  $result = organizer_orders_query($pdo, $ownerIds, [
    'status' => trim((string)($_GET['status'] ?? 'all')),
    'eventId' => (int)($_GET['eventId'] ?? 0),
    'paymentMethod' => trim((string)($_GET['paymentMethod'] ?? '')),
    'q' => trim((string)($_GET['q'] ?? '')),
    'from' => trim((string)($_GET['from'] ?? '')),
    'to' => trim((string)($_GET['to'] ?? '')),
    'limit' => 10000,
    'offset' => 0,
    'export' => true,
  ]);

  $stamp = gmdate('Ymd-His');
  header('Content-Type: text/csv; charset=utf-8');
  header('Content-Disposition: attachment; filename="turnout-orders-' . $stamp . '.csv"');
  header('Cache-Control: no-store, max-age=0');

  $out = fopen('php://output', 'w');
  // UTF-8 BOM helps Excel open Sri Lankan / Unicode names correctly.
  fwrite($out, "\xEF\xBB\xBF");
  fputcsv($out, [
    'order_id',
    'created_at',
    'status',
    'payment_method',
    'event_id',
    'event_title',
    'event_slug',
    'buyer_name',
    'buyer_email',
    'buyer_phone',
    'ticket_count',
    'tickets',
    'subtotal_before_discount',
    'discount_amount',
    'coupon_code',
    'extra_fee_amount',
    'extra_fee_label',
    'total_amount',
    'tracked_link_code',
  ]);

  foreach ($result['orders'] as $order) {
    $total = (float)($order['totalAmount'] ?? 0);
    $discount = (float)($order['discountAmount'] ?? 0);
    $extraFee = (float)($order['extraFeeAmount'] ?? 0);
    $subtotal = max(0, $total + $discount - $extraFee);
    fputcsv($out, [
      (string)($order['id'] ?? ''),
      (string)($order['createdAt'] ?? ''),
      (string)($order['status'] ?? ''),
      (string)($order['paymentMethod'] ?? ''),
      (string)($order['eventId'] ?? ''),
      (string)($order['eventTitle'] ?? ''),
      (string)($order['eventSlug'] ?? ''),
      (string)($order['buyerName'] ?? ''),
      (string)($order['buyerEmail'] ?? ''),
      (string)($order['buyerPhone'] ?? ''),
      (int)($order['ticketCount'] ?? 0),
      (string)($order['ticketSummary'] ?? ''),
      number_format($subtotal, 2, '.', ''),
      number_format($discount, 2, '.', ''),
      (string)($order['couponCode'] ?? ''),
      number_format($extraFee, 2, '.', ''),
      (string)($order['extraFeeLabel'] ?? ''),
      number_format($total, 2, '.', ''),
      (string)($order['trackedLinkCode'] ?? ''),
    ]);
  }
  fclose($out);
  exit;
}

if ($path === '/organizer/earnings' && $method === 'GET') {
  $uid = require_organizer_user_id();
  $pdo = db();
  ensure_finance_tables($pdo);

  $payoutStmt = $pdo->prepare(
    "SELECT id, organizer_id, total_amount_cents, status, method, reference, notes, created_at, completed_at
     FROM payouts
     WHERE organizer_id = ?
     ORDER BY created_at DESC
     LIMIT 100"
  );
  $payoutStmt->execute([$uid]);
  $payouts = [];
  while ($r = $payoutStmt->fetch()) {
    $payouts[] = [
      'id' => (string)$r['id'],
      'organizerId' => (string)$r['organizer_id'],
      'totalAmount' => ((int)$r['total_amount_cents']) / 100,
      'status' => $r['status'],
      'method' => $r['method'],
      'reference' => $r['reference'],
      'notes' => $r['notes'],
      'createdAt' => gmdate('c', strtotime($r['created_at'])),
      'completedAt' => $r['completed_at'] ? gmdate('c', strtotime($r['completed_at'])) : null,
    ];
  }

  json_response(200, [
    'earnings' => array_merge(organizer_earnings_api_shape($pdo, $uid), [
      'payoutHistory' => $payouts,
    ]),
  ]);
}

if ($path === '/organizer/earnings/statement/options' && $method === 'GET') {
  $uid = require_organizer_user_id();
  // Organizers cannot load another organizer's earnings via query tampering.
  if (isset($_GET['organizerId']) && (int)$_GET['organizerId'] !== $uid) {
    json_response(404, ['error' => 'not_found']);
  }
  $pdo = db();
  json_response(200, earnings_filter_options($pdo, $uid));
}

if ($path === '/organizer/earnings/statement' && $method === 'GET') {
  $uid = require_organizer_user_id();
  if (isset($_GET['organizerId']) && (int)$_GET['organizerId'] !== $uid) {
    json_response(404, ['error' => 'not_found']);
  }
  $pdo = db();
  $filters = earnings_parse_filters($_GET);
  $full = earnings_build_statement($pdo, $uid, array_merge($filters, [
    // Load all qualifying lines then paginate for response.
  ]));
  // Preserve full lines for totals; paginate a copy for the table.
  $allLines = $full['lines'];
  $pageFilters = $filters;
  $paged = $full;
  $paged['lines'] = $allLines;
  $paged = earnings_paginate_statement($paged, $pageFilters);
  // Remove admin exceptions from organizer-facing payload (count only if needed internally).
  unset($paged['adminExceptions']);
  $paged['organizerName'] = earnings_organizer_display_name($pdo, $uid);
  $paged['organizerSlug'] = earnings_organizer_slug($pdo, $uid);
  json_response(200, ['statement' => $paged]);
}

if ($path === '/organizer/earnings/statement/export' && $method === 'GET') {
  $uid = require_organizer_user_id();
  if (isset($_GET['organizerId']) && (int)$_GET['organizerId'] !== $uid) {
    json_response(404, ['error' => 'not_found']);
  }
  $pdo = db();
  $filters = earnings_parse_filters($_GET);
  // Export uses the full filtered set (ignore page).
  $filters['page'] = 1;
  $filters['pageSize'] = 100000;
  $statement = earnings_build_statement($pdo, $uid, $filters);
  unset($statement['adminExceptions']);

  $format = strtolower(trim((string)($_GET['format'] ?? 'csv')));
  if (!in_array($format, ['csv', 'xlsx', 'pdf'], true)) {
    json_response(400, ['error' => 'invalid_format', 'message' => 'format must be csv, xlsx, or pdf']);
  }

  $organizerName = earnings_organizer_display_name($pdo, $uid);
  $organizerSlug = earnings_organizer_slug($pdo, $uid);
  $eventSlug = null;
  $filteredEventTitle = null;
  if (count($filters['eventIds']) === 1 && $statement['byEvent'] !== []) {
    $eventSlug = $statement['byEvent'][0]['eventSlug'] ?? null;
    $filteredEventTitle = $statement['byEvent'][0]['eventTitle'] ?? null;
  }
  $meta = [
    'organizerName' => $organizerName,
    'organizerSlug' => $organizerSlug,
    'eventSlug' => $eventSlug,
    'filteredEventTitle' => $filteredEventTitle,
    'from' => $filters['from'] ?: 'all',
    'to' => $filters['to'] ?: 'all',
    'periodLabel' => earnings_format_period_human($filters['from'], $filters['to']),
    'eventScopeLabel' => earnings_event_scope_label($statement, $filters),
    'generatedAtIso' => gmdate('c'),
  ];
  $filename = earnings_build_filename($meta, $format);

  if ($format === 'csv') {
    $body = earnings_export_csv($statement);
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    echo $body;
    exit;
  }
  if ($format === 'xlsx') {
    // SpreadsheetML workbook — Excel-compatible; filename uses .xlsx per product convention.
    $body = earnings_export_xlsx_xml($statement, $meta);
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    echo $body;
    exit;
  }

  $body = earnings_export_pdf($statement, $meta);
  header('Content-Type: application/pdf');
  header('Content-Disposition: attachment; filename="' . $filename . '"');
  echo $body;
  exit;
}

if (preg_match('#^/admin/organizers/(\\d+)/earnings/statement$#', $path, $m) && $method === 'GET') {
  require_super_admin_user_id();
  $organizerId = (int)$m[1];
  $pdo = db();
  $stmt = $pdo->prepare('SELECT id FROM users WHERE id = ? LIMIT 1');
  $stmt->execute([$organizerId]);
  if (!$stmt->fetch()) {
    json_response(404, ['error' => 'organizer_not_found']);
  }
  $filters = earnings_parse_filters($_GET);
  $full = earnings_build_statement($pdo, $organizerId, $filters);
  $allLines = $full['lines'];
  $paged = $full;
  $paged['lines'] = $allLines;
  $paged = earnings_paginate_statement($paged, $filters);
  $paged['impersonation'] = true;
  $paged['organizerId'] = (string)$organizerId;
  $paged['organizerName'] = earnings_organizer_display_name($pdo, $organizerId);
  $paged['organizerSlug'] = earnings_organizer_slug($pdo, $organizerId);
  json_response(200, ['statement' => $paged]);
}

if (preg_match('#^/admin/organizers/(\\d+)/earnings/exceptions$#', $path, $m) && $method === 'GET') {
  require_super_admin_user_id();
  $organizerId = (int)$m[1];
  $pdo = db();
  $stmt = $pdo->prepare('SELECT id FROM users WHERE id = ? LIMIT 1');
  $stmt->execute([$organizerId]);
  if (!$stmt->fetch()) {
    json_response(404, ['error' => 'organizer_not_found']);
  }
  $filters = earnings_parse_filters(array_merge($_GET, [
    'from' => $_GET['from'] ?? '2000-01-01',
    'to' => $_GET['to'] ?? gmdate('Y-m-d', strtotime('+1 day')),
  ]));
  $statement = earnings_build_statement($pdo, $organizerId, $filters);
  json_response(200, [
    'organizerId' => (string)$organizerId,
    'organizerName' => earnings_organizer_display_name($pdo, $organizerId),
    'count' => (int)$statement['adminExceptionCount'],
    'exceptions' => $statement['adminExceptions'],
  ]);
}

json_response(404, ['error' => 'not_found']);

