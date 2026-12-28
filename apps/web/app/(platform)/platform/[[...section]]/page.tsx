import { SectionPage } from '@/components/section-page';
import { requireSection } from '@/lib/require-access';
import { Tenants } from './tenants';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const section = await requireSection('platform', params);
  return section === 'tenants' ? <Tenants /> : <SectionPage section={section} />;
}
