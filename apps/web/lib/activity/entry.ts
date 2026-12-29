import {
  ACTIVITY_PAYLOAD_VERSION,
  AMOUNTS_EATEN,
  DIAPER_KINDS,
  LEARNING_AREAS,
  LOGGED_ACTIVITY_TYPES,
  MEALS,
  MOODS,
  type LoggedActivityType,
  type RequestBodyOf,
} from '@kf/contracts';

/** What a teacher logs with a few taps (Design §08), and the payload each choice makes. */

export const QUICK_TYPES = LOGGED_ACTIVITY_TYPES;
export type QuickType = LoggedActivityType;
export type Meal = (typeof MEALS)[number];
export type Payload = Readonly<Record<string, unknown>>;

/** The one choice that completes an entry. A nap has none: it is timed. A note is written. */
export const PRESETS = {
  MEAL: AMOUNTS_EATEN,
  DIAPER: DIAPER_KINDS,
  MOOD: MOODS,
  LEARNING: LEARNING_AREAS,
} as const;
export type PresetType = keyof typeof PRESETS;

export const hasPresets = (type: QuickType): type is PresetType => type in PRESETS;

export interface Draft {
  readonly type: QuickType;
  readonly meal: Meal;
  /** One of `PRESETS[type]`. */
  readonly preset: string | null;
  readonly text: string;
}

export const emptyDraft = (type: QuickType, meal: Meal): Draft => ({
  type,
  meal,
  preset: null,
  text: '',
});

/** The meal that a time of day suggests, `HH:MM` on the nursery's clock. */
export const mealAt = (time: string): Meal =>
  time < '10:30' ? 'BREAKFAST' : time < '14:30' ? 'LUNCH' : 'SNACK';

/** Null until everything the type needs is chosen. */
export function payloadOf({ type, meal, preset, text }: Draft): Payload | null {
  const words = text.trim();
  if (type === 'NOTE') return words ? { text: words } : null;
  if (type === 'NAP' || preset === null) return null;
  switch (type) {
    case 'MEAL':
      return { meal, amount_eaten: preset, ...(words ? { items: words } : {}) };
    case 'DIAPER':
      return { kind: preset };
    case 'MOOD':
      return { mood: preset };
    case 'LEARNING':
      return { area: preset, ...(words ? { text: words } : {}) };
  }
}

/** The choices behind an entry, to correct it. */
export function draftFrom(type: QuickType, payload: Payload): Draft {
  const find = <T extends string>(values: readonly T[], value: unknown) =>
    values.find((entry) => entry === value);
  const text = payload.items ?? payload.text;
  return {
    type,
    meal: find(MEALS, payload.meal) ?? 'LUNCH',
    preset:
      find<string>(
        hasPresets(type) ? PRESETS[type] : [],
        payload.amount_eaten ?? payload.kind ?? payload.mood ?? payload.area,
      ) ?? null,
    text: typeof text === 'string' ? text : '',
  };
}

type SyncEvent = RequestBodyOf<'/activity-entries/sync', 'post'>['events'][number];

/** One entry as the queue keeps it. The queue adds who, when and the id. */
export const eventFor = (childId: string, type: QuickType, payload: Payload) =>
  ({
    child_id: childId,
    type,
    payload: payload as SyncEvent['payload'],
    payload_version: ACTIVITY_PAYLOAD_VERSION[type],
  }) satisfies Partial<SyncEvent>;
