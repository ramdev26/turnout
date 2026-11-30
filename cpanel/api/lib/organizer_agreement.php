<?php

/**
 * Organiser Agreement acceptance — versioned click-to-accept evidence for disputes.
 * Keep versions in sync with src/legal/versions.ts
 */

function organizer_agreement_current_version(): string {
  return '2026-11-27';
}

function organizer_agreement_current_title(): string {
  return 'Turnout Organiser Agreement';
}

function organizer_agreement_current_last_updated_label(): string {
  return '27 November 2026';
}

function platform_terms_current_version(): string {
  return '2026-11-27';
}

function platform_privacy_current_version(): string {
  return '2026-11-27';
}

function platform_refund_current_version(): string {
  return '2026-11-27';
}

function ensure_organizer_agreement_acceptances_table(PDO $pdo): void {
  static $checked = false;
  if ($checked) {
    return;
  }

  $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
  if ($driver === 'pgsql') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS organizer_agreement_acceptances (
         id BIGSERIAL PRIMARY KEY,
         user_id BIGINT NOT NULL,
         agreement_version TEXT NOT NULL,
         agreement_title TEXT NOT NULL,
         agreement_last_updated TEXT NOT NULL,
         terms_version TEXT NOT NULL,
         privacy_version TEXT NOT NULL,
         refund_version TEXT NOT NULL,
         signup_method TEXT NOT NULL DEFAULT \'email\',
         accepted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         ip_address TEXT NULL,
         user_agent TEXT NULL
       )'
    );
    $pdo->exec(
      'CREATE INDEX IF NOT EXISTS idx_org_agreement_accept_user
       ON organizer_agreement_acceptances (user_id, accepted_at DESC)'
    );
  } elseif ($driver === 'sqlite') {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS organizer_agreement_acceptances (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         user_id INTEGER NOT NULL,
         agreement_version TEXT NOT NULL,
         agreement_title TEXT NOT NULL,
         agreement_last_updated TEXT NOT NULL,
         terms_version TEXT NOT NULL,
         privacy_version TEXT NOT NULL,
         refund_version TEXT NOT NULL,
         signup_method TEXT NOT NULL DEFAULT \'email\',
         accepted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
         ip_address TEXT NULL,
         user_agent TEXT NULL
       )'
    );
    $pdo->exec(
      'CREATE INDEX IF NOT EXISTS idx_org_agreement_accept_user
       ON organizer_agreement_acceptances (user_id, accepted_at DESC)'
    );
  } else {
    $pdo->exec(
      'CREATE TABLE IF NOT EXISTS organizer_agreement_acceptances (
         id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
         user_id BIGINT UNSIGNED NOT NULL,
         agreement_version VARCHAR(32) NOT NULL,
         agreement_title VARCHAR(255) NOT NULL,
         agreement_last_updated VARCHAR(64) NOT NULL,
         terms_version VARCHAR(32) NOT NULL,
         privacy_version VARCHAR(32) NOT NULL,
         refund_version VARCHAR(32) NOT NULL,
         signup_method VARCHAR(32) NOT NULL DEFAULT \'email\',
         accepted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
         ip_address VARCHAR(64) NULL,
         user_agent TEXT NULL,
         KEY idx_org_agreement_accept_user (user_id, accepted_at)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );
  }

  $checked = true;
}

function request_client_ip(): ?string {
  $forwarded = trim((string)($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''));
  if ($forwarded !== '') {
    $parts = array_map('trim', explode(',', $forwarded));
    $first = $parts[0] ?? '';
    if ($first !== '') {
      return substr($first, 0, 64);
    }
  }
  $ip = trim((string)($_SERVER['REMOTE_ADDR'] ?? ''));
  return $ip !== '' ? substr($ip, 0, 64) : null;
}

function request_user_agent(): ?string {
  $ua = trim((string)($_SERVER['HTTP_USER_AGENT'] ?? ''));
  if ($ua === '') {
    return null;
  }
  return substr($ua, 0, 512);
}

