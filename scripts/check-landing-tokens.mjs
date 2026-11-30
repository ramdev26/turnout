#!/usr/bin/env node
/**
 * Stage 2 guard: no raw hex outside var() fallbacks in landing CSS/TSX,
 * and each template style file references the core --landing-* contract.
 *
 * Keep CORE_VARS / TEMPLATE_FILES in sync with src/themes/landingTokens.ts
 * (LANDING_TOKEN_CONTRACT + TEMPLATE_STYLE_FILES + CORE_DESIGN_CONTROLS).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CORE_VARS = [
  '--landing-page-bg',
  '--landing-surface',
  '--landing-surface-muted',
  '--landing-border',
  '--landing-text',
  '--landing-text-muted',
  '--landing-heading',
  '--landing-accent-readable',
  '--landing-button',
  '--landing-on-button',
  '--landing-button-text',
  '--landing-button-radius',
  '--landing-font-display',
  '--landing-font-body',
  '--landing-h1-size',
  '--landing-h1-size-mobile',
  '--landing-h2-size',
  '--landing-h2-size-mobile',
  '--landing-body-size',
  '--landing-body-size-mobile',
  '--landing-link',
  '--landing-icon',
];

/** Style file → required core vars (union across templates that share the file). */
const TEMPLATE_FILES = {
  'landing-premium.css': CORE_VARS,
  'landing-showcase.css': CORE_VARS,
  'landing-arena.css': CORE_VARS,
  'landing-arena-nova.css': CORE_VARS,
  'landing-spotlight.css': CORE_VARS,
  'landing-gather.css': CORE_VARS,
  'landing-pulse.css': CORE_VARS,
};

const HEX_RE = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;

/** Strip balanced var(...) so only hex outside fallbacks remains. */
function stripVarFunctions(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('var(', i)) {
      let depth = 0;
      let j = i + 3; // index of '('
      for (; j < src.length; j += 1) {
        if (src[j] === '(') depth += 1;
        else if (src[j] === ')') {
          depth -= 1;
          if (depth === 0) {
            j += 1;
            break;
          }
        }
      }
      out += 'VAR()';
      i = j;
      continue;
    }
    out += src[i];
    i += 1;
  }
  return out;
}

function findRawHex(filePath, src) {
  const stripped = stripVarFunctions(src);
  const lines = src.split(/\n/);
  const strippedLines = stripped.split(/\n/);
  const hits = [];
  for (let i = 0; i < strippedLines.length; i += 1) {
    const matches = strippedLines[i].match(HEX_RE);
    if (!matches) continue;
    hits.push({
      file: path.relative(root, filePath),
      line: i + 1,
      hex: [...new Set(matches)],
      text: lines[i].trim().slice(0, 140),
    });
  }
  return hits;
}

function listFiles(dir, pred) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) out.push(...listFiles(full, pred));
    else if (pred(name)) out.push(full);
  }
  return out;
}

let failed = false;

const styleDir = path.join(root, 'src/styles');
const landingCss = listFiles(styleDir, (n) => n.startsWith('landing-') && n.endsWith('.css'));
const landingTsx = listFiles(path.join(root, 'src/components/landing'), (n) => /\.(tsx|ts)$/.test(n));

const hexHits = [];
for (const file of [...landingCss, ...landingTsx]) {
  hexHits.push(...findRawHex(file, fs.readFileSync(file, 'utf8')));
}

if (hexHits.length) {
  failed = true;
  console.error(`Raw hex outside var() fallbacks (${hexHits.length}):`);
  for (const h of hexHits) {
    console.error(`  ${h.file}:${h.line} ${h.hex.join(', ')}`);
    console.error(`    ${h.text}`);
  }
} else {
  console.log('OK: no raw hex outside var() fallbacks in landing CSS/TSX');
}

console.log('');
for (const [fileName, required] of Object.entries(TEMPLATE_FILES)) {
  const filePath = path.join(styleDir, fileName);
  if (!fs.existsSync(filePath)) {
    // Premium covers Classic via shared components; showcase optional for classic.
    if (fileName === 'landing-showcase.css') continue;
    failed = true;
    console.error(`Missing style file: ${fileName}`);
    continue;
  }
  const src = fs.readFileSync(filePath, 'utf8');
  // Arena Nova inherits Arena aliases — also accept parent file refs when checking nova.
  let corpus = src;
  if (fileName === 'landing-arena-nova.css') {
    corpus += '\n' + fs.readFileSync(path.join(styleDir, 'landing-arena.css'), 'utf8');
    corpus += '\n' + fs.readFileSync(path.join(styleDir, 'landing-premium.css'), 'utf8');
  }
  if (fileName === 'landing-showcase.css' || fileName === 'landing-premium.css') {
    corpus +=
      '\n' +
      fs.readFileSync(path.join(styleDir, 'landing-premium.css'), 'utf8') +
      '\n' +
      fs.readFileSync(path.join(styleDir, 'landing-showcase.css'), 'utf8');
  }
  const missing = required.filter((v) => !corpus.includes(v));
  if (missing.length) {
    failed = true;
    console.error(`${fileName} missing contract vars (${missing.length}):`);
    for (const v of missing) console.error(`  ${v}`);
  } else {
    console.log(`OK: ${fileName} references core contract`);
  }
}

if (failed) {
  console.error('\ncheck-landing-tokens: FAILED');
  process.exit(1);
}
console.log('\ncheck-landing-tokens: PASSED');
