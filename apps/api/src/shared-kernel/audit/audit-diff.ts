/**
 * PII-minimized before/after diff (KF-S0-API-004; Domain Part 7; SAD §5.3).
 *
 * The audit log is kept for five years and cannot be edited, so a medical note
 * written into it can never be taken out again. The rule is therefore
 * DEFAULT-DENY: every changed field is recorded by NAME, and its values are
 * recorded only when all three hold:
 *
 *   1. the caller listed the field in `recordValues`;
 *   2. neither the field nor its entity is sensitive (encrypted, medical,
 *      credential, identity). This wins over the caller's list;
 *   3. both values are scalars. An object could carry a sensitive key inside.
 *
 * Forgetting to list a field costs a less detailed entry, not a leak.
 */
import { isPiiKey } from '../logging/redaction.ts';
import { canonicalJson, type JsonValue } from './canonical-json.ts';

export type AuditScalar = string | number | boolean | null;

export type AuditFieldChange =
  | { readonly before: AuditScalar; readonly after: AuditScalar }
  /** The field changed; its values are withheld. */
  | { readonly changed: true };

export type AuditDiff = Readonly<Record<string, AuditFieldChange>>;

export type AuditSnapshot = Readonly<Record<string, unknown>>;

export interface AuditDiffInput {
  readonly entityType?: string | null | undefined;
  /** Omit (or null) for a creation. */
  readonly before?: AuditSnapshot | null | undefined;
  /** Omit (or null) for a deletion. */
  readonly after?: AuditSnapshot | null | undefined;
  /** Fields whose values may be stored, e.g. `['status', 'version']`. */
  readonly recordValues?: readonly string[] | undefined;
}

/** Entities where every column is sensitive, whatever it is called. */
const SENSITIVE_ENTITIES = /medical|medication|mfa/;

/**
 * Fragments that mark a field sensitive wherever they appear, so that
 * `allergies_enc` or `medicalConditionCode` is caught as well as the exact
 * names in the log-redaction list.
 */
const SENSITIVE_FRAGMENTS =
  /medic|allerg|diagnos|symptom|health|encrypt|cipher|secret|password|token|nationalid|passport|(?:enc|hash)$/;

const normalise = (name: string): string => name.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

export function isSensitiveField(entityType: string | null | undefined, field: string): boolean {
  return (
    (entityType != null && SENSITIVE_ENTITIES.test(normalise(entityType))) ||
    isPiiKey(field) ||
    SENSITIVE_FRAGMENTS.test(normalise(field))
  );
}

/** Comparable form of any value; also makes Date, bigint, Buffer and Decimal plain. */
function plain(value: unknown): JsonValue {
  const json = JSON.stringify(value ?? null, (_key, inner: unknown) =>
    typeof inner === 'bigint' ? inner.toString() : inner,
  ) as string | undefined;
  return json === undefined ? null : (JSON.parse(json) as JsonValue);
}

const isScalar = (value: JsonValue): value is AuditScalar =>
  value === null || typeof value !== 'object';

export function buildAuditDiff(input: AuditDiffInput): AuditDiff {
  const before = input.before ?? {};
  const after = input.after ?? {};
  const recordable = new Set(input.recordValues ?? []);
  const changes: [string, AuditFieldChange][] = [];

  for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const from = plain(before[field]);
    const to = plain(after[field]);
    if (canonicalJson(from) === canonicalJson(to)) continue;

    const mayRecord = recordable.has(field) && !isSensitiveField(input.entityType, field);
    changes.push([
      field,
      mayRecord && isScalar(from) && isScalar(to) ? { before: from, after: to } : { changed: true },
    ]);
  }
  return Object.fromEntries(changes);
}
