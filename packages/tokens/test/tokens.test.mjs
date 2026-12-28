/**
 * KF-S0-FE-002 acceptance tests. The Design System document is read directly,
 * so the token source is checked against the approved text and not against a
 * second copy of it kept here.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { URL } from 'node:url';
import { compile } from 'tailwindcss';
import {
  BREAKPOINT,
  DARK,
  DISPLAY_MOBILE,
  LIGHT,
  NEUTRAL,
  SPACE,
  TYPE,
  composite,
  contrast,
  hexToOklch,
  hexToRgb,
} from '@kf/tokens';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const [doc, tokensCss, presetCss] = await Promise.all([
  read('../../../docs/06_UI_UX/Design_System_KinderFlow.md'),
  read('../dist/tokens.css'),
  read('../dist/preset.css'),
]);

const section = (from, to) => doc.slice(doc.indexOf(`## ${from}`), doc.indexOf(`## ${to}`));

/** Expands "`--kf-text-primary / -secondary / -muted`" into full names. */
function expand(cell) {
  const [first, ...rest] = cell.replaceAll('`', '').split(' / ');
  const stem = first.slice(0, first.lastIndexOf('-'));
  return [first, ...rest.map((part) => `${stem}-${part.replace(/^-/, '')}`)].map((name) =>
    name.trim(),
  );
}

const firstCells = (text) =>
  [...text.matchAll(/^\| `(--kf-[^|]+)` \| ([^|]+) \|/gm)].map(([, name, value]) => [name, value]);

