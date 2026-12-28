import { createHash } from 'node:crypto';

import type { Request } from 'express';

import { normaliseIp } from '../../../shared-kernel/audit/audit-context.interceptor.ts';
import type { Device } from '../application/session.service.ts';

/** First match wins, so the more specific names come first. */
const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/Edg/, 'Edge'],
  [/OPR/, 'Opera'],
  [/SamsungBrowser/, 'Samsung Internet'],
  [/Firefox|FxiOS/, 'Firefox'],
  [/Chrome|CriOS/, 'Chrome'],
  [/Safari/, 'Safari'],
];
const PLATFORMS: readonly (readonly [RegExp, string])[] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X/, 'Mac'],
  [/Linux|CrOS/, 'Linux'],
];
const match = (list: typeof BROWSERS, userAgent: string): string | undefined =>
  list.find(([pattern]) => pattern.test(userAgent))?.[1];

/** What the user sees in their list of sessions, e.g. "Chrome, Windows". */
export function deviceOf(req: Request): Device {
  const userAgent = req.get('user-agent') ?? '';
  const names = [match(BROWSERS, userAgent), match(PLATFORMS, userAgent)].filter(Boolean);
  return {
    fingerprint: createHash('sha256').update(userAgent).digest('hex'),
    label: names.join(', ') || 'Unknown device',
    ip: normaliseIp(req.ip),
  };
}
