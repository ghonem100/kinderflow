'use client';

import { cn } from '@kf/ui';
import { useLocale } from 'next-intl';
import { nearest, useCursor } from './cursor';
import { Tooltip } from './figure';
import { TIME_AXIS, heightOf, labelled, pathOf, placeOf, type Scale } from './scale';

export interface Series {
  readonly name: string;
  readonly values: readonly (number | null)[];
}

interface LineChartProps {
  /** One sentence for whoever cannot see the lines. */
  readonly summary: string;
  /** One for each entry: the full name, and the short one for the axis. */
  readonly entries: readonly { readonly label: string; readonly short: string }[];
  /** At most two. Which color a series has follows from its place here. */
  readonly series: readonly Series[];
  readonly scale: Scale;
  readonly format: (value: number) => string;
  readonly tick?: (value: number) => string;
  readonly target?: { readonly label: string; readonly value: number } | null;
  readonly none: string;
}

/** Two hues that stay apart for color-blind eyes; the marks differ in shape as well. */
const LOOKS = [
  { stroke: 'stroke-primary-600', mark: 'rounded-full bg-primary-600' },
  { stroke: 'stroke-secondary-500', mark: 'rounded-none bg-secondary-500' },
] as const;
const lookOf = (index: number) => LOOKS[index] ?? LOOKS[0];

const alone = (values: Series['values'], at: number) =>
  (values[at - 1] ?? null) === null && (values[at + 1] ?? null) === null;

/**
 * Lines over time. Plain SVG that stretches with its box, so nothing has to be
 * measured before the first paint; every text is HTML and keeps its size.
 */
export function LineChart({
  summary,
  entries,
  series,
  scale,
  format,
  tick = format,
  target = null,
  none,
}: LineChartProps) {
  const textDirection = useLocale() === 'ar' ? 'rtl' : 'ltr';
  const count = entries.length;
  const { index, handlers } = useCursor(count, (event) => nearest(event, count));
  const place = index === null ? 0 : placeOf(index, count);
  return (
    <div>
      {series.length > 1 || target ? (
        <ul className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-body-sm">
          {series.map(({ name }, position) => (
            <li key={name} className="flex items-center gap-2">
              <span aria-hidden className={cn('size-3', lookOf(position).mark)} />
              {name}
            </li>
          ))}
          {target ? (
            <li className="flex items-center gap-2 text-secondary">
              <span aria-hidden className="w-6 border-t-2 border-dashed border-neutral-500" />
              {target.label}
            </li>
          ) : null}
        </ul>
      ) : null}
      <div dir={TIME_AXIS} className="flex gap-3 pt-2 pe-5">
        <div
          aria-hidden
          className="tabular flex h-kiosk-photo flex-col-reverse justify-between text-end text-caption text-secondary"
        >
          {scale.ticks.map((value) => (
            <span
              key={value}
              dir={textDirection}
              className="flex h-0 items-center justify-end whitespace-nowrap"
            >
              {tick(value)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div
            role="img"
            aria-label={summary}
            tabIndex={0}
            {...handlers}
            className="focus-ring relative h-kiosk-photo touch-pan-y rounded-sm"
          >
            <svg
              aria-hidden
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 size-full overflow-visible fill-none"
            >
              {scale.ticks.map((value) => (
                <line
                  key={value}
                  x1="0"
                  x2="100"
                  y1={100 - heightOf(value, scale)}
                  y2={100 - heightOf(value, scale)}
                  vectorEffect="non-scaling-stroke"
                  className={value === 0 ? 'stroke-neutral-400' : 'stroke-neutral-400/30'}
                />
              ))}
              {target ? (
                <line
                  x1="0"
                  x2="100"
                  y1={100 - heightOf(target.value, scale)}
                  y2={100 - heightOf(target.value, scale)}
                  strokeDasharray="4 4"
                  vectorEffect="non-scaling-stroke"
                  className="stroke-neutral-500"
                />
              ) : null}
              {series.map(({ name, values }, position) => (
                <path
                  key={name}
                  d={pathOf(values, scale)}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  className={lookOf(position).stroke}
                />
              ))}
              {index === null ? null : (
                <line
                  x1={place}
                  x2={place}
                  y1="0"
                  y2="100"
                  vectorEffect="non-scaling-stroke"
                  className="stroke-neutral-500"
                />
              )}
            </svg>
            {/* Few entries show their own marks; many would be a string of beads. One without a
                neighbour has no line to be seen by, such as the first day of a nursery. */}
            {series.flatMap(({ name, values }, position) =>
              values.map((value, entry) =>
                value !== null && (count <= 12 || entry === index || alone(values, entry)) ? (
                  <span
                    key={`${name}-${entry}`}
                    aria-hidden
                    className={cn(
                      'pointer-events-none absolute size-2 -translate-x-1/2 translate-y-1/2',
                      lookOf(position).mark,
                    )}
                    style={{
                      insetInlineStart: `${placeOf(entry, count)}%`,
                      insetBlockEnd: `${heightOf(value, scale)}%`,
                    }}
                  />
                ) : null,
              ),
            )}
          </div>
          {index === null ? null : (
            <Tooltip place={place}>
              <div dir={textDirection}>
                <p className="font-medium">{entries[index]?.label}</p>
                {series.map(({ name, values }, position) => {
                  const value = values[index] ?? null;
                  return (
                    <p key={name} className="flex items-center gap-2">
                      {series.length > 1 ? (
                        <>
                          <span aria-hidden className={cn('size-2', lookOf(position).mark)} />
                          <span className="text-secondary">{name}</span>
                        </>
                      ) : null}
                      <span className="tabular font-semibold">
                        {value === null ? none : format(value)}
                      </span>
                    </p>
                  );
                })}
              </div>
            </Tooltip>
          )}
          <div aria-hidden className="relative mt-2 h-5 text-caption text-secondary">
            {labelled(count).map((entry) => (
              <div
                key={entry}
                className="absolute -translate-x-1/2 whitespace-nowrap"
                style={{ insetInlineStart: `${placeOf(entry, count)}%` }}
              >
                <span dir={textDirection}>{entries[entry]?.short}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The shape of a KPI over its range. The card says the figures, so this says nothing. */
export function Sparkline({ values }: { values: readonly (number | null)[] }) {
  const known = values.filter((value) => value !== null);
  if (known.length < 2) return <div className="h-8" />;
  const [min, max] = [Math.min(...known), Math.max(...known)];
  // A flat line runs through the middle.
  const scale = max > min ? { min, max, ticks: [] } : { min: min - 1, max: max + 1, ticks: [] };
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className={cn('h-8 w-full overflow-visible fill-none', TIME_AXIS === 'rtl' && '-scale-x-100')}
    >
      <path
        d={pathOf(values, scale)}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        className="stroke-primary-600"
      />
    </svg>
  );
}