test('every color token named in Design §2.1 exists with its documented value', () => {
  const rows = firstCells(section('2.1', '2.2'));
  assert.ok(rows.length >= 14, `parsed only ${rows.length} rows; the table shape changed`);
  for (const [cell, valueCell] of rows) {
    if (cell.includes('…')) continue; // the neutral ramp, checked below
    const names = expand(cell);
    const hexes = [...valueCell.matchAll(/#[0-9A-F]{6}/g)].map(([hex]) => hex);
    names.forEach((name, index) => {
      const token = name.replace('--kf-', '');
      assert.ok(token in LIGHT, `${name} is in Design §2.1 but not in the token source`);
      if (hexes.length === names.length) assert.equal(LIGHT[token], hexes[index], name);
    });
  }
});

test('the neutral ramp has the documented step count and endpoints', () => {
  const steps = Object.values(NEUTRAL);
  assert.equal(steps.length, 12);
  assert.equal(NEUTRAL['0'], '#FDFCFB');
  assert.equal(NEUTRAL['950'], '#1C1917');
  const lightness = steps.map((hex) => Number(hexToOklch(hex).split(' ')[0]));
  for (let i = 1; i < lightness.length; i += 1) assert.ok(lightness[i] < lightness[i - 1]);
});

test('dark mode carries the documented remaps', () => {
  assert.equal(DARK['bg-app'], '#121110');
  assert.equal(DARK['bg-surface'], '#1C1A19');
  assert.equal(DARK['bg-raised'], '#242220');
  assert.equal(DARK['primary-600'], '#2AA5A9');
  assert.deepEqual(DARK['text-primary'], { neutral: '100' });
  assert.deepEqual(DARK['text-secondary'], { neutral: '400' });
  for (const [name, value] of Object.entries(DARK)) {
    if (name.endsWith('-100')) assert.equal(value.alpha, 0.15, name);
  }
});

test('radius and shadow tokens match Design §2.3', () => {
  const text = section('2.3', '2.4');
  for (const [name, value] of [
    ['sm', 6],
    ['md', 10],
    ['lg', 14],
    ['xl', 20],
  ]) {
    assert.match(tokensCss, new RegExp(`--kf-radius-${name}: ${value}px;`));
  }
  assert.ok(text.includes('6 / 10 / 14 / 20 px / pill'));
  for (const [, name, value] of text.matchAll(/`(--kf-shadow-\d)` \| `([^`]+)`/g)) {
    assert.ok(tokensCss.includes(`${name}: ${value};`), name);
  }
});

test('space scale and breakpoints match Design §2.4', () => {
  const text = section('2.4', '2.5');
  const scale = [...text.match(/`(1=4[^`]+)`/)[1].matchAll(/(\d+)=(\d+)/g)];
  assert.equal(scale.length, Object.keys(SPACE).length - 1);
  for (const [, step, value] of scale) assert.equal(SPACE[step], Number(value));
  for (const [, name, value] of text.matchAll(/`(sm|md|lg|xl|2xl) (\d+)\+?`/g)) {
    assert.equal(BREAKPOINT[name], Number(value));
  }
});

test('type, motion and z-index tokens match Design §2.5', () => {
  const text = section('2.5', '2.6');
  const documented = [...text.matchAll(/(display|h1|h2|h3|body-sm|body|caption) (\d+)\/(\d+)/g)];
  assert.equal(documented.length, Object.keys(TYPE).length);
  for (const [, name, size, height] of documented) {
    assert.deepEqual(TYPE[name], [Number(size), Number(height)], name);
  }
  assert.ok(text.includes(`mobile display drops to ${DISPLAY_MOBILE.join('/')}`));
  for (const [, name, value] of text.matchAll(/(fast|base|slow|ai-pulse) (\d+)ms/g)) {
    assert.ok(tokensCss.includes(`--kf-duration-${name}: ${value}ms;`), name);
  }
  for (const [, name, value] of text.matchAll(/(sticky|drawer|modal|toast) (\d+)/g)) {
    assert.ok(tokensCss.includes(`--kf-z-${name}: ${value};`), name);
  }
  assert.ok(tokensCss.includes('--kf-z-takeover: 50;'));
});

const WHITE = '#FFFFFF';
const literal = (value) => (value.neutral ? NEUTRAL[value.neutral] : value);

/** Resolves a token to an opaque color, compositing overlays over `surface`. */
function resolve(theme, name, surface) {
  const value = theme[name];
  if (typeof value === 'object' && 'overlay' in value) {
    return composite(hexToRgb(value.overlay), value.alpha, hexToRgb(surface));
  }
  return hexToRgb(literal(value));
}

for (const [mode, theme] of [
  ['light', LIGHT],
  ['dark', DARK],
]) {
  test(`${mode}: text pairs reach 4.5:1 and icon pairs 3:1 (Design §13)`, () => {
    const surfaces = ['bg-app', 'bg-surface', 'bg-raised', 'bg-sunken'];
    const failures = [];
    const check = (label, a, b, minimum = 4.5) => {
      const ratio = contrast(a, b);
      if (ratio < minimum) failures.push(`${label}: ${ratio.toFixed(2)}`);
    };
    for (const surface of surfaces) {
      const hex = literal(theme[surface]);
      for (const text of ['text-primary', 'text-secondary', 'text-muted', 'primary-600']) {
        check(`${text} on ${surface}`, resolve(theme, text, hex), hexToRgb(hex));
      }
    }
    const surface = literal(theme['bg-surface']);
    for (const role of ['primary', 'success', 'warning', 'danger', 'ai']) {
      const strong = resolve(theme, `${role}-600`, surface);
      const tint = resolve(theme, `${role}-100`, surface);
      // The documented success pair is 4.31:1, so a tinted surface carries its
      // label in text-primary and uses the -600 color for the icon (3:1). DISC-028.
      check(`text-primary on ${role}-100`, resolve(theme, 'text-primary', surface), tint);
      check(`${role}-600 icon on ${role}-100`, strong, tint, 3);
      check(`text-inverse on ${role}-600`, resolve(theme, 'text-inverse', surface), strong);
    }
    check(
      'text-inverse on primary-700',
      resolve(theme, 'text-inverse', surface),
      resolve(theme, 'primary-700', surface),
    );
    assert.deepEqual(failures, []);
  });
}

test('hex to OKLCH agrees with reference values', () => {
  assert.equal(hexToOklch(WHITE).split(' ')[0], '1');
  // Reference: CSS Color 4 sample conversion of pure red.
  const [l, c, h] = hexToOklch('#FF0000').split(' ').map(Number);
  assert.ok(Math.abs(l - 0.62796) < 1e-4);
  assert.ok(Math.abs(c - 0.25768) < 1e-4);
  assert.ok(Math.abs(h - 29.234) < 1e-2);
});

test('dark mode switches by class and a light subtree can opt out', () => {
  assert.match(tokensCss, /^\.dark \{/m);
  assert.match(tokensCss, /^:root,\n\.light \{/m);
  assert.ok(!tokensCss.includes('prefers-color-scheme'));
});

async function utilities(candidates) {
  const tailwind = await read('../node_modules/tailwindcss/index.css');
  const compiler = await compile(`@import 'tailwindcss';\n${presetCss}`, {
    base: '/',
    loadStylesheet: async () => ({ path: 'tailwind.css', base: '/', content: tailwind }),
  });
  const css = compiler.build(candidates);
  return css.slice(css.indexOf('@layer utilities'));
}

test('the preset maps utilities onto --kf-* variables', async () => {
  const css = await utilities([
    'ps-4',
    'min-h-touch-lg',
    'bg-surface',
    'text-secondary',
    'border-default',
    'bg-primary-600',
    'text-body',
    'rounded-md',
    'shadow-2',
    'z-takeover',
    'duration-fast',
    'ease-standard',
    'opacity-disabled',
    'dark:bg-raised',
    'focus-ring',
    'font-semibold',
  ]);
  for (const token of [
    'space-4',
    'size-touch-lg',
    'bg-surface',
    'text-secondary',
    'border-default',
    'primary-600',
    'font-size-body',
    'line-height-body',
    'radius-md',
    'shadow-2',
    'z-takeover',
    'duration-fast',
    'ease-standard',
    'opacity-disabled',
    'bg-raised',
    'focus-width',
    'font-weight-semibold',
  ]) {
    assert.ok(css.includes(`var(--kf-${token})`), `no utility references --kf-${token}`);
  }
});

test('values outside the token scale generate no CSS', async () => {
  const outside = ['p-7', 'bg-red-500', 'rounded-3xl', 'text-4xl', 'shadow-lg', 'max-w-prose-lg'];
  const css = await utilities(outside);
  for (const candidate of outside) assert.ok(!css.includes(`.${candidate}`), candidate);
});
