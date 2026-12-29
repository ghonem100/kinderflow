'use client';

import { Input } from '@kf/ui';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { useSearch } from '@/lib/use-search';
import type { Child } from './data';
import { Loaded } from './section';

/** The children this person may see, found by name. Each one is drawn by the caller, with its key. */
export function ChildSearch({ children }: { children: (child: Child) => ReactNode }) {
  const t = useTranslations('children');
  const api = useApi();
  const { surface } = useViewer();
  const { typed, setTyped, search, tooShort } = useSearch();
  const found = useQuery({
    queryKey: queryKey(surface, 'children', { search, pick: true }),
    queryFn: ({ signal }) =>
      api.request('get', '/children', { signal, query: { q: search || null } }),
    select: ({ data }) => data,
  });
  return (
    <>
      <Input
        type="search"
        label={t('search')}
        helper={tooShort ? t('searchHelp') : undefined}
        dir="auto"
        maxLength={100}
        value={typed}
        onChange={({ target }) => setTyped(target.value)}
      />
      <div className="mt-2 max-h-60 overflow-y-auto rounded-md border border-default px-3">
        <Loaded query={found}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="py-3 text-secondary">{t('emptyFilter')}</p>
            ) : (
              rows.map(children)
            )
          }
        </Loaded>
      </div>
    </>
  );
}
