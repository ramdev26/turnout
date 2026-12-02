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

// Brand-first accent: yellow secondary far from purple hue must not win on dark page.
{
  const { resolveLandingDesign } = await import('../src/themes/landingTokens.ts');
  const { contrastRatio, hexHueDegrees, opaqueColorOver } = await import('../src/themes/color.ts');
  const design = resolveLandingDesign(
    {
      primaryColor: '#a063e4',
      secondaryColor: '#eab308',
      displayMode: 'dark',
      eventCategory: 'default',
      themeId: 'minimal',
      pageBackgroundColor: '#18032c',
      surfaceColor: '#18032c',
    },
    'template-2'
  );
  const accent = design.tokens.accentText.toLowerCase();
  const page = design.tokens.pageBgSolid;
  const surface = opaqueColorOver(design.tokens.surface, page) || page;
  const surfaceMuted =
    opaqueColorOver(design.tokens.surfaceMuted, page) || surface;
  const chip = design.tokens.accentChipBg;
  assert(accent !== '#eab308', `accent text is not yellow secondary (got ${accent})`);
  const hue = hexHueDegrees(accent);
  const primaryHue = hexHueDegrees('#a063e4');
  assert(hue !== null && primaryHue !== null, 'accent/primary hues parse');
  let hueDelta = Math.abs(hue - primaryHue);
  if (hueDelta > 180) hueDelta = 360 - hueDelta;
  assert(hueDelta <= 15, `accent stays purple-family (got ${accent}, hue Δ ${hueDelta.toFixed(1)}°)`);
  assert((contrastRatio(accent, page) ?? 0) >= 4.5, `accent vs page ${(contrastRatio(accent, page) ?? 0).toFixed(2)}:1`);
  assert((contrastRatio(accent, surface) ?? 0) >= 4.5, `accent vs surface`);
  // Same page/surface: muted/chip may match; hue must stay on brand either way.
  const { relativeLuminance } = await import('../src/themes/color.ts');
  const primaryOk =
    (contrastRatio('#a063e4', page) ?? 0) >= 4.5 &&
    (contrastRatio('#a063e4', surface) ?? 0) >= 4.5 &&
    (contrastRatio('#a063e4', surfaceMuted) ?? 0) >= 4.5 &&
    (contrastRatio('#a063e4', chip) ?? 0) >= 4.5;
  if (!primaryOk) {
    assert(
      (relativeLuminance(accent) ?? 0) > (relativeLuminance('#a063e4') ?? 1),
      `accent is lighter purple than primary (got ${accent})`
    );
  }
}

// Far-apart surfaces (christmas-party style): do not wash accent into unreadable grey.
{
  const { resolveLandingDesign, contrastWarningSummary } = await import('../src/themes/landingTokens.ts');
  const { contrastRatio, hexHueDegrees } = await import('../src/themes/color.ts');
  const design = resolveLandingDesign(
    {
      primaryColor: '#a063e4',
      secondaryColor: '#eab308',
      displayMode: 'dark',
      eventCategory: 'default',
      themeId: 'minimal',
      pageBackgroundColor: '#18032c',
      surfaceColor: '#18032c',
      surfaceMutedColor: '#b8b8b8',
    },
    'template-2'
  );
  const accent = design.tokens.accentText.toLowerCase();
  const page = design.tokens.pageBgSolid;
  const hue = hexHueDegrees(accent);
  const primaryHue = hexHueDegrees('#a063e4');
  assert(hue !== null && primaryHue !== null, 'christmas accent hues parse');
  let hueDelta = Math.abs(hue - primaryHue);
  if (hueDelta > 180) hueDelta = 360 - hueDelta;
  assert(hueDelta <= 15, `christmas accent keeps brand hue (got ${accent}, Δ ${hueDelta.toFixed(1)}°)`);
  assert(accent !== '#8e8697', `christmas accent is not washed grey (got ${accent})`);
  assert((contrastRatio(accent, page) ?? 0) >= 4.5, `christmas accent vs page ${(contrastRatio(accent, page) ?? 0).toFixed(2)}:1`);
  const { opaqueColorOver } = await import('../src/themes/color.ts');
  const mutedSolid = opaqueColorOver(design.tokens.surfaceMuted, page) || '#b8b8b8';
  const mutedFail = (contrastRatio(accent, mutedSolid) ?? 0) < 4.5;
  // Prefer page-readable purple + warning when muted surface is too light.
  if (mutedFail) {
    const hasTicketWarn = design.contrastWarnings.some(
      (w) => w.message.includes('Ticket rows are too light')
    );
    assert(hasTicketWarn, 'christmas case warns that ticket rows are too light');
    const summary = contrastWarningSummary(design.contrastWarnings);
    assert(
      summary === 'Ticket rows are too light for your accent and text colours',
      `dock summary surfaces ticket-row warning (got ${summary})`
    );
  }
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
  const surfaceMuted = opaqueColorOver(design.tokens.surfaceMuted, page) || surface;
  const mutedPage = contrastRatio(muted, page) ?? 0;
  const mutedSurface = contrastRatio(muted, surface) ?? 0;
  const mutedSurfaceMuted = contrastRatio(muted, surfaceMuted) ?? 0;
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
    mutedSurfaceMuted >= 4.5,
    `muted vs surfaceMutedSolid ${mutedSurfaceMuted.toFixed(2)}:1 (need 4.5, surfaceMuted ${surfaceMuted})`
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
