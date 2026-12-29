'use client';

import {
  incidentCloseRequestSchema,
  incidentContactCreateRequestSchema,
  incidentUpdateRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { formatDateTime } from '@kf/i18n';
import { Badge, Button, Input, STATUS, Select, Textarea, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { CheckCheck, ChevronLeft, Phone, PhoneCall, PhoneMissed } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { useGuardians, usePlaces, versionTag } from '@/components/children/data';
import { AddPhoto } from '@/components/children/media';
import { Facts, Loaded } from '@/components/children/section';
import { Choice, Failure } from '@/components/forms/parts';
import { Gallery } from '@/components/reports/gallery';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { fromLocalInput, toLocalInput } from '@/lib/attendance/view';
import { isolate } from '@/lib/isolate';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import {
  SEVERITIES,
  TYPES,
  isWaiting,
  needsCall,
  useIncident,
  useIncidentZone,
  type Incident,
  type IncidentReview,
} from './data';
import { IncidentBadges } from './parts';
import { forContact, forFiling } from './schema';

interface RecordProps {
  readonly incident: Incident;
  readonly timeZone: string;
  readonly put: ReturnType<typeof useIncident>['put'];
  readonly reload: () => void;
}
interface ReviewProps extends RecordProps {
  readonly review: IncidentReview;
}

export function IncidentRecord({ id }: { id: string }) {
  const t = useTranslations('incidents');
  const { surface } = useViewer();
  const { query, put } = useIncident(id);
  const zone = useIncidentZone();
  return (
    <div className="flex max-w-form flex-col gap-6">
      <Link
        href={`/${surface}/incidents`}
        className="focus-ring inline-flex min-h-touch items-center gap-1 self-start rounded-md font-medium text-primary-600"
      >
        <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" />
        {t('back')}
      </Link>
      <Loaded query={query}>
        {(incident) => {
          const props = {
            incident,
            timeZone: zone(incident),
            put,
            reload: () => void query.refetch(),
          };
          return (
            <>
              <Facet {...props} />
              {incident.review ? (
                <Review {...props} review={incident.review} />
              ) : (
                <ForFamily {...props} />
              )}
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-3 rounded-lg border border-default bg-surface p-4 shadow-1">
    <h2 className="text-h3 font-semibold">{title}</h2>
    {children}
  </section>
);

/** What happened. The family reads the same words. */
function Facet({ incident, timeZone, reload }: RecordProps) {
  const t = useTranslations('incidents');
  const locale = useLocale();
  const { surface, can } = useViewer();
  const { id, child, type, occurred_at, description, actions_taken, media } = incident;
  const text = (value: string) => (
    <span dir="auto" className="block whitespace-pre-line">
      {value}
    </span>
  );
  return (
    <>
      <header className="flex flex-col gap-3">
        <h1 className="text-h1 font-semibold">
          {t(`types.${type}`)}:{' '}
          <Link
            href={recordHref(surface, 'children', child.id)}
            className="focus-ring rounded-sm underline-offset-4 hover:underline"
          >
            <bdi>{child.name[locale]}</bdi>
          </Link>
        </h1>
        <IncidentBadges incident={incident} />
      </header>
      <Section title={t('whatHappened')}>
        <p className="text-secondary">{formatDateTime(occurred_at, locale, { timeZone })}</p>
        {text(description)}
        <h3 className="font-semibold">{t('actions')}</h3>
        {actions_taken ? text(actions_taken) : <p className="text-secondary">{t('noActions')}</p>}
        <Gallery photos={media} label={t('photos')} />
        {can('incident:create') && can('media:create') && isWaiting(incident) ? (
          <AddPhoto
            ownerType="incident"
            ownerId={id}
            describedAs={t('photoAddTo', { name: child.name[locale] })}
            onChange={reload}
          />
        ) : null}
      </Section>
    </>
  );
}

function Acknowledgments({ incident, timeZone }: Pick<RecordProps, 'incident' | 'timeZone'>) {
  const t = useTranslations('incidents');
  const locale = useLocale();
  return (
    <ul className="flex flex-col gap-2">
      {incident.acknowledgments.map(({ guardian_name, acknowledged_at }) => (
        <li key={`${guardian_name} ${acknowledged_at}`} className="flex items-start gap-2">
          <CheckCheck aria-hidden className="mt-1 size-5 shrink-0 text-success-600" />
          {t('confirmedBy', {
            name: isolate(guardian_name),
            time: formatDateTime(acknowledged_at, locale, { timeZone }),
          })}
        </li>
      ))}
    </ul>
  );
}

/** KF-S5-COMM-007: a guardian says that they read it. */
function ForFamily({ incident, timeZone, put }: RecordProps) {
  const t = useTranslations('incidents');
  const api = useApi();
  const confirm = useMutation({
    mutationFn: () =>
      api.request('post', '/incidents/{id}/acknowledge', { params: { id: incident.id } }),
    onSuccess: (answer) => {
      toast.success(t('confirmedToast'));
      return put(answer);
    },
  });
  return (
    <Section title={t('confirmation')}>
      <Acknowledgments incident={incident} timeZone={timeZone} />
      {incident.acknowledged_by_me ? null : (
        <>
          <p>{t('confirmHelp')}</p>
          <Failure error={confirm.error} />
          <Button
            className="min-h-touch-lg"
            loading={confirm.isPending}
            onClick={() => confirm.mutate()}
          >
            {t('confirm')}
          </Button>
        </>
      )}
    </Section>
  );
}

/** The manager's side: calls, corrections, the approval and the end. Others only read it. */
function Review(props: ReviewProps) {
  const t = useTranslations('incidents');
  const locale = useLocale();
  const { can } = useViewer();
  const { branchName, classroomName } = usePlaces();
  const { incident, review, timeZone } = props;
  const [open, setOpen] = useState<'edit' | 'approve' | 'call' | 'close' | null>(null);
  const close = () => setOpen(null);
  const waiting = isWaiting(incident);
  const closed = incident.status === 'CLOSED';
  const changes = can('incident:update') && !closed;
  const mustCall = needsCall(incident);
  const at = (moment: string) => formatDateTime(moment, locale, { timeZone });
  const place = [
    can('branch:read') ? branchName(review.branch_id) : null,
    classroomName(review.classroom_id),
  ];
  return (
    <>
      <Section title={t('calls')}>
        {review.contacts.length === 0 ? (
          <p className="text-secondary">{t('noCalls')}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {review.contacts.map(({ id, guardian, outcome, contacted_at, note, recorded_by }) => (
              <li key={id} className="flex flex-col items-start gap-1">
                <Badge
                  tone={outcome === 'REACHED' ? 'success' : 'warning'}
                  icon={outcome === 'REACHED' ? PhoneCall : PhoneMissed}
                >
                  {t(`outcome.${outcome}`)}
                </Badge>
                <p>
                  <bdi>{guardian.name}</bdi> · {at(contacted_at)}
                </p>
                {note ? <p dir="auto">{note}</p> : null}
                <p className="text-body-sm text-secondary">
                  {t('recordedBy', { name: isolate(recorded_by.display_name) })}
                </p>
              </li>
            ))}
          </ul>
        )}
        {mustCall && !closed ? (
          <p className="rounded-md bg-danger-100 p-3 font-medium">{t('callNeeded')}</p>
        ) : null}
        {changes ? (
          <>
            {mustCall ? <PhoneNumbers childId={incident.child.id} /> : null}
            <Button
              variant="secondary"
              icon={<Phone />}
              className="self-start"
              onClick={() => setOpen('call')}
            >
              {t('recordCall')}
            </Button>
          </>
        ) : null}
      </Section>

      <Section title={t('course')}>
        <Facts
          rows={[
            [
              t('filedBy'),
              t('byAt', { name: isolate(review.filed_by.display_name), time: at(review.filed_at) }),
            ],
            [t('place'), place.filter((name) => name && name !== '…').join(' · ') || '—'],
            [
              t('approval'),
              incident.approved_at
                ? t('byAt', {
                    name: isolate(review.approved_by?.display_name ?? '—'),
                    time: at(incident.approved_at),
                  })
                : t('notApproved'),
            ],
            [t('told'), incident.notified_at ? at(incident.notified_at) : t('notTold')],
            ...(review.closed_at
              ? [
                  [t('closedAt'), at(review.closed_at)] as const,
                  [
                    t('closeNote'),
                    <span key="note" dir="auto">
                      {review.close_note}
                    </span>,
                  ] as const,
                ]
              : []),
          ]}
        />
        {incident.approved_at ? (
          incident.acknowledgments.length > 0 ? (
            <Acknowledgments incident={incident} timeZone={timeZone} />
          ) : (
            <p className="font-medium">{t('nobodyConfirmed')}</p>
          )
        ) : null}
      </Section>

      {changes ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-3">
            {waiting && can('incident:approve') ? (
              <Button className="min-h-touch-lg" onClick={() => setOpen('approve')}>
                {t('approve')}
              </Button>
            ) : null}
            {waiting ? (
              <Button
                variant="secondary"
                className="min-h-touch-lg"
                onClick={() => setOpen('edit')}
              >
                {t('correct')}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              className="min-h-touch-lg"
              disabled={mustCall}
              aria-describedby={mustCall ? 'close-needs-call' : undefined}
              onClick={() => setOpen('close')}
            >
              {t(waiting ? 'closeUntold' : 'close')}
            </Button>
          </div>
          {mustCall ? (
            <p id="close-needs-call" className="text-secondary">
              {t('closeNeedsCall')}
            </p>
          ) : null}
        </div>
      ) : null}

      {open === 'approve' ? <Approve {...props} onClose={close} /> : null}
      {open === 'edit' ? <Correct {...props} onClose={close} /> : null}
      {open === 'call' ? <RecordCall {...props} onClose={close} /> : null}
      {open === 'close' ? <Close {...props} onClose={close} /> : null}
    </>
  );
}

function PhoneNumbers({ childId }: { childId: string }) {
  const t = useTranslations('incidents');
  const guardians = useGuardians(childId);
  return (
    <ul className="flex flex-col gap-1">
      {guardians.data?.map(({ guardian }) =>
        'phone' in guardian && guardian.phone ? (
          <li key={guardian.id}>
            <a
              href={`tel:${guardian.phone}`}
              className="focus-ring inline-flex min-h-touch items-center gap-2 rounded-md font-medium text-primary-600 underline underline-offset-4"
            >
              <Phone aria-hidden className="size-5" />
              {t('callName', { name: isolate(guardian.full_name) })}
              <bdi dir="ltr">{guardian.phone}</bdi>
            </a>
          </li>
        ) : null,
      )}
    </ul>
  );
}

function Approve({
  incident,
  review,
  put,
  reload,
  onClose,
}: ReviewProps & { onClose: () => void }) {
  const t = useTranslations('incidents');
  const api = useApi();
  const approve = useMutation({
    mutationFn: () =>
      api.request('post', '/incidents/{id}/approve', {
        params: { id: incident.id },
        ifMatch: versionTag(review.version),
      }),
    onSuccess: (answer) => {
      toast.success(t('approved'));
      onClose();
      void put(answer);
    },
    onError: reload,
  });
  return (
    <Confirm
      destructive={false}
      title={t('approveTitle')}
      body={
        <>
          <span className="block">{t('approveBody')}</span>
          {needsCall(incident) ? (
            <span className="mt-2 block font-medium text-danger-600">{t('approveUncalled')}</span>
          ) : null}
        </>
      }
      action={t('approve')}
      pending={approve.isPending}
      failure={<Failure error={approve.error} />}
      onConfirm={() => approve.mutate()}
      onClose={onClose}
    />
  );
}

function Correct({
  incident,
  review,
  timeZone,
  put,
  reload,
  onClose,
}: ReviewProps & { onClose: () => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const [severity, setSeverity] = useState<string>(incident.severity);
  const opened = toLocalInput(incident.occurred_at, timeZone);
  const form = useForm({
    schema: {
      safeParse: (body) => {
        // Only what changed is sent, but a serious incident needs the measures either way.
        const whole = { ...incident, ...(body as Partial<Incident>) };
        const missing = whole.severity === 'SERIOUS' && !whole.actions_taken;
        const parsed = forFiling(incidentUpdateRequestSchema).safeParse(body);
        if (!missing) return parsed;
        const issue = { path: ['actions_taken'] };
        return {
          success: false,
          error: { issues: parsed.success ? [issue] : [...parsed.error.issues, issue] },
        };
      },
    },
    changesOnly: true,
    shape: ({ occurred_at: at, ...rest }) => ({
      ...rest,
      // The control shows minutes. A time that was left alone keeps its seconds.
      occurred_at:
        at === opened ? incident.occurred_at : fromLocalInput(String(at ?? ''), timeZone),
    }),
    send: (body: RequestBodyOf<'/incidents/{id}', 'patch'>) =>
      api.request('patch', '/incidents/{id}', {
        params: { id: incident.id },
        ifMatch: versionTag(review.version),
        body,
      }),
    onDone: (answer) => {
      if (answer) {
        void put(answer);
        toast.success(t('incidents.corrected'));
      }
      onClose();
    },
  });
  return (
    <Sheet title={t('incidents.correct')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        {form.failure ? (
          <Button variant="secondary" onClick={() => (reload(), onClose())}>
            {t('incidents.reload')}
          </Button>
        ) : null}
        <Select
          label={t('incidents.type')}
          name="/type"
          defaultValue={incident.type}
          error={form.messageFor('/type')}
        >
          {TYPES.map((value) => (
            <option key={value} value={value}>
              {t(`incidents.types.${value}`)}
            </option>
          ))}
        </Select>
        <Choice
          legend={t('incidents.severity')}
          name="/severity"
          defaultValue={incident.severity}
          error={form.messageFor('/severity')}
          onChoose={setSeverity}
          options={SEVERITIES.map((value) => ({
            value,
            label: STATUS.IncidentSeverity[value][locale],
            helper: t(`incidents.severityHelp.${value}`),
          }))}
        />
        <Input
          type="datetime-local"
          label={t('incidents.when')}
          name="/occurred_at"
          requiredText={t('common.required')}
          defaultValue={opened}
          error={form.problemAt('/occurred_at') ? t('incidents.timeInvalid') : undefined}
        />
        <Textarea
          label={t('incidents.description')}
          helper={t('incidents.descriptionHelp')}
          name="/description"
          dir="auto"
          rows={5}
          maxLength={2000}
          data-nullable
          requiredText={t('common.required')}
          defaultValue={incident.description}
          error={form.messageFor('/description')}
        />
        <Textarea
          label={t('incidents.actions')}
          helper={t('incidents.actionsHelp')}
          name="/actions_taken"
          dir="auto"
          maxLength={2000}
          data-nullable
          {...(severity === 'SERIOUS' ? { requiredText: t('common.required') } : {})}
          defaultValue={incident.actions_taken ?? ''}
          error={form.messageFor('/actions_taken')}
        />
        <Button type="submit" loading={form.pending}>
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

function RecordCall({ incident, timeZone, put, onClose }: ReviewProps & { onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const guardians = useGuardians(incident.child.id);
  const [now] = useState(() => new Date().toISOString());
  const form = useForm({
    schema: forContact(incidentContactCreateRequestSchema, incident.occurred_at),
    shape: ({ contacted_at: at, ...rest }) => ({
      ...rest,
      ...(typeof at === 'string'
        ? { contacted_at: at === toLocalInput(now, timeZone) ? now : fromLocalInput(at, timeZone) }
        : {}),
    }),
    send: (body: RequestBodyOf<'/incidents/{id}/contacts', 'post'>) =>
      api.request('post', '/incidents/{id}/contacts', { params: { id: incident.id }, body }),
    onDone: (answer) => {
      if (answer) void put(answer);
      toast.success(t('incidents.callRecorded'));
      onClose();
    },
  });
  const required = t('common.required');
  return (
    <Sheet title={t('incidents.recordCall')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <Loaded query={guardians}>
          {(rows) => (
            <Select
              label={t('incidents.calledWhom')}
              name="/guardian_id"
              requiredText={required}
              defaultValue={rows.find(({ is_primary }) => is_primary)?.guardian.id ?? ''}
              error={form.messageFor('/guardian_id')}
            >
              <option value="">{t('common.choose')}</option>
              {rows.map(({ guardian }) => (
                <option key={guardian.id} value={guardian.id}>
                  {guardian.full_name}
                </option>
              ))}
            </Select>
          )}
        </Loaded>
        <Choice
          legend={t('incidents.callOutcome')}
          name="/outcome"
          error={form.messageFor('/outcome')}
          options={(['REACHED', 'MISSED'] as const).map((value) => ({
            value,
            label: t(`incidents.outcome.${value}`),
          }))}
        />
        <Input
          type="datetime-local"
          label={t('incidents.callTime')}
          name="/contacted_at"
          requiredText={required}
          defaultValue={toLocalInput(now, timeZone)}
          error={form.messageFor('/contacted_at')}
        />
        <Textarea
          label={t('incidents.callNote')}
          helper={t('incidents.neverShown')}
          name="/note"
          dir="auto"
          maxLength={500}
          error={form.messageFor('/note')}
        />
        <p className="text-secondary">{t('incidents.callFinal')}</p>
        <Button type="submit" loading={form.pending}>
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

function Close({ incident, review, put, onClose }: ReviewProps & { onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const untold = isWaiting(incident);
  const title = t(untold ? 'incidents.closeUntold' : 'incidents.close');
  const form = useForm({
    schema: incidentCloseRequestSchema,
    send: (body: RequestBodyOf<'/incidents/{id}/close', 'post'>) =>
      api.request('post', '/incidents/{id}/close', {
        params: { id: incident.id },
        ifMatch: versionTag(review.version),
        body,
      }),
    onDone: (answer) => {
      if (answer) void put(answer);
      toast.success(t('incidents.closed'));
      onClose();
    },
  });
  return (
    <Sheet title={title} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <p className={untold ? 'rounded-md bg-warning-100 p-3 font-medium' : undefined}>
          {t(untold ? 'incidents.closeUntoldBody' : 'incidents.closeBody')}
        </p>
        {!untold && incident.acknowledgments.length === 0 ? (
          <p className="font-medium">{t('incidents.nobodyConfirmed')}</p>
        ) : null}
        <Textarea
          label={t('incidents.closeNote')}
          helper={t('incidents.neverShown')}
          name="/note"
          dir="auto"
          maxLength={500}
          requiredText={t('common.required')}
          error={form.messageFor('/note')}
        />
        <Button type="submit" variant={untold ? 'destructive' : 'primary'} loading={form.pending}>
          {title}
        </Button>
      </form>
    </Sheet>
  );
}
