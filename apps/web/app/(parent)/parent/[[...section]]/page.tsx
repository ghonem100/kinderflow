import { Children } from '@/components/children/children';
import { Family } from '@/components/family/family';
import { IncidentSection } from '@/components/incidents/incidents';
import { Inbox } from '@/components/notifications/inbox';
import { SectionPage } from '@/components/section-page';
import { requirePage } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section, record } = await requirePage('parent', params);
  if (section === 'incidents') return <IncidentSection surface="parent" record={record} />;
  if (section === 'inbox') return <Inbox surface="parent" />;
  if (section === 'feed' || section === 'reports') {
    return <Family section={section} childId={record} />;
  }
  // "More" holds the family's children until other entries join them.
  return section === 'children' || section === 'more' ? (
    <Children surface="parent" record={record} />
  ) : (
    <SectionPage section={section} />
  );
}
