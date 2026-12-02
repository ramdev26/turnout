<?php

declare(strict_types=1);

/**
 * Persist Stage 4 legacy landing theme → explicit colour overrides.
 *
 * Dry run by default. Pass --apply to write.
 * Keep the mapping in sync with src/themes/migrateLegacyLanding.ts.
 *
 * Usage:
 *   php scripts/migrate_legacy_landing_themes.php
 *   php scripts/migrate_legacy_landing_themes.php --apply
 */

require __DIR__ . '/../cpanel/api/lib/env.php';
require __DIR__ . '/../cpanel/api/lib/db.php';

load_dotenv_if_present();

$apply = in_array('--apply', $argv, true);

$LEGACY_OVERRIDES = [
    'neo-green' => [
        'primaryColor' => '#34d399',
        'secondaryColor' => '#10b981',
        'displayMode' => 'light',
        'pageBackgroundColor' => '#ecfdf5',
        'surfaceColor' => '#ffffff',
        'surfaceMutedColor' => '#ecfdf5',
        'bodyTextColor' => '#064e3b',
        'mutedTextColor' => '#047857',
        'borderColor' => '#a7f3d0',
    ],
    'midnight' => [
        'primaryColor' => '#818cf8',
        'secondaryColor' => '#a78bfa',
        'displayMode' => 'dark',
        'pageBackgroundColor' => '#0f172a',
        'surfaceColor' => '#1e293b',
        'surfaceMutedColor' => '#111827',
        'bodyTextColor' => '#f8fafc',
        'mutedTextColor' => '#c7d2fe',
        'borderColor' => '#6366f1',
    ],
    'sunset' => [
        'primaryColor' => '#f97316',
        'secondaryColor' => '#ec4899',
        'displayMode' => 'light',
        'pageBackgroundColor' => '#fff7ed',
        'surfaceColor' => '#ffffff',
        'surfaceMutedColor' => '#ffedd5',
        'bodyTextColor' => '#7c2d12',
        'mutedTextColor' => '#c2410c',
        'borderColor' => '#fdba74',
    ],
];

function is_hex6(?string $value): bool
{
    return is_string($value) && (bool) preg_match('/^#[0-9a-fA-F]{6}$/', $value);
}

function pick_hex($current, string $fallback): string
{
    return is_hex6(is_string($current) ? $current : null) ? $current : $fallback;
}

/** Primary-colour heuristic only for Showcase (template-2) or missing template. */
function allow_primary_heuristic(?string $templateId): bool
{
    return $templateId === null || $templateId === '' || $templateId === 'template-2';
}

/**
 * @param array<string, mixed> $customization
 * @param array<string, array<string, string>> $legacyOverrides
 */
function detect_legacy_theme_id(array $customization, array $legacyOverrides, ?string $templateId = null): ?string
{
    $themeId = $customization['themeId'] ?? null;
    if (is_string($themeId) && isset($legacyOverrides[$themeId])) {
        return $themeId;
    }

    if (!allow_primary_heuristic($templateId)) {
        return null;
    }

    $primary = strtolower(trim((string) ($customization['primaryColor'] ?? '')));
    if (in_array($primary, ['#34d399', '#10b981', '#059669'], true)) {
        return 'neo-green';
    }
    if (in_array($primary, ['#818cf8', '#4f46e5', '#7c3aed'], true)) {
        return 'midnight';
    }
    if (in_array($primary, ['#f97316', '#ec4899', '#ea580c'], true)) {
        return 'sunset';
    }
    return null;
}

/**
 * @param array<string, mixed> $customization
 * @param array<string, array<string, string>> $legacyOverrides
 */
function needs_migration(array $customization, array $legacyOverrides, ?string $_templateId = null): bool
{
    // Only legacy themeIds or missing eventCategory. Primary-colour detection runs
    // inside migrate_customization once migration is triggered — never alone.
    $themeId = $customization['themeId'] ?? null;
    if (is_string($themeId) && isset($legacyOverrides[$themeId])) {
        return true;
    }
    $category = trim((string) ($customization['eventCategory'] ?? ''));
    return $category === '';
}

