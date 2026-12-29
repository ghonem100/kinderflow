import type { Schema } from '@/lib/forms';

const WEEK_MS = 7 * 86_400_000;

const withIssues = (schema: Schema, found: (value: never) => (string | number)[][]): Schema => ({
  safeParse: (value) => {
    const parsed = schema.safeParse(value);
    const issues = found(value as never).map((path) => ({ path }));
    if (issues.length === 0) return parsed;
    return {
      success: false,
      error: { issues: parsed.success ? issues : [...parsed.error.issues, ...issues] },
    };
  },
});

interface Filed {
  readonly severity?: string;
  readonly occurred_at?: string;
  readonly children?: readonly { readonly actions_taken?: string }[];
}

/** The server refuses a moment outside the last seven days. This says it beside the field. */
const badTime = (at: string | undefined): boolean => {
  const moment = Date.parse(at ?? '');
  return moment > Date.now() || moment < Date.now() - WEEK_MS;
};

/** A serious incident also needs what was done about it (KF-S5-FE-002). */
export const forFiling = (schema: Schema): Schema =>
  withIssues(schema, ({ severity, occurred_at, children = [] }: Filed) => [
    ...(badTime(occurred_at) ? [['occurred_at']] : []),
    ...(severity === 'SERIOUS'
      ? children.flatMap(({ actions_taken }, index) =>
          actions_taken ? [] : [['children', index, 'actions_taken']],
        )
      : []),
  ]);

/** A call happened after the incident and before now. */
export const forContact = (schema: Schema, incidentAt: string): Schema =>
  withIssues(schema, ({ contacted_at }: { contacted_at?: string }) => {
    const moment = Date.parse(contacted_at ?? '');
    // The control shows minutes, so the first minute still counts.
    return moment > Date.now() || moment < Date.parse(incidentAt) - 60_000
      ? [['contacted_at']]
      : [];
  });
