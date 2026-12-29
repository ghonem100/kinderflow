/**
 * What a text about a day is written from (SAD §7.2). Whoever has a day to tell makes one
 * of these, and nothing else is sent to a model. It holds structured values only: nothing
 * that a person typed, except the first name, which stays here (`prompt.ts`).
 */
import type { ActivityPayload } from '@kf/contracts';

export type DayEvent =
  | {
      readonly type: 'MEAL';
      readonly at: string;
      readonly meal: ActivityPayload<'MEAL'>['meal'];
      readonly amount_eaten: ActivityPayload<'MEAL'>['amount_eaten'];
    }
  | {
      readonly type: 'NAP';
      readonly at: string;
      readonly until: string;
      readonly minutes: number;
    }
  | {
      readonly type: 'DIAPER';
      readonly at: string;
      readonly kind: ActivityPayload<'DIAPER'>['kind'];
    }
  | { readonly type: 'MOOD'; readonly at: string; readonly mood: ActivityPayload<'MOOD'>['mood'] }
  | {
      readonly type: 'LEARNING';
      readonly at: string;
      readonly area: ActivityPayload<'LEARNING'>['area'];
    }
  /** That there is one. The family reads it beside the text. */
  | { readonly type: 'NOTE'; readonly at: string };

export interface Day {
  readonly version: 1;
  readonly child: {
    readonly pseudonym: string;
    readonly first_name: { readonly ar: string; readonly en: string };
  };
  /** The calendar day at the branch. */
  readonly date: string;
  /** Oldest first. Times are the clock on the wall at the branch. */
  readonly events: readonly DayEvent[];
}

export type Language = 'ar' | 'en';
export const OUTPUT_LANGUAGES = {
  BOTH: ['ar', 'en'],
  AR: ['ar'],
  EN: ['en'],
} as const satisfies Record<string, readonly Language[]>;
export type OutputLanguage = keyof typeof OUTPUT_LANGUAGES;

/** Null for a language that nobody asked for. */
export interface DayText {
  readonly ar: string | null;
  readonly en: string | null;
}