/**
 * Require click-to-accept on organizer signup. Returns validated payload fields.
 *
 * @return array{accepted:true,agreementVersion:string}
 */
function require_organizer_agreement_acceptance(array $body): array {
  $accepted = !empty($body['acceptedOrganizerAgreement'])
    || !empty($body['acceptedOrganiserAgreement'])
    || !empty($body['accepted_organizer_agreement']);
  if (!$accepted) {
    json_response(400, [
      'error' => 'organizer_agreement_required',
      'message' => 'Please agree to the Turnout Organiser Agreement, Terms, Privacy Policy and Refund Policy to continue.',
      'requiredAgreementVersion' => organizer_agreement_current_version(),
    ]);
  }

  $version = trim((string)(
    $body['organizerAgreementVersion']
      ?? $body['organiserAgreementVersion']
      ?? $body['organizer_agreement_version']
      ?? ''
  ));
  $current = organizer_agreement_current_version();
  if ($version === '') {
    $version = $current;
  }
  if ($version !== $current) {
    json_response(400, [
      'error' => 'organizer_agreement_version_mismatch',
      'message' => 'The Organiser Agreement has been updated. Please refresh and accept the latest version.',
      'requiredAgreementVersion' => $current,
    ]);
  }

  return ['accepted' => true, 'agreementVersion' => $version];
}

function record_organizer_agreement_acceptance(
  PDO $pdo,
  int $userId,
  string $signupMethod = 'email',
  ?string $agreementVersion = null
): void {
  if ($userId <= 0) {
    return;
  }
  ensure_organizer_agreement_acceptances_table($pdo);

  $version = $agreementVersion !== null && $agreementVersion !== ''
    ? $agreementVersion
    : organizer_agreement_current_version();
  $method = strtolower(trim($signupMethod));
  if (!in_array($method, ['email', 'google'], true)) {
    $method = 'email';
  }

  $stmt = $pdo->prepare(
    'INSERT INTO organizer_agreement_acceptances
      (user_id, agreement_version, agreement_title, agreement_last_updated,
       terms_version, privacy_version, refund_version, signup_method,
       accepted_at, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)'
  );
  $stmt->execute([
    $userId,
    $version,
    organizer_agreement_current_title(),
    organizer_agreement_current_last_updated_label(),
    platform_terms_current_version(),
    platform_privacy_current_version(),
    platform_refund_current_version(),
    $method,
    request_client_ip(),
    request_user_agent(),
  ]);
}

/**
 * @return list<array<string,mixed>>
 */
function fetch_organizer_agreement_acceptances(PDO $pdo, int $userId): array {
  ensure_organizer_agreement_acceptances_table($pdo);
  $stmt = $pdo->prepare(
    'SELECT id, user_id, agreement_version, agreement_title, agreement_last_updated,
            terms_version, privacy_version, refund_version, signup_method,
            accepted_at, ip_address, user_agent
     FROM organizer_agreement_acceptances
     WHERE user_id = ?
     ORDER BY accepted_at DESC, id DESC'
  );
  $stmt->execute([$userId]);
  $rows = [];
  while ($row = $stmt->fetch()) {
    $acceptedAt = (string)($row['accepted_at'] ?? '');
    $rows[] = [
      'id' => (string)$row['id'],
      'userId' => (string)$row['user_id'],
      'agreementVersion' => (string)$row['agreement_version'],
      'agreementTitle' => (string)$row['agreement_title'],
      'agreementLastUpdated' => (string)$row['agreement_last_updated'],
      'termsVersion' => (string)$row['terms_version'],
      'privacyVersion' => (string)$row['privacy_version'],
      'refundVersion' => (string)$row['refund_version'],
      'signupMethod' => (string)$row['signup_method'],
      'acceptedAt' => $acceptedAt !== '' ? gmdate('c', strtotime($acceptedAt) ?: time()) : null,
      'ipAddress' => $row['ip_address'] !== null ? (string)$row['ip_address'] : null,
      'userAgent' => $row['user_agent'] !== null ? (string)$row['user_agent'] : null,
    ];
  }
  return $rows;
}
