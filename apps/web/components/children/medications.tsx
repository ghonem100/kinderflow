'use client';

import {
  medicationAuthorizationCreateRequestSchema,
  medicationAuthorizationRevokeRequestSchema,
  type RequestBodyOf,
  type components,
} from '@kf/contracts';
import { formatDate } from '@kf/i18n';
import { Badge, Button, Input, Select, StatusBadge, Textarea, toast } from '@kf/ui';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { CalendarX2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import type { Schema } from '@/lib/forms';
import { isolate } from '@/lib/isolate';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import { today, useChildKeys, useGuardians, usePlaces, versionTag } from './data';
import { Action } from './guardians';
import { Card, Facts, Loaded } from './section';

type Authorization = components['schemas']['MedicationAuthorization'];

/** Medicines that a guardian allowed, and those that wait for the branch manager (BR-06). */
export function Medications({ childId }: { childId: string }) {
  const t = useTranslations('medications');
  const api = useApi();
  const { can } = useViewer();
  const { key } = useChildKeys(childId);
  const [adding, setAdding] = useState(false);
  const authorizations = useQuery({
    queryKey: key('medications'),
    queryFn: ({ signal }) =>
      api.request('get', '/children/{id}/medication-authorizations', {
        params: { id: childId },
        signal,
      }),
    select: ({ data }) => data,
  });
  return (
    <>
      <p className="mb-4 text-secondary">{t('intro')}</p>
      {can('med-auth:create') ? (
        <Button variant="secondary" className="mb-4" onClick={() => setAdding(true)}>
          {t('add')}
        </Button>
      ) : null}
      <Loaded query={authorizations}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">{t('empty')}</p>
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {rows.map((row) => (
                <AuthorizationCard key={row.id} authorization={row} />
              ))}
            </ul>
          )
        }
      </Loaded>
      {adding ? <AddMedication childId={childId} onClose={() => setAdding(false)} /> : null}
    </>
  );
}

/** What parents ask for, for the manager's approval queue. Nothing shows when nothing waits. */
export function MedicationRequests() {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const { surface } = useViewer();
  const { branches, branchName } = usePlaces();
  const { data, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery(
    {
      queryKey: queryKey(surface, 'approvals', { medications: true }),
      queryFn: ({ signal, pageParam }) =>
        api.request('get', '/medication-authorizations', {
          signal,
          query: { 'filter[status]': 'PENDING', cursor: pageParam },
        }),
      initialPageParam: null as string | null,
      getNextPageParam: ({ meta }) => meta.next_cursor,
    },
  );
  const rows = data?.pages.flatMap((page) => page.data) ?? [];
  if (rows.length === 0 && !error) return null;
  return (
    <section className="mb-8">
      <h2 className="text-h2 font-semibold">{t('medications.requests')}</h2>
      <p className="mt-1 mb-4 text-secondary">{t('medications.requestsIntro')}</p>
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        </div>
      ) : null}
      <ul className="grid gap-4 lg:grid-cols-2">
        {rows.map((row) => (
          <AuthorizationCard
            key={row.id}
            authorization={row}
            heading={
              <p>
                <Link
                  href={`${recordHref(surface, 'children', row.child.id)}?tab=medical`}
                  className="focus-ring rounded-sm font-medium text-primary-600 underline underline-offset-4"
                >
                  <bdi>{row.child.name[locale]}</bdi>
                </Link>
                {branches && branches.length > 1 ? ` · ${branchName(row.branch_id)}` : null}
              </p>
            }
          />
        ))}
      </ul>
      {hasNextPage ? (
        <Button
          variant="secondary"
          className="mt-4"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('common.more')}
        </Button>
      ) : null}
    </section>
  );
}

