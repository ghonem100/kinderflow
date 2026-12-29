'use client';

import type { RequestBodyOf } from '@kf/contracts';
import { Button, Input, STATUS, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { useDayLog, useRefreshActivities, type ActivityEntry } from '@/components/activity/data';
import { useDescribe } from '@/components/activity/describe';
import { useClock } from '@/components/attendance/parts';
import { versionTag } from '@/components/children/data';
import { Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { Confirm, Sheet } from '@/components/sheet';
import { draftFrom, payloadOf, type Payload, type QuickType } from '@/lib/activity/entry';
import { useApi } from '@/lib/api/provider';
import { useTimeZone } from '@/lib/attendance/provider';
import { fromLocalInput, toLocalInput } from '@/lib/attendance/view';
import { EntryPhotos } from './photos';
import { Presets } from './presets';

/** Everything logged today, with corrections of one's own entries until the report is approved (FL-07). */
export function DayLog({
  roomId,
  date,
  onClose,
}: {
  roomId: string;
  date: string;
  onClose: () => void;
}) {
  const t = useTranslations('log');
  const log = useDayLog(roomId, date);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ActivityEntry | null>(null);
  return (
    <Sheet title={t('dayLog')} guarded={editing !== null} onClose={onClose}>
      <p className="mb-4 text-secondary">{t('dayLogHint')}</p>
      <Loaded query={log}>
        {(entries) => (
          <ul className="flex flex-col divide-y divide-default">
            {entries.map((entry) => (
              <li key={entry.id} className="py-4">
                {editing === entry.id ? (
                  <Edit entry={entry} onDone={() => setEditing(null)} />
                ) : (
                  <Row
                    entry={entry}
                    onEdit={() => setEditing(entry.id)}
                    onRemove={() => setRemoving(entry)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      {removing ? <Remove entry={removing} onClose={() => setRemoving(null)} /> : null}
    </Sheet>
  );
}

function Row({
  entry,
  onEdit,
  onRemove,
}: {
  entry: ActivityEntry;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations('log');
  const locale = useLocale();
  const clock = useClock();
  const { title, words } = useDescribe(clock)(entry.type, entry.payload);
  const { icon: Icon } = STATUS.ActivityType[entry.type];
  const name = entry.child.name[locale];
  return (
    <div className="flex gap-3">
      <Icon aria-hidden className="mt-1 size-5 shrink-0 text-secondary" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          <bdi>{name}</bdi>
        </p>
        <p>{title}</p>
        {words ? <p dir="auto">{words}</p> : null}
        <p className="text-body-sm text-secondary">
          {t('by', { time: clock(entry.occurred_at), name: entry.recorded_by.display_name })}
        </p>
        <EntryPhotos entry={entry} what={title} />
        {entry.can_edit ? (
          <div className="mt-1 flex gap-2">
            <Button
              variant="ghost"
              className="min-h-touch-lg px-3"
              aria-label={t('editOf', { what: title, name })}
              onClick={onEdit}
            >
              {t('edit')}
            </Button>
            <Button
              variant="ghost"
              className="min-h-touch-lg px-3"
              aria-label={t('removeOf', { what: title, name })}
              onClick={onRemove}
            >
              {t('remove')}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

type Update = RequestBodyOf<'/activity-entries/{id}', 'patch'>;

function Edit({ entry, onDone }: { entry: ActivityEntry; onDone: () => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const api = useApi();
  const refresh = useRefreshActivities();
  const { type, payload } = entry;
  const [draft, setDraft] = useState(() => draftFrom(type as QuickType, payload));
  const nap = type === 'NAP' ? (payload as { started_at: string; ended_at: string }) : null;
  const timeOf = (moment: string | undefined) =>
    moment ? toLocalInput(moment, timeZone).slice(11) : '';
  const [from, setFrom] = useState(timeOf(nap?.started_at));
  const [to, setTo] = useState(timeOf(nap?.ended_at));
  const onDay = (time: string) => fromLocalInput(`${entry.date}T${time}`, timeZone);

  const next: Payload | null = nap
    ? from && to
      ? { started_at: onDay(from), ended_at: onDay(to) }
      : null
    : payloadOf(draft);
  const backwards = nap !== null && from !== '' && to !== '' && from >= to;

  const save = useMutation({
    mutationFn: (body: Update) =>
      api.request('patch', '/activity-entries/{id}', {
        params: { id: entry.id },
        ifMatch: versionTag(entry.version),
        body,
      }),
    onSuccess: () => {
      toast.success(t('common.saved'));
      onDone();
    },
    onSettled: () => refresh(),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (next && !backwards) save.mutate({ payload: next as NonNullable<Update['payload']> });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="font-semibold">
        <bdi>{entry.child.name[locale]}</bdi>
      </p>
      <Failure error={save.error} />
      {nap ? (
        <div className="grid grid-cols-2 gap-3">
          <Input
            type="time"
            label={t('log.napFrom')}
            value={from}
            onChange={({ target }) => setFrom(target.value)}
          />
          <Input
            type="time"
            label={t('log.napTo')}
            value={to}
            error={backwards ? t('log.timeBeforeSleep') : undefined}
            onChange={({ target }) => setTo(target.value)}
          />
        </div>
      ) : (
        <Presets draft={draft} words onChange={setDraft} />
      )}
      <div className="flex gap-3">
        <Button
          type="submit"
          className="min-h-touch-lg flex-1"
          disabled={!next || backwards}
          loading={save.isPending}
        >
          {t('log.save')}
        </Button>
        <Button variant="secondary" className="min-h-touch-lg flex-1" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}

function Remove({ entry, onClose }: { entry: ActivityEntry; onClose: () => void }) {
  const t = useTranslations('log');
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshActivities();
  const clock = useClock();
  const { title } = useDescribe(clock)(entry.type, entry.payload);
  const remove = useMutation({
    mutationFn: () => api.request('delete', '/activity-entries/{id}', { params: { id: entry.id } }),
    onSuccess: onClose,
    onSettled: () => refresh(),
  });
  return (
    <Confirm
      title={t('removeTitle')}
      body={t('removeBody', { what: title, name: entry.child.name[locale] })}
      action={t('remove')}
      pending={remove.isPending}
      failure={<Failure error={remove.error} />}
      onConfirm={() => remove.mutate()}
      onClose={onClose}
    />
  );
}
