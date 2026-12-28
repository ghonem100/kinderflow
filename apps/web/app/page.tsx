import { useTranslations } from 'next-intl';
import { LocaleSwitch } from '@/components/locale-switch';

/** Signed-out landing. Sign-in arrives with KF-S1; a signed-in role is redirected. */
export default function Home() {
  const t = useTranslations('home');
  return (
    <main className="mx-auto flex min-h-dvh max-w-form flex-col justify-center p-4">
      <h1 className="text-display font-bold text-primary-600">KinderFlow</h1>
      <p className="mt-3 text-secondary">{t('body')}</p>
      <div className="-mx-3 mt-6">
        <LocaleSwitch />
      </div>
    </main>
  );
}
