/** Writes `dist/tokens.css` and `dist/preset.css` from the compiled source. */
import { writeFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { renderPresetCss, renderTokensCss } from '../dist/css.js';

const dist = new URL('../dist/', import.meta.url);
await Promise.all([
  writeFile(new URL('tokens.css', dist), renderTokensCss()),
  writeFile(new URL('preset.css', dist), renderPresetCss()),
]);
