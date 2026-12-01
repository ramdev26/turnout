<?php

/** Bump when transaction email HTML changes — also exposed on /api/health. */
const MAIL_LAYOUT_VERSION = 'transaction-pass-heading-v1-20261109';

function mail_layout_version(): string {
  return MAIL_LAYOUT_VERSION;
}

function mail_config(): array {
  $cfg = get_config();
  return is_array($cfg['mail'] ?? null) ? $cfg['mail'] : [];
}

function mail_from_address(?PDO $pdo = null): string {
  $mail = mail_config();
  $from = trim((string)($mail['from'] ?? ''));
  if ($from === '' && $pdo instanceof PDO) {
    try {
      $stmt = $pdo->prepare('SELECT setting_value FROM global_settings WHERE setting_key = ? LIMIT 1');
      $stmt->execute(['email_from']);
      $row = $stmt->fetch();
      if ($row) {
        $from = trim((string)$row['setting_value']);
      }
    } catch (Throwable $e) {
      // ignore
    }
  }
  if ($from === '') {
    $from = 'admin@bigturnout.co';
  }
  return $from;
}

function mail_from_name(): string {
  $mail = mail_config();
  $name = trim((string)($mail['from_name'] ?? ''));
  return $name !== '' ? $name : 'Turnout';
}

function mail_format_from(?PDO $pdo = null): string {
  $email = mail_from_address($pdo);
  $name = mail_from_name();
  if ($name === '') {
    return $email;
  }
  return $name . ' <' . $email . '>';
}

function mail_extract_email(string $fromHeader): string {
  if (preg_match('/<([^>]+)>/', $fromHeader, $m)) {
    return trim($m[1]);
  }
  return trim($fromHeader);
}

/**
 * Send via Plunk (https://www.useplunk.com) — primary transport when API key is configured.
 */
function plunk_send_email(string $to, string $subject, string $htmlBody, string $fromEmail, array $mail): bool {
  $apiKey = trim((string)($mail['plunk_secret_key'] ?? ''));
  if ($apiKey === '') {
    return false;
  }

  $apiUrl = trim((string)($mail['plunk_api_url'] ?? 'https://next-api.useplunk.com/v1/send'));
  if ($apiUrl === '') {
    $apiUrl = 'https://next-api.useplunk.com/v1/send';
  }

  $from = mail_extract_email($fromEmail);
  if ($from === '' || !filter_var($from, FILTER_VALIDATE_EMAIL)) {
    $from = mail_from_address();
  }

  $payload = json_encode([
    'to' => $to,
    'subject' => $subject,
    'body' => $htmlBody,
    'from' => $from,
  ], JSON_UNESCAPED_UNICODE);

  if ($payload === false) {
    return false;
  }

  $ch = curl_init($apiUrl);
  if ($ch === false) {
    return false;
  }

  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 30,
    CURLOPT_HTTPHEADER => [
      'Authorization: Bearer ' . $apiKey,
      'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => $payload,
  ]);

  $response = curl_exec($ch);
  $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $curlError = curl_error($ch);
  curl_close($ch);

  if ($response === false) {
    error_log('Plunk send failed (curl): ' . $curlError);
    return false;
  }

  if ($httpCode < 200 || $httpCode >= 300) {
    error_log('Plunk send failed HTTP ' . $httpCode . ': ' . substr((string)$response, 0, 500));
    return false;
  }

  return true;
}

/**
 * Resolve Plunk verify endpoint from the configured send URL.
 * Docs: POST https://next-api.useplunk.com/v1/verify
 */
function plunk_verify_email_url(array $mail): string {
  $configured = trim((string)($mail['plunk_verify_api_url'] ?? ''));
  if ($configured !== '') {
    return rtrim($configured, '/');
  }

  $sendUrl = trim((string)($mail['plunk_api_url'] ?? 'https://next-api.useplunk.com/v1/send'));
  if ($sendUrl === '') {
    $sendUrl = 'https://next-api.useplunk.com/v1/send';
  }
  if (preg_match('#/v1/send/?$#i', $sendUrl)) {
    return (string)preg_replace('#/v1/send/?$#i', '/v1/verify', $sendUrl);
  }
  if (preg_match('#/v1/verify/?$#i', $sendUrl)) {
    return rtrim($sendUrl, '/');
  }
  return 'https://next-api.useplunk.com/v1/verify';
}

/**
 * Call Plunk public verifyEmail API.
 * @return array{
 *   skipped:bool,
 *   success:bool,
 *   email:string,
 *   valid:?bool,
 *   isDisposable:?bool,
 *   isAlias:?bool,
 *   isTypo:?bool,
 *   isPlusAddressed:?bool,
 *   isPersonalEmail:?bool,
 *   domainExists:?bool,
 *   hasWebsite:?bool,
 *   hasMxRecords:?bool,
 *   suggestedEmail:?string,
 *   reasons:list<string>,
 *   error:?string
 * }
 */
function plunk_verify_email(string $email): array {
  $email = strtolower(trim($email));
  $empty = [
    'skipped' => true,
    'success' => false,
    'email' => $email,
    'valid' => null,
    'isDisposable' => null,
    'isAlias' => null,
    'isTypo' => null,
    'isPlusAddressed' => null,
    'isPersonalEmail' => null,
    'domainExists' => null,
    'hasWebsite' => null,
    'hasMxRecords' => null,
    'suggestedEmail' => null,
    'reasons' => [],
    'error' => null,
  ];

  if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    $empty['skipped'] = false;
    $empty['valid'] = false;
    $empty['error'] = 'invalid_format';
    $empty['reasons'] = ['Email format is invalid.'];
    return $empty;
  }

  $mail = mail_config();
  $apiKey = trim((string)($mail['plunk_secret_key'] ?? ''));
  if ($apiKey === '') {
    $empty['error'] = 'plunk_not_configured';
    return $empty;
  }

  $apiUrl = plunk_verify_email_url($mail);
  $payload = json_encode(['email' => $email], JSON_UNESCAPED_UNICODE);
  if ($payload === false) {
    $empty['error'] = 'encode_failed';
    return $empty;
  }

  $ch = curl_init($apiUrl);
  if ($ch === false) {
    $empty['error'] = 'curl_init_failed';
    return $empty;
  }

  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 12,
    CURLOPT_HTTPHEADER => [
      'Authorization: Bearer ' . $apiKey,
      'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => $payload,
  ]);

  $response = curl_exec($ch);
  $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $curlError = curl_error($ch);
  curl_close($ch);

  if ($response === false) {
    error_log('Plunk verify failed (curl): ' . $curlError);
    $empty['error'] = 'curl_failed';
    return $empty;
  }

  $decoded = json_decode((string)$response, true);
  if (!is_array($decoded)) {
    error_log('Plunk verify failed HTTP ' . $httpCode . ': ' . substr((string)$response, 0, 500));
    $empty['error'] = 'invalid_response';
    return $empty;
  }

  if ($httpCode < 200 || $httpCode >= 300) {
    error_log('Plunk verify failed HTTP ' . $httpCode . ': ' . substr((string)$response, 0, 500));
    $empty['error'] = 'http_' . $httpCode;
    return $empty;
  }

  $data = is_array($decoded['data'] ?? null) ? $decoded['data'] : $decoded;
  $reasons = [];
  if (isset($data['reasons']) && is_array($data['reasons'])) {
    foreach ($data['reasons'] as $reason) {
      if (is_string($reason) && trim($reason) !== '') {
        $reasons[] = trim($reason);
      }
    }
  }

  $suggested = trim((string)($data['suggestedEmail'] ?? ''));
  if ($suggested !== '' && !filter_var($suggested, FILTER_VALIDATE_EMAIL)) {
    $suggested = '';
  }

  return [
    'skipped' => false,
    'success' => !empty($decoded['success']) || array_key_exists('valid', $data),
    'email' => strtolower(trim((string)($data['email'] ?? $email))),
    'valid' => array_key_exists('valid', $data) ? (bool)$data['valid'] : null,
    'isDisposable' => array_key_exists('isDisposable', $data) ? (bool)$data['isDisposable'] : null,
    'isAlias' => array_key_exists('isAlias', $data) ? (bool)$data['isAlias'] : null,
    'isTypo' => array_key_exists('isTypo', $data) ? (bool)$data['isTypo'] : null,
    'isPlusAddressed' => array_key_exists('isPlusAddressed', $data) ? (bool)$data['isPlusAddressed'] : null,
    'isPersonalEmail' => array_key_exists('isPersonalEmail', $data) ? (bool)$data['isPersonalEmail'] : null,
    'domainExists' => array_key_exists('domainExists', $data) ? (bool)$data['domainExists'] : null,
    'hasWebsite' => array_key_exists('hasWebsite', $data) ? (bool)$data['hasWebsite'] : null,
    'hasMxRecords' => array_key_exists('hasMxRecords', $data) ? (bool)$data['hasMxRecords'] : null,
    'suggestedEmail' => $suggested !== '' ? strtolower($suggested) : null,
    'reasons' => $reasons,
    'error' => null,
  ];
}

/**
 * Reject undeliverable / disposable emails via Plunk when configured.
 * Soft-fails open if Plunk is unavailable so signup/checkout stay usable.
 */
function require_deliverable_email(string $email, string $errorKey = 'invalid_email'): string {
  $email = strtolower(trim($email));
  if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    json_response(400, [
      'error' => $errorKey,
      'message' => 'Enter a valid email address.',
    ]);
  }

  $result = plunk_verify_email($email);
  if (!empty($result['skipped'])) {
    return $email;
  }

  if (!empty($result['isDisposable'])) {
    json_response(400, [
      'error' => 'disposable_email',
      'message' => 'Temporary or disposable email addresses are not allowed. Please use a permanent email.',
      'verification' => [
        'valid' => false,
        'isDisposable' => true,
        'reasons' => $result['reasons'],
      ],
    ]);
  }

  $looksBad = ($result['valid'] === false)
    || ($result['hasMxRecords'] === false)
    || ($result['domainExists'] === false)
    || ($result['isTypo'] === true && !empty($result['suggestedEmail']));

  if ($looksBad) {
    $message = 'This email address does not look deliverable. Please check for typos.';
    $payload = [
      'error' => $errorKey,
      'message' => $message,
      'verification' => [
        'valid' => $result['valid'],
        'isTypo' => $result['isTypo'],
        'hasMxRecords' => $result['hasMxRecords'],
        'domainExists' => $result['domainExists'],
        'reasons' => $result['reasons'],
      ],
    ];
    if (!empty($result['suggestedEmail'])) {
      $payload['suggestedEmail'] = $result['suggestedEmail'];
      $payload['message'] = 'This email address looks incorrect. Did you mean ' . $result['suggestedEmail'] . '?';
    } elseif (!empty($result['reasons'][0])) {
      $payload['message'] = (string)$result['reasons'][0];
    }
    json_response(400, $payload);
  }

  return $email;
}

