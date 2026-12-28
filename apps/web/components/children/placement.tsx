'use client';

import { Select, Textarea } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useViewer } from '@/components/roles';
import type { ProblemKey } from '@/lib/forms';
import { usePlaces } from './data';

interface PlacementFieldsProps {
  readonly branch?: string;
  readonly classroom?: string;
  readonly messageFor: (name: string) => string | undefined;
  readonly problemAt: (name: string) => ProblemKey | undefined;
  readonly helper?: string;
  readonly overrideReason?: string;
}

/** The branch, then a classroom inside it, and the owner's way past a limit (BR-02, BR-03). */
export function PlacementFields({
  branch: initialBranch = '',
  classroom: initialClassroom = '',
  messageFor,
  problemAt,
  helper,
  overrideReason,
}: PlacementFieldsProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { is } = useViewer();
  const { branches, classrooms } = usePlaces();
  const [chosen, setChosen] = useState(initialBranch);
  const [classroom, setClassroom] = useState(initialClassroom);

  const open = (branches ?? []).filter(
    ({ id, status }) => status === 'ACTIVE' || id === initialBranch,
  );
  // Most managers have one branch, so there is nothing to choose.
  const branch = chosen || (open.length === 1 ? (open[0]?.id ?? '') : '');
  const problem = problemAt('/classroom_id');
  const limit =
    problem === 'errors.classroom_capacity_exceeded' || problem === 'errors.age_range_violation';

  return (
    <>
      <Select
        label={t('fields.branch')}
        name="/branch_id"
        requiredText={t('common.required')}
        error={messageFor('/branch_id')}
        value={branch}
        onChange={(event) => {
          setChosen(event.target.value);
          setClassroom('');
        }}
      >
        <option value="">{t('common.choose')}</option>
        {/* Until the list is here, the form still has to hold the current value. */}
        {branches || !initialBranch ? null : <option value={initialBranch}>…</option>}
        {open.map(({ id, name }) => (
          <option key={id} value={id}>
            {name[locale]}
          </option>
        ))}
      </Select>
      <Select
        label={t('fields.classroom')}
        name="/classroom_id"
        data-nullable
        helper={helper}
        error={messageFor('/classroom_id')}
        value={classroom}
        disabled={!branch}
        onChange={(event) => setClassroom(event.target.value)}
      >
        <option value="">{t('fields.noClassroom')}</option>
        {classrooms || !initialClassroom ? null : <option value={initialClassroom}>…</option>}
        {(classrooms ?? [])
          .filter(
            ({ id, branch_id, status }) =>
              branch_id === branch && (status === 'ACTIVE' || id === initialClassroom),
          )
          .map(({ id, name }) => (
            <option key={id} value={id}>
              {name[locale]}
            </option>
          ))}
      </Select>
      {is('OWNER') && (limit || overrideReason) ? (
        <Textarea
          label={t('fields.overrideReason')}
          helper={t('fields.overrideHelp')}
          name="/placement_override/reason"
          dir="auto"
          maxLength={500}
          defaultValue={overrideReason}
          error={messageFor('/placement_override/reason')}
        />
      ) : null}
    </>
  );
}
