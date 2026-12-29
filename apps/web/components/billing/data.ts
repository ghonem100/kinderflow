'use client';

import { MAX_ISSUE_BATCH, type components } from '@kf/contracts';
import { formatNumber } from '@kf/i18n';
import { Money, type Currency } from '@kf/shared';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useSearchParams } from 'next/navigation';
import { useViewer } from '@/components/roles';
import { ApiError } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';

type Schemas = components['schemas'];
export type InvoiceSummary = Schemas['InvoiceSummary'];
export type InvoiceDetail = Schemas['InvoiceDetail'];
export type InvoiceStatusView = Schemas['InvoiceStatusView'];
export type InvoiceLine = Schemas['InvoiceLine'];
export type InvoiceFlag = Schemas['InvoiceFlag'];
export type OverdueBucket = Schemas['OverdueBucket'];
export type FeePlan = Schemas['FeePlan'];
export type FeeComponent = Schemas['FeeComponent'];
export type FeeAssignment = Schemas['FeeAssignment'];
export type DiscountRule = Schemas['DiscountRule'];
export type CreditNote = Schemas['CreditNote'];
export type Payment = Schemas['Payment'];
export type GuardianBalance = Schemas['GuardianBalance'];

/** The one currency until a nursery outside Egypt joins. Answers carry their own. */
export const CURRENCY = 'EGP';

/** The API sends any ISO code, and `Money` refuses one that it does not know. */
export const moneyOf = (minor: number, currency: string): Money =>
  Money.of(minor, currency as Currency);

/**
 * Everything about money sits under one key: a payment changes an invoice, a
 * balance and the aging at once. None of it is ever kept on the device.
 */
const RESOURCE = 'billing';
const PAGE = 100;

export function useBillingKey() {
  const { surface } = useViewer();
  return (list: string, params: Readonly<Record<string, unknown>> = {}) =>
    queryKey(surface, RESOURCE, { list, ...params });
}

export function useRefreshBilling() {
  const { surface } = useViewer();
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: resourceKey(surface, RESOURCE) });
}

export interface InvoiceFilters {
  readonly status?: string | undefined;
  readonly cycle?: string | undefined;
  readonly branch?: string | undefined;
  readonly child?: string | undefined;
  readonly bucket?: string | undefined;
  readonly flag?: string | undefined;
  readonly waiting?: boolean | undefined;
  readonly search?: string | undefined;
}

