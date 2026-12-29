import { AnnouncementSection } from '@/components/announcements/announcements';
import { Children } from '@/components/children/children';
import { IncidentSection } from '@/components/incidents/incidents';
import { MessageSection } from '@/components/messages/messages';
import { Inbox } from '@/components/notifications/inbox';
import { Preferences } from '@/components/notifications/preferences-section';
import { Reports } from '@/components/reports/reports';
import { QuickLog } from '@/components/teacher/log/quick-log';
import { Today } from '@/components/teacher/today';
import { SectionPage } from '@/components/section-page';
import { requirePage } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section, record } = await requirePage('teacher', params);
  if (section === 'today') return <Today />;
  if (section === 'incidents') return <IncidentSection surface="teacher" record={record} />;
  if (section === 'inbox') return <Inbox surface="teacher" />;
  if (section === 'preferences') return <Preferences surface="teacher" />;
  if (section === 'messages') return <MessageSection surface="teacher" record={record} />;
  if (section === 'announcements') {
    return <AnnouncementSection surface="teacher" record={record} />;
  }
  if (section === 'log') return <QuickLog />;
  if (section === 'reports') return <Reports surface="teacher" record={record} />;
  return section === 'children' ? (
    <Children surface="teacher" record={record} />
  ) : (
    <SectionPage section={section} />
  );
}
