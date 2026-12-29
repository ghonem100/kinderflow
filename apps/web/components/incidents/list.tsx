'use client';

import { Button } from '@kf/ui';
import { Plus, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { PagedList } from '@/components/paged-list';
import { useViewer } from '@/components/roles';
import { Tabs } from '@/components/tabs';
import { recordHref } from '@/lib/surfaces';
import { useIncidents, type IncidentFilter } from './data';
import { FileIncident } from './file-form';
import { IncidentCard } from './parts';

const TABS = {
  waiting: { 'filter[waiting]': true },
  unconfirmed: { 'filter[unacknowledged]': true },
  all: {},
} as const satisfies Record<string, IncidentFilter>;

/** The incidents a person may see. Whoever answers for a branch starts with those that wait. */
export function Incidents() {
  const t = useTranslations();
  const { can, is } = useViewer();
  const reviews = can('incident:approve') || is('OWNER');
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.incidents')}</h1>
        <NewIncident />
      </div>
      {reviews ? (
        <Tabs
          label={t('sections.incidents')}
          tabs={(['waiting', 'unconfirmed', 'all'] as const).map((id) => ({
            id,
            label: t(`incidents.tabs.${id}`),
          }))}
        >
          {(tab) => <List key={tab} filter={TABS[tab]} empty={t(`incidents.empty.${tab}`)} />}
        </Tabs>
      ) : (
        <List filter={{}} empty={t('incidents.empty.all')} />
      )}
    </>
  );
}

/** The incidents in a child's record, where they stay (BRD §6.8). */
export function ChildIncidents({
  child,
}: {
  child: { readonly id: string; readonly name: { readonly ar: string; readonly en: string } };
}) {
  const t = useTranslations('incidents');
  return (
    <>
      <div className="mb-4">
        <NewIncident child={child} />
      </div>
      <List filter={{ 'filter[child_id]': child.id }} empty={t('empty.child')} />
    </>
  );
}

function List({ filter, empty }: { filter: IncidentFilter; empty: string }) {
  const query = useIncidents(filter);
  return (
    <PagedList query={query} empty={empty}>
      {(incident) => <IncidentCard key={incident.id} incident={incident} />}
    </PagedList>
  );
}

function NewIncident({ child }: { child?: Parameters<typeof FileIncident>[0]['child'] }) {
  const t = useTranslations('incidents');
  const { can } = useViewer();
  const [open, setOpen] = useState(false);
  if (!can('incident:create')) return null;
  return (
    <>
      <Button icon={<Plus />} onClick={() => setOpen(true)}>
        {t('file')}
      </Button>
      {open ? <FileIncident child={child} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** On top of the family's feed until a guardian confirms: this must not be missed (BR-14). */
export function UnconfirmedIncidents({ childId }: { childId: string }) {
  const t = useTranslations('incidents');
  const locale = useLocale();
  const { data } = useIncidents({ 'filter[child_id]': childId, 'filter[unacknowledged]': true });
  const rows = data?.pages.flatMap((page) => page.data) ?? [];
  if (rows.length === 0) return null;
  return (
    <ul aria-label={t('tabs.unconfirmed')} className="mb-6 flex flex-col gap-3">
      {rows.map(({ id, child, type, severity }) => (
        <li
          key={id}
          className={`relative flex items-start gap-3 rounded-lg p-4 ${severity === 'SERIOUS' ? 'bg-danger-100' : 'bg-warning-100'}`}
        >
          <TriangleAlert
            aria-hidden
            className={`mt-1 size-5 shrink-0 ${severity === 'SERIOUS' ? 'text-danger-600' : 'text-warning-600'}`}
          />
          <div className="min-w-0">
            <p className="font-medium">
              {t(`types.${type}`)}: <bdi>{child.name[locale]}</bdi>
            </p>
            <Link
              href={recordHref('parent', 'incidents', id)}
              className="focus-ring rounded-sm font-medium text-primary-600 underline underline-offset-4 after:absolute after:inset-0"
            >
              {t('readAndConfirm')}
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}