/**
 * @param array<string, mixed> $customization
 * @param array<string, array<string, string>> $legacyOverrides
 */
function migrate_customization(array $customization, array $legacyOverrides, ?string $templateId = null): array
{
    $detected = detect_legacy_theme_id($customization, $legacyOverrides, $templateId);

    if ($detected !== null) {
        $look = $legacyOverrides[$detected];
        $display = $customization['displayMode'] ?? null;
        if (!in_array($display, ['light', 'dark', 'auto'], true)) {
            $display = $look['displayMode'];
        }
        return array_merge($customization, [
            'themeId' => 'minimal',
            'eventCategory' => 'default',
            'primaryColor' => pick_hex($customization['primaryColor'] ?? null, $look['primaryColor']),
            'secondaryColor' => pick_hex($customization['secondaryColor'] ?? null, $look['secondaryColor']),
            'displayMode' => $display,
            'pageBackgroundColor' => pick_hex($customization['pageBackgroundColor'] ?? null, $look['pageBackgroundColor']),
            'surfaceColor' => pick_hex($customization['surfaceColor'] ?? null, $look['surfaceColor']),
            'surfaceMutedColor' => pick_hex($customization['surfaceMutedColor'] ?? null, $look['surfaceMutedColor']),
            'bodyTextColor' => pick_hex($customization['bodyTextColor'] ?? null, $look['bodyTextColor']),
            'mutedTextColor' => pick_hex($customization['mutedTextColor'] ?? null, $look['mutedTextColor']),
            'borderColor' => pick_hex($customization['borderColor'] ?? null, $look['borderColor']),
        ]);
    }

    return array_merge($customization, [
        'themeId' => 'minimal',
        'eventCategory' => 'default',
    ]);
}

$pdo = db();

// customization JSON + template_id (primary heuristic is Showcase-only).
$stmt = $pdo->query('SELECT id, slug, template_id, customization_json FROM events');
$rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

$scanned = 0;
$wouldUpdate = 0;
$updated = 0;
$skipped = 0;

foreach ($rows as $row) {
    $scanned++;
    $raw = $row['customization_json'] ?? null;
    if ($raw === null || $raw === '') {
        $customization = [];
    } else {
        $decoded = json_decode((string) $raw, true);
        if (!is_array($decoded)) {
            $skipped++;
            fwrite(STDERR, "skip event {$row['id']}: invalid customization JSON\n");
            continue;
        }
        $customization = $decoded;
    }

    $templateId = isset($row['template_id']) ? (string) $row['template_id'] : null;

    if (!needs_migration($customization, $LEGACY_OVERRIDES, $templateId)) {
        continue;
    }

    $next = migrate_customization($customization, $LEGACY_OVERRIDES, $templateId);
    if ($next == $customization) {
        continue;
    }

    $wouldUpdate++;
    $themeHint = detect_legacy_theme_id($customization, $LEGACY_OVERRIDES, $templateId) ?? 'category-only';
    $label = $row['slug'] ?: $row['id'];
    echo ($apply ? 'UPDATE' : 'DRY') . " {$label} ({$themeHint})\n";

    if ($apply) {
        $update = $pdo->prepare('UPDATE events SET customization_json = :c WHERE id = :id');
        $update->execute([
            ':c' => json_encode($next, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ':id' => $row['id'],
        ]);
        $updated++;
    }
}

echo "\nScanned: {$scanned}\n";
echo ($apply ? "Updated: {$updated}\n" : "Would update: {$wouldUpdate}\n");
echo "Skipped (invalid JSON): {$skipped}\n";
if (!$apply) {
    echo "Dry run only. Re-run with --apply to write.\n";
}
