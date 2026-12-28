'use client';

import {
  CONSENT_TYPE,
  consentUpdateRequestSchema,
  type ConsentType,
  type RequestBodyOf,
} from '@kf/contracts';
import { formatDate } from '@kf/i18n';
import { Badge, Button, Select, toast } from '@kf/ui';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, CircleDashed, CircleX } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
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
  const { can } = useViewer();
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
            {can('consent:update') ? (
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
