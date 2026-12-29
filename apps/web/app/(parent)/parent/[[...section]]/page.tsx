import { AnnouncementSection } from '@/components/announcements/announcements';
import { BillingSection } from '@/components/billing/billing';
import { Children } from '@/components/children/children';
import { Family } from '@/components/family/family';
import { IncidentSection } from '@/components/incidents/incidents';
import { MessageSection } from '@/components/messages/messages';
import { Inbox } from '@/components/notifications/inbox';
import { Preferences } from '@/components/notifications/preferences-section';
import { SectionPage } from '@/components/section-page';
import { requirePage } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section, record } = await requirePage('parent', params);
  if (section === 'payments' || section === 'invoices') {
    return <BillingSection surface="parent" section={section} record={record} />;
  }
  if (section === 'incidents') return <IncidentSection surface="parent" record={record} />;
  if (section === 'inbox') return <Inbox surface="parent" />;
  if (section === 'preferences') return <Preferences surface="parent" />;
  if (section === 'messages') return <MessageSection surface="parent" record={record} />;
  if (section === 'announcements') {
    return <AnnouncementSection surface="parent" record={record} />;
  }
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
