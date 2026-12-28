/**
 * @kf/tokens — design tokens (KF-S0-FE-002, Design System §02).
 *
 * Styling consumers import the generated CSS:
 *
 *   @import 'tailwindcss';
 *   @import '@kf/tokens/tokens.css';
 *   @import '@kf/tokens/preset.css';
 *
 * The typed source is exported for the few places CSS cannot reach, such as a
 * web app manifest's `theme_color`.
 */
export * from './tokens.js';
export { composite, contrast, hexToOklch, hexToRgb, type Rgb } from './color.js';
