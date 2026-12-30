#!/usr/bin/env node
/**
 * Guard: no raw hex outside var() fallbacks in landing CSS/TSX,
 * and each template style file references the vars required by its
 * TEMPLATE_CAPABILITIES (via DESIGN_CONTROL_TOKENS).
 *
 * Keep in sync with src/themes/landingTokens.ts
 * (DESIGN_CONTROL_TOKENS + TEMPLATE_CAPABILITIES + TEMPLATE_STYLE_FILES).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Mirrors DESIGN_CONTROL_TOKENS in landingTokens.ts */
const DESIGN_CONTROL_TOKENS = {
  pageBackground: ['--landing-page-bg', '--landing-page-bg-solid'],
  surface: ['--landing-surface'],
  surfaceMuted: ['--landing-surface-muted'],
  border: ['--landing-border'],
  text: ['--landing-text', '--landing-p-color'],
  mutedText: ['--landing-text-muted'],
  heading: ['--landing-heading', '--landing-h1-color'],
  accent: [
    '--landing-accent',
    '--landing-accent-readable',
    '--landing-accent-text',
    '--landing-accent-chip-bg',
    '--primary',
  ],
  buttonFill: ['--landing-button'],
  buttonText: ['--landing-button-text', '--landing-on-button'],
  buttonRadius: ['--landing-button-radius'],
  displayFont: ['--landing-font-display', '--landing-h1-font'],
  bodyFont: ['--landing-font-body', '--landing-body-font', '--landing-p-font'],
  buttonFont: ['--landing-button-font'],
  h1Size: ['--landing-h1-size'],
  h1SizeMobile: ['--landing-h1-size-mobile'],
  h2Size: ['--landing-h2-size'],
  h2SizeMobile: ['--landing-h2-size-mobile'],
  bodySize: ['--landing-body-size'],
  bodySizeMobile: ['--landing-body-size-mobile'],
  link: ['--landing-link'],
  icon: ['--landing-icon'],
  bannerOutline: ['--landing-banner-outline', '--landing-banner-outline-width'],
  buttonOutline: ['--landing-button-outline-color', '--landing-button-outline-width'],
  buttonShadow: ['--landing-button-shadow'],
  underline: [],
};

const CORE = [
  'pageBackground',
  'surface',
  'surfaceMuted',
  'border',
  'text',
  'mutedText',
  'heading',
  'accent',
  'buttonFill',
  'buttonText',
  'buttonRadius',
  'displayFont',
  'bodyFont',
  'buttonFont',
  'h1Size',
  'h1SizeMobile',
  'h2Size',
  'h2SizeMobile',
  'bodySize',
  'bodySizeMobile',
  'link',
  'icon',
];

const ADVANCED_FULL = ['bannerOutline', 'buttonOutline', 'buttonShadow', 'underline'];
const NO_BODY_TYPE_OR_BANNER = ['bodyFont', 'bodySize', 'bodySizeMobile', 'bannerOutline'];

function caps(extra = [], omit = []) {
  const skip = new Set(omit);
  return new Set([...CORE.filter((c) => !skip.has(c)), ...extra.filter((c) => !skip.has(c))]);
}

/** Mirrors TEMPLATE_CAPABILITIES in landingTokens.ts */
const TEMPLATE_CAPABILITIES = {
  'template-2': caps(ADVANCED_FULL),
  'template-5': caps(ADVANCED_FULL),
  'template-6': caps(['buttonOutline', 'buttonShadow', 'underline'], NO_BODY_TYPE_OR_BANNER),
  'template-7': caps(['buttonOutline', 'buttonShadow', 'underline'], NO_BODY_TYPE_OR_BANNER),
  'template-8': caps(['buttonOutline', 'buttonShadow', 'underline'], NO_BODY_TYPE_OR_BANNER),
  'template-10': caps(['buttonOutline', 'buttonShadow', 'underline'], NO_BODY_TYPE_OR_BANNER),
  'template-11': caps(['buttonShadow', 'underline']),
  'template-12': caps(['buttonShadow', 'underline']),
  'template-13': caps(['buttonShadow', 'underline']),
  'template-14': caps(['buttonShadow', 'underline']),
};

/** Mirrors TEMPLATE_STYLE_FILES — each file checked alone (no parent merges). */
const TEMPLATE_STYLE_FILES = {
  'landing-premium.css': ['template-2', 'template-5'],
  'landing-showcase.css': ['template-2'],
  'landing-arena.css': ['template-6'],
  'landing-arena-nova.css': ['template-10'],
  'landing-spotlight.css': ['template-7'],
  'landing-gather.css': ['template-8'],
  'landing-pulse.css': ['template-11', 'template-12', 'template-13'],
  'landing-literary.css': ['template-14'],
};

function requiredVarsForTemplates(templateIds) {
  const controls = new Set();
  for (const id of templateIds) {
    const set = TEMPLATE_CAPABILITIES[id];
    if (!set) continue;
    for (const c of set) controls.add(c);
  }
  const vars = new Set();
  for (const c of controls) {
    for (const v of DESIGN_CONTROL_TOKENS[c] ?? []) vars.add(v);
  }
  return [...vars].sort();
}

const HEX_RE = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;

/** Strip balanced var(...) so only hex outside fallbacks remains. */
function stripVarFunctions(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('var(', i)) {
      let depth = 0;
      let j = i + 3;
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
for (const [fileName, templateIds] of Object.entries(TEMPLATE_STYLE_FILES)) {
  const filePath = path.join(styleDir, fileName);
  if (!fs.existsSync(filePath)) {
    if (fileName === 'landing-showcase.css') continue;
    failed = true;
    console.error(`Missing style file: ${fileName}`);
    continue;
  }
  const src = fs.readFileSync(filePath, 'utf8');
  const required = requiredVarsForTemplates(templateIds);
  const missing = required.filter((v) => {
    // Avoid `--landing-accent` matching `--landing-accent-readable`.
    const re = new RegExp(`${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-zA-Z0-9_-])`);
    return !re.test(src);
  });
  if (missing.length) {
    failed = true;
    console.error(`${fileName} missing capability vars (${missing.length}) for ${templateIds.join(', ')}:`);
    for (const v of missing) console.error(`  ${v}`);
  } else {
    console.log(`OK: ${fileName} references capability vars (${templateIds.join(', ')})`);
  }
}

console.log('');
/** Fail on hardcoded Tailwind palette utilities in landing components. */
const TAILWIND_PALETTE_RE =
  /\b(?:text|bg|border|ring|from|to|via)-(?:red|rose|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|slate|gray|grey|zinc|neutral|stone)-\d{2,3}(?:\/\d+)?\b/g;

const paletteHits = [];
for (const file of landingTsx) {
  const src = fs.readFileSync(file, 'utf8');
  const lines = src.split(/\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const matches = lines[i].match(TAILWIND_PALETTE_RE);
    if (!matches) continue;
    paletteHits.push({
      file: path.relative(root, file),
      line: i + 1,
      classes: [...new Set(matches)],
      text: lines[i].trim().slice(0, 140),
    });
  }
}

if (paletteHits.length) {
  failed = true;
  console.error(`Tailwind palette colour classes in landing components (${paletteHits.length}):`);
  for (const h of paletteHits) {
    console.error(`  ${h.file}:${h.line} ${h.classes.join(', ')}`);
    console.error(`    ${h.text}`);
  }
} else {
  console.log('OK: no Tailwind palette colour classes in landing components');
}

if (failed) {
  console.error('\ncheck-landing-tokens: FAILED');
  process.exit(1);
}
console.log('\ncheck-landing-tokens: PASSED');
