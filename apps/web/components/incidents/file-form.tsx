'use client';

import { incidentCreateRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { Button, Input, STATUS, Select, Textarea, toast } from '@kf/ui';
import { useQuery } from '@tanstack/react-query';
import { PhoneCall, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { useBranchZone } from '@/components/attendance/manager/data';
import { usePlaces } from '@/components/children/data';
import { Loaded } from '@/components/children/section';
import { Checkbox, Choice, Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { fromLocalInput, toLocalInput } from '@/lib/attendance/view';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import { useSearch } from '@/lib/use-search';
import { SEVERITIES, TYPES, useRefreshIncidents } from './data';
import { forFiling } from './schema';

interface Named {
  readonly id: string;
  readonly name: { readonly ar: string; readonly en: string };
}

type Body = RequestBodyOf<'/incidents', 'post'>;

/**
 * Files an incident. Every child gets a text and a record of their own, because
 * each family reads only about its own child (BR-14).
 */
export function FileIncident({
  child,
  onClose,
}: {
  child?: Named | undefined;
  onClose: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const router = useRouter();
  const { surface } = useViewer();
  const refresh = useRefreshIncidents();
  const { branches } = usePlaces();
  const timeZone = useBranchZone()(branches?.[0]?.id);
  const [chosen, setChosen] = useState<readonly Named[]>(child ? [child] : []);
  const [severity, setSeverity] = useState<string | null>(null);
  const serious = severity === 'SERIOUS';
  const [opened] = useState(() => new Date().toISOString());
  // The same key for the same text, so that a second press after a lost answer files nothing twice.
  const sent = useRef({ key: '', text: '' });

  const form = useForm({
    schema: forFiling(incidentCreateRequestSchema),
    shape: ({ occurred_at: at, ...rest }) => ({
      ...rest,
      ...(typeof at === 'string' ? { occurred_at: fromLocalInput(at, timeZone) } : {}),
    }),
    send: (body: Body) => {
      const text = JSON.stringify(body);
      if (sent.current.text !== text) sent.current = { key: crypto.randomUUID(), text };
      return api.request('post', '/incidents', { body, idempotencyKey: sent.current.key });
    },
    onDone: (answer) => {
      const filed = answer?.data ?? [];
      void refresh();
      toast.success(t('incidents.filed', { count: filed.length }));
      onClose();
      const [only] = filed;
      // One record opens, for its photos and calls. Several are in the list.
      if (filed.length === 1 && only) router.push(recordHref(surface, 'incidents', only.id));
    },
  });
  const required = t('common.required');
  return (
    <Sheet title={t('incidents.file')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-6">
        <Failure error={form.failure} />
        <Select
          label={t('incidents.type')}
          name="/type"
          requiredText={required}
          error={form.messageFor('/type')}
        >
          <option value="">{t('common.choose')}</option>
          {TYPES.map((value) => (
            <option key={value} value={value}>
              {t(`incidents.types.${value}`)}
            </option>
          ))}
        </Select>
        <Choice
          legend={t('incidents.severity')}
          name="/severity"
          error={form.messageFor('/severity')}
          onChoose={setSeverity}
          options={SEVERITIES.map((value) => ({
            value,
            label: STATUS.IncidentSeverity[value][locale],
            helper: t(`incidents.severityHelp.${value}`),
          }))}
        />
        {serious ? (
          <p role="status" className="flex items-start gap-3 rounded-md bg-danger-100 p-3">
            <PhoneCall aria-hidden className="mt-1 size-5 shrink-0 text-danger-600" />
            {t('incidents.callFirst')}
          </p>
        ) : null}
        <Input
          type="datetime-local"
          label={t('incidents.when')}
          name="/occurred_at"
          requiredText={required}
          defaultValue={toLocalInput(opened, timeZone)}
          error={form.problemAt('/occurred_at') ? t('incidents.timeInvalid') : undefined}
        />
        <ChildPicker chosen={chosen} onChange={setChosen} error={form.messageFor('/children')} />
        {chosen.length > 1 ? (
          <p className="rounded-md bg-warning-100 p-3">{t('incidents.namesNobody')}</p>
        ) : null}
        {chosen.map(({ id, name }, index) => (
          <fieldset
            key={id}
            className="flex min-w-0 flex-col gap-4 rounded-lg border border-default p-4"
          >
            <legend className="px-1 font-semibold">
              <bdi>{name[locale]}</bdi>
            </legend>
            <input type="hidden" name={`/children/${index}/child_id`} value={id} />
            <Textarea
              label={t('incidents.description')}
              helper={t('incidents.descriptionHelp')}
              name={`/children/${index}/description`}
              dir="auto"
              rows={4}
              maxLength={2000}
              requiredText={required}
              error={form.messageFor(`/children/${index}/description`)}
            />
            <Textarea
              label={t('incidents.actions')}
              helper={t('incidents.actionsHelp')}
              name={`/children/${index}/actions_taken`}
              dir="auto"
              maxLength={2000}
              {...(serious ? { requiredText: required } : {})}
              error={form.messageFor(`/children/${index}/actions_taken`)}
            />
            {chosen.length > 1 ? (
              <Button
                variant="ghost"
                icon={<X />}
                className="self-start"
                aria-label={t('incidents.leaveOutName', { name: name[locale] })}
                onClick={() => {
                  form.forget();
                  setChosen(chosen.filter((other) => other.id !== id));
                }}
              >
                {t('incidents.leaveOut')}
              </Button>
            ) : null}
          </fieldset>
        ))}
        <p className="text-secondary">{t('incidents.photosLater')}</p>
        <Button type="submit" loading={form.pending} className="min-h-touch-lg">
          {t('incidents.send')}
        </Button>
      </form>
    </Sheet>
  );
}

function ChildPicker({
  chosen,
  onChange,
  error,
}: {
  chosen: readonly Named[];
  onChange: (children: readonly Named[]) => void;
  error: string | undefined;
}) {
  const t = useTranslations();
  const locale = useLocale();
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
    <fieldset
      data-pointer="/children"
      tabIndex={-1}
      aria-describedby={error ? 'children-problem' : undefined}
      className="min-w-0 outline-none"
    >
      <legend className="mb-2 font-medium">{t('incidents.children')}</legend>
      {error ? (
        <p id="children-problem" role="alert" className="mb-2 text-body-sm text-danger-600">
          {error}
        </p>
      ) : null}
      <Input
        type="search"
        label={t('children.search')}
        helper={tooShort ? t('children.searchHelp') : undefined}
        dir="auto"
        maxLength={100}
        value={typed}
        onChange={({ target }) => setTyped(target.value)}
      />
      <div className="mt-2 max-h-60 overflow-y-auto rounded-md border border-default px-3">
        <Loaded query={found}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="py-3 text-secondary">{t('children.emptyFilter')}</p>
            ) : (
              rows.map(({ id, name }) => {
                const checked = chosen.some((other) => other.id === id);
                return (
                  <Checkbox
                    key={id}
                    label={<bdi>{name[locale]}</bdi>}
                    checked={checked}
                    onChange={() =>
                      onChange(
                        checked
                          ? chosen.filter((other) => other.id !== id)
                          : [...chosen, { id, name }],
                      )
                    }
                  />
                );
              })
            )
          }
        </Loaded>
      </div>
    </fieldset>
  );
}
