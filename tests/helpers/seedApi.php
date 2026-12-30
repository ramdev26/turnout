<?php
/** Adds test accounts to a throwaway database and prints a sign-in token for each. Run from a copy of the API. */

chdir((string)$argv[1]);
require 'lib/http.php';
require 'lib/db.php';
require 'lib/auth.php';

$pdo = db();
$accounts = [];
foreach (['owner' => 'organizer', 'editor' => 'organizer', 'viewer' => 'organizer', 'stranger' => 'organizer', 'buyer' => 'attendee'] as $name => $role) {
  $pdo->prepare('INSERT INTO users (email, password_hash, display_name, role, email_verified_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)')
    ->execute(["$name@example.test", password_hash('test-password', PASSWORD_BCRYPT, ['cost' => 4]), ucfirst($name), $role]);
  $id = (int)$pdo->lastInsertId();
  $accounts[$name] = ['id' => $id, 'token' => issue_auth_token($id)];
}
foreach (['editor', 'viewer'] as $role) {
  $pdo->prepare('INSERT INTO organizer_team_members (owner_user_id, member_user_id, role) VALUES (?, ?, ?)')
    ->execute([$accounts['owner']['id'], $accounts[$role]['id'], $role]);
}
echo json_encode(array_map(static fn ($a) => $a['token'], $accounts));
