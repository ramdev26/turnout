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

// Accent text: near-white secondary must not win; keep brand hue (darker pink, not grey).
{
  const { resolveLandingDesign } = await import('../src/themes/landingTokens.ts');
  const design = resolveLandingDesign(
    {
      primaryColor: '#ec4899',
      secondaryColor: '#f8fafc',
      displayMode: 'light',
      eventCategory: 'default',
      themeId: 'minimal',
      pageBackgroundColor: '#fafaf9',
      surfaceColor: '#ffffff',
    },
    'template-2'
  );
  const accent = design.tokens.accentText.toLowerCase();
  assert(!/^#f[0-9a-f]{5}$/i.test(accent) && accent !== '#f8fafc', `accent text is not near-white grey (got ${accent})`);
  // Should remain in the pink/magenta family (high R, lower G relative to R).
  const r = parseInt(accent.slice(1, 3), 16);
  const g = parseInt(accent.slice(3, 5), 16);
  const b = parseInt(accent.slice(5, 7), 16);
  assert(r > g && r > 80, `accent text keeps pink brand hue (got ${accent} rgb ${r},${g},${b})`);
}

// Dark default gradient: TURNOUT muted must pass 4.5:1 unchanged vs worst-case page + 6% white card.
{
  const { resolveLandingDesign } = await import('../src/themes/landingTokens.ts');
  const { TURNOUT_BRAND } = await import('../src/themes/brandColors.ts');
  const { contrastRatio, opaqueColorOver, relativeLuminance } = await import('../src/themes/color.ts');

  const design = resolveLandingDesign(
    {
      primaryColor: TURNOUT_BRAND.lime500,
      secondaryColor: TURNOUT_BRAND.teal700,
      displayMode: 'dark',
      eventCategory: 'default',
      themeId: 'minimal',
    },
    'template-2'
  );
  const muted = design.tokens.textMuted;
  const body = design.tokens.text;
  const page = design.tokens.pageBgSolid;
  const surface = opaqueColorOver(design.tokens.surface, page) || page;
  const mutedPage = contrastRatio(muted, page) ?? 0;
  const mutedSurface = contrastRatio(muted, surface) ?? 0;
  assert(
    muted.toLowerCase() === TURNOUT_BRAND.textMuted.toLowerCase(),
    `dark defaults keep muted ${TURNOUT_BRAND.textMuted} (got ${muted})`
  );
  assert(mutedPage >= 4.5, `muted vs pageBgSolid ${mutedPage.toFixed(2)}:1 (need 4.5, page ${page})`);
  assert(
    mutedSurface >= 4.5,
    `muted vs 6% white card ${mutedSurface.toFixed(2)}:1 (need 4.5, surface ${surface})`
  );
  assert(
    (relativeLuminance(muted) ?? 1) < (relativeLuminance(body) ?? 0),
    'muted stays visibly dimmer than body text'
  );
}

if (process.exitCode) {
  console.error('\ncheck-legacy-migration: FAILED');
  process.exit(1);
}
console.log('\ncheck-legacy-migration: PASSED');
