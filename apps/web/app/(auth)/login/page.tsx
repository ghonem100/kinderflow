import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { LoginPanel } from './login-panel';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth'))('title') };
}

export default function LoginPage() {
  const t = useTranslations('auth');
  return (
    <>
      <h1 className="mb-6 text-h1 font-semibold">{t('title')}</h1>
      <Suspense>
        <LoginPanel />
      </Suspense>
    </>
  );
}
