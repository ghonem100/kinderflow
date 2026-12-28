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

/** An unfinished form outlives a weekend, not more: it holds a family's details. */
const DRAFT_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1_000;

/**
 * An unfinished form, kept on the device for the person who typed it. It lives in
 * the same store as the answers, so signing out removes it too. Storage may be
 * blocked, and then a form works without a draft.
 */
export function draftStore<T>(name: string, userId: string) {
  const key = `draft:${name}:${userId}`;
  return {
    read: async (): Promise<T | null> => {
      const kept = await get<{ at: number; draft: T }>(key, cacheStore()).catch(() => undefined);
      return kept && Date.now() - kept.at < DRAFT_MAX_AGE_MS ? kept.draft : null;
    },
    write: (draft: T): Promise<void> =>
      set(key, { at: Date.now(), draft }, cacheStore()).catch(() => undefined),
    drop: (): Promise<void> => del(key, cacheStore()).catch(() => undefined),
  };
}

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
