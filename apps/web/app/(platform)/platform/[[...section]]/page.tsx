import { SectionPage } from '@/components/section-page';
import { requireSection } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  return <SectionPage section={await requireSection('platform', params)} />;
}
