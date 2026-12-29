/**
 * Log redaction (KF-S0-API-001 requirement 2; workflow §4 rule 5 — "no PII in
 * logs" is a programme non-negotiable).
 *
 * Two layers, because each alone has a hole:
 *
 *   1. `REDACT_PATHS` — pino's fast-redact on fixed paths (credentials in
 *      headers). Exact, cheap, but only matches the paths it is given.
 *   2. `redactDeep` — walks every logged object and censors any key that LOOKS
 *      like personal data, at any depth. This is what catches the child's name
 *      nested three levels down in an error's `meta` that nobody anticipated.
 *
 * The key list errs toward over-redaction. A censored field that turned out to
 * be harmless costs a developer a minute; a child's medical note in a log
 * aggregator is a reportable incident.
 *
 * Request URLs are logged WITHOUT their query string (see the `req`
 * serializer in logging.module.ts) — `?q=` is the name search on children and
 * guardians (API Contract §1), so the query is PII by design.
 */

import { stdSerializers } from 'pino';

export const REDACTED = '[REDACTED]';

/** Fixed credential paths. Header names are lower-case in Node. */
export const REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
];

/**
 * Keys whose VALUE is personal or secret. Matched case-insensitively after
 * stripping `_` and `-`, so `first_name`, `firstName` and `First-Name` are one
 * rule.
 */
const PII_KEYS: ReadonlySet<string> = new Set(
  [
    // credentials & secrets
    'authorization',
    'cookie',
    'setcookie',
    'password',
    'passwordhash',
    'secret',
    'token',
    'accesstoken',
    'refreshtoken',
    'idtoken',
    'apikey',
    'otp',
    'mfacode',
    'mfatoken',
    'otpauthurl',
    'recoverycode',
    'recoverycodes',
    'recoverycodehashes',
    'totp',
    'pin',
    'resettoken',
    'invitetoken',
    'jwt',
    // identity
    'name',
    'firstname',
    'lastname',
    'middlename',
    'fullname',
    'displayname',
    'nameAr',
    'nameEn',
    'email',
    'phone',
    'phonenumber',
    'mobile',
    'whatsapp',
    'address',
    'street',
    'nationalid',
    'passport',
    'passportnumber',
    'idnumber',
    'dateofbirth',
    'dob',
    'birthdate',
    'birthday',
    'gender',
    // child safety & health (Domain Part 2 §2.3)
    'medical',
    'medicalnotes',
    'medicalinfo',
    'allergies',
    'allergy',
    'medication',
    'medications',
    'diagnosis',
    'condition',
    'conditions',
    'bloodtype',
    'notes',
    'note',
    'guardian',
    'guardians',
    'pickupperson',
    'authorizedpickup',
    'photo',
    'photourl',
    // network identity
    'ip',
    'ipaddress',
    'remoteaddress',
    'xforwardedfor',
  ].map((k) => k.toLowerCase()),
);

const normalise = (key: string): string => key.replace(/[_-]/g, '').toLowerCase();

export function isPiiKey(key: string): boolean {
  return PII_KEYS.has(normalise(key));
}

/**
 * Returns a copy of `value` with every PII-keyed field censored. Errors are
 * walked too (their own enumerable fields — `meta`, `cause`), but `message` and
 * `stack` are kept: they are the debugging payload, and error messages are
 * authored by us, where the rule is never to interpolate personal data.
 */
export function redactDeep(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth > 8) return '[DEPTH]';
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);

  if (Array.isArray(value)) return value.map((item) => redactDeep(item, depth + 1, seen));

  // An Error's message and stack are not enumerable, so a plain walk would log
  // `{}`. Serialize it the way pino would (type, message, stack, cause chain,
  // own fields), then redact the own fields — `message` and `stack` excepted.
  if (value instanceof Error) {
    const { type, message, stack, ...rest } = stdSerializers.err(value) as Record<string, unknown>;
    return {
      type,
      message,
      stack,
      ...(redactDeep(rest, depth + 1, seen) as Record<string, unknown>),
    };
  }

  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    out[key] = isPiiKey(key) ? REDACTED : redactDeep(inner, depth + 1, seen);
  }
  return out;
}