function send_email(string $to, string $subject, string $htmlBody, ?PDO $pdo = null): bool {
  $mail = mail_config();
  $enabled = (bool)($mail['enabled'] ?? false);
  if (!$enabled) {
    return true;
  }

  $to = trim($to);
  if ($to === '' || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
    return false;
  }

  $from = mail_format_from($pdo);

  $plunkKey = trim((string)($mail['plunk_secret_key'] ?? ''));
  if ($plunkKey !== '') {
    return plunk_send_email($to, $subject, $htmlBody, $from, $mail);
  }

  $smtpHost = trim((string)($mail['smtp_host'] ?? ''));
  if ($smtpHost !== '') {
    return smtp_send_email($to, $subject, $htmlBody, $from, $mail);
  }

  $headers = [];
  $headers[] = 'MIME-Version: 1.0';
  $headers[] = 'Content-type: text/html; charset=utf-8';
  $headers[] = 'From: ' . $from;

  return @mail($to, $subject, $htmlBody, implode("\r\n", $headers));
}

function smtp_send_email(string $to, string $subject, string $htmlBody, string $fromHeader, array $mail): bool {
  $host = trim((string)($mail['smtp_host'] ?? ''));
  $port = (int)($mail['smtp_port'] ?? 587);
  $user = (string)($mail['smtp_user'] ?? '');
  $pass = (string)($mail['smtp_pass'] ?? '');
  $secure = strtolower(trim((string)($mail['smtp_secure'] ?? 'tls')));

  if ($host === '' || $port < 1) {
    return false;
  }

  $remote = $host . ':' . $port;
  if ($secure === 'ssl') {
    $remote = 'ssl://' . $remote;
  }

  $fp = @stream_socket_client($remote, $errno, $errstr, 20, STREAM_CLIENT_CONNECT);
  if (!$fp) {
    return false;
  }

  stream_set_timeout($fp, 20);

  $read = static function () use ($fp): string {
    $data = '';
    while (!feof($fp)) {
      $line = fgets($fp, 515);
      if ($line === false) {
        break;
      }
      $data .= $line;
      if (preg_match('/^\d{3} /', $line)) {
        break;
      }
    }
    return $data;
  };

  $write = static function (string $cmd) use ($fp): void {
    fwrite($fp, $cmd . "\r\n");
  };

  $expect = static function (string $resp, array $codes) use ($read): bool {
    $code = (int)substr(trim($resp), 0, 3);
    return in_array($code, $codes, true);
  };

  $greet = $read();
  if (!$expect($greet, [220])) {
    fclose($fp);
    return false;
  }

  $ehloHost = 'turnout.app';
  if ($secure === 'tls') {
    $write('EHLO ' . $ehloHost);
    $ehlo = $read();
    if (!$expect($ehlo, [250])) {
      fclose($fp);
      return false;
    }
    $write('STARTTLS');
    $tls = $read();
    if (!$expect($tls, [220])) {
      fclose($fp);
      return false;
    }
    if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
      fclose($fp);
      return false;
    }
  }

  $write('EHLO ' . $ehloHost);
  $ehlo2 = $read();
  if (!$expect($ehlo2, [250])) {
    fclose($fp);
    return false;
  }

  if ($user !== '') {
    $write('AUTH LOGIN');
    $auth = $read();
    if (!$expect($auth, [334])) {
      fclose($fp);
      return false;
    }
    $write(base64_encode($user));
    $userResp = $read();
    if (!$expect($userResp, [334])) {
      fclose($fp);
      return false;
    }
    $write(base64_encode($pass));
    $passResp = $read();
    if (!$expect($passResp, [235])) {
      fclose($fp);
      return false;
    }
  }

  $fromEmail = $fromHeader;
  if (preg_match('/<([^>]+)>/', $fromHeader, $m)) {
    $fromEmail = $m[1];
  }

  $write('MAIL FROM:<' . $fromEmail . '>');
  $mf = $read();
  if (!$expect($mf, [250])) {
    fclose($fp);
    return false;
  }

  $write('RCPT TO:<' . $to . '>');
  $rcpt = $read();
  if (!$expect($rcpt, [250, 251])) {
    fclose($fp);
    return false;
  }

  $write('DATA');
  $dataReady = $read();
  if (!$expect($dataReady, [354])) {
    fclose($fp);
    return false;
  }

  $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
  $message =
    'From: ' . $fromHeader . "\r\n" .
    'To: <' . $to . ">\r\n" .
    'Subject: ' . $encodedSubject . "\r\n" .
    "MIME-Version: 1.0\r\n" .
    "Content-Type: text/html; charset=UTF-8\r\n" .
    "Content-Transfer-Encoding: 8bit\r\n" .
    "\r\n" .
    $htmlBody . "\r\n";

  $message = preg_replace("/\r\n\./", "\r\n..", $message) ?? $message;
  fwrite($fp, $message . "\r\n.\r\n");
  $sent = $read();
  if (!$expect($sent, [250])) {
    fclose($fp);
    return false;
  }

  $write('QUIT');
  fclose($fp);
  return true;
}

function mail_password_reset_url(string $token): string {
  $base = mail_app_base_url();
  if ($base === '' || $token === '') {
    return '';
  }
  return $base . '/reset-password?token=' . rawurlencode($token);
}

function send_password_reset_email(PDO $pdo, string $toEmail, string $token): bool {
  $resetUrl = mail_password_reset_url($token);
  if ($resetUrl === '') {
    error_log('Turnout: password reset URL could not be built (check app_base_url)');
    return false;
  }

  $inner =
    '<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#e9f4ee;">We received a request to reset your Turnout password.</p>' .
    '<p style="margin:0 0 18px;font-size:15px;line-height:1.5;color:#e9f4ee;">Click the button below to choose a new password. This link expires in <strong style="color:#ffffff;">1 hour</strong>.</p>' .
    mail_cta_button($resetUrl, 'Reset password') .
    '<p style="margin:20px 0 0;font-size:13px;color:#93b5b7;line-height:1.5;">If you did not request this, you can ignore this email. Your password will not change.</p>';

  $subject = 'Reset your Turnout password';
  return send_email($toEmail, $subject, mail_turnout_layout('Password reset', $inner), $pdo);
}

function mail_email_verification_url(string $token): string {
  $base = mail_app_base_url();
  if ($base === '' || $token === '') {
    return '';
  }
  return $base . '/verify-email?token=' . rawurlencode($token);
}

function send_email_verification_email(PDO $pdo, string $toEmail, string $token, string $displayName = ''): bool {
  $verifyUrl = mail_email_verification_url($token);
  if ($verifyUrl === '') {
    error_log('Turnout: email verification URL could not be built (check app_base_url)');
    return false;
  }

  $name = trim($displayName);
  $greeting = $name !== ''
    ? 'Hi ' . htmlspecialchars($name, ENT_QUOTES, 'UTF-8') . ','
    : 'Hi,';

  $inner =
    '<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#e9f4ee;">' . $greeting . '</p>' .
    '<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#e9f4ee;">Thanks for signing up for Turnout. Confirm your email address to activate your account.</p>' .
    '<p style="margin:0 0 18px;font-size:15px;line-height:1.5;color:#e9f4ee;">This link expires in <strong style="color:#ffffff;">24 hours</strong>.</p>' .
    mail_cta_button($verifyUrl, 'Verify email') .
    '<p style="margin:20px 0 0;font-size:13px;color:#93b5b7;line-height:1.5;">If you did not create a Turnout account, you can ignore this email.</p>';

  $subject = 'Verify your Turnout email';
  return send_email($toEmail, $subject, mail_turnout_layout('Verify your email', $inner), $pdo);
}

function send_organizer_team_invite_email(
  PDO $pdo,
  string $toEmail,
  string $inviterName,
  string $organizationName,
  string $role,
  string $token
): bool {
  $base = mail_app_base_url();
  if ($base === '') {
    error_log('Turnout: team invite URL could not be built (check app_base_url)');
    return false;
  }
  $acceptUrl = $base . '/invite/accept?token=' . rawurlencode($token);
  $orgLabel = $organizationName !== '' ? $organizationName : 'a Turnout workspace';
  $inner =
    '<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#e9f4ee;">' .
    htmlspecialchars($inviterName, ENT_QUOTES, 'UTF-8') .
    ' invited you to join <strong style="color:#ffffff;">' .
    htmlspecialchars($orgLabel, ENT_QUOTES, 'UTF-8') .
    '</strong> on Turnout as <strong style="color:#ffffff;">' .
    htmlspecialchars($role, ENT_QUOTES, 'UTF-8') .
    '</strong>.</p>' .
    '<p style="margin:0 0 18px;font-size:15px;line-height:1.5;color:#e9f4ee;">Sign in with this email, then accept the invite to access events and tools for this organization.</p>' .
    mail_cta_button($acceptUrl, 'Accept invitation') .
    '<p style="margin:20px 0 0;font-size:13px;color:#93b5b7;line-height:1.5;">This invite expires in 7 days. If you were not expecting this, you can ignore this email.</p>';

  $subject = 'You are invited to join ' . $orgLabel . ' on Turnout';
  return send_email($toEmail, $subject, mail_turnout_layout('Team invitation', $inner), $pdo);
}

function mail_order_success_url(int $orderId, ?int $attendeeId = null, ?array $attendeeIds = null): string {
  $base = mail_app_base_url();
  if ($base === '') {
    return '';
  }
  $token = issue_order_access_token($orderId, $attendeeId, $attendeeIds);
  if ($token === '') {
    return '';
  }
  $url = $base . '/orders/' . rawurlencode((string)$orderId) . '/success?token=' . rawurlencode($token);

  $resolvedIds = [];
  if ($attendeeId !== null && $attendeeId > 0) {
    $resolvedIds = [$attendeeId];
  } elseif (is_array($attendeeIds) && count($attendeeIds) > 0) {
    $resolvedIds = array_values(array_unique(array_filter(array_map('intval', $attendeeIds), static fn($id) => $id > 0)));
  }
  if (count($resolvedIds) === 1) {
    $url .= '&pass=' . rawurlencode((string)$resolvedIds[0]);
  }

  return $url;
}

