'use client';

import { MEALS } from '@kf/contracts';
import { STATUS } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { PRESETS, type Payload, type PresetType } from '@/lib/activity/entry';
import { isolate } from '@/lib/isolate';

/** The clock comes from the caller: a parent has no roster to read the time zone from. */
type Clock = (moment: string) => string;

export interface Description {
  readonly title: string;
  /** The words a teacher typed. They may be in either language. */
  readonly words: string | null;
}

const known = <T extends string>(values: readonly T[], value: unknown): T | null =>
  values.find((entry) => entry === value) ?? null;

/** An entry in one line, the same for the teacher and the parent. */
export function useDescribe(clock: Clock): (type: string, payload: Payload) => Description {
  const t = useTranslations('activity');
  const locale = useLocale();

  return (type, payload) => {
    const label = (STATUS.ActivityType as Record<string, { ar: string; en: string } | undefined>)[
      type
    ];
    // API Contract §3.1: a server newer than this client may send a new type or value.
    const plain = label?.[locale] ?? type;
    const words = [payload.items, payload.text].find((value) => typeof value === 'string') as
      string | undefined;
    const preset = (of: PresetType, value: unknown) => known<string>(PRESETS[of], value);
    const title = (() => {
      switch (type) {
        case 'MEAL': {
          const meal = known(MEALS, payload.meal);
          const amount = known(PRESETS.MEAL, payload.amount_eaten);
          return [meal ? t(`meal.${meal}`) : plain, amount && t(`ate.${amount}`)];
        }
        case 'NAP': {
          const { started_at: from, ended_at: to } = payload;
          return [
            plain,
            typeof from === 'string' && typeof to === 'string'
              ? t('napTimes', { from: clock(from), to: clock(to) })
              : null,
          ];
        }
        case 'DIAPER':
          return [plain, preset('DIAPER', payload.kind) && t(`preset.${payload.kind as 'WET'}`)];
        case 'MOOD':
          return [plain, preset('MOOD', payload.mood) && t(`preset.${payload.mood as 'HAPPY'}`)];
        case 'LEARNING':
          return [plain, preset('LEARNING', payload.area) && t(`preset.${payload.area as 'ART'}`)];
        case 'MEDICATION_ADMIN':
          return [
            plain,
            ...[payload.medication_name, payload.dose]
              .filter((value) => typeof value === 'string')
              .map(isolate),
          ];
        default:
          return [plain];
      }
    })();
    return {
      title: title.filter(Boolean).join(t('separator')),
      words: words ?? null,
    };
  };
}
