import { QueryClient, type DefaultError } from '@tanstack/react-query';
import type { Surface } from '../surfaces';
import { ApiError } from './error';

declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: {
      /**
       * Keep the result on the device so it can be read offline. Off by
       * default: medical and financial data is `no-store` (API Contract §1).
       */
      readonly offline?: boolean;
    };
  }
}

/** Blueprint §2: every key is `[surface, resource, params]`. */
export type QueryKey = readonly [Surface, string, Readonly<Record<string, unknown>>];

export const queryKey = (
  surface: Surface,
  resource: string,
  params: Readonly<Record<string, unknown>> = {},
): QueryKey => [surface, resource, params];

/** Matches every query for a resource, whatever its params. Use to invalidate. */
export const resourceKey = (surface: Surface, resource: string) => [surface, resource] as const;

/** Blueprint §2 cache policy, ms. */
export const STALE_TIME = {
  /** Settings and reference data. */
  settings: 60_000,
  /** Balances and pickup lists: always checked again. */
  live: 0,
} as const;

const MAX_RETRIES = 2;

/** A 4xx will not change by asking again. Server and network failures might. */
export function shouldRetry(failures: number, error: DefaultError): boolean {
  if (failures >= MAX_RETRIES) return false;
  return !(error instanceof ApiError) || error.status === null || error.status >= 500;
}

export const createQueryClient = (gcTime: number): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: { staleTime: STALE_TIME.live, gcTime, retry: shouldRetry },
      // Repeating a write is the caller's decision, made with an idempotency key.
      mutations: { retry: false },
    },
  });
