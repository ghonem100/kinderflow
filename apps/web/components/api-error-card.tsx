'use client';

import { Button } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { errorMessageKey } from '@/lib/api/error';
import type { TracedError } from '@/lib/trace';

interface ApiErrorCardProps {
  readonly error: Error | TracedError;
  readonly onRetry: () => void;
}

/** A failed read, in place of the content it was for (Design §16). */
export function ApiErrorCard({ error, onRetry }: ApiErrorCardProps) {
  const t = useTranslations();
  return (
    <section
      role="alert"
      className="max-w-form rounded-md border border-default bg-surface p-6 shadow-1"
    >
      <p className="font-medium">{t(errorMessageKey(error))}</p>
      {'digest' in error ? (
        <p className="mt-2 text-body-sm text-secondary">
          {t('error.code')}{' '}
          <code dir="ltr" data-testid="trace-id" className="select-all">
            {error.digest}
          </code>
        </p>
      ) : null}
      <Button variant="secondary" className="mt-4" onClick={onRetry}>
        {t('error.retry')}
      </Button>
    </section>
  );
}