/** Compact ticket link for SMS — resolves via /t/{code} to the full success URL. */
function mail_order_short_ticket_url(int $orderId): string {
  $base = mail_app_base_url();
  $code = issue_order_short_code($orderId);
  if ($base === '' || $code === '') {
    return '';
  }
  return $base . '/t/' . rawurlencode($code);
}

function mail_app_base_url(): string {
  $cfg = get_config();
  $fromCfg = trim((string)(($cfg['payhere'] ?? [])['app_base_url'] ?? ''));
  $base = '';
  if ($fromCfg !== '') {
    $base = rtrim($fromCfg, '/');
  } else {
    $host = trim((string)($_SERVER['HTTP_HOST'] ?? ''));
    if ($host !== '') {
      $proto = 'http';
      $https = strtolower(trim((string)($_SERVER['HTTPS'] ?? '')));
      if ($https !== '' && $https !== 'off') {
        $proto = 'https';
      } elseif (strtolower(trim((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''))) === 'https') {
        $proto = 'https';
      }
      $base = $proto . '://' . $host;
    }
  }

  // Always prefer the public app origin so SMS/email ticket links resolve on the SPA
  // (apex bigturnout.co is a separate Apache host and returns 404 for /t/… and /orders/…).
  if (function_exists('canonical_public_app_origin')) {
    return canonical_public_app_origin($base);
  }

  $host = strtolower((string)(parse_url($base, PHP_URL_HOST) ?: ''));
  if ($host === 'bigturnout.co' || $host === 'www.bigturnout.co' || $host === '' || str_ends_with($host, '.vercel.app')) {
    return 'https://app.bigturnout.co';
  }
  return $base;
}

function mail_normalize_hex(?string $hex, string $fallback = '#111827'): string {
  $hex = strtolower(trim((string)$hex));
  if (preg_match('/^#[0-9a-f]{6}$/', $hex)) return $hex;
  if (preg_match('/^[0-9a-f]{6}$/', $hex)) return '#' . $hex;
  return strtolower($fallback);
}

