/**
 * Design tokens — the single styling source (KF-S0-FE-002).
 *
 * A transcription of Design System §02 and §4.1. Every value that appears in
 * the document is copied from it; `test/tokens.test.mjs` re-reads the §02
 * tables and fails if a name or a value drifts. Values the document leaves
 * open are marked `AUTHORED` with the reason, and are registered as DISC-028.
 *
 * Nothing outside this package may write a hex or px value (Blueprint §12,
 * lint-enforced). Consumers read the generated `tokens.css` and `preset.css`.
 */

/**
 * Neutral ramp. §2.1 fixes the step count (12), the tint (warm) and both
 * endpoints. The ten steps between are AUTHORED.
 */
export const NEUTRAL = {
  '0': '#FDFCFB',
  '50': '#FAF8F6',
  '100': '#F4F1EE',
  '200': '#E7E2DD',
  '300': '#D5CEC8',
  '400': '#A8A09A',
  '500': '#6F6862',
  '600': '#57514C',
  '700': '#443F3B',
  '800': '#332F2C',
  '900': '#25211F',
  '950': '#1C1917',
} as const;

export type NeutralStep = keyof typeof NEUTRAL;

/** A color is a literal hex, an alias of a neutral step, or an alpha overlay. */
export type ColorValue =
  | `#${string}`
  | { readonly neutral: NeutralStep }
  | { readonly overlay: `#${string}`; readonly alpha: number };

const neutral = (step: NeutralStep): ColorValue => ({ neutral: step });
const overlay = (hex: `#${string}`): ColorValue => ({ overlay: hex, alpha: 0.15 });

/** §2.1 — light mode. Key order is the document's. */
export const LIGHT = {
  'primary-700': '#0A5C5F',
  'primary-600': '#0D7377',
  'primary-400': '#2AA5A9',
  'primary-100': '#D7F0EF',
  'secondary-500': '#E8A13D',
  'success-600': '#1A7F4B',
  'success-100': '#DCF3E6',
  'warning-600': '#B45309',
  'warning-100': '#FEF3C7',
  'danger-600': '#B91C1C',
  'danger-100': '#FEE2E2',
  'ai-600': '#6D28D9',
  'ai-100': '#EDE9FE',
  'bg-app': neutral('50'),
  'bg-surface': '#FFFFFF',
  // §2.2 names bg-raised for dark only. In light mode elevation is a shadow,
  // so a raised surface is the same white.
  'bg-raised': '#FFFFFF',
  'bg-sunken': neutral('100'),
  'border-default': neutral('200'),
  'border-strong': neutral('300'),
  'text-primary': neutral('900'),
  'text-secondary': neutral('600'),
  // §2.1 writes neutral-400 here and also calls the pair AA-verified. No single
  // neutral-400 can be both 4.5:1 on white (this row) and 4.5:1 on the dark
  // surface (§2.2 uses the same step for dark text). §13 is the binding rule,
  // so light-mode muted text takes the next step down. DISC-028.
  'text-muted': neutral('500'),
  'text-inverse': '#FFFFFF',
} as const satisfies Record<string, ColorValue>;

export type ColorToken = keyof typeof LIGHT;

/**
 * §2.2 — dark mode: the same names, remapped.
 *
 * The document gives the surfaces, the text steps, the interactive primary and
 * the 15% overlay rule. It gives no dark value for the status `-600` colors,
 * which are unreadable on a dark surface at their light values (danger is
 * 2.7:1), so they are lifted the way §2.2 lifts primary. AUTHORED, DISC-028.
 */
