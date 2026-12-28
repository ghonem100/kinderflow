import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { InvitePanel } from './invite-panel';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth'))('inviteTitle') };
}

export default function Page() {
  const t = useTranslations('auth');
  return (
    <>
      <h1 className="mb-6 text-h1 font-semibold">{t('inviteTitle')}</h1>
      <InvitePanel />
    </>
  );
}
