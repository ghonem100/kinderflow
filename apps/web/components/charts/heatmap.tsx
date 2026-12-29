'use client';

import { formatDay, formatDayShort, formatNumber, formatWeekday } from '@kf/i18n';
import { cn } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import type { PointerEvent } from 'react';
import { useCursor } from './cursor';
import { Tooltip } from './figure';
import { TIME_AXIS } from './scale';

export interface HeatDay {
  readonly date: string;
  /** Basis points. Null when the nursery was closed. */
  readonly value: number | null;
  readonly detail: string;
}

/** From, and the look. Light to dark in one hue; every cell also says its figure. */
const STEPS = [
  { from: 9_000, look: 'bg-primary-600 text-inverse' },
  { from: 8_000, look: 'bg-primary-600/55 text-primary' },
  { from: 7_000, look: 'bg-primary-600/35 text-primary' },
  { from: 6_000, look: 'bg-primary-600/20 text-primary' },
  { from: 0, look: 'bg-primary-600/10 text-primary' },
] as const;
const lookOf = (value: number) => STEPS.find(({ from }) => value >= from)?.look;

const DAY_MS = 86_400_000;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
/** The week starts on Sunday, the first working day in Egypt. */
const weekdayOf = (date: string) => new Date(at(date)).getUTCDay();
const weekdays = Array.from({ length: 7 }, (_, index) =>
  // 4 January 2026 is a Sunday.
  new Date(at('2026-01-04') + index * DAY_MS).toISOString().slice(0, 10),
);

/** A calendar with a column for each week and a row for each weekday (Design §10). */
export function Heatmap({ days, summary }: { days: readonly HeatDay[]; summary: string }) {
  const locale = useLocale();
  const t = useTranslations('charts');
  const textDirection = locale === 'ar' ? 'rtl' : 'ltr';
  const { index, handlers } = useCursor(days.length, (event: PointerEvent<HTMLElement>) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-day]');
    return cell ? Number(cell.dataset['day']) : null;
  });
  const [first] = days;
  if (!first) return null;
  const lead = weekdayOf(first.date);
  const columnOf = (position: number) => Math.floor((position + lead) / 7);
  const weeks = columnOf(days.length - 1) + 1;
  const day = index === null ? undefined : days[index];
  const percent = (value: number) => formatNumber(Math.round(value / 100), locale);
  return (
    <div className="flex flex-col gap-4">
      <div dir={TIME_AXIS} className="flex gap-2">
        <div
          aria-hidden
          dir={textDirection}
          className="grid grid-rows-7 gap-px pt-5 text-caption text-secondary"
        >
          {weekdays.map((date) => (
            <span key={date} className="flex h-8 items-center">
              {formatWeekday(date, locale)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div aria-hidden className="relative h-5 text-caption text-secondary">
            {Array.from({ length: weeks }, (_, week) => week)
              .filter((week) => week % Math.ceil(weeks / 5) === 0)
              .map((week) => (
                <div
                  key={week}
                  className="absolute whitespace-nowrap"
                  style={{ insetInlineStart: `${(week / weeks) * 100}%` }}
                >
                  <span dir={textDirection}>
                    {formatDayShort(days[Math.max(0, week * 7 - lead)]?.date ?? first.date, locale)}
                  </span>
                </div>
              ))}
          </div>
          <div
            role="img"
            aria-label={summary}
            tabIndex={0}
            {...handlers}
            className="focus-ring grid grid-flow-col grid-rows-7 gap-px rounded-sm"
            style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}
          >
            {days.map(({ date, value }, position) => (
              <span
                key={date}
                data-day={position}
                className={cn(
                  'tabular flex h-8 items-center justify-center overflow-hidden rounded-sm text-caption',
                  value === null ? 'bg-sunken text-muted' : lookOf(value),
                  position === index && 'outline-2 -outline-offset-2 outline-neutral-500',
                )}
                style={position === 0 ? { gridRowStart: lead + 1 } : undefined}
              >
                {value === null ? '–' : percent(value)}
              </span>
            ))}
          </div>
          {day && index !== null ? (
            <Tooltip
              place={((columnOf(index) + (columnOf(index) / weeks > 0.5 ? 0 : 1)) / weeks) * 100}
            >
              <div dir={textDirection}>
                <p className="font-medium">
                  {formatWeekday(day.date, locale)} {formatDay(day.date, locale)}
                </p>
                <p className="tabular">{day.detail}</p>
              </div>
            </Tooltip>
          ) : null}
        </div>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-secondary">
        {[...STEPS].reverse().map(({ from, look }) => (
          <li key={from} className="flex items-center gap-1">
            <span aria-hidden className={cn('size-3 rounded-sm', look)} />
            {from === 0
              ? t('under', { share: percent(6_000) })
              : t('from', { share: percent(from) })}
          </li>
        ))}
        <li className="flex items-center gap-1">
          <span aria-hidden className="size-3 rounded-sm border border-strong bg-sunken" />
          {t('closed')}
        </li>
      </ul>
    </div>
  );
}
