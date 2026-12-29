'use client';

import { Button, cn } from '@kf/ui';
import { ChartColumn, Table2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

interface FigureProps {
  readonly id?: string;
  readonly title: string;
  readonly note?: ReactNode;
  /** The same figures as a table: for a screen reader, and for whoever wants them exact. */
  readonly table: ReactNode;
  readonly footer?: ReactNode;
  readonly className?: string;
  readonly children: ReactNode;
}

/** A chart, and the button that turns it into its table (Design §13 and §19). */
export function Figure({ id, title, note, table, footer, className, children }: FigureProps) {
  const t = useTranslations('charts');
  const [asTable, setAsTable] = useState(false);
  return (
    <section
      id={id}
      aria-label={title}
      className={cn(
        'flex min-w-0 scroll-mt-16 flex-col gap-4 rounded-lg border border-default bg-surface p-4 shadow-1',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-h3 font-semibold">{title}</h2>
          {note ? <p className="mt-1 text-body-sm text-secondary">{note}</p> : null}
        </div>
        <Button
          variant="ghost"
          icon={asTable ? <ChartColumn /> : <Table2 />}
          onClick={() => setAsTable(!asTable)}
          className="shrink-0"
        >
          {t(asTable ? 'asChart' : 'asTable')}
          <span className="sr-only">: {title}</span>
        </Button>
      </div>
      {asTable ? table : children}
      {footer}
    </section>
  );
}

/** What a chart says about the entry under the cursor. It sits at the side with more room. */
export function Tooltip({ place, children }: { place: number; children: ReactNode }) {
  return (
    <div
      role="status"
      className={cn(
        'pointer-events-none absolute top-0 z-10 w-max max-w-full rounded-md border border-default bg-raised px-3 py-2 text-body-sm shadow-2',
        place > 50 ? '-translate-x-full -ms-2' : 'ms-2',
      )}
      style={{ insetInlineStart: `${place}%` }}
    >
      {children}
    </div>
  );
}
