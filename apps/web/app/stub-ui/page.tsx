import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import { isStubAuthEnabled } from '@/lib/session';
import { Gallery } from './gallery';

/**
 * Every @kf/ui component in both languages and both themes, on one page. It is
 * the subject of the browser tests for KF-S0-FE-003 and answers 404 unless the
 * development flag is on.
 */
export default async function StubUiPage() {
  await connection();
  if (!isStubAuthEnabled()) notFound();
  return (
    <main className="grid md:grid-cols-2">
      <h1 className="sr-only">Component gallery</h1>
      {(['light', 'dark'] as const).flatMap((theme) =>
        (['ar', 'en'] as const).map((locale) => (
          <Gallery key={`${theme}-${locale}`} theme={theme} locale={locale} />
        )),
      )}
    </main>
  );
}
