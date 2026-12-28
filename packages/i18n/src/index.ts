/**
 * @kf/i18n — locales, message catalogs and formatters (KF-S0-FE-004,
 * Design §03 and §2.6). Framework-free: apps/web wires it into next-intl.
 */
import { ar, type Messages } from './messages/ar.js';
import { en } from './messages/en.js';
import type { Locale } from './locale.js';

export * from './format.js';
export * from './locale.js';
export type { Messages };

export const MESSAGES: Readonly<Record<Locale, Messages>> = { ar, en };