function mail_hex_luminance(string $hex): float {
  $hex = mail_normalize_hex($hex, '#000000');
  $r = hexdec(substr($hex, 1, 2)) / 255.0;
  $g = hexdec(substr($hex, 3, 2)) / 255.0;
  $b = hexdec(substr($hex, 5, 2)) / 255.0;
  $chan = static function (float $c): float {
    return $c <= 0.03928 ? $c / 12.92 : pow(($c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * $chan($r) + 0.7152 * $chan($g) + 0.0722 * $chan($b);
}

/** Both Rooms / combo passes get a gold “best value” brand, not Pulse pink or Ctrl red. */
function mail_is_both_rooms_label(?string $label): bool {
  return (bool)preg_match('/both|combo|bundle|pair/i', (string)$label);
}

function mail_is_take_my_bass_label(?string $label): bool {
  return (bool)preg_match('/take\s*my\s*bass|\btmb\b/i', (string)$label);
}

function mail_is_club_ctrl_label(?string $label): bool {
  return (bool)preg_match('/club\s*ctrl|\bctrl\b/i', (string)$label);
}

/**
 * @return array{
 *   primary:string,
 *   secondary:string,
 *   button:string,
 *   buttonText:string,
 *   qrDark:string,
 *   qrDarkHex:string,
 *   ink:string,
 *   bothRooms:bool
 * }
 */
function mail_brand_theme(string $primary, string $secondary, string $buttonText, bool $bothRooms = false): array {
  $qrDarkHex = mail_hex_luminance($primary) <= 0.48 ? $primary : '#111111';
  if ($bothRooms) {
    $qrDarkHex = '#5c4813';
  }
  return [
    'primary' => $primary,
    'secondary' => $secondary,
    'button' => $primary,
    'buttonText' => $buttonText,
    'qrDark' => ltrim($qrDarkHex, '#'),
    'qrDarkHex' => $qrDarkHex,
    'ink' => '#111827',
    'bothRooms' => $bothRooms,
  ];
}

/** Gold palette for Both Rooms / combo tickets (distinct from solo Pulse or Ctrl). */
function mail_both_rooms_theme(): array {
  return mail_brand_theme('#d4af37', '#8b6914', '#111827', true);
}

function mail_take_my_bass_theme(): array {
  return mail_brand_theme('#ff2d8f', '#c4185c', '#000000', false);
}

function mail_club_ctrl_theme(): array {
  return mail_brand_theme('#e8342a', '#b91c1c', '#000000', false);
}

/**
 * Classify whether an order mixes solo + Both Rooms passes.
 *
 * @param list<array<string,mixed>> $attendees
 * @return array{has_both:bool,has_solo:bool,exclusively_both:bool,mixed:bool}
 */
function mail_order_pass_mix(array $order, array $attendees = []): array {
  $hasBoth = false;
  $hasSolo = false;

  foreach ($attendees as $a) {
    if (!is_array($a)) continue;
    $name = (string)($a['ticket_name'] ?? $a['ticketName'] ?? '');
    if ($name === '') continue;
    if (mail_is_both_rooms_label($name)) $hasBoth = true;
    else $hasSolo = true;
  }

  $items = json_decode((string)($order['tickets_json'] ?? '[]'), true);
  if (is_array($items)) {
    foreach ($items as $it) {
      if (!is_array($it)) continue;
      $name = (string)($it['name'] ?? $it['ticketName'] ?? '');
      $qty = (int)($it['quantity'] ?? 0);
      if ($qty < 1 || $name === '') continue;
      if (mail_is_both_rooms_label($name)) $hasBoth = true;
      else $hasSolo = true;
    }
  }

  return [
    'has_both' => $hasBoth,
    'has_solo' => $hasSolo,
    'exclusively_both' => $hasBoth && !$hasSolo,
    'mixed' => $hasBoth && $hasSolo,
  ];
}

/** @deprecated Use mail_order_pass_mix()['exclusively_both'] for shell chrome. */
function mail_order_is_both_rooms(array $order, array $attendees = []): bool {
  return mail_order_pass_mix($order, $attendees)['exclusively_both'];
}

/**
 * @param array<string,string|bool> $baseTheme
 * @return array<string,string|bool>
 */
function mail_theme_for_pass(array $baseTheme, array $pass): array {
  $name = (string)($pass['ticket_name'] ?? $pass['ticketName'] ?? '');
  if (mail_is_both_rooms_label($name)) {
    return mail_both_rooms_theme();
  }
  // Color by the ticket brand name when it clearly names a room.
  if (mail_is_take_my_bass_label($name)) {
    return mail_take_my_bass_theme();
  }
  if (mail_is_club_ctrl_label($name)) {
    return mail_club_ctrl_theme();
  }
  return $baseTheme;
}

/**
 * Resolve brand colors for ticket emails / QR frames from the event row.
 *
 * @return array{
 *   primary:string,
 *   secondary:string,
 *   button:string,
 *   buttonText:string,
 *   qrDark:string,
 *   qrDarkHex:string,
 *   ink:string,
 *   bothRooms:bool
 * }
 */
function mail_event_theme_from_row(array $orderOrEvent): array {
  $raw = $orderOrEvent['customization_json'] ?? $orderOrEvent['customization'] ?? null;
  $customization = [];
  if (is_array($raw)) {
    $customization = $raw;
  } elseif (is_string($raw) && trim($raw) !== '') {
    $decoded = json_decode($raw, true);
    if (is_string($decoded)) {
      $decoded = json_decode($decoded, true);
    }
    if (is_array($decoded)) {
      $customization = $decoded;
    }
  }

  $templateId = strtolower(trim((string)(
    $orderOrEvent['template_id']
      ?? $customization['templateId']
      ?? ''
  )));

  $defaultPrimary = '#0d585b';
  $defaultSecondary = '#b8f25a';
  if ($templateId === 'template-12') {
    $defaultPrimary = '#e8342a';
    $defaultSecondary = '#b91c1c';
  } elseif ($templateId === 'template-11') {
    $defaultPrimary = '#ff2d8f';
    $defaultSecondary = '#c4185c';
  }

  $primary = mail_normalize_hex(
    (string)(
      $customization['ticketPdfPrimaryColor']
        ?? $customization['buttonColor']
        ?? $customization['primaryColor']
        ?? ''
    ),
    $defaultPrimary
  );
  $secondary = mail_normalize_hex(
    (string)(
      $customization['ticketPdfAccentColor']
        ?? $customization['secondaryColor']
        ?? ''
    ),
    $defaultSecondary
  );
  $button = mail_normalize_hex(
    (string)($customization['buttonColor'] ?? $customization['primaryColor'] ?? ''),
    $primary
  );

  $buttonTextRaw = trim((string)($customization['buttonTextColor'] ?? ''));
  $buttonText = $buttonTextRaw !== ''
    ? mail_normalize_hex($buttonTextRaw, mail_hex_luminance($button) >= 0.55 ? '#111827' : '#ffffff')
    : (mail_hex_luminance($button) >= 0.55 ? '#111827' : '#ffffff');

  // Prefer brand color in the QR modules when contrast is strong enough.
  $qrDarkHex = mail_hex_luminance($primary) <= 0.48 ? $primary : '#111111';

  return [
    'primary' => $primary,
    'secondary' => $secondary,
    'button' => $button,
    'buttonText' => $buttonText,
    'qrDark' => ltrim($qrDarkHex, '#'),
    'qrDarkHex' => $qrDarkHex,
    'ink' => '#111827',
    'bothRooms' => false,
  ];
}

function mail_qr_image_url(string $qrToken, ?string $darkHex = null): string {
  $dark = ltrim(mail_normalize_hex($darkHex, '#111111'), '#');
  return 'https://quickchart.io/qr?text=' . rawurlencode($qrToken)
    . '&size=200&margin=2&dark=' . rawurlencode($dark)
    . '&light=ffffff';
}

/** Absolute URL for email images (banners, logos). */
function mail_absolute_asset_url(string $pathOrUrl): string {
  $pathOrUrl = trim($pathOrUrl);
  if ($pathOrUrl === '') return '';
  if (preg_match('#^https?://#i', $pathOrUrl)) return $pathOrUrl;
  $base = mail_app_base_url();
  if ($base === '') return $pathOrUrl;
  if (str_starts_with($pathOrUrl, '/')) return $base . $pathOrUrl;
  return $base . '/' . ltrim($pathOrUrl, '/');
}

function mail_format_event_when(string $rawDate): string {
  $ts = strtotime($rawDate);
  if ($ts === false) return trim($rawDate);
  return gmdate('D, M j, Y · g:i A', $ts) . ' UTC';
}

function mail_format_booking_datetime(string $rawDate): string {
  $ts = strtotime($rawDate);
  if ($ts === false) return trim($rawDate);
  return gmdate('Y-m-d H:i:s', $ts);
}

function mail_payment_mode_label(?string $method): string {
  $m = strtolower(trim((string)$method));
  return match ($m) {
    'payhere' => 'DIGITAL',
    'bank_transfer' => 'BANK TRANSFER',
    'free' => 'FREE',
    'complimentary' => 'COMPLIMENTARY',
    'vip_invite' => 'VIP INVITE',
    'manual' => 'MANUAL',
    'manual_cash' => 'CASH',
    'manual_bank', 'manual_bank_transfer' => 'BANK TRANSFER',
    'manual_card' => 'CARD',
    'manual_other' => 'OTHER',
    '' => 'DIGITAL',
    default => strtoupper(str_replace('_', ' ', $m)),
  };
}

function mail_format_lkr_from_cents(int $cents): string {
  return 'LKR ' . number_format(max(0, $cents) / 100, 2);
}

function mail_resolve_organizer_name(PDO $pdo, int $organizerUserId): string {
  if ($organizerUserId < 1) {
    return 'Organizer';
  }

  if (function_exists('organizer_profile_api_shape')) {
    $profile = organizer_profile_api_shape($pdo, $organizerUserId);
    $orgName = trim((string)($profile['organizationName'] ?? ''));
    if ($orgName !== '') {
      return $orgName;
    }
    $displayName = trim((string)($profile['displayName'] ?? ''));
    if ($displayName !== '') {
      return $displayName;
    }
  }

  $stmt = $pdo->prepare(
    'SELECT COALESCE(NULLIF(TRIM(p.organization_name), \'\'), NULLIF(TRIM(u.display_name), \'\')) AS organizer_name
     FROM users u
     LEFT JOIN organizer_profiles p ON p.user_id = u.id
     WHERE u.id = ?
     LIMIT 1'
  );
  $stmt->execute([$organizerUserId]);
  $row = $stmt->fetch();
  $name = trim((string)($row['organizer_name'] ?? ''));
  return $name !== '' ? $name : 'Organizer';
}

function mail_resolve_organizer_email(PDO $pdo, int $organizerUserId): string {
  if ($organizerUserId < 1) {
    return '';
  }
  $stmt = $pdo->prepare('SELECT email FROM users WHERE id = ? LIMIT 1');
  $stmt->execute([$organizerUserId]);
  $row = $stmt->fetch();
  $email = strtolower(trim((string)($row['email'] ?? '')));
  if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    return '';
  }
  return $email;
}

function mail_organizer_event_dashboard_url(int $eventId): string {
  $base = mail_app_base_url();
  if ($base === '' || $eventId < 1) {
    return '';
  }
  return $base . '/dashboard/events/' . rawurlencode((string)$eventId) . '/checkin';
}

/**
 * Notify the event organizer that a ticket order was confirmed.
 */
function send_organizer_sale_notification_email(
  PDO $pdo,
  array $order,
  int $orderId,
  array $attendees,
  string $organizerName = 'Organizer'
): bool {
  $organizerUserId = (int)($order['organizer_user_id'] ?? 0);
  $toEmail = mail_resolve_organizer_email($pdo, $organizerUserId);
  if ($toEmail === '') {
    return false;
  }

  $buyerEmail = strtolower(trim((string)($order['buyer_email'] ?? '')));

  $items = json_decode((string)($order['tickets_json'] ?? '[]'), true);
  if (!is_array($items)) {
    $items = [];
  }

  $ticketQty = 0;
  $detailRows = '';
  foreach ($items as $it) {
    if (!is_array($it)) {
      continue;
    }
    $name = htmlspecialchars(trim((string)($it['name'] ?? $it['ticketName'] ?? 'Ticket')));
    $qty = (int)($it['quantity'] ?? 0);
    if ($qty < 1) {
      continue;
    }
    $ticketQty += $qty;
    $unitCents = isset($it['price'])
      ? (int)round(((float)$it['price']) * 100)
      : (int)($it['price_cents'] ?? 0);
    $detailRows .= mail_detail_row($name, htmlspecialchars((string)$qty . ' × ' . mail_format_lkr_from_cents($unitCents)));
  }
  if ($ticketQty < 1) {
    $ticketQty = count($attendees);
  }

  $eventId = (int)($order['event_id'] ?? 0);
  $eventTitle = htmlspecialchars((string)($order['event_title'] ?? 'your event'));
  $eventDate = htmlspecialchars(mail_format_event_when((string)($order['event_date'] ?? '')));
  $eventLocation = htmlspecialchars((string)($order['location'] ?? ''));
  $total = htmlspecialchars(mail_format_lkr_from_cents((int)($order['total_amount_cents'] ?? 0)));
  $buyerName = htmlspecialchars(trim((string)($order['buyer_name'] ?? '')) ?: 'Buyer');
  $buyerPhone = htmlspecialchars(trim((string)($order['buyer_phone'] ?? '')));
  $paymentMode = htmlspecialchars(mail_payment_mode_label($order['payment_method'] ?? null));
  $bookingAt = htmlspecialchars(mail_format_booking_datetime((string)($order['created_at'] ?? '')));
  $dashboardUrl = mail_organizer_event_dashboard_url($eventId);

  $attendeeLines = '';
  foreach ($attendees as $a) {
    if (!is_array($a)) {
      continue;
    }
    $aName = htmlspecialchars(trim((string)($a['full_name'] ?? 'Guest')));
    $aTicket = htmlspecialchars(trim((string)($a['ticket_name'] ?? 'Ticket')));
    $attendeeLines .=
      '<tr><td style="padding:8px 0;font-size:14px;color:#111827;border-bottom:1px solid #f3f4f6;">' .
      $aName .
      '<div style="font-size:12px;color:#6b7280;">' . $aTicket . '</div></td></tr>';
  }

  $inner =
    '<div style="padding:28px 28px 8px;text-align:center;">' .
    '<div style="font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#0d585b;">New ticket sale</div>' .
    '<h1 style="margin:10px 0 12px;font-size:24px;line-height:1.25;font-weight:700;color:#111827;">You just sold ' .
    ($ticketQty === 1 ? 'a ticket' : $ticketQty . ' tickets') . '</h1>' .
    '<p style="margin:0 auto 8px;max-width:460px;font-size:15px;line-height:1.6;color:#4b5563;">' .
    '<strong style="color:#111827;">' . $buyerName . '</strong> booked for <strong style="color:#111827;">' .
    $eventTitle . '</strong>.</p>' .
    ($dashboardUrl !== '' ? mail_cta_button($dashboardUrl, 'VIEW ATTENDEES', '#0d585b', '#f3ffe4') : '') .
    '</div>' .
    '<div style="padding:8px 28px 8px;">' .
    '<table width="100%" cellpadding="0" cellspacing="0">' .
    mail_detail_row('Event', $eventTitle) .
    ($eventDate !== '' ? mail_detail_row('When', $eventDate) : '') .
    ($eventLocation !== '' ? mail_detail_row('Venue', $eventLocation) : '') .
    mail_detail_row('Buyer', $buyerName) .
    ($buyerEmail !== '' ? mail_detail_row('Buyer email', htmlspecialchars($buyerEmail)) : '') .
    ($buyerPhone !== '' ? mail_detail_row('Buyer phone', $buyerPhone) : '') .
    $detailRows .
    mail_detail_row('Total', $total, true) .
    mail_detail_row('Payment', $paymentMode) .
    mail_detail_row('Booking ID', htmlspecialchars((string)$orderId)) .
    ($bookingAt !== '' ? mail_detail_row('Booked at', $bookingAt) : '') .
    '</table></div>' .
    ($attendeeLines !== ''
      ? '<div style="padding:12px 28px 8px;"><div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#6b7280;margin-bottom:6px;">Attendees</div>' .
        '<table width="100%" cellpadding="0" cellspacing="0">' . $attendeeLines . '</table></div>'
      : '') .
    '<p style="margin:0;padding:16px 28px 28px;font-size:13px;line-height:1.55;color:#6b7280;text-align:center;">' .
    'You received this because a ticket order was confirmed for your event.' .
    '</p>';

  $subject = 'New sale · ' . (string)($order['event_title'] ?? 'Event') . ' · #' . $orderId;
  $html = mail_transaction_layout(
    $inner,
    'New ticket sale for ' . (string)($order['event_title'] ?? 'your event'),
    $organizerName
  );
  return send_email($toEmail, $subject, $html, $pdo);
}

/** Auth / system emails keep the branded dark shell. */
function mail_turnout_layout(string $headline, string $innerHtml): string {
  return '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#052e30;font-family:Segoe UI,Arial,sans-serif;color:#e9f4ee;">' .
    '<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;"><tr><td align="center">' .
    '<table width="100%" style="max-width:560px;background:#0d585b;border-radius:16px;border:1px solid rgba(192,255,114,0.22);overflow:hidden;">' .
    '<tr><td style="padding:22px 28px;background:linear-gradient(135deg,#074143 0%,#0d585b 100%);color:#e9f4ee;">' .
    '<div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#c0ff72;">Turnout</div>' .
    '<h1 style="margin:10px 0 0;font-size:22px;font-weight:700;color:#ffffff;">' . htmlspecialchars($headline) . '</h1>' .
    '</td></tr>' .
    '<tr><td style="padding:28px;color:#e9f4ee;">' . $innerHtml . '</td></tr>' .
    '</table></td></tr></table></body></html>';
}

/**
 * Clean white transaction email shell (order confirmations / tickets).
 * Turnout appears only once in the footer as "Powered by turnout".
 * When $theme is provided, header accent + organizer label follow the event brand.
 *
 * @param array<string,string> $theme
 */
function mail_transaction_layout(
  string $innerHtml,
  string $preheader = '',
  string $organizerName = '',
  array $theme = []
): string {
  $pre = $preheader !== ''
    ? '<div style="display:none;font-size:1px;color:#ffffff;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">' .
      htmlspecialchars($preheader) . '</div>'
    : '';

  $primary = mail_normalize_hex((string)($theme['primary'] ?? ''), '#111827');
  $organizerLabel = htmlspecialchars(trim($organizerName) !== '' ? trim($organizerName) : 'Organizer');
  $headerHtml =
    '<tr><td style="height:6px;line-height:6px;font-size:0;background:' . htmlspecialchars($primary) . ';">&nbsp;</td></tr>' .
    '<tr><td style="padding:18px 24px;border-bottom:1px solid #eef0f3;text-align:center;">' .
    '<div style="font-size:13px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:' .
    htmlspecialchars($primary) . ';">' .
    $organizerLabel .
    '</div></td></tr>';

  return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' .
    '<title>Ticket Booking Confirmation</title></head>' .
    '<body style="margin:0;padding:0;background:#f4f5f7;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#1f2937;">' .
    '<!-- turnout-mail-layout:' . MAIL_LAYOUT_VERSION . ' -->' .
    $pre .
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 12px;">' .
    '<tr><td align="center">' .
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:4px;overflow:hidden;border:1px solid #e5e7eb;">' .
    $headerHtml .
    '<tr><td style="padding:0;color:#1f2937;">' . $innerHtml . '</td></tr>' .
    '<tr><td style="padding:28px 24px 32px;text-align:center;border-top:1px solid #eef0f3;background:#fafafa;">' .
    '<p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">Powered by <strong style="color:#374151;">turnout</strong></p>' .
    '<p style="margin:10px 0 0;font-size:11px;line-height:1.55;color:#9ca3af;">You received this email because a ticket order was placed using this address.</p>' .
    '</td></tr>' .
    '</table></td></tr></table></body></html>';
}

function mail_event_details_block(string $eventTitle, string $eventDate, string $eventLocation, string $extraRowsHtml = ''): string {
  $html =
    '<table width="100%" style="background:#f9fafb;border-radius:8px;border:1px solid #e5e7eb;margin:0 0 20px;">' .
    '<tr><td style="padding:16px 18px;">' .
    '<div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#6b7280;margin-bottom:8px;">Event</div>' .
    '<div style="font-size:17px;font-weight:700;color:#111827;">' . $eventTitle . '</div>';
  if ($eventDate !== '') {
    $html .= '<div style="margin-top:10px;font-size:14px;color:#374151;"><strong style="color:#111827;">When</strong><br/>' . $eventDate . '</div>';
  }
  if ($eventLocation !== '') {
    $html .= '<div style="margin-top:8px;font-size:14px;color:#374151;"><strong style="color:#111827;">Where</strong><br/>' . $eventLocation . '</div>';
  }
  $html .= $extraRowsHtml . '</td></tr></table>';
  return $html;
}

function mail_cta_button(string $url, string $label, string $bg = '#c0ff72', string $fg = '#0a2426'): string {
  if ($url === '') return '';
  return '<p style="margin:22px 0 8px;text-align:center;">' .
    '<a href="' . htmlspecialchars($url) . '" style="display:inline-block;background:' . htmlspecialchars($bg) .
    ';color:' . htmlspecialchars($fg) . ';text-decoration:none;font-weight:700;font-size:14px;letter-spacing:0.04em;padding:14px 28px;border-radius:4px;">' .
    htmlspecialchars($label) . '</a></p>';
}

function mail_detail_row(string $label, string $value, bool $strong = false): string {
  $valueStyle = $strong
    ? 'font-size:15px;font-weight:700;color:#111827;text-align:right;'
    : 'font-size:14px;font-weight:600;color:#111827;text-align:right;';
  return '<tr>' .
    '<td style="padding:10px 0;font-size:14px;color:#6b7280;border-bottom:1px solid #f3f4f6;vertical-align:top;">' .
    htmlspecialchars($label) . '</td>' .
    '<td style="padding:10px 0;border-bottom:1px solid #f3f4f6;vertical-align:top;' . $valueStyle . '">' .
    $value . '</td></tr>';
}

/**
 * @param array<string,string> $theme
 */
function mail_pass_block_html(array $pass, array $theme = []): string {
  $name = htmlspecialchars((string)($pass['full_name'] ?? 'Guest'));
  $rawTicket = trim((string)($pass['ticket_name'] ?? $pass['ticketName'] ?? 'Ticket'));
  $ticketName = htmlspecialchars($rawTicket !== '' ? $rawTicket : 'Ticket');
  $qrToken = (string)($pass['qr_token'] ?? '');
  $primary = mail_normalize_hex((string)($theme['primary'] ?? ''), '#111827');
  $qrDark = (string)($theme['qrDarkHex'] ?? $primary);
  $qrImg = $qrToken !== '' ? mail_qr_image_url($qrToken, $qrDark) : '';
  $bothRooms = !empty($theme['bothRooms']) || mail_is_both_rooms_label($rawTicket);
  $tierLabel = $bothRooms ? 'BOTH ROOMS PASS' : 'EVENT PASS';

  $block =
    '<table width="100%" style="margin:0 0 14px;background:#f9fafb;border-radius:8px;border:1px solid #e5e7eb;border-top:4px solid ' .
    htmlspecialchars($primary) . ';">' .
    '<tr><td style="padding:16px;">' .
    '<div style="font-size:10px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:' .
    htmlspecialchars($primary) . ';">' . htmlspecialchars($tierLabel) . '</div>' .
    '<div style="margin-top:8px;font-size:20px;line-height:1.25;font-weight:800;color:' .
    htmlspecialchars($primary) . ';">' . $ticketName . '</div>' .
    '<div style="margin-top:6px;font-size:15px;font-weight:700;color:#111827;">' . $name . '</div>';

  if ($qrImg !== '') {
    $block .=
      '<div style="margin-top:14px;text-align:center;">' .
      '<div style="display:inline-block;padding:12px;border-radius:14px;background:#ffffff;border:3px solid ' .
      htmlspecialchars($primary) . ';">' .
      '<img src="' . htmlspecialchars($qrImg) . '" alt="Check-in QR code" width="180" height="180" style="display:block;border-radius:4px;background:#ffffff;" />' .
      '</div>' .
      '<div style="margin-top:8px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:' .
      htmlspecialchars($primary) . ';">Show this code at the door</div>' .
      '</div>';
  }

  $block .= '</td></tr></table>';
  return $block;
}

function send_buyer_order_confirmation_email(
  PDO $pdo,
  array $order,
  int $orderId,
  array $attendees,
  string $ticketUrl,
  string $organizerName = 'Organizer'
): bool {
  $buyerEmail = strtolower(trim((string)$order['buyer_email']));
  if ($buyerEmail === '' || !filter_var($buyerEmail, FILTER_VALIDATE_EMAIL)) {
    return false;
  }

  $baseTheme = mail_event_theme_from_row($order);
  $mix = mail_order_pass_mix($order, $attendees);
  // Mixed carts keep the event brand for the email shell; only pure Both Rooms orders go gold.
  $theme = !empty($mix['exclusively_both']) ? mail_both_rooms_theme() : $baseTheme;
  $ctaBg = (string)$theme['button'];
  $ctaFg = (string)$theme['buttonText'];
  $accent = (string)$theme['primary'];

  $items = json_decode((string)($order['tickets_json'] ?? '[]'), true);
  if (!is_array($items)) $items = [];

  $detailRows = '';
  foreach ($items as $it) {
    if (!is_array($it)) continue;
    $name = htmlspecialchars(trim((string)($it['name'] ?? $it['ticketName'] ?? 'Ticket')));
    $qty = (int)($it['quantity'] ?? 0);
    if ($qty < 1) continue;
    $unitCents = isset($it['price'])
      ? (int)round(((float)$it['price']) * 100)
      : (int)($it['price_cents'] ?? 0);
    $lineCents = $unitCents * $qty;
    $detailRows .= mail_detail_row('Package', $name);
    $detailRows .= mail_detail_row('Qty', (string)$qty);
    $detailRows .= mail_detail_row('Price', htmlspecialchars(mail_format_lkr_from_cents($unitCents)));
    if (count($items) > 1) {
      $detailRows .= mail_detail_row('Subtotal', htmlspecialchars(mail_format_lkr_from_cents($lineCents)));
    }
  }

  $eventTitle = htmlspecialchars((string)$order['event_title']);
  $organizerLabel = htmlspecialchars(trim($organizerName) !== '' ? trim($organizerName) : 'Organizer');
  $eventDate = htmlspecialchars(mail_format_event_when((string)($order['event_date'] ?? '')));
  $eventLocation = htmlspecialchars((string)($order['location'] ?? ''));
  $discountCents = (int)($order['discount_amount_cents'] ?? 0);
  $extraFeeCents = (int)($order['extra_fee_cents'] ?? 0);
  $extraFeeLabel = trim((string)($order['extra_fee_label'] ?? ''));
  if ($extraFeeLabel === '') $extraFeeLabel = 'Fee';
  $total = htmlspecialchars(mail_format_lkr_from_cents((int)($order['total_amount_cents'] ?? 0)));
  $bookingId = 'TO' . strtoupper(dechex(max(1, $orderId))) . str_pad((string)$orderId, 4, '0', STR_PAD_LEFT);
  $bookingAt = htmlspecialchars(mail_format_booking_datetime((string)($order['created_at'] ?? $order['event_date'] ?? '')));
  $paymentMode = htmlspecialchars(mail_payment_mode_label($order['payment_method'] ?? null));
  $bannerUrl = mail_absolute_asset_url((string)($order['banner_url'] ?? ''));

  $passBlocks = '';
  foreach ($attendees as $a) {
    $passBlocks .= mail_pass_block_html($a, mail_theme_for_pass($baseTheme, is_array($a) ? $a : []));
  }
  $mixedPassNote = !empty($mix['mixed'])
    ? '<p style="margin:0 0 12px;padding:0 28px;font-size:13px;line-height:1.55;color:#6b7280;text-align:center;">' .
      'This order has more than one ticket type. Each pass below uses its own color — ' .
      'solo room passes match the event brand; Both Rooms passes are gold.</p>'
    : '';

  $buyerNorm = strtolower(trim((string)$order['buyer_email']));
  $otherEmails = [];
  foreach ($attendees as $a) {
    $em = strtolower(trim((string)($a['email'] ?? '')));
    if ($em !== '' && $em !== $buyerNorm && filter_var($em, FILTER_VALIDATE_EMAIL)) {
      $otherEmails[$em] = true;
    }
  }
  $otherHolderCount = count($otherEmails);

  $bannerHtml = $bannerUrl !== ''
    ? '<img src="' . htmlspecialchars($bannerUrl) . '" alt="' . $eventTitle . '" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;" />'
    : '';

  $feeRows = '';
  if ($discountCents > 0) {
    $feeRows .= mail_detail_row('Discount', '−' . htmlspecialchars(mail_format_lkr_from_cents($discountCents)));
  }
  if ($extraFeeCents > 0) {
    $feeRows .= mail_detail_row(htmlspecialchars($extraFeeLabel), htmlspecialchars(mail_format_lkr_from_cents($extraFeeCents)));
  }

  $inner =
    $bannerHtml .
    '<div style="padding:28px 28px 8px;text-align:center;">' .
    '<h1 style="margin:0 0 12px;font-size:26px;line-height:1.25;font-weight:700;color:' .
    htmlspecialchars($accent) . ';">Thank you for your booking</h1>' .
    '<p style="margin:0 auto 8px;max-width:460px;font-size:15px;line-height:1.6;color:#4b5563;">' .
    'Your seat booking for <strong style="color:#111827;">' . $eventTitle . '</strong> with ' .
    '<strong style="color:#111827;">' . $organizerLabel . '</strong> is confirmed. ' .
    'Download your digital ticket using the button below.</p>' .
    mail_cta_button($ticketUrl, 'DOWNLOAD DIGITAL TICKET', $ctaBg, $ctaFg) .
    '</div>' .
    '<div style="padding:8px 28px 8px;">' .
    '<table width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 4px;">' .
    '<tr><td style="padding:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:' .
    htmlspecialchars($accent) . ';">Booking details</td></tr>' .
    '</table>' .
    '<table width="100%" cellpadding="0" cellspacing="0">' .
    $detailRows .
    $feeRows .
    mail_detail_row('Total', $total, true) .
    mail_detail_row('Booking ID', htmlspecialchars($bookingId)) .
    mail_detail_row('Booking Date &amp; Time', $bookingAt) .
    mail_detail_row('Payment Mode', $paymentMode) .
    ($eventDate !== '' ? mail_detail_row('Event date', $eventDate) : '') .
    ($eventLocation !== '' ? mail_detail_row('Venue', $eventLocation) : '') .
    '</table></div>' .
    $mixedPassNote .
    ($passBlocks !== ''
      ? '<div style="padding:16px 28px 4px;"><div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:' .
        htmlspecialchars($accent) . ';margin-bottom:10px;">Your passes</div>' .
        $passBlocks . '</div>'
      : '') .
    ($otherHolderCount > 0
      ? '<p style="margin:0;padding:0 28px 8px;font-size:13px;color:#6b7280;text-align:center;">We also emailed each ticket holder their own pass' .
        ($otherHolderCount > 1 ? 'es' : '') . '.</p>'
      : '') .
    '<div style="padding:18px 28px 28px;">' .
    '<div style="font-size:15px;font-weight:700;color:#111827;margin-bottom:8px;">Important Instructions</div>' .
    '<ul style="margin:0;padding:0 0 0 18px;color:#4b5563;font-size:14px;line-height:1.65;">' .
    '<li style="margin:0 0 8px;">Tickets are non-refundable unless the organizer cancels or reschedules the event.</li>' .
    '<li style="margin:0 0 8px;">Show your QR code at the entrance for check-in. Keep this email or use the download link above.</li>' .
    '<li style="margin:0;">Need help? Reply to this email or contact ' . $organizerLabel . '.</li>' .
    '</ul></div>';

  $subject = 'Ticket Booking Confirmation';
  $html = mail_transaction_layout(
    $inner,
    'Your booking for ' . (string)$order['event_title'] . ' is confirmed.',
    $organizerName,
    $theme
  );
  return send_email($buyerEmail, $subject, $html, $pdo);
}

function send_attendee_ticket_email(
  PDO $pdo,
  string $toEmail,
  string $recipientName,
  array $passes,
  array $order,
  int $orderId,
  string $ticketUrl,
  string $organizerName = 'Organizer'
): bool {
  $baseTheme = mail_event_theme_from_row($order);
  $mix = mail_order_pass_mix($order, $passes);
  $theme = !empty($mix['exclusively_both']) ? mail_both_rooms_theme() : $baseTheme;
  $ctaBg = (string)$theme['button'];
  $ctaFg = (string)$theme['buttonText'];
  $accent = (string)$theme['primary'];

  $eventTitle = htmlspecialchars((string)$order['event_title']);
  $organizerLabel = htmlspecialchars(trim($organizerName) !== '' ? trim($organizerName) : 'Organizer');
  $eventDate = htmlspecialchars(mail_format_event_when((string)($order['event_date'] ?? '')));
  $eventLocation = htmlspecialchars((string)($order['location'] ?? ''));
  $greeting = htmlspecialchars($recipientName !== '' ? $recipientName : 'there');
  $passCount = count($passes);
  $bannerUrl = mail_absolute_asset_url((string)($order['banner_url'] ?? ''));

  $passBlocks = '';
  foreach ($passes as $pass) {
    $passBlocks .= mail_pass_block_html($pass, mail_theme_for_pass($baseTheme, is_array($pass) ? $pass : []));
  }

  $bannerHtml = $bannerUrl !== ''
    ? '<img src="' . htmlspecialchars($bannerUrl) . '" alt="' . $eventTitle . '" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;" />'
    : '';

  $ticketLabel = $passCount > 1 ? 'DOWNLOAD DIGITAL TICKETS' : 'DOWNLOAD DIGITAL TICKET';

  $inner =
    $bannerHtml .
    '<div style="padding:28px 28px 8px;text-align:center;">' .
    '<h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;font-weight:700;color:' .
    htmlspecialchars($accent) . ';">Your ticket' .
    ($passCount > 1 ? 's are' : ' is') . ' ready</h1>' .
    '<p style="margin:0 auto 8px;max-width:460px;font-size:15px;line-height:1.6;color:#4b5563;">Hi ' . $greeting .
    ', you have ' . ($passCount > 1 ? '<strong>' . $passCount . ' tickets</strong>' : 'a ticket') .
    ' for <strong style="color:#111827;">' . $eventTitle . '</strong> from ' .
    '<strong style="color:#111827;">' . $organizerLabel . '</strong>.</p>' .
    mail_cta_button($ticketUrl, $ticketLabel, $ctaBg, $ctaFg) .
    '</div>' .
    '<div style="padding:8px 28px 4px;">' .
    '<table width="100%" cellpadding="0" cellspacing="0">' .
    mail_detail_row('Event', $eventTitle) .
    ($eventDate !== '' ? mail_detail_row('When', $eventDate) : '') .
    ($eventLocation !== '' ? mail_detail_row('Venue', $eventLocation) : '') .
    mail_detail_row('Booking ID', htmlspecialchars('TO' . strtoupper(dechex(max(1, $orderId))) . str_pad((string)$orderId, 4, '0', STR_PAD_LEFT))) .
    '</table></div>' .
    '<div style="padding:16px 28px 8px;"><div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:' .
    htmlspecialchars($accent) . ';margin-bottom:10px;">Your pass' .
    ($passCount > 1 ? 'es' : '') . '</div>' . $passBlocks . '</div>' .
    '<div style="padding:12px 28px 28px;">' .
    '<div style="font-size:15px;font-weight:700;color:#111827;margin-bottom:8px;">Important Instructions</div>' .
    '<ul style="margin:0;padding:0 0 0 18px;color:#4b5563;font-size:14px;line-height:1.65;">' .
    '<li style="margin:0 0 8px;">Show the QR code at the entrance for check-in.</li>' .
    '<li style="margin:0;">This pass was sent because someone purchased a ticket for you.</li>' .
    '</ul></div>';

  $subject = $passCount > 1
    ? 'Your ' . $passCount . ' tickets for ' . (string)$order['event_title']
    : 'Your ticket for ' . (string)$order['event_title'];

  return send_email(
    $toEmail,
    $subject,
    mail_transaction_layout($inner, 'Your ticket for ' . (string)$order['event_title'], $organizerName, $theme),
    $pdo
  );
}

/**
 * Sends purchaser confirmation plus individual ticket emails to each unique holder email.
 */
function send_order_confirmation_email(PDO $pdo, int $orderId): bool {
  if (function_exists('ensure_order_extra_fee_columns')) {
    ensure_order_extra_fee_columns($pdo);
  }
  if (function_exists('ensure_order_coupon_columns')) {
    ensure_order_coupon_columns($pdo);
  }
  $stmt = $pdo->prepare(
    'SELECT o.id, o.buyer_name, o.buyer_email, o.buyer_phone, o.total_amount_cents, o.tickets_json,
            o.payment_method, o.created_at, o.event_id,
            o.discount_amount_cents, o.extra_fee_cents, o.extra_fee_label,
            e.title AS event_title, e.event_date, e.location, e.slug, e.banner_url, e.organizer_user_id,
            e.template_id, e.customization_json
     FROM orders o
     INNER JOIN events e ON e.id = o.event_id
     WHERE o.id = ?
     LIMIT 1'
  );
  $stmt->execute([$orderId]);
  $order = $stmt->fetch();
  if (!$order) {
    return false;
  }

  $organizerName = mail_resolve_organizer_name($pdo, (int)($order['organizer_user_id'] ?? 0));

  $attStmt = $pdo->prepare(
    'SELECT a.id, a.full_name, a.email, a.qr_token, t.name AS ticket_name
     FROM attendees a
     LEFT JOIN tickets t ON t.id = a.ticket_id
     WHERE a.order_id = ?
     ORDER BY a.id ASC'
  );
  $attStmt->execute([$orderId]);
  $attendees = $attStmt->fetchAll() ?: [];

  $buyerTicketUrl = mail_order_success_url($orderId);

  $buyerOk = send_buyer_order_confirmation_email($pdo, $order, $orderId, $attendees, $buyerTicketUrl, $organizerName);

  // SMS is sent separately by callers (once) via send_order_confirmation_sms().
  // Do not send SMS here — that previously caused duplicate texts on registration.

  try {
    send_organizer_sale_notification_email($pdo, $order, $orderId, $attendees, $organizerName);
  } catch (Throwable $e) {
    error_log('[turnout] organizer sale email failed for order ' . $orderId . ': ' . $e->getMessage());
  }

  $buyerEmail = strtolower(trim((string)$order['buyer_email']));
  $byEmail = [];
  foreach ($attendees as $a) {
    $email = strtolower(trim((string)($a['email'] ?? '')));
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
      continue;
    }
    if (!isset($byEmail[$email])) {
      $byEmail[$email] = [];
    }
    $byEmail[$email][] = $a;
  }

  $attendeeOk = true;
  foreach ($byEmail as $email => $passes) {
    if ($email === $buyerEmail) {
      continue;
    }
    $recipientName = trim((string)($passes[0]['full_name'] ?? ''));
    $passIds = array_map(static fn($p) => (int)($p['id'] ?? 0), $passes);
    $holderTicketUrl = mail_order_success_url($orderId, null, $passIds);
    if (!send_attendee_ticket_email($pdo, $email, $recipientName, $passes, $order, $orderId, $holderTicketUrl, $organizerName)) {
      $attendeeOk = false;
      error_log('Turnout: failed attendee ticket email for order ' . $orderId . ' to ' . $email);
    }
  }

  return $buyerOk && $attendeeOk;
}

/**
 * Email the buyer a bank-transfer instructions + slip upload link while the order is still pending.
 * Useful when they leave checkout before uploading a slip.
 */
function send_bank_transfer_pending_email(PDO $pdo, int $orderId, ?array $bankDetails = null): bool {
  ensure_order_bank_transfer_columns($pdo);

  $stmt = $pdo->prepare(
    'SELECT o.id, o.buyer_name, o.buyer_email, o.buyer_phone, o.total_amount_cents, o.tickets_json,
            o.payment_method, o.status, o.created_at, o.event_id,
            e.title AS event_title, e.event_date, e.location, e.slug, e.banner_url, e.organizer_user_id,
            e.template_id, e.customization_json
     FROM orders o
     INNER JOIN events e ON e.id = o.event_id
     WHERE o.id = ?
     LIMIT 1'
  );
  $stmt->execute([$orderId]);
  $order = $stmt->fetch();
  if (!$order) {
    return false;
  }

  if (strtolower(trim((string)($order['payment_method'] ?? ''))) !== 'bank_transfer') {
    return false;
  }
  if (strtolower(trim((string)($order['status'] ?? ''))) !== 'pending') {
    return false;
  }

  $toEmail = strtolower(trim((string)($order['buyer_email'] ?? '')));
  if ($toEmail === '' || !filter_var($toEmail, FILTER_VALIDATE_EMAIL)) {
    return false;
  }

  if (!is_array($bankDetails) || empty($bankDetails)) {
    $organizerUserId = (int)($order['organizer_user_id'] ?? 0);
    $profileRow = function_exists('load_organizer_profile_row')
      ? load_organizer_profile_row($pdo, $organizerUserId)
      : null;
    $bankDetails = is_array($profileRow) && function_exists('organizer_receiving_bank_api_shape')
      ? organizer_receiving_bank_api_shape($profileRow)
      : null;
  }

  $theme = mail_order_is_both_rooms($order) ? mail_both_rooms_theme() : mail_event_theme_from_row($order);
  $accent = (string)$theme['primary'];
  $ctaBg = (string)$theme['button'];
  $ctaFg = (string)$theme['buttonText'];

  $uploadUrl = mail_order_success_url($orderId);
  $organizerName = mail_resolve_organizer_name($pdo, (int)($order['organizer_user_id'] ?? 0));
  $organizerLabel = htmlspecialchars(trim($organizerName) !== '' ? trim($organizerName) : 'Organizer');
  $eventTitle = htmlspecialchars((string)($order['event_title'] ?? 'your event'));
  $eventDate = htmlspecialchars(mail_format_event_when((string)($order['event_date'] ?? '')));
  $eventLocation = htmlspecialchars((string)($order['location'] ?? ''));
  $total = htmlspecialchars(mail_format_lkr_from_cents((int)($order['total_amount_cents'] ?? 0)));
  $greeting = htmlspecialchars(trim((string)($order['buyer_name'] ?? '')) ?: 'there');
  $bookingId = 'TO' . strtoupper(dechex(max(1, $orderId))) . str_pad((string)$orderId, 4, '0', STR_PAD_LEFT);
  $bannerUrl = mail_absolute_asset_url((string)($order['banner_url'] ?? ''));

  $items = json_decode((string)($order['tickets_json'] ?? '[]'), true);
  if (!is_array($items)) $items = [];
  $detailRows = '';
  foreach ($items as $it) {
    if (!is_array($it)) continue;
    $name = htmlspecialchars(trim((string)($it['name'] ?? $it['ticketName'] ?? 'Ticket')));
    $qty = (int)($it['quantity'] ?? 0);
    if ($qty < 1) continue;
    $unitCents = isset($it['price'])
      ? (int)round(((float)$it['price']) * 100)
      : (int)($it['price_cents'] ?? 0);
    $detailRows .= mail_detail_row($name, htmlspecialchars((string)$qty . ' × ' . mail_format_lkr_from_cents($unitCents)));
  }

  $bankRows = '';
  if (is_array($bankDetails)) {
    $bankMap = [
      'Account holder' => (string)($bankDetails['accountHolderName'] ?? ''),
      'Bank' => (string)($bankDetails['bankName'] ?? ''),
      'Branch' => (string)($bankDetails['bankBranch'] ?? ''),
      'Account number' => (string)($bankDetails['accountNumber'] ?? ''),
      'Account type' => (string)($bankDetails['accountType'] ?? ''),
    ];
    foreach ($bankMap as $label => $value) {
      $value = trim($value);
      if ($value === '') continue;
      $bankRows .= mail_detail_row($label, htmlspecialchars($value));
    }
  }

  $bannerHtml = $bannerUrl !== ''
    ? '<img src="' . htmlspecialchars($bannerUrl) . '" alt="' . $eventTitle . '" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;" />'
    : '';

  $inner =
    $bannerHtml .
    '<div style="padding:28px 28px 8px;text-align:center;">' .
    '<div style="font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:' .
    htmlspecialchars($accent) . ';">Bank transfer</div>' .
    '<h1 style="margin:10px 0 12px;font-size:24px;line-height:1.25;font-weight:700;color:' .
    htmlspecialchars($accent) . ';">Complete your payment</h1>' .
    '<p style="margin:0 auto 8px;max-width:480px;font-size:15px;line-height:1.6;color:#4b5563;">Hi ' . $greeting .
    ', your order for <strong style="color:#111827;">' . $eventTitle . '</strong> is reserved. ' .
    'Transfer <strong style="color:#111827;">' . $total . '</strong> and upload your bank slip using the button below — ' .
    'even if you closed the checkout page.</p>' .
    mail_cta_button($uploadUrl, 'UPLOAD TRANSFER SLIP', $ctaBg, $ctaFg) .
    '</div>' .
    '<div style="padding:8px 28px 4px;">' .
    '<table width="100%" cellpadding="0" cellspacing="0">' .
    mail_detail_row('Event', $eventTitle) .
    ($eventDate !== '' ? mail_detail_row('When', $eventDate) : '') .
    ($eventLocation !== '' ? mail_detail_row('Venue', $eventLocation) : '') .
    $detailRows .
    mail_detail_row('Amount to transfer', $total, true) .
    mail_detail_row('Order', htmlspecialchars('#' . (string)$orderId . ' · ' . $bookingId)) .
    '</table></div>' .
    ($bankRows !== ''
      ? '<div style="padding:16px 28px 4px;"><div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:' .
        htmlspecialchars($accent) . ';margin-bottom:10px;">Transfer to</div>' .
        '<table width="100%" cellpadding="0" cellspacing="0">' . $bankRows . '</table></div>'
      : '') .
    '<div style="padding:18px 28px 28px;">' .
    '<div style="font-size:15px;font-weight:700;color:#111827;margin-bottom:8px;">Next steps</div>' .
    '<ul style="margin:0;padding:0 0 0 18px;color:#4b5563;font-size:14px;line-height:1.65;">' .
    '<li style="margin:0 0 8px;">Transfer the exact amount to the account above.</li>' .
    '<li style="margin:0 0 8px;">Open the upload link and attach your bank slip (PDF, JPG, or PNG).</li>' .
    '<li style="margin:0;">Tickets are issued after ' . $organizerLabel . ' confirms your transfer.</li>' .
    '</ul>' .
    ($uploadUrl !== ''
      ? '<p style="margin:16px 0 0;font-size:12px;line-height:1.55;color:#6b7280;word-break:break-all;">If the button does not work, copy this link:<br/>' .
        '<a href="' . htmlspecialchars($uploadUrl) . '" style="color:' . htmlspecialchars($accent) . ';">' .
        htmlspecialchars($uploadUrl) . '</a></p>'
      : '') .
    '</div>';

  $subject = 'Upload your bank slip · ' . (string)($order['event_title'] ?? 'Event') . ' · Order #' . $orderId;
  return send_email(
    $toEmail,
    $subject,
    mail_transaction_layout(
      $inner,
      'Upload your bank transfer slip for ' . (string)($order['event_title'] ?? 'your event'),
      $organizerName,
      $theme
    ),
    $pdo
  );
}


function send_vip_invite_pass_email(PDO $pdo, int $orderId): bool {
  $stmt = $pdo->prepare(
    'SELECT o.id, o.buyer_name, o.buyer_email, o.payment_method, o.created_at,
            e.title AS event_title, e.event_date, e.location, e.slug, e.banner_url,
            e.organizer_user_id, e.template_id, e.customization_json
     FROM orders o
     INNER JOIN events e ON e.id = o.event_id
     WHERE o.id = ?
     LIMIT 1'
  );
  $stmt->execute([$orderId]);
  $order = $stmt->fetch();
  if (!$order) {
    return false;
  }

  $attStmt = $pdo->prepare(
    'SELECT a.id, a.full_name, a.email, a.qr_token, t.name AS ticket_name
     FROM attendees a
     LEFT JOIN tickets t ON t.id = a.ticket_id
     WHERE a.order_id = ?
     ORDER BY a.id ASC
     LIMIT 1'
  );
  $attStmt->execute([$orderId]);
  $pass = $attStmt->fetch();
  if (!$pass) {
    return false;
  }

  $toEmail = strtolower(trim((string)($pass['email'] ?? $order['buyer_email'] ?? '')));
  if ($toEmail === '' || !filter_var($toEmail, FILTER_VALIDATE_EMAIL)) {
    return false;
  }

  $baseTheme = mail_event_theme_from_row($order);
  $theme = mail_theme_for_pass($baseTheme, $pass);
  $accent = (string)$theme['primary'];
  $ctaBg = (string)$theme['button'];
  $ctaFg = (string)$theme['buttonText'];

  $guestName = trim((string)($pass['full_name'] ?? $order['buyer_name'] ?? 'Guest'));
  $eventTitle = (string)($order['event_title'] ?? 'Your event');
  $eventWhen = mail_format_event_when((string)($order['event_date'] ?? ''));
  $eventWhere = trim((string)($order['location'] ?? ''));
  $ticketName = trim((string)($pass['ticket_name'] ?? 'VIP Pass'));
  $qrToken = (string)($pass['qr_token'] ?? '');
  $qrImg = $qrToken !== '' ? mail_qr_image_url($qrToken, (string)$theme['qrDarkHex']) : '';
  $bannerUrl = mail_absolute_asset_url((string)($order['banner_url'] ?? ''));
  $ticketUrl = mail_order_success_url($orderId, null, [(int)$pass['id']]);
  $organizerName = mail_resolve_organizer_name($pdo, (int)($order['organizer_user_id'] ?? 0));

  $greeting = htmlspecialchars($guestName !== '' ? $guestName : 'there');
  $eventTitleH = htmlspecialchars($eventTitle);
  $eventWhenH = htmlspecialchars($eventWhen);
  $eventWhereH = htmlspecialchars($eventWhere);
  $ticketNameH = htmlspecialchars($ticketName !== '' ? $ticketName : 'VIP Pass');
  $accentH = htmlspecialchars($accent);

  $bannerHtml = $bannerUrl !== ''
    ? '<img src="' . htmlspecialchars($bannerUrl) . '" alt="' . $eventTitleH . '" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;" />'
    : '';

  $qrHtml = $qrImg !== ''
    ? '<div style="margin:18px auto 8px;width:200px;background:#ffffff;border-radius:16px;padding:14px;border:2px solid ' .
      $accentH . ';">' .
      '<img src="' . htmlspecialchars($qrImg) . '" alt="Check-in QR" width="172" height="172" style="display:block;width:172px;height:172px;margin:0 auto;" />' .
      '</div>' .
      '<div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:' . $accentH . ';">Show this code at the door</div>'
    : '';

  $details =
    '<table width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;">' .
    '<tr><td style="padding:8px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#6b7280;">Guest</td>' .
    '<td style="padding:8px 0;font-size:14px;font-weight:700;color:#111827;text-align:right;">' . $greeting . '</td></tr>' .
    '<tr><td style="padding:8px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#6b7280;">Pass</td>' .
    '<td style="padding:8px 0;font-size:14px;font-weight:700;color:#111827;text-align:right;">' . $ticketNameH . '</td></tr>' .
    ($eventWhenH !== ''
      ? '<tr><td style="padding:8px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#6b7280;">When</td>' .
        '<td style="padding:8px 0;font-size:14px;font-weight:600;color:#374151;text-align:right;">' . $eventWhenH . '</td></tr>'
      : '') .
    ($eventWhereH !== ''
      ? '<tr><td style="padding:8px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#6b7280;">Where</td>' .
        '<td style="padding:8px 0;font-size:14px;font-weight:600;color:#374151;text-align:right;">' . $eventWhereH . '</td></tr>'
      : '') .
    '</table>';

  $inner =
    $bannerHtml .
    '<div style="padding:28px 28px 10px;text-align:center;">' .
    '<div style="display:inline-block;padding:6px 12px;border-radius:999px;background:' . $accentH .
    ';color:' . htmlspecialchars($ctaFg) . ';font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;">VIP Invite</div>' .
    '<h1 style="margin:16px 0 8px;font-size:26px;line-height:1.2;font-weight:800;color:' . $accentH . ';">You\'re on the list</h1>' .
    '<p style="margin:0 auto;max-width:420px;font-size:15px;line-height:1.6;color:#4b5563;">Hi ' . $greeting .
    ', your complimentary VIP pass for <strong style="color:#111827;">' . $eventTitleH . '</strong> is ready.</p>' .
    $qrHtml .
    '</div>' .
    '<div style="padding:8px 28px 28px;">' .
    '<div style="background:#f9fafb;border:1px solid #e5e7eb;border-top:3px solid ' . $accentH . ';border-radius:12px;padding:18px;">' .
    $details .
    '</div>' .
    mail_cta_button($ticketUrl, 'VIEW DIGITAL PASS', $ctaBg, $ctaFg) .
    '<p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#6b7280;text-align:center;">Keep this email handy. Your QR is unique to you and works for door check-in.</p>' .
    '</div>';

  $subject = 'Your VIP pass for ' . $eventTitle;
  $html = mail_transaction_layout($inner, 'Your VIP pass for ' . $eventTitle . ' is ready.', $organizerName, $theme);
  return send_email($toEmail, $subject, $html, $pdo);
}

/**
 * Organizer resend: email the digital ticket(s) for one attendee again.
 * Does not notify the organizer and does not send SMS.
 *
 * @return array{ok:bool,email?:string,error?:string,message?:string}
 */
function send_attendee_ticket_resend(PDO $pdo, int $eventId, int $attendeeId): array {
  if (function_exists('ensure_order_extra_fee_columns')) {
    ensure_order_extra_fee_columns($pdo);
  }
  if (function_exists('ensure_order_coupon_columns')) {
    ensure_order_coupon_columns($pdo);
  }
  if (function_exists('ensure_order_bank_transfer_columns')) {
    ensure_order_bank_transfer_columns($pdo);
  }

  $stmt = $pdo->prepare(
    'SELECT a.id AS attendee_id, a.email AS attendee_email, a.full_name AS attendee_name,
            a.order_id, o.status AS order_status, o.payment_method
     FROM attendees a
     INNER JOIN orders o ON o.id = a.order_id
     WHERE a.id = ? AND a.event_id = ?
     LIMIT 1'
  );
  $stmt->execute([$attendeeId, $eventId]);
  $row = $stmt->fetch();
  if (!$row) {
    return [
      'ok' => false,
      'error' => 'attendee_not_found',
      'message' => 'Attendee not found.',
    ];
  }

  $orderId = (int)($row['order_id'] ?? 0);
  $paymentMethod = strtolower(trim((string)($row['payment_method'] ?? '')));
  $orderStatus = strtolower(trim((string)($row['order_status'] ?? '')));

  if ($paymentMethod === 'vip_invite') {
    $toEmail = strtolower(trim((string)($row['attendee_email'] ?? '')));
    try {
      $sent = send_vip_invite_pass_email($pdo, $orderId);
    } catch (Throwable $e) {
      error_log(sprintf('[turnout] attendee ticket resend (vip) failed order=%d: %s', $orderId, $e->getMessage()));
      $sent = false;
    }
    if (!$sent) {
      return [
        'ok' => false,
        'email' => $toEmail !== '' ? $toEmail : null,
        'error' => 'email_send_failed',
        'message' => 'Could not send the VIP pass email. Check the guest email and try again.',
      ];
    }
    return ['ok' => true, 'email' => $toEmail !== '' ? $toEmail : null];
  }

  if ($orderStatus !== 'paid') {
    return [
      'ok' => false,
      'error' => 'order_not_paid',
      'message' => 'Tickets can only be resent after the order is paid or confirmed.',
    ];
  }

  $orderStmt = $pdo->prepare(
    'SELECT o.id, o.buyer_name, o.buyer_email, o.buyer_phone, o.total_amount_cents, o.tickets_json,
            o.payment_method, o.created_at, o.event_id,
            o.discount_amount_cents, o.extra_fee_cents, o.extra_fee_label,
            e.title AS event_title, e.event_date, e.location, e.slug, e.banner_url, e.organizer_user_id,
            e.template_id, e.customization_json
     FROM orders o
     INNER JOIN events e ON e.id = o.event_id
     WHERE o.id = ? AND o.event_id = ?
     LIMIT 1'
  );
  $orderStmt->execute([$orderId, $eventId]);
  $order = $orderStmt->fetch();
  if (!$order) {
    return [
      'ok' => false,
      'error' => 'order_not_found',
      'message' => 'Order not found for this attendee.',
    ];
  }

  $attStmt = $pdo->prepare(
    'SELECT a.id, a.full_name, a.email, a.qr_token, t.name AS ticket_name
     FROM attendees a
     LEFT JOIN tickets t ON t.id = a.ticket_id
     WHERE a.order_id = ?
     ORDER BY a.id ASC'
  );
  $attStmt->execute([$orderId]);
  $attendees = $attStmt->fetchAll() ?: [];

  $targetEmail = strtolower(trim((string)($row['attendee_email'] ?? '')));
  if ($targetEmail === '' || !filter_var($targetEmail, FILTER_VALIDATE_EMAIL)) {
    return [
      'ok' => false,
      'error' => 'missing_email',
      'message' => 'This attendee has no valid email address to send the ticket to.',
    ];
  }

  $passes = [];
  foreach ($attendees as $a) {
    $email = strtolower(trim((string)($a['email'] ?? '')));
    if ($email === $targetEmail) {
      $passes[] = $a;
    }
  }
  if (!$passes) {
    return [
      'ok' => false,
      'error' => 'passes_not_found',
      'message' => 'No ticket passes found for this attendee email.',
    ];
  }

  $organizerName = mail_resolve_organizer_name($pdo, (int)($order['organizer_user_id'] ?? 0));
  $buyerEmail = strtolower(trim((string)($order['buyer_email'] ?? '')));

  try {
    if ($targetEmail === $buyerEmail) {
      $sent = send_buyer_order_confirmation_email(
        $pdo,
        $order,
        $orderId,
        $attendees,
        mail_order_success_url($orderId),
        $organizerName
      );
    } else {
      $recipientName = trim((string)($passes[0]['full_name'] ?? $row['attendee_name'] ?? ''));
      $passIds = array_map(static fn($p) => (int)($p['id'] ?? 0), $passes);
      $sent = send_attendee_ticket_email(
        $pdo,
        $targetEmail,
        $recipientName,
        $passes,
        $order,
        $orderId,
        mail_order_success_url($orderId, null, $passIds),
        $organizerName
      );
    }
  } catch (Throwable $e) {
    error_log(sprintf('[turnout] attendee ticket resend failed order=%d attendee=%d: %s', $orderId, $attendeeId, $e->getMessage()));
    $sent = false;
  }

  if (!$sent) {
    return [
      'ok' => false,
      'email' => $targetEmail,
      'error' => 'email_send_failed',
      'message' => 'Could not send the ticket email. Check the address and try again.',
    ];
  }

  return ['ok' => true, 'email' => $targetEmail];
}