export function useInvoices(filters: InvoiceFilters) {
  const api = useApi();
  const key = useBillingKey();
  return useInfiniteQuery({
    queryKey: key('invoices', { ...filters }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/invoices', {
        signal,
        query: {
          cursor: pageParam,
          limit: PAGE,
          'filter[status]': filters.status || null,
          'filter[cycle]': filters.cycle || null,
          'filter[branch_id]': filters.branch || null,
          'filter[child_id]': filters.child || null,
          'filter[overdue_bucket]': filters.bucket || null,
          'filter[flag]': filters.flag || null,
          'filter[needs_discount_approval]': filters.waiting || null,
          q: filters.search || null,
        },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
  });
}

/** A receptionist gets the short form (FL-03), which the full pages never show. */
export const isFull = <T extends { view: string }>(
  invoice: T,
): invoice is Exclude<T, { view: 'status' }> => invoice.view !== 'status';

export function useInvoice(id: string) {
  const api = useApi();
  const key = useBillingKey();
  return useQuery({
    queryKey: key('invoice', { id }),
    queryFn: ({ signal }) => api.request('get', '/invoices/{id}', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

export function useFeePlans(archived = false) {
  const api = useApi();
  const key = useBillingKey();
  return useQuery({
    queryKey: key('plans', { archived }),
    queryFn: async ({ signal }) => {
      const plans: FeePlan[] = [];
      let cursor: string | null = null;
      do {
        const page: { data: FeePlan[]; meta: { next_cursor: string | null } } = await api.request(
          'get',
          '/fee-plans',
          { signal, query: { limit: PAGE, cursor, 'filter[archived]': archived } },
        );
        plans.push(...page.data);
        cursor = page.meta.next_cursor;
      } while (cursor);
      return plans;
    },
  });
}

export function useDiscountRules() {
  const api = useApi();
  const key = useBillingKey();
  return useQuery({
    queryKey: key('rules'),
    queryFn: ({ signal }) => api.request('get', '/discount-rules', { signal }),
    select: ({ data }) => data,
  });
}

/** Newest first. */
export function useFeeAssignments(childId: string) {
  const api = useApi();
  const key = useBillingKey();
  return useQuery({
    queryKey: key('assignments', { childId }),
    queryFn: ({ signal }) =>
      api.request('get', '/children/{id}/fee-assignments', { params: { id: childId }, signal }),
    select: ({ data }) => data,
  });
}

export function useAging(branch: string) {
  const api = useApi();
  const key = useBillingKey();
  return useQuery({
    queryKey: key('aging', { branch }),
    queryFn: ({ signal }) =>
      api.request('get', '/invoice-aging', {
        signal,
        query: { 'filter[branch_id]': branch || null },
      }),
    select: ({ data }) => data,
  });
}

export function useCreditNotes(status?: CreditNote['status']) {
  const api = useApi();
  const key = useBillingKey();
  return useInfiniteQuery({
    queryKey: key('credit-notes', { status }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/credit-notes', {
        signal,
        query: { cursor: pageParam, 'filter[status]': status },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
  });
}

export interface PaymentFilters {
  readonly method?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

export function usePayments(filters: PaymentFilters = {}) {
  const api = useApi();
  const key = useBillingKey();
  return useInfiniteQuery({
    queryKey: key('payments', { ...filters }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/payments', {
        signal,
        query: {
          cursor: pageParam,
          'filter[method]': filters.method || null,
          'filter[from]': filters.from || null,
          'filter[to]': filters.to || null,
        },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
  });
}

export function usePayment(id: string) {
  const api = useApi();
  const key = useBillingKey();
  return useQuery({
    queryKey: key('payment', { id }),
    queryFn: ({ signal }) => api.request('get', '/payments/{id}', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

/** What somebody owes is never shown from memory: every visit asks again (KF-S6-FE-004). */
const FRESH = { staleTime: 0, gcTime: 0 } as const;

export function useGuardianBalance(id: string) {
  const api = useApi();
  const key = useBillingKey();
  return useQuery({
    ...FRESH,
    queryKey: key('balance', { id }),
    queryFn: ({ signal }) =>
      api.request('get', '/guardians/{id}/balance', { params: { id }, signal }),
    select: ({ data }) => data,
  });
}

export function useMyBalance() {
  const api = useApi();
  const key = useBillingKey();
  return useQuery({
    ...FRESH,
    queryKey: key('my-balance'),
    queryFn: ({ signal }) => api.request('get', '/me/balance', { signal }),
    select: ({ data }) => data,
  });
}

/** Filters that live in the address, so that a link can open a filtered list. */
export function useAddressFilters<K extends string>(names: readonly K[]) {
  const pathname = usePathname();
  const params = useSearchParams();
  const values = Object.fromEntries(names.map((name) => [name, params.get(name) ?? ''])) as Record<
    K,
    string
  >;
  const change = (next: Partial<Record<K, string>>) => {
    const query = new URLSearchParams(params);
    for (const [name, value] of Object.entries(next) as [K, string][]) {
      if (value) query.set(name, value);
      else query.delete(name);
    }
    const text = query.toString();
    window.history.replaceState(null, '', text ? `${pathname}?${text}` : pathname);
  };
  return { values, change };
}

/** Refusals that say more than their general code, and that no field on the page explains. */
const REASONS = [
  'active_assignments',
  'discount_not_approved',
  'no_open_invoice',
  'not_enough_credit',
  'cash_only',
] as const;
type Reason = (typeof REASONS)[number];
export const isReason = (code: string | null): code is Reason =>
  (REASONS as readonly (string | null)[]).includes(code);

export function useRefusal() {
  const t = useTranslations('billing.refused');
  return (error: Error | null): string | undefined => {
    if (!(error instanceof ApiError)) return undefined;
    const reason = error.problem?.errors?.map(({ code }) => code).find(isReason);
    return reason ? t(reason) : undefined;
  };
}

/** `1250` basis points as `12.5%`. */
export function usePercent() {
  const locale = useLocale();
  return (basisPoints: number) =>
    formatNumber(basisPoints / 10_000, locale, { style: 'percent', maximumFractionDigits: 2 });
}

export { MAX_ISSUE_BATCH };
