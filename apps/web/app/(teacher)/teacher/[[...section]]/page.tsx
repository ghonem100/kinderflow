import { Children } from '@/components/children/children';
import { SectionPage } from '@/components/section-page';
import { requirePage } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section, record } = await requirePage('teacher', params);
  return section === 'children' ? (
    <Children surface="teacher" record={record} />
  ) : (
    <SectionPage section={section} />
  );
}
