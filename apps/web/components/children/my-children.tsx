'use client';

import { StatusBadge, cn } from '@kf/ui';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { recordHref } from '@/lib/surfaces';
import { AlertChips } from './alerts';
import { usePlaceOf, type Child } from './data';
import { Avatar } from './media';
import { Loaded } from './section';

/** The API answers a parent with their own children only. */
export function useMyChildren() {
  const api = useApi();
  return useQuery({
    queryKey: queryKey('parent', 'children', {}),
    queryFn: ({ signal }) => api.request('get', '/children', { signal, query: { limit: 100 } }),
    select: ({ data }) => data,
  });
}

export function MyChildren() {
  const t = useTranslations('children');
  const children = useMyChildren();
  return (
    <>
      <h1 className="mb-4 text-h1 font-semibold">{t('mine')}</h1>
      <Loaded query={children}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">{t('emptyFamily')}</p>
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {rows.map((child) => (
                <ChildCard key={child.id} child={child} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function ChildCard({ child }: { child: Child }) {
  const locale = useLocale();
  const { classroom, branch } = usePlaceOf(child);
  return (
    <li className="relative flex items-start gap-4 rounded-md bg-surface p-4 shadow-1">
      <Avatar
        name={child.name[locale]}
        thumb={'photo_thumb_url' in child ? child.photo_thumb_url : null}
        size="lg"
      />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        {/* The whole card opens the record, and the name is what a screen reader hears. */}
        <Link
          href={recordHref('parent', 'children', child.id)}
          className="focus-ring rounded-sm text-h3 font-semibold after:absolute after:inset-0"
        >
          <bdi>{child.name[locale]}</bdi>
        </Link>
        <p className="text-secondary">{[classroom, branch].filter(Boolean).join(' · ')}</p>
        {child.status === 'ENROLLED' ? null : (
          <StatusBadge of="ChildStatus" value={child.status} locale={locale} />
        )}
        {'alerts' in child ? <AlertChips alerts={child.alerts} /> : null}
      </div>
      <ChevronRight
        aria-hidden
        className="size-5 shrink-0 self-center text-secondary rtl:rotate-180"
      />
    </li>
  );
}

/** Moves between brothers and sisters, and stays on the open tab (Design §09, multi-child). */
export function ChildSwitcher({ current }: { current: string }) {
  const tab = useSearchParams().get('tab');
  return (
    <Siblings current={current}>
      {(id, className, face) => (
        <Link
          href={`${recordHref('parent', 'children', id)}${tab ? `?tab=${encodeURIComponent(tab)}` : ''}`}
          aria-current={id === current ? 'page' : undefined}
          className={className}
        >
          {face}
        </Link>
      )}
    </Siblings>
  );
}

/** The same choice on a page that has no address of its own for each child. */
export function ChildChoice({
  current,
  onChoose,
}: {
  current: string;
  onChoose: (id: string) => void;
}) {
  return (
    <Siblings current={current}>
      {(id, className, face) => (
        <button
          type="button"
          aria-pressed={id === current}
          onClick={() => onChoose(id)}
          className={className}
        >
          {face}
        </button>
      )}
    </Siblings>
  );
}

function Siblings({
  current,
  children,
}: {
  current: string;
  children: (id: string, className: string, face: ReactNode) => ReactNode;
}) {
  const t = useTranslations('children');
  const locale = useLocale();
  const { data } = useMyChildren();
  if (!data || data.length < 2) return null;
  return (
    <nav aria-label={t('switch')} className="mb-4 overflow-x-auto">
      <ul className="flex gap-2 p-1">
        {data.map(({ id, name, ...child }) => (
          <li key={id}>
            {children(
              id,
              cn(
                'focus-ring flex min-h-touch items-center gap-2 rounded-full border py-1 ps-1 pe-4 whitespace-nowrap',
                id === current
                  ? 'border-primary-600 bg-primary-100 font-semibold'
                  : 'border-default bg-surface',
              ),
              <>
                <Avatar
                  name={name[locale]}
                  thumb={'photo_thumb_url' in child ? child.photo_thumb_url : null}
                />
                <bdi>{name[locale]}</bdi>
              </>,
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
