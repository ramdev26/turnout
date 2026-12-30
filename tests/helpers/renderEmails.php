<?php
/**
 * Runs the real order email code against an in-memory order and prints every message as JSON.
 * PHP's mail() must be pointed at a local command (see tests/helpers/emails.ts), so nothing is sent.
 */

$input = json_decode((string)stream_get_contents(STDIN), true);
$outDir = (string)getenv('MAIL_DIR');
if (!is_array($input) || $outDir === '' || !str_contains((string)ini_get('sendmail_path'), 'MAIL_DIR')) {
  fwrite(STDERR, "Refusing to run without a local mail sink.\n");
  exit(1);
}

function get_config(): array {
  return ['mail' => ['enabled' => true], 'payhere' => ['app_base_url' => 'https://app.bigturnout.co']];
}

function issue_order_access_token(...$args): string {
  return 'test-token';
}

$lib = ((string)getenv('API_LIB')) ?: __DIR__ . '/../../cpanel/api/lib';
require $lib . '/mail.php';
require $lib . '/bank_transfer.php';
require $lib . '/sms.php';
require $lib . '/event_reminders.php';

$event = ($input['event'] ?? []) + [
  'id' => 1,
  'title' => 'Evening Talk',
  'event_date' => '2027-01-22 11:00:00',
  'location' => 'Town Hall',
  'template_id' => 'template-2',
  'customization_json' => '{}',
  'banner_url' => '',
];
$order = ($input['order'] ?? []) + [
  'status' => 'paid',
  'payment_method' => 'payhere',
  'created_at' => '2026-12-30 10:23:04',
  'extra_fee_label' => null,
  'extra_fee_cents' => 0,
];
$tickets = $input['tickets'] ?? ['General Admission'];

$pdo = new PDO('sqlite::memory:', null, null, [
  PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
  PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
$pdo->exec('CREATE TABLE users (id INTEGER, display_name TEXT, email TEXT);
  CREATE TABLE organizer_profiles (user_id INTEGER, organization_name TEXT);
  CREATE TABLE events (id INTEGER, title TEXT, event_date TEXT, location TEXT, slug TEXT, banner_url TEXT,
    organizer_user_id INTEGER, template_id TEXT, customization_json TEXT);
  CREATE TABLE orders (id INTEGER, event_id INTEGER, buyer_name TEXT, buyer_email TEXT, buyer_phone TEXT,
    total_amount_cents INTEGER, tickets_json TEXT, payment_method TEXT, status TEXT, created_at TEXT,
    discount_amount_cents INTEGER, extra_fee_cents INTEGER, extra_fee_label TEXT, approval_status TEXT);
  CREATE TABLE tickets (id INTEGER, name TEXT);
  CREATE TABLE attendees (id INTEGER, order_id INTEGER, ticket_id INTEGER, full_name TEXT, email TEXT, qr_token TEXT)');
$pdo->exec("INSERT INTO users VALUES (1, 'Test Organizer', 'organizer@example.test')");
$pdo->prepare('INSERT INTO organizer_profiles VALUES (1, ?)')->execute([$input['organizer'] ?? 'Test Organizer']);
$pdo->prepare("INSERT INTO events VALUES (?, ?, ?, ?, 'event', ?, 1, ?, ?)")->execute([
  $event['id'], $event['title'], $event['event_date'], $event['location'], $event['banner_url'],
  $event['template_id'], $event['customization_json'],
]);
$items = array_map(static fn($name) => ['name' => $name, 'quantity' => 1, 'price' => 3750], $tickets);
$pdo->prepare("INSERT INTO orders VALUES (565, ?, 'Test Reader', 'buyer@example.test', '', ?, ?, ?, ?, ?, 0, ?, ?, ?)")->execute([
  $event['id'],
  375000 * count($tickets), json_encode($items), $order['payment_method'], $order['status'], $order['created_at'],
  $order['extra_fee_cents'], $order['extra_fee_label'], $order['approval_status'] ?? null,
]);
foreach ($tickets as $i => $name) {
  $pdo->prepare('INSERT INTO tickets VALUES (?, ?)')->execute([$i + 1, $name]);
  foreach (['buyer', 'guest'] as $j => $who) {
    $pdo->prepare('INSERT INTO attendees VALUES (?, 565, ?, ?, ?, ?)')->execute([
      $i * 2 + $j + 1, $i + 1, $who === 'buyer' ? 'Test Reader' : 'Test Guest', "$who@example.test", "TEST-$who-$i",
    ]);
  }
}

$subjects = [];
$take = static function () use ($outDir, &$subjects): array {
  $messages = [];
  foreach (glob($outDir . '/*.eml') ?: [] as $file) {
    [$head, $body] = preg_split("/\r?\n\r?\n/", (string)file_get_contents($file), 2);
    preg_match('/^To: (.*)$/mi', $head, $to);
    $messages[trim($to[1])] = $body;
    preg_match('/^Subject: (.*)$/mi', $head, $subject);
    $subjects[trim($to[1])] = trim($subject[1] ?? '');
    unlink($file);
  }
  return $messages;
};

$out = [];
send_order_confirmation_email($pdo, 565);
$sent = $take();
$out['buyer'] = $sent['buyer@example.test'] ?? '';
$out['attendee'] = $sent['guest@example.test'] ?? '';
$out['organizer'] = $sent['organizer@example.test'] ?? '';
$out['buyerSubject'] = $subjects['buyer@example.test'] ?? '';
$out['attendeeSubject'] = $subjects['guest@example.test'] ?? '';

send_registration_rejected_email($pdo, 565);
$out['rejected'] = $take()['buyer@example.test'] ?? '';

send_vip_invite_pass_email($pdo, 565);
$out['vip'] = $take()['buyer@example.test'] ?? '';

$pdo->exec("UPDATE orders SET payment_method = 'bank_transfer', status = 'pending'");
send_bank_transfer_pending_email($pdo, 565, [
  'accountHolderName' => 'Test Organizer', 'bankName' => 'Test Bank', 'accountNumber' => '000',
]);
$out['bankTransfer'] = $take()['buyer@example.test'] ?? '';

send_online_event_reminder_email($pdo, 'guest@example.test', 'Test Guest', $event, [
  'platformLabel' => 'Zoom', 'url' => 'https://example.test/join',
]);
$out['reminder'] = $take()['guest@example.test'] ?? '';
$out['smsWhen'] = function_exists('sms_order_event_when') ? sms_order_event_when($event) : null;

echo json_encode($out, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
