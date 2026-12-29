import { cookies } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { AiSettings } from './ai';
import { AnalyticsSettings } from './analytics';
import { BillingSettings } from './billing';

/** The nursery's own settings. Each part is a card, so that others can join. */
export async function Settings() {
  const t = await getTranslations('sections');
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface="console" roles={roles}>
      <h1 className="mb-6 text-h1 font-semibold">{t('settings')}</h1>
      <div className="flex flex-col gap-6">
        <BillingSettings />
        <AnalyticsSettings />
        <AiSettings />
      </div>
    </ViewerProvider>
  );
}