function AuthorizationCard({
  authorization,
  heading,
}: {
  authorization: Authorization;
  heading?: ReactNode;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const { can } = useViewer();
  const { refresh } = useChildKeys(authorization.child.id);
  const [revoking, setRevoking] = useState(false);
  const { status, signature, medication_name: name } = authorization;
  const params = { id: authorization.child.id, authId: authorization.id };
  const approve = useMutation({
    mutationFn: () =>
      api.request('post', '/children/{id}/medication-authorizations/{authId}/approve', {
        params,
        ifMatch: versionTag(authorization.version),
      }),
    onSuccess: () => toast.success(t('medications.approved', { name })),
    onSettled: () => refresh(),
  });
  const day = (date: string) => formatDate(date, locale);
  const past = status !== 'REVOKED' && authorization.valid_until < today();
  const pending = status === 'PENDING' && !past;
  const mayApprove = pending && can('med-auth:approve');
  const mayRevoke = status !== 'REVOKED' && !past && can('med-auth:create');
  return (
    <Card>
      {heading}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-h3 font-semibold">
          <bdi>{name}</bdi>
        </h3>
        {past ? (
          <Badge icon={CalendarX2}>{t('medications.ended')}</Badge>
        ) : (
          <StatusBadge of="MedicationAuthorizationStatus" value={status} locale={locale} />
        )}
      </div>
      {pending ? (
        <p className="font-medium text-warning-600">{t('medications.pendingWarning')}</p>
      ) : null}
      <Facts
        rows={[
          [t('medications.dose'), <bdi key="dose">{authorization.dose}</bdi>],
          [t('medications.route'), <bdi key="route">{authorization.route}</bdi>],
          [
            t('medications.window'),
            t('medications.windowValue', {
              from: authorization.window_start,
              to: authorization.window_end,
            }),
          ],
          [
            t('medications.days'),
            t('medications.daysValue', {
              from: day(authorization.valid_from),
              to: day(authorization.valid_until),
            }),
          ],
          ...(authorization.instructions
            ? [
                [
                  t('medications.instructions'),
                  <span key="instructions" dir="auto" className="block whitespace-pre-line">
                    {authorization.instructions}
                  </span>,
                ] as const,
              ]
            : []),
          [
            t('medications.signature'),
            t(signature.on_paper ? 'medications.signedOnPaper' : 'medications.signed', {
              name: isolate(signature.signed_name),
              date: day(signature.signed_at),
            }),
          ],
        ]}
      />
      {status === 'REVOKED' && authorization.revoke_reason ? (
        <p>
          {t('medications.why')} <span dir="auto">{authorization.revoke_reason}</span>
        </p>
      ) : null}
      <Failure error={approve.error} />
      {mayApprove || mayRevoke ? (
        <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-default pt-3">
          {mayApprove ? (
            <Button
              loading={approve.isPending}
              aria-label={t('medications.approveOf', { name })}
              onClick={() => approve.mutate()}
            >
              {t('medications.approve')}
            </Button>
          ) : null}
          {mayRevoke ? (
            <Action onClick={() => setRevoking(true)}>
              {t(mayApprove ? 'medications.refuse' : 'medications.revoke')}
            </Action>
          ) : null}
        </div>
      ) : null}
      {revoking ? (
        <Revoke
          authorization={authorization}
          refusing={mayApprove}
          onClose={() => setRevoking(false)}
        />
      ) : null}
    </Card>
  );
}

function Revoke({
  authorization: { id, child, medication_name: name },
  refusing,
  onClose,
}: {
  authorization: Authorization;
  refusing: boolean;
  onClose: () => void;
}) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(child.id);
  const form = useForm({
    schema: medicationAuthorizationRevokeRequestSchema,
    send: (
      body: RequestBodyOf<'/children/{id}/medication-authorizations/{authId}/revoke', 'post'>,
    ) =>
      api.request('post', '/children/{id}/medication-authorizations/{authId}/revoke', {
        params: { id: child.id, authId: id },
        body,
      }),
    onDone: () => {
      void refresh();
      toast.success(t('medications.revoked', { name }));
      onClose();
    },
  });
  const action = t(refusing ? 'medications.refuse' : 'medications.revoke');
  return (
    <Sheet title={`${action}: ${name}`} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <p>{t('medications.revokeBody')}</p>
        <Textarea
          label={t('medications.reason')}
          name="/reason"
          dir="auto"
          maxLength={500}
          requiredText={t('common.required')}
          error={form.messageFor('/reason')}
        />
        <Button type="submit" variant="destructive" loading={form.pending}>
          {action}
        </Button>
      </form>
    </Sheet>
  );
}

