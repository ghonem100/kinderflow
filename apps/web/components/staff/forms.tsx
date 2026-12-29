'use client';

import {
  roleGrantRequestSchema,
  userInviteRequestSchema,
  userUpdateRequestSchema,
  type RequestBodyOf,
  type StaffRole,
} from '@kf/contracts';
import { Button, Input, Select, toast } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { usePlaces, versionTag } from '@/components/children/data';
import { Choice, Failure } from '@/components/forms/parts';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import {
  PLACE_OF,
  isStaffRole,
  useAssignableRoles,
  useStaffRefusal,
  useUserKeys,
  type User,
} from './data';

type MessageFor = (name: string) => string | undefined;

/** A role, and the branch or classroom that it needs. */
function RoleFields({ messageFor }: { messageFor: MessageFor }) {
  const t = useTranslations();
  const locale = useLocale();
  const roles = useAssignableRoles();
  const { branches, classrooms } = usePlaces();
  const [role, setRole] = useState<StaffRole | ''>('');
  const needs = role ? PLACE_OF[role] : null;
  const open = (branches ?? []).filter(({ status }) => status === 'ACTIVE');
  const rooms = (classrooms ?? []).filter(({ status }) => status !== 'ARCHIVED');
  // Most managers have one branch, so there is nothing to choose.
  const only = open.length === 1 ? open[0]?.id : undefined;
  return (
    <>
      <Select
        label={t('staff.role')}
        name="/role"
        helper={role ? t(`staff.may.${role}`) : undefined}
        requiredText={t('common.required')}
        error={messageFor('/role')}
        value={role}
        onChange={({ target }) => setRole(isStaffRole(target.value) ? target.value : '')}
      >
        <option value="">{t('common.choose')}</option>
        {roles?.map((code) => (
          <option key={code} value={code}>
            {t(`staff.roles.${code}`)}
          </option>
        ))}
      </Select>
      {needs === 'branch' ? (
        <Select
          key={only}
          label={t('fields.branch')}
          name="/branch_id"
          requiredText={t('common.required')}
          defaultValue={only ?? ''}
          error={messageFor('/branch_id')}
        >
          <option value="">{t('common.choose')}</option>
          {open.map(({ id, name }) => (
            <option key={id} value={id}>
              {name[locale]}
            </option>
          ))}
        </Select>
      ) : null}
      {needs === 'classroom' ? (
        <Select
          label={t('fields.classroom')}
          name="/classroom_id"
          helper={classrooms && rooms.length === 0 ? t('staff.noRooms') : undefined}
          requiredText={t('common.required')}
          // The general text speaks of a classroom that a child did not fit into.
          error={messageFor('/classroom_id') && t('fields.invalid.choice')}
        >
          <option value="">{t('common.choose')}</option>
          {open.map((branch) => (
            <optgroup key={branch.id} label={branch.name[locale]}>
              {rooms
                .filter(({ branch_id }) => branch_id === branch.id)
                .map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name[locale]}
                  </option>
                ))}
            </optgroup>
          ))}
        </Select>
      ) : null}
    </>
  );
}

/** The contract cannot say that a role needs a place, so a missing one is marked here. */
const withPlace = (schema: typeof roleGrantRequestSchema | typeof userInviteRequestSchema) => ({
  safeParse: (value: unknown) => {
    const parsed = schema.safeParse(value);
    const { role, ...body } = value as Record<string, unknown>;
    const needs = typeof role === 'string' && isStaffRole(role) ? PLACE_OF[role] : null;
    const field = needs && `${needs}_id`;
    if (!field || body[field] !== undefined) return parsed;
    return {
      success: false as const,
      error: { issues: [...(parsed.success ? [] : parsed.error.issues), { path: [field] }] },
    };
  },
});
const inviteSchema = withPlace(userInviteRequestSchema);
const grantSchema = withPlace(roleGrantRequestSchema);

export function InviteSheet({ onClose }: { onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useUserKeys('');
  const refusal = useStaffRefusal();
  const form = useForm({
    schema: inviteSchema,
    send: (body: RequestBodyOf<'/users/invite', 'post'>) =>
      api.request('post', '/users/invite', { body }),
    onDone: () => {
      void refresh();
      toast.success(t('staff.invited'));
      onClose();
    },
  });
  return (
    <Sheet title={t('staff.invite')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <p className="text-secondary">{t('staff.inviteHelp')}</p>
        <Failure
          error={form.failure}
          message={refusal(form.failure, {
            DUPLICATE_RESOURCE: 'emailTaken',
            STATE_TRANSITION_INVALID: 'placeClosed',
          })}
        />
        <Input
          label={t('fields.fullName')}
          name="/display_name"
          dir="auto"
          autoComplete="off"
          maxLength={120}
          requiredText={t('common.required')}
          error={form.messageFor('/display_name')}
        />
        <Input
          type="email"
          label={t('fields.email')}
          name="/email"
          dir="ltr"
          autoComplete="off"
          maxLength={320}
          requiredText={t('common.required')}
          error={form.messageFor('/email')}
        />
        <RoleFields messageFor={form.messageFor} />
        <Choice
          legend={t('staff.language')}
          name="/locale"
          defaultValue="ar"
          options={[
            { value: 'ar', label: t('staff.languages.ar') },
            { value: 'en', label: t('staff.languages.en') },
          ]}
        />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('staff.send')}
        </Button>
      </form>
    </Sheet>
  );
}

export function AddRole({ user, onClose }: { user: User; onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useUserKeys(user.id);
  const refusal = useStaffRefusal();
  const form = useForm({
    schema: grantSchema,
    send: (body: RequestBodyOf<'/users/{id}/roles', 'post'>) =>
      api.request('post', '/users/{id}/roles', { params: { id: user.id }, body }),
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('staff.addRole')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure
          error={form.failure}
          message={refusal(form.failure, {
            DUPLICATE_RESOURCE: 'hasRole',
            STATE_TRANSITION_INVALID: 'placeClosed',
          })}
        />
        <RoleFields messageFor={form.messageFor} />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

export function EditUser({ user, onClose }: { user: User; onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useUserKeys(user.id);
  const form = useForm({
    schema: userUpdateRequestSchema,
    changesOnly: true,
    send: (body: RequestBodyOf<'/users/{id}', 'patch'>) =>
      api.request('patch', '/users/{id}', {
        params: { id: user.id },
        ifMatch: versionTag(user.version),
        body,
      }),
    onDone: (saved) => {
      void refresh();
      if (saved) toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('staff.edit')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <Input
          label={t('fields.fullName')}
          name="/display_name"
          dir="auto"
          maxLength={120}
          requiredText={t('common.required')}
          defaultValue={user.display_name}
          error={form.messageFor('/display_name')}
        />
        <Input
          type="tel"
          label={t('fields.phone')}
          helper={t('fields.phoneHelp')}
          name="/phone"
          data-nullable
          dir="ltr"
          defaultValue={user.phone ?? ''}
          error={form.messageFor('/phone')}
        />
        <Select
          label={t('staff.language')}
          name="/locale"
          data-nullable
          defaultValue={user.locale ?? ''}
          error={form.messageFor('/locale')}
        >
          <option value="">{t('staff.languages.nursery')}</option>
          <option value="ar">{t('staff.languages.ar')}</option>
          <option value="en">{t('staff.languages.en')}</option>
          {user.locale && !['ar', 'en'].includes(user.locale) ? (
            <option value={user.locale}>{user.locale}</option>
          ) : null}
        </Select>
        <p className="text-body-sm text-secondary">{t('staff.emailFixed')}</p>
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}