export const DARK: Record<ColorToken, ColorValue> = {
  'primary-700': '#4DBDC1',
  'primary-600': '#2AA5A9',
  'primary-400': '#2AA5A9',
  'primary-100': overlay('#2AA5A9'),
  'secondary-500': '#E8A13D',
  'success-600': '#4CC38A',
  'success-100': overlay('#4CC38A'),
  'warning-600': '#F0A63A',
  'warning-100': overlay('#F0A63A'),
  'danger-600': '#F47C7C',
  'danger-100': overlay('#F47C7C'),
  'ai-600': '#B197FC',
  'ai-100': overlay('#B197FC'),
  'bg-app': '#121110',
  'bg-surface': '#1C1A19',
  'bg-raised': '#242220',
  'bg-sunken': '#121110',
  'border-default': neutral('800'),
  'border-strong': neutral('700'),
  'text-primary': neutral('100'),
  'text-secondary': neutral('400'),
  'text-muted': neutral('400'),
  // Sits on the lifted primary/status fills, which are light in dark mode.
  'text-inverse': neutral('950'),
};

/** §2.3, px. */
export const RADIUS = { sm: 6, md: 10, lg: 14, xl: 20, full: 9999 } as const;

/** §2.3. */
export const SHADOW = {
  '1': '0 1px 2px rgb(0 0 0 / .05)',
  '2': '0 4px 12px rgb(0 0 0 / .08)',
  '3': '0 12px 32px rgb(0 0 0 / .14)',
} as const;

/** §2.4 — 4-px base, px. `0` is the absence of space, not an extra step. */
export const SPACE = {
  '0': 0,
  '1': 4,
  '2': 8,
  '3': 12,
  '4': 16,
  '5': 20,
  '6': 24,
  '8': 32,
  '10': 40,
  '12': 48,
  '16': 64,
} as const;

/** §2.4, px. */
export const BREAKPOINT = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1440 } as const;

/** Named dimensions the shells and targets need. §2.4, §4.1, §4.2, §15, px. */
export const SIZE = {
  touch: 44,
  'touch-lg': 56,
  'row-compact': 36,
  sidebar: 264,
  'sidebar-rail': 72,
  topbar: 56,
  'kiosk-action': 72,
  'kiosk-photo': 200,
  fab: 64,
  content: 1320,
  form: 560,
  sheet: 480,
  illustration: 96,
} as const;

/** §2.5 — [size, line height] in px. */
export const TYPE = {
  display: [30, 36],
  h1: [24, 32],
  h2: [20, 28],
  h3: [17, 24],
  body: [15, 22],
  'body-sm': [13, 20],
  caption: [12, 16],
} as const satisfies Record<string, readonly [number, number]>;

/** §2.5 — "mobile display drops to 26/32". */
export const DISPLAY_MOBILE = [26, 32] as const;

/** §03 — Arabic line height is +2 px at the same size. */
export const ARABIC_LINE_HEIGHT_OFFSET = 2;

/** §2.5. */
export const WEIGHT = { regular: 400, medium: 500, semibold: 600, bold: 700 } as const;

/** §2.5. */
export const OPACITY = { disabled: 0.45, scrim: 0.5, 'skeleton-min': 0.6 } as const;

/** §2.5, ms. */
export const DURATION = { fast: 120, base: 180, slow: 240, 'ai-pulse': 1200 } as const;

/** §13 — under reduced motion every transition is at most this long, ms. */
export const REDUCED_MOTION_MAX = 80;

/** §2.5. */
export const EASING = {
  standard: 'cubic-bezier(0.2,0,0,1)',
  decelerate: 'cubic-bezier(0,0,0,1)',
  accelerate: 'cubic-bezier(0.3,0,1,1)',
} as const;

/** §2.5 — the safety takeover outranks everything. */
export const Z_INDEX = {
  base: 0,
  sticky: 10,
  drawer: 20,
  modal: 30,
  toast: 40,
  takeover: 50,
} as const;

/** §2.5 — focus ring, px. */
export const FOCUS = { width: 2, offset: 2 } as const;

/** §03. */
export const FONT = {
  ar: '"IBM Plex Sans Arabic", "Noto Sans Arabic", system-ui',
  // Arabic names appear in the English interface too, so the Arabic face comes
  // before the system font.
  en: '"IBM Plex Sans", "IBM Plex Sans Arabic", system-ui',
} as const;
