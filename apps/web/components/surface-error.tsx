'use client';

import { useEffect, useState } from 'react';
import { traceIdOf } from '@/lib/trace';

export interface ErrorBoundaryProps {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}

/** Design §16: persistent failure shows an error card with the trace id. */
export function SurfaceError({ error, reset }: ErrorBoundaryProps) {
  const [traceId] = useState(() => traceIdOf(error));
  useEffect(() => {
    console.error(`[${traceId}]`, error);
  }, [error, traceId]);

  return (
    <section
      role="alert"
      className="mx-auto w-full max-w-form rounded-md border border-default bg-surface p-6 shadow-1"
    >
      <h1 className="text-h2 font-semibold">حدث خطأ غير متوقع</h1>
      <p className="mt-2 text-secondary">
        حاول مرة أخرى. إذا تكرر الخطأ، أرسل هذا الرمز إلى الدعم:
      </p>
      <p className="mt-3">
        <code
          dir="ltr"
          data-testid="trace-id"
          className="select-all rounded-sm bg-sunken px-2 py-1"
        >
          {traceId}
        </code>
      </p>
      <button
        type="button"
        onClick={reset}
        className="focus-ring mt-6 min-h-touch rounded-md bg-primary-600 px-5 font-medium text-inverse hover:bg-primary-700"
      >
        إعادة المحاولة
      </button>
    </section>
  );
}
