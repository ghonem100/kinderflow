import { cookies } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { Plan } from './plan';

/** The owner's plan and how much of it is used. Only the platform's staff change it. */
export async function SubscriptionSection() {
  const t = await getTranslations('sections');
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface="console" roles={roles}>
      <h1 className="mb-6 text-h1 font-semibold">{t('subscription')}</h1>
      <Plan />
    </ViewerProvider>
  );
}
