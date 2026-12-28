import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { PersistQueryClientOptions } from '@tanstack/react-query-persist-client';
import { clear, createStore, del, get, set, type UseStore } from 'idb-keyval';
import type { Surface } from '../surfaces';

/** Offline reads stay usable for a day, the same limit as queued writes. */
export const OFFLINE_MAX_AGE_MS = 24 * 60 * 60 * 1_000;

/** Raise when a cached response changes shape. */
const CACHE_VERSION = '1';

let store: UseStore | undefined;
const cacheStore = (): UseStore => (store ??= createStore('kf-query-cache', 'cache'));

/** Forgets every stored answer, on every surface. */
export const clearPersisted = (): Promise<void> => clear(cacheStore());

/** Teacher and parent keep an IndexedDB copy for offline reads (Blueprint §2). */
export function persistOptions(surface: Surface): Omit<PersistQueryClientOptions, 'queryClient'> {
  return {
    persister: createAsyncStoragePersister({
      key: surface,
      storage: {
        getItem: (key) => get<string>(key, cacheStore()),
        setItem: (key, value: string) => set(key, value, cacheStore()),
        removeItem: (key) => del(key, cacheStore()),
      },
    }),
    maxAge: OFFLINE_MAX_AGE_MS,
    buster: CACHE_VERSION,
    dehydrateOptions: {
      shouldDehydrateQuery: (query) =>
        query.state.status === 'success' && query.meta?.offline === true,
    },
  };
}
