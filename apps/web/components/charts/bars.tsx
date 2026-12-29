import { cn } from '@kf/ui';
import type { ReactNode } from 'react';

interface Bar {
  readonly id: string;
  readonly name: ReactNode;
  readonly value: number | null;
  readonly text: ReactNode;
}

/** One bar for each entry, with its figure beside it. The line across is the target. */
export function Bars({
  rows,
  max,
  target = null,
}: {
  rows: readonly Bar[];
  max: number;
  target?: number | null;
}) {
  const share = (value: number) => `${Math.max(0, Math.min(100, (value / max) * 100))}%`;
  return (
    <ul className="flex flex-col gap-4">
      {rows.map(({ id, name, value, text }) => (
        <li key={id}>
          <div className="mb-1 flex items-baseline justify-between gap-4">
            <span className="min-w-0">{name}</span>
            <span className="tabular shrink-0 font-semibold">{text}</span>
          </div>
          <div aria-hidden className="relative h-3 bg-sunken">
            <div
              className="h-full rounded-e-sm bg-primary-600"
              style={{ inlineSize: share(value ?? 0) }}
            />
            {target === null ? null : (
              <div
                className="absolute -inset-y-1 border-s-2 border-neutral-500"
                style={{ insetInlineStart: share(target) }}
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Light to dark by age, one hue. What is not due yet is no debt, so it is grey. */
export const AGE_LOOKS = [
  'bg-neutral-300',
  'bg-primary-600/30',
  'bg-primary-600/50',
  'bg-primary-600/75',
  'bg-primary-600',
] as const;

/** Parts of a whole in one bar. The list under it names them. */
export function StackedBar({ parts }: { parts: readonly number[] }) {
  const total = parts.reduce((sum, part) => sum + Math.max(0, part), 0);
  return (
    <div aria-hidden className="flex h-8 gap-1 overflow-hidden rounded-sm bg-sunken">
      {parts.map((part, index) =>
        part > 0 ? (
          <div
            key={index}
            className={cn('min-w-1', AGE_LOOKS[index])}
            style={{ flexGrow: part / total, flexBasis: 0 }}
          />
        ) : null,
      )}
    </div>
  );
}
