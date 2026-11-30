#!/usr/bin/env node
/**
 * Sanity check: legacy landing migration gates.
 * Keep expectations in sync with src/themes/migrateLegacyLanding.ts.
 *
 * Usage: node --import tsx scripts/check-legacy-migration.mjs
 */
import {
  detectLegacyLandingThemeId,
  migrateLegacyCustomization,
  needsLegacyLandingMigration,
} from '../src/themes/migrateLegacyLanding.ts';

function assert(cond, msg) {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    process.exitCode = 1;
  } else {
    console.log(`OK: ${msg}`);
  }
}

// 1) Showcase swatch with eventCategory must not enter migration.
{
  const c = { eventCategory: 'music', primaryColor: '#f97316' };
  assert(
    needsLegacyLandingMigration(c, 'template-2') === false,
    "{eventCategory:'music', primaryColor:'#f97316'} on template-2 is NOT migrated"
  );
}

// 2) Missing category + sunset primary on Showcase → migrate to sunset.
{
  const c = { primaryColor: '#f97316' };
  assert(
    needsLegacyLandingMigration(c, 'template-2') === true,
    "{primaryColor:'#f97316'} with no eventCategory on template-2 needs migration"
  );
  assert(
    detectLegacyLandingThemeId(c, 'template-2') === 'sunset',
    'detects sunset on template-2'
  );
  const next = migrateLegacyCustomization(c, 'template-2');
  assert(
    next.eventCategory === 'default' &&
      next.pageBackgroundColor === '#fff7ed' &&
      next.primaryColor === '#f97316',
    'migrates to sunset overrides on template-2'
  );
}

// 3) Gather default primary must not be treated as midnight (even when category missing).
{
  const c = { primaryColor: '#7c3aed' };
  assert(
    detectLegacyLandingThemeId(c, 'template-8') === null,
    "{primaryColor:'#7c3aed'} on template-8 is NOT detected as legacy"
  );
  const next = migrateLegacyCustomization(c, 'template-8');
  // Missing category still stamps eventCategory, but must not apply midnight palette.
  assert(
    next.primaryColor === '#7c3aed' &&
      next.pageBackgroundColor === undefined &&
      next.surfaceColor === undefined,
    "{primaryColor:'#7c3aed'} with no eventCategory on template-8 is NOT migrated to midnight"
  );
}

if (process.exitCode) {
  console.error('\ncheck-legacy-migration: FAILED');
  process.exit(1);
}
console.log('\ncheck-legacy-migration: PASSED');
