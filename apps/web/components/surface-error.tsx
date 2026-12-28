'use client';

import { Button } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { traceIdOf } from '@/lib/trace';

export interface ErrorBoundaryProps {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}

/** Design §16: persistent failure shows an error card with the trace id. */
export function SurfaceError({ error, reset }: ErrorBoundaryProps) {
  const t = useTranslations('error');
  const [traceId] = useState(() => traceIdOf(error));
  useEffect(() => {
    console.error(`[${traceId}]`, error);
  }, [error, traceId]);

  return (
    <section
      role="alert"
      className="mx-auto w-full max-w-form rounded-md border border-default bg-surface p-6 shadow-1"
    >
      <h1 className="text-h2 font-semibold">{t('title')}</h1>
      <p className="mt-2 text-secondary">{t('body')}</p>
      <p className="mt-3">
        <code
          dir="ltr"
          data-testid="trace-id"
          className="select-all rounded-sm bg-sunken px-2 py-1"
        >
          {traceId}
        </code>
      </p>
      <Button onClick={reset} className="mt-6">
        {t('retry')}
      </Button>
    </section>
  );
}
