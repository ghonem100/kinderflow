'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Toaster } from '@kf/ui';
import { directionOf } from '@kf/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { SessionKeeper } from '@/components/auth/session-keeper';
import { apiBaseUrl, tokens } from '../auth/session';
import type { Surface } from '../surfaces';
import { createApi, type Api } from './client';
import { OFFLINE_MAX_AGE_MS, persistOptions } from './persist';
import { createQueryClient } from './query';

const DEFAULT_GC_MS = 5 * 60 * 1_000;
const PERSISTED: readonly Surface[] = ['teacher', 'parent'];

const ApiContext = createContext<Api | null>(null);

export function useApi(): Api {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi must be used inside DataProvider');
  return api;
}

/** One cache and one API client per surface, and the session behind them. */
export function DataProvider({ surface, children }: { surface: Surface; children: ReactNode }) {
  const language = useLocale();
  const t = useTranslations('common');
  const persisted = PERSISTED.includes(surface);
  const [queryClient] = useState(() =>
    createQueryClient(persisted ? OFFLINE_MAX_AGE_MS : DEFAULT_GC_MS),
  );
  const [options] = useState(() => persistOptions(surface));
  const api = useMemo(() => createApi({ baseUrl: apiBaseUrl(), language, tokens }), [language]);

  const content = (
    <ApiContext value={api}>
      <SessionKeeper surface={surface} />
      {children}
      <Toaster label={t('notifications')} closeLabel={t('close')} dir={directionOf(language)} />
    </ApiContext>
  );
  return persisted ? (
    <PersistQueryClientProvider client={queryClient} persistOptions={options}>
      {content}
    </PersistQueryClientProvider>
  ) : (
    <QueryClientProvider client={queryClient}>{content}</QueryClientProvider>
  );
}
