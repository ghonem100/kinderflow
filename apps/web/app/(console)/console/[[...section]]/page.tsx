import { AnnouncementSection } from '@/components/announcements/announcements';
import { Admission } from '@/components/admission/admission';
import { Analytics } from '@/components/analytics/analytics';
import { Approvals } from '@/components/approvals/approvals';
import { ManagerAttendance } from '@/components/attendance/manager/manager';
import { AuditLog } from '@/components/audit/audit';
import { BILLING_SECTIONS, BillingSection } from '@/components/billing/billing';
import { Children } from '@/components/children/children';
import { Dashboard } from '@/components/dashboard/dashboard';
import { Exports } from '@/components/exports/exports';
import { Imports } from '@/components/imports/imports';
import { IncidentSection } from '@/components/incidents/incidents';
import { MessageSection } from '@/components/messages/messages';
import { Inbox } from '@/components/notifications/inbox';
import { Preferences } from '@/components/notifications/preferences-section';
import { Settings } from '@/components/settings/settings';
import { Places } from '@/components/places/places';
import { Reports } from '@/components/reports/reports';
import { SectionPage } from '@/components/section-page';
import { StaffSection } from '@/components/staff/staff';
import { SubscriptionSection } from '@/components/subscription/subscription';
import { requirePage } from '@/lib/require-access';

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section, record } = await requirePage('console', params);
  if (BILLING_SECTIONS.includes(section)) {
    return <BillingSection surface="console" section={section} record={record} />;
  }
  if (section === 'dashboard') return <Dashboard />;
  if (section === 'admissions') return <Admission />;
  if (section === 'import') return <Imports />;
  if (section === 'attendance') return <ManagerAttendance />;
  if (section === 'incidents') return <IncidentSection surface="console" record={record} />;
  if (section === 'inbox') return <Inbox surface="console" />;
  if (section === 'preferences') return <Preferences surface="console" />;
  if (section === 'settings') return <Settings />;
  if (section === 'messages') return <MessageSection surface="console" record={record} />;
  if (section === 'announcements') {
    return <AnnouncementSection surface="console" record={record} />;
  }
  if (section === 'reports') return <Reports surface="console" record={record} />;
  if (section === 'audit') return <AuditLog />;
  if (section === 'analytics') return <Analytics />;
  if (section === 'exports') return <Exports />;
  if (section === 'branches' || section === 'classrooms') {
    return <Places section={section} record={record} />;
  }
  if (section === 'staff') return <StaffSection record={record} />;
  if (section === 'subscription') return <SubscriptionSection />;
  if (section === 'approvals') return <Approvals />;
  return section === 'children' ? (
    <Children surface="console" record={record} />
  ) : (
    <SectionPage section={section} />
  );
}
