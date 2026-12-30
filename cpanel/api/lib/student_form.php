<?php

/** Returns the trimmed link, '' when cleared, or null when invalid. Keep in step with src/utils/studentForm.ts. */
function normalize_student_form_url(mixed $raw): ?string {
  if ($raw === null) return '';
  if (!is_string($raw)) return null;
  $url = trim($raw);
  if ($url === '') return '';
  if (strlen($url) > 2048 || !preg_match('#^https://\S+$#iD', $url)) return null;
  if (filter_var($url, FILTER_VALIDATE_URL) === false) return null;
  $parts = parse_url($url);
  if (!is_array($parts) || isset($parts['user']) || isset($parts['pass'])) return null;
  if (!preg_match('/[^.]\.[^.]/', $parts['host'] ?? '')) return null;
  return $url;
}

function apply_student_form_url(array $customization, mixed $raw): array {
  $url = normalize_student_form_url($raw);
  if ($url === null) {
    json_response(400, [
      'error' => 'invalid_student_form_url',
      'message' => 'Enter a valid student ticket form link that starts with https://',
    ]);
  }
  if ($url === '') unset($customization['studentFormUrl']);
  else $customization['studentFormUrl'] = $url;
  return $customization;
}
