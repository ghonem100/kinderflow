'use client';

import {
  CONSENT_TYPE,
  consentUpdateRequestSchema,
  type ConsentType,
  type RequestBodyOf,
} from '@kf/contracts';
import { formatDate } from '@kf/i18n';
import { Badge, Button, Select, toast } from '@kf/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CircleCheck, CircleDashed, CircleX } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { ApiError } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { useChildKeys, useGuardians, versionTag, type ConsentSet } from './data';
import { Card, Loaded } from './section';

type Consent = ConsentSet['consents'][number];

export function useConsents(childId: string) {
  const api = useApi();
  const { key } = useChildKeys(childId);
  return useQuery({
    queryKey: key('consents'),
    queryFn: ({ signal }) =>
      api.request('get', '/children/{id}/consents', { params: { id: childId }, signal }),
    select: ({ data }) => data,
  });
}

export function ConsentBadge({ consent }: { consent: Consent }) {
  const t = useTranslations('consents');
  if (consent.decided_at === null) return <Badge icon={CircleDashed}>{t('unanswered')}</Badge>;
  return consent.granted ? (
    <Badge tone="success" icon={CircleCheck}>
      {t('granted')}
    </Badge>
  ) : (
    <Badge tone="danger" icon={CircleX}>
      {t('refused')}
    </Badge>
  );
}

