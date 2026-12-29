/**
 * What a text about a day is written from (SAD §7.2; KF-S4-RPT-002). The template reads
 * it today, and a model will read the same in Sprint 5. So it holds the first name, a
 * pseudonym and structured values, and nothing that a person typed: a note, what was
 * served and what was painted can name other people. Doses are medical and stay out.
 */
import { createHash } from 'node:crypto';

import type { ActivityPayload, LoggedActivityType } from '@kf/contracts';

import { canonicalJson, type JsonValue } from '../../../shared-kernel/audit/canonical-json.ts';
import { isoDay, minutesIn } from '../../../shared-kernel/time/calendar.ts';

export type SnapshotEvent =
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

export interface DaySnapshot {
  readonly version: 1;
  readonly child: {
    readonly pseudonym: string;
    readonly first_name: { readonly ar: string; readonly en: string };
  };
  /** The calendar day at the branch. */
  readonly date: string;
  /** Oldest first. Times are the clock on the wall at the branch. */
  readonly events: readonly SnapshotEvent[];
}

export interface DayActivity {
  readonly type: string;
  readonly payload: unknown;
  readonly occurredAt: Date;
}
interface Child {
  readonly id: string;
  readonly tenantId: string;
  readonly nameAr: string;
  readonly nameEn: string;
}

/** A first name of two words, such as عبد الله or Abu Bakr. */
const TWO_WORDS = /^(عبد|أبو|ابو|أم|ام|abd|abdel|abdul|abdal|abu|umm)$/i;

export function firstNameOf(fullName: string): string {
  const [first = '', second] = fullName.trim().split(/\s+/);
  return second !== undefined && TWO_WORDS.test(first) ? `${first} ${second}` : first;
}

export function snapshotOf(
  child: Child,
  date: Date,
  timezone: string,
  activities: readonly DayActivity[],
): DaySnapshot {
  const clock = (at: Date): string => {
    const minutes = minutesIn(timezone, at);
    const two = (value: number) => String(value).padStart(2, '0');
    return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
  };
  return {
    version: 1,
    child: {
      pseudonym: createHash('sha256')
        .update(`kf-snapshot|${child.tenantId}|${child.id}`)
        .digest('hex')
        .slice(0, 32),
      first_name: { ar: firstNameOf(child.nameAr), en: firstNameOf(child.nameEn) },
    },
    date: isoDay(date),
    events: [...activities]
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
      .flatMap((activity) => eventOf(activity, clock)),
  };
}

/** Names every field it takes, so that a new one is never sent along unnoticed. */
function eventOf(
  { type, payload, occurredAt }: DayActivity,
  clock: (at: Date) => string,
): SnapshotEvent[] {
  const at = clock(occurredAt);
  switch (type as LoggedActivityType | 'MEDICATION_ADMIN') {
    case 'MEAL': {
      const { meal, amount_eaten } = payload as ActivityPayload<'MEAL'>;
      return [{ type: 'MEAL', at, meal, amount_eaten }];
    }
    case 'NAP': {
      const { started_at, ended_at } = payload as ActivityPayload<'NAP'>;
      const minutes = Math.round((Date.parse(ended_at) - Date.parse(started_at)) / 60_000);
      return [{ type: 'NAP', at, until: clock(new Date(ended_at)), minutes }];
    }
    case 'DIAPER':
      return [{ type: 'DIAPER', at, kind: (payload as ActivityPayload<'DIAPER'>).kind }];
    case 'MOOD':
      return [{ type: 'MOOD', at, mood: (payload as ActivityPayload<'MOOD'>).mood }];
    case 'LEARNING':
      return [{ type: 'LEARNING', at, area: (payload as ActivityPayload<'LEARNING'>).area }];
    case 'NOTE':
      return [{ type: 'NOTE', at }];
    case 'MEDICATION_ADMIN':
      return [];
  }
}

/** The same day gives the same hash. */
export const hashOf = (snapshot: DaySnapshot): string =>
  createHash('sha256')
    .update(canonicalJson(snapshot as unknown as JsonValue))
    .digest('hex');
