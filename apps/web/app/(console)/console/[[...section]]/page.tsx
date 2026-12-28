import { Admission } from '@/components/admission/admission';
import { Children } from '@/components/children/children';
import { SectionPage } from '@/components/section-page';
import { requirePage } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section, record } = await requirePage('console', params);
  if (section === 'admissions') return <Admission />;
  return section === 'children' ? (
    <Children surface="console" record={record} />
  ) : (
    <SectionPage section={section} />
  );
}
