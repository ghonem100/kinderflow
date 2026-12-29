'use client';

import { Input, Select, STATUS, Textarea } from '@kf/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Loaded } from '@/components/children/section';
import { useChildKeys } from '@/components/children/data';
import { useApi } from '@/lib/api/provider';
import type { Schema } from '@/lib/forms';
import type { useForm } from '@/lib/use-form';
import { fromLocalInput, toLocalInput } from '@/lib/attendance/view';
import type { Direction, Person } from './data';

type Form = Pick<ReturnType<typeof useForm>, 'messageFor'>;

export interface EntryValues {
  readonly direction: Direction;
  readonly at: string;
  readonly person: Person | null;
}

/** What happened, as the manager says it was: the direction, the time and who collected. */
export function EntryFields({
  form,
  childId,
  values: { direction: first, at, person },
  timeZone,
}: {
  form: Form;
  childId: string;
  values: EntryValues;
  timeZone: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const { key } = useChildKeys(childId);
  const [direction, setDirection] = useState(first);
  const pickups = useQuery({
    queryKey: key('pickups'),
    queryFn: ({ signal }) =>
      api.request('get', '/children/{id}/authorized-pickups', { params: { id: childId }, signal }),
    select: ({ data }) => data,
    enabled: direction === 'CHECK_OUT',
  });
  return (
    <>
      <Select
        label={t('attendanceAdmin.direction')}
        name="/direction"
        value={direction}
        onChange={({ target }) => setDirection(target.value as Direction)}
        error={form.messageFor('/direction')}
      >
        {(['CHECK_IN', 'CHECK_OUT'] as const).map((value) => (
          <option key={value} value={value}>
            {STATUS.AttendanceDirection[value][locale]}
          </option>
        ))}
      </Select>
      <Input
        label={t('attendanceAdmin.time')}
        name="/occurred_at"
        type="datetime-local"
        requiredText={t('common.required')}
        defaultValue={toLocalInput(at, timeZone)}
        error={form.messageFor('/occurred_at')}
      />
      {direction === 'CHECK_OUT' ? (
        <Loaded query={pickups}>
          {(people) => {
            const listed = people.map(({ id, full_name }) => ({ id, full_name }));
            // Someone who was taken off the list since then may still have collected the child.
            const former =
              person?.id && !listed.some(({ id }) => id === person.id)
                ? [{ id: person.id, full_name: person.full_name }]
                : [];
            return (
              <>
                <Select
                  label={t('attendanceAdmin.person')}
                  name="/pickup_person_id"
                  defaultValue={person?.id ?? ''}
                  error={form.messageFor('/pickup_person_id')}
                >
                  <option value="">{t('attendanceAdmin.notListed')}</option>
                  {[...listed, ...former].map(({ id, full_name }) => (
                    <option key={id} value={id}>
                      {full_name}
                    </option>
                  ))}
                </Select>
                <Input
                  label={t('attendanceAdmin.presented')}
                  helper={t('attendanceAdmin.presentedHelp')}
                  name="/presented_person"
                  dir="auto"
                  maxLength={200}
                  defaultValue={person && !person.id ? person.full_name : ''}
                  error={form.messageFor('/presented_person')}
                />
              </>
            );
          }}
        </Loaded>
      ) : null}
    </>
  );
}

/** BR-12: no correction without a reason. */
export function ReasonField({ form }: { form: Form }) {
  const t = useTranslations();
  return (
    <Textarea
      label={t('attendanceAdmin.reason')}
      helper={t('attendanceAdmin.reasonHelp')}
      name="/reason"
      dir="auto"
      rows={3}
      maxLength={500}
      requiredText={t('common.required')}
      error={form.messageFor('/reason')}
    />
  );
}

/**
 * Adds what the controls do not hold, and turns the local time into a moment. The control
 * shows minutes. A time that was left alone keeps its seconds, or an event could slip in
 * front of another one of the same minute.
 */
export const shapeEntry =
  (fixed: Readonly<Record<string, unknown>>, timeZone: string, opened: string) =>
  ({ occurred_at: local, presented_person: name, ...rest }: Record<string, unknown>) => ({
    ...fixed,
    ...rest,
    ...(typeof local === 'string'
      ? {
          occurred_at:
            local === toLocalInput(opened, timeZone) ? opened : fromLocalInput(local, timeZone),
        }
      : {}),
    // Someone on the list was chosen, so the typed name says nothing more.
    ...(name && !rest.pickup_person_id ? { presented_person: name } : {}),
  });

/** A check-out without a person is refused by the server too. This says it beside the field. */
export const withPerson = (schema: Schema): Schema => ({
  safeParse: (value) => {
    const parsed = schema.safeParse(value);
    const { direction, pickup_person_id, presented_person } = value as Record<string, unknown>;
    if (direction !== 'CHECK_OUT' || pickup_person_id || presented_person) return parsed;
    const issue = { path: ['presented_person'] };
    return {
      success: false,
      error: { issues: parsed.success ? [issue] : [...parsed.error.issues, issue] },
    };
  },
});
