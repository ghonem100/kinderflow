/**
 * What a plan allows (BR-21, BR-22).
 *
 * `null` means that no number has been decided yet (F1), which is not the same as
 * a missing or malformed value: that is an error, never "unlimited".
 */
export const LIMIT_KEYS = ['max_children', 'storage_gb', 'ai_tokens_daily'] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];
export type PlanLimits = Readonly<Record<LimitKey, number | null>>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The tenant's overrides win over the plan, key by key. */
export function resolveLimits(plan: unknown, overrides: unknown): PlanLimits {
  if (!isRecord(plan)) throw new Error('subscription plan limits are not an object');
  const merged = { ...plan, ...(isRecord(overrides) ? overrides : {}) };
  return Object.fromEntries(
    LIMIT_KEYS.map((key) => {
      const value = merged[key];
      if (value === null || (Number.isInteger(value) && (value as number) >= 0))
        return [key, value as number | null];
      throw new Error(`subscription plan limit ${key} is missing or not a whole number`);
    }),
  ) as Record<LimitKey, number | null>;
}
