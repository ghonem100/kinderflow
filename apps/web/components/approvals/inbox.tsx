'use client';

import { Skeleton } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ReactNode } from 'react';
import { AnnouncementCard } from '@/components/announcements/list';
import { AmendmentRequest } from '@/components/attendance/manager/requests';
import { WaitingEvent } from '@/components/attendance/manager/review';
import { PickupRequest } from '@/components/children/approvals';
import { MedicationRequest } from '@/components/children/medications';
import { IncidentCard } from '@/components/incidents/parts';
import { PagedList } from '@/components/paged-list';
import { useApprovals, waitingIn, type ApprovalKind } from './data';
import { ApprovalSummary } from './summary';

/** Everything that waits for the branch manager, in one place (KF-S7-FE-004). */
export function ApprovalInbox() {
  const t = useTranslations();
  const title = useRef<HTMLHeadingElement>(null);
  const approvals = useApprovals();
  const waiting = waitingIn(approvals);
  const total = waiting.reduce((sum, { count }) => sum + (count ?? 0), 0);
  const known = waiting.every(({ count }) => count !== null);

  // The last entry of a kind takes its whole section, and the focus, with it.
  const before = useRef(total);
  useEffect(() => {
    if (total < before.current && document.activeElement === document.body) title.current?.focus();
    before.current = total;
  }, [total]);

  // The sections arrive after the page, so the browser could not go to the one in the address.
  const arrived = useRef(false);
  useEffect(() => {
    if (!known || arrived.current) return;
    arrived.current = true;
    const kind = window.location.hash.slice(1);
    if (kind) document.getElementById(kind)?.scrollIntoView();
  }, [known]);

  /** Only what waits takes room, and a list that could not be read. */
  const section = (kind: ApprovalKind, list: ReactNode) => {
    const state = waiting.find((entry) => entry.kind === kind);
    return !state?.count && !state?.failed ? null : (
      <section aria-labelledby={kind} className="mt-8">
        <h2 id={kind} className="scroll-mt-16 text-h2 font-semibold">
          {t(`approvals.kinds.${kind}`)}
        </h2>
        <p className="mt-1 mb-4 text-secondary">{t(`approvals.intros.${kind}`)}</p>
        {list}
      </section>
    );
  };

  return (
    <>
      <h1 ref={title} tabIndex={-1} className="mb-6 text-h1 font-semibold outline-none">
        {t('sections.approvals')}
      </h1>
      <ApprovalSummary waiting={waiting} />
      {known ? (
        total === 0 ? (
          <p className="text-secondary">{t('approvals.empty')}</p>
        ) : null
      ) : waiting.some(({ failed }) => failed) ? null : (
        <Skeleton className="mt-8 h-kiosk-action w-full" />
      )}
      {section(
        'attendance',
        <PagedList query={approvals.attendance} empty={null}>
          {(item) => <WaitingEvent key={item.event.id} item={item} />}
        </PagedList>,
      )}
      {section(
        'incidents',
        <PagedList query={approvals.incidents} empty={null}>
          {(incident) => <IncidentCard key={incident.id} incident={incident} />}
        </PagedList>,
      )}
      {section(
        'medicines',
        <PagedList query={approvals.medicines} empty={null}>
          {(row) => <MedicationRequest key={row.id} authorization={row} />}
        </PagedList>,
      )}
      {section(
        'pickups',
        <PagedList query={approvals.pickups} empty={null}>
          {(item) => <PickupRequest key={item.pickup.id} item={item} />}
        </PagedList>,
      )}
      {section(
        'amendments',
        <PagedList query={approvals.amendments} empty={null}>
          {(item) => <AmendmentRequest key={item.amendment.id} item={item} />}
        </PagedList>,
      )}
      {section(
        'announcements',
        <PagedList query={approvals.announcements} empty={null}>
          {(row) => <AnnouncementCard key={row.id} announcement={row} />}
        </PagedList>,
      )}
    </>
  );
}
