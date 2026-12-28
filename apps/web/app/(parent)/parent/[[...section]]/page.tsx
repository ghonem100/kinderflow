import { Children } from '@/components/children/children';
import { SectionPage } from '@/components/section-page';
import { requirePage } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section, record } = await requirePage('parent', params);
  // "More" holds the family's children until other entries join them.
  return section === 'children' || section === 'more' ? (
    <Children surface="parent" record={record} />
  ) : (
    <SectionPage section={section} />
  );
}
