'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useLocale } from 'next-intl';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Surface } from '../surfaces';
import { createApi, type Api } from './client';
import { OFFLINE_MAX_AGE_MS, persistOptions } from './persist';
import { createQueryClient } from './query';
import { createAccessTokens } from './tokens';

/** The web origin; `proxy.ts` forwards it to the API. */
const API_PREFIX = '/api/v1';
const DEFAULT_GC_MS = 5 * 60 * 1_000;
const PERSISTED: readonly Surface[] = ['teacher', 'parent'];

const ApiContext = createContext<Api | null>(null);

export function useApi(): Api {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi must be used inside DataProvider');
  return api;
}

/** One cache and one API client per surface. */
export function DataProvider({ surface, children }: { surface: Surface; children: ReactNode }) {
  const language = useLocale();
  const persisted = PERSISTED.includes(surface);
  const [queryClient] = useState(() =>
    createQueryClient(persisted ? OFFLINE_MAX_AGE_MS : DEFAULT_GC_MS),
  );
  const [options] = useState(() => persistOptions(surface));
  // Real refresh arrives with KF-S1-IAM. No session exists before that.
  const [tokens] = useState(() => createAccessTokens(() => Promise.resolve(null)));

  const api = useMemo(
    () =>
      createApi({
        // The server render never calls the API through this client.
        baseUrl: typeof window === 'undefined' ? API_PREFIX : window.location.origin + API_PREFIX,
        language,
        tokens,
      }),
    [language, tokens],
  );

  const content = <ApiContext value={api}>{children}</ApiContext>;
  return persisted ? (
    <PersistQueryClientProvider client={queryClient} persistOptions={options}>
      {content}
    </PersistQueryClientProvider>
  ) : (
    <QueryClientProvider client={queryClient}>{content}</QueryClientProvider>
  );
}
