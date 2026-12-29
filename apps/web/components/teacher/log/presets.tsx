'use client';

import { Input, STATUS, Textarea, cn } from '@kf/ui';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { MEALS } from '@kf/contracts';
import { PRESETS, QUICK_TYPES, hasPresets, type Draft, type QuickType } from '@/lib/activity/entry';

const MAX_WORDS = { MEAL: 200, LEARNING: 500, NOTE: 500 } as const;

export const takesWords = (type: QuickType): type is 'MEAL' | 'LEARNING' =>
  type === 'MEAL' || type === 'LEARNING';

function Choice({
  chosen,
  onChoose,
  className,
  children,
}: {
  chosen: boolean;
  onChoose: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      className={cn(
        'focus-ring flex min-h-touch-lg min-w-0 items-center justify-center rounded-md border px-1 text-center font-medium active:bg-sunken',
        chosen ? 'border-primary-600 bg-primary-600 text-inverse' : 'border-strong bg-surface',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function TypeRow({
  value,
  onChange,
}: {
  value: QuickType;
  onChange: (type: QuickType) => void;
}) {
  const t = useTranslations('log');
  return (
    <div role="group" aria-label={t('type')} className="grid grid-cols-6 gap-1">
      {QUICK_TYPES.map((type) => {
        const { icon: Icon } = STATUS.ActivityType[type];
        return (
          <Choice
            key={type}
            chosen={type === value}
            onChoose={() => onChange(type)}
            className="flex-col gap-1 text-caption"
          >
            <Icon aria-hidden className="size-5" />
            {t(`types.${type}`)}
          </Choice>
        );
      })}
    </div>
  );
}

/** What was chosen for the entry itself. Everything but the children. */
export function Presets({
  draft,
  words,
  onChange,
}: {
  draft: Draft;
  /** Shows the optional line of text. */
  words: boolean;
  onChange: (draft: Draft) => void;
}) {
  const t = useTranslations('log');
  const labels = useTranslations('activity');
  const { type, preset, meal, text } = draft;
  const typed = {
    value: text,
    onChange: ({ target }: { target: { value: string } }) =>
      onChange({ ...draft, text: target.value }),
  };

  if (type === 'NOTE') {
    return <Textarea label={t('note')} rows={2} maxLength={MAX_WORDS.NOTE} {...typed} />;
  }
  if (!hasPresets(type)) return null;
  const options: readonly string[] = PRESETS[type];
  return (
    <>
      {type === 'MEAL' ? (
        <div role="group" aria-label={t('whichMeal')} className="grid grid-cols-3 gap-2">
          {MEALS.map((entry) => (
            <Choice
              key={entry}
              chosen={entry === meal}
              onChoose={() => onChange({ ...draft, meal: entry })}
            >
              {labels(`meal.${entry}`)}
            </Choice>
          ))}
        </div>
      ) : null}
      <div
        role="group"
        aria-label={t(`ask.${type}`)}
        className={cn('grid gap-2', options.length === 5 ? 'grid-cols-5' : 'grid-cols-4')}
      >
        {options.map((option) => (
          <Choice
            key={option}
            chosen={option === preset}
            onChoose={() => onChange({ ...draft, preset: option })}
            className="text-body-sm"
          >
            {labels(`preset.${option as 'ALL'}`)}
          </Choice>
        ))}
      </div>
      {takesWords(type) && (words || text) ? (
        <Input
          label={t(type === 'MEAL' ? 'mealWords' : 'learningWords')}
          maxLength={MAX_WORDS[type]}
          {...typed}
        />
      ) : null}
    </>
  );
}
