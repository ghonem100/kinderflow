import { WifiOff } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { directionOf } from '@kf/i18n';
import { ReloadButton } from './reload-button';

/**
 * Shown by the service worker for a page it has not stored. It is saved once at
 * install, before the language is known, so it speaks both.
 */
export default async function OfflinePage() {
  const messages = await Promise.all(
    (['ar', 'en'] as const).map(async (locale) => ({
      locale,
      t: await getTranslations({ locale, namespace: 'offline' }),
    })),
  );
  return (
    <main className="mx-auto flex min-h-dvh max-w-form flex-col items-center justify-center gap-8 p-6 text-center">
      <WifiOff aria-hidden className="size-8 text-warning-600" />
      {messages.map(({ locale, t }) => (
        <section key={locale} lang={locale} dir={directionOf(locale)}>
          <h1 className="text-h2 font-semibold">{t('title')}</h1>
          <p className="mt-2 text-secondary">{t('body')}</p>
          <ReloadButton label={t('retry')} />
        </section>
      ))}
    </main>
  );
}
