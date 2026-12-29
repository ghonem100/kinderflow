import { useTranslations } from 'next-intl';
import { Health } from '@/components/platform/health';
import { requireSection } from '@/lib/require-access';

function Heading() {
  return <h1 className="text-h1 font-semibold">{useTranslations('sections')('health')}</h1>;
}

export default async function HealthPage() {
  await requireSection('platform', Promise.resolve({ section: ['health'] }));
  return (
    <>
      <Heading />
      <Health />
    </>
  );
}