/** What the family agreed to, and the form where staff write down answers given in person. */
export function Consents({ childId }: { childId: string }) {
  const t = useTranslations('consents');
  const locale = useLocale();
  const { can, is } = useViewer();
  const parent = is('PARENT');
  const consents = useConsents(childId);
  const guardians = useGuardians(childId);
  const [open, setOpen] = useState<ConsentSet | null>(null);
  const nameOf = (id: string | null) =>
    guardians.data?.find(({ guardian }) => guardian.id === id)?.guardian.full_name;
  return (
    <>
      <p className="mb-4 text-secondary">{t('intro')}</p>
      <Loaded query={consents}>
        {(set) => (
          <>
            {can('consent:update') && !parent ? (
              <Button variant="secondary" className="mb-4" onClick={() => setOpen(set)}>
                {t('record')}
              </Button>
            ) : null}
            <ul className="grid gap-4 lg:grid-cols-2">
              {set.consents.map((consent) => {
                const name = nameOf(consent.granted_by);
                const date = consent.decided_at && formatDate(consent.decided_at, locale);
                return (
                  <Card key={consent.type}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">{t(`${consent.type}.question`)}</h3>
                      <ConsentBadge consent={consent} />
                    </div>
                    <p className="text-secondary">
                      {t(`${consent.type}.${consent.granted ? 'yes' : 'no'}`)}
                    </p>
                    {date ? (
                      <p className="text-body-sm text-secondary">
                        {name ? t('answeredBy', { name, date }) : t('answeredOn', { date })}
                      </p>
                    ) : null}
                    {parent && can('consent:update') ? (
                      <OwnAnswer childId={childId} version={set.version} consent={consent} />
                    ) : null}
                  </Card>
                );
              })}
            </ul>
          </>
        )}
      </Loaded>
      {open ? <RecordAnswers childId={childId} set={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

interface OwnAnswerProps {
  readonly childId: string;
  readonly version: number;
  readonly consent: Consent;
}

/** A parent answers one question at a time, and reads what the answer does before it counts. */
function OwnAnswer({ childId, version, consent: { type, granted, decided_at } }: OwnAnswerProps) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(childId);
  const [asking, setAsking] = useState<boolean | null>(null);
  const answer = useMutation({
    mutationFn: (value: boolean) =>
      api.request('put', '/children/{id}/consents', {
        params: { id: childId },
        ifMatch: versionTag(version),
        body: { consents: [{ type, granted: value }] },
      }),
    onSuccess: () => {
      toast.success(t('common.saved'));
      setAsking(null);
    },
    onError: (error) => {
      // The other parent answered in the meantime: show that answer first.
      if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') setAsking(null);
    },
    onSettled: () => refresh(),
  });
  const choices = decided_at === null ? [true, false] : [!granted];
  const close = () => {
    answer.reset();
    setAsking(null);
  };
  return (
    <>
      {asking === null ? <Failure error={answer.error} /> : null}
      <div className="flex flex-wrap gap-3 border-t border-default pt-3">
        {choices.map((value) => (
          <Button
            key={String(value)}
            variant="secondary"
            onClick={() => {
              answer.reset();
              setAsking(value);
            }}
          >
            {t(
              value
                ? 'consents.agree'
                : decided_at === null
                  ? 'consents.decline'
                  : 'consents.withdraw',
            )}
          </Button>
        ))}
      </div>
      {asking === null ? null : (
        <Confirm
          title={t(`consents.${type}.question`)}
          body={t(`consents.${type}.${asking ? 'yes' : 'no'}`)}
          action={t(asking ? 'consents.confirmYes' : 'consents.confirmNo')}
          destructive={false}
          pending={answer.isPending}
          failure={<Failure error={answer.error} />}
          onConfirm={() => answer.mutate(asking)}
          onClose={close}
        />
      )}
    </>
  );
}

/** `{PHOTO_GROUP: true}` as the list the API takes. Unanswered questions are left out. */
export const answersFrom = (values: unknown): { type: ConsentType; granted: boolean }[] =>
  CONSENT_TYPE.flatMap((type) => {
    const granted = (values as Partial<Record<ConsentType, boolean>> | undefined)?.[type];
    return granted === undefined ? [] : [{ type, granted }];
  });

/** One question with what each answer leads to, so that nobody has to guess. */
export function ConsentQuestion({ type, answer }: { type: ConsentType; answer?: boolean | null }) {
  const t = useTranslations();
  return (
    <fieldset className="min-w-0 rounded-md border border-default p-4">
      <legend className="px-1 font-medium">{t(`consents.${type}.question`)}</legend>
      {([true, false] as const).map((value) => (
        <label key={String(value)} className="flex min-h-touch items-start gap-3 py-2">
          <input
            type="radio"
            name={`/consents/${type}`}
            value={String(value)}
            defaultChecked={answer === value}
            className="focus-ring size-5 shrink-0 accent-primary-600"
          />
          <span>
            <span className="font-medium">{t(value ? 'common.yes' : 'common.no')}</span>
            <span className="block text-body-sm text-secondary">
              {t(`consents.${type}.${value ? 'yes' : 'no'}`)}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

interface RecordAnswersProps {
  readonly childId: string;
  readonly set: ConsentSet;
  readonly onClose: () => void;
}

function RecordAnswers({ childId, set, onClose }: RecordAnswersProps) {
  const t = useTranslations();
  const api = useApi();
  const guardians = useGuardians(childId);
  const { refresh } = useChildKeys(childId);
  const form = useForm({
    // Staff write down someone else's answer, so they have to say whose it is.
    schema: consentUpdateRequestSchema.required({ guardian_id: true }),
    shape: ({ consents, ...rest }) => ({ ...rest, consents: answersFrom(consents) }),
    send: (body: RequestBodyOf<'/children/{id}/consents', 'put'>) =>
      api.request('put', '/children/{id}/consents', {
        params: { id: childId },
        ifMatch: versionTag(set.version),
        body,
      }),
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('consents.record')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <Select
          label={t('consents.guardian')}
          name="/guardian_id"
          requiredText={t('common.required')}
          error={form.messageFor('/guardian_id')}
        >
          <option value="">{t('common.choose')}</option>
          {guardians.data?.map(({ guardian }) => (
            <option key={guardian.id} value={guardian.id}>
              {guardian.full_name}
            </option>
          ))}
        </Select>
        {set.consents.map(({ type, granted, decided_at }) => (
          <ConsentQuestion key={type} type={type} answer={decided_at ? granted : null} />
        ))}
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}
