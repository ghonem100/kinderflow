import { Children } from '@/components/children/children';
import { Log } from '@/components/teacher/log/log';
import { Today } from '@/components/teacher/today';
import { SectionPage } from '@/components/section-page';
import { requirePage } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section, record } = await requirePage('teacher', params);
  if (section === 'today') return <Today />;
  if (section === 'log') return <Log />;
  return section === 'children' ? (
    <Children surface="teacher" record={record} />
  ) : (
    <SectionPage section={section} />
  );
}