/** What two fields say together. The server refuses the same, without naming the field. */
export const inOrder = (schema: Schema): Schema => ({
  safeParse: (value) => {
    const parsed = schema.safeParse(value);
    const body = value as Partial<Record<string, string>>;
    const backwards = (from: string, to: string) =>
      Boolean(body[from] && body[to] && (body[from] ?? '') > (body[to] ?? ''));
    const issues = [
      ...(backwards('window_start', 'window_end') ||
      (body.window_start && body.window_start === body.window_end)
        ? [{ path: ['window_end'] }]
        : []),
      ...(backwards('valid_from', 'valid_until') ? [{ path: ['valid_until'] }] : []),
    ];
    if (issues.length === 0) return parsed;
    return {
      success: false,
      error: { issues: parsed.success ? issues : [...parsed.error.issues, ...issues] },
    };
  },
});

function AddMedication({ childId, onClose }: { childId: string; onClose: () => void }) {
  const t = useTranslations();
  const { is } = useViewer();
  const { refresh } = useChildKeys(childId);
  const api = useApi();
  const parent = is('PARENT');
  const form = useForm({
    schema: inOrder(
      parent
        ? medicationAuthorizationCreateRequestSchema
        : // Staff copy a paper, so they have to say whose signature is on it.
          medicationAuthorizationCreateRequestSchema.extend({
            signature: medicationAuthorizationCreateRequestSchema.shape.signature.required({
              guardian_id: true,
            }),
          }),
    ),
    send: (body: RequestBodyOf<'/children/{id}/medication-authorizations', 'post'>) =>
      api.request('post', '/children/{id}/medication-authorizations', {
        params: { id: childId },
        body,
      }),
    onDone: () => {
      void refresh();
      toast.success(t('medications.added'));
      onClose();
    },
  });
  const required = t('common.required');
  const field = (name: string) => ({
    name: `/${name}`,
    requiredText: required,
    error: form.messageFor(`/${name}`),
  });
  return (
    <Sheet title={t('medications.add')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <p className="rounded-md bg-warning-100 p-3">{t('medications.pendingWarning')}</p>
        <Input
          label={t('medications.name')}
          dir="auto"
          maxLength={200}
          {...field('medication_name')}
        />
        <Input
          label={t('medications.dose')}
          helper={t('medications.doseHelp')}
          dir="auto"
          maxLength={200}
          {...field('dose')}
        />
        <Input
          label={t('medications.route')}
          helper={t('medications.routeHelp')}
          dir="auto"
          maxLength={100}
          {...field('route')}
        />
        <fieldset>
          <legend className="font-medium">{t('medications.window')}</legend>
          <p className="mb-2 text-body-sm text-secondary">{t('medications.windowHelp')}</p>
          <div className="grid grid-cols-2 gap-3">
            <Input type="time" label={t('medications.from')} {...field('window_start')} />
            <Input type="time" label={t('medications.to')} {...field('window_end')} />
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <Input
            type="date"
            label={t('medications.firstDay')}
            defaultValue={today()}
            {...field('valid_from')}
          />
          <Input
            type="date"
            label={t('medications.lastDay')}
            min={today()}
            {...field('valid_until')}
          />
        </div>
        <Textarea
          label={t('medications.instructions')}
          helper={t('medications.instructionsHelp')}
          name="/instructions"
          dir="auto"
          maxLength={500}
          error={form.messageFor('/instructions')}
        />
        {parent ? null : (
          <Signer childId={childId} error={form.messageFor('/signature/guardian_id')} />
        )}
        <Input
          label={t(parent ? 'medications.sign' : 'medications.signedName')}
          helper={t(parent ? 'medications.signHelp' : 'medications.signedNameHelp')}
          dir="auto"
          maxLength={200}
          autoComplete={parent ? 'name' : 'off'}
          {...field('signature/signed_name')}
        />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t(parent ? 'medications.submit' : 'common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

function Signer({ childId, error }: { childId: string; error: string | undefined }) {
  const t = useTranslations();
  const guardians = useGuardians(childId);
  return (
    <Select
      label={t('medications.signer')}
      name="/signature/guardian_id"
      requiredText={t('common.required')}
      error={error}
    >
      <option value="">{t('common.choose')}</option>
      {guardians.data?.map(({ guardian }) => (
        <option key={guardian.id} value={guardian.id}>
          {guardian.full_name}
        </option>
      ))}
    </Select>
  );
}
