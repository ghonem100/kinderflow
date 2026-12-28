import { useTranslations } from 'next-intl';
import Link from 'next/link';

/** One page for "does not exist" and "not yours" (Design §16). */
export default function NotFound() {
  const t = useTranslations('notFound');
  return (
    <main className="mx-auto flex min-h-dvh max-w-form flex-col justify-center p-4">
      <h1 className="text-h1 font-semibold">{t('title')}</h1>
      <p className="mt-2 text-secondary">{t('body')}</p>
      <Link href="/" className="focus-ring mt-6 rounded-sm font-medium text-primary-600 underline">
        {t('home')}
      </Link>
    </main>
  );
}
