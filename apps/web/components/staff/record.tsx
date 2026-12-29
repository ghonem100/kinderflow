'use client';

import { formatDate, formatDateTime } from '@kf/i18n';
import { Badge, Button, StatusBadge, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { MonitorSmartphone, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { BackLink, Panel } from '@/components/billing/parts';
import { Facts, Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Confirm } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import {
  invitationIsOver,
  isStaffRole,
  useManages,
  useRoleText,
  useSessions,
  useStaffRefusal,
  useUser,
  useUserKeys,
  type RoleAssignment,
  type User,
  type UserSession,
} from './data';
import { AddRole, EditUser } from './forms';

/** One member of staff: the account, the roles, and where it is signed in. */
export function StaffPage({ id, self }: { id: string; self: boolean }) {
  const t = useTranslations('sections');
  const query = useUser(id);
  const manages = useManages();
  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/console/staff">{t('staff')}</BackLink>
      <Loaded query={query}>
        {(user) => (
          <>
            <Head user={user} self={self} manages={manages(user)} />
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <Roles user={user} self={self} manages={manages(user)} />
              {/* The API hides the sessions of a colleague whom the person does not manage. */}
              {self || manages(user) ? <Sessions userId={user.id} /> : null}
            </div>
          </>
        )}
      </Loaded>
    </div>
  );
}

interface PartProps {
  readonly user: User;
  /** Nobody takes their own access away by accident: those buttons are for other people. */
  readonly self: boolean;
  readonly manages: boolean;
}

function Head({ user, self, manages }: PartProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { can } = useViewer();
  const [open, setOpen] = useState<'edit' | 'deactivate' | 'reactivate' | null>(null);
  const close = () => setOpen(null);
  const { display_name, email, phone, status, last_login_at, invitation_expires_at } = user;
  const off = status === 'DEACTIVATED';
  const language =
    user.locale === null
      ? t('staff.languages.nursery')
      : t(user.locale.startsWith('ar') ? 'staff.languages.ar' : 'staff.languages.en');
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-h1 font-semibold">
          <bdi>{display_name}</bdi>
        </h1>
        <StatusBadge of="UserStatus" value={status} locale={locale} />
        <div className="ms-auto flex flex-wrap gap-3">
          {(self || manages) && can('user:update') ? (
            <Button variant="secondary" onClick={() => setOpen('edit')}>
              {t('common.edit')}
            </Button>
          ) : null}
          {!self && manages && !off && can('user:delete') ? (
            <Button variant="ghost" onClick={() => setOpen('deactivate')}>
              {t('staff.deactivate.action')}
            </Button>
          ) : null}
          {!self && manages && off && can('user:restore') ? (
            <Button onClick={() => setOpen('reactivate')}>{t('staff.reactivate.action')}</Button>
          ) : null}
        </div>
      </div>
      {status === 'INVITED' && manages && can('user:create') ? <Invitation user={user} /> : null}
      <Panel title={t('staff.about')}>
        <Facts
          rows={[
            [
              t('fields.email'),
              <bdi key="e" className="break-all">
                {email}
              </bdi>,
            ],
            [
              t('fields.phone'),
              <bdi key="p" dir="ltr">
                {phone ?? '—'}
              </bdi>,
            ],
            [t('staff.language'), language],
            [
              t('staff.lastSeen'),
              last_login_at ? formatDateTime(last_login_at, locale) : t('staff.never'),
            ],
            [t('staff.added'), formatDate(user.created_at, locale)],
            ...(status === 'INVITED' && invitation_expires_at
              ? [
                  [
                    t('staff.invitationUntil'),
                    formatDateTime(invitation_expires_at, locale),
                  ] as const,
                ]
              : []),
          ]}
        />
      </Panel>
      {open === 'edit' ? <EditUser user={user} onClose={close} /> : null}
      {open === 'deactivate' || open === 'reactivate' ? (
        <AccountStep kind={open} user={user} onClose={close} />
      ) : null}
    </>
  );
}

/** Sends the invitation once more. The old link stops working. */
function Invitation({ user }: { user: User }) {
  const t = useTranslations('staff');
  const api = useApi();
  const { refresh } = useUserKeys(user.id);
  // Inviting again replaces every role by the one in the invitation.
  const only = user.roles.length === 1 ? user.roles[0] : undefined;
  const role = only && isStaffRole(only.role) ? only.role : null;
  const send = useMutation({
    mutationFn: async () => {
      if (!only || !role) return;
      await api.request('post', '/users/invite', {
        body: {
          email: user.email,
          display_name: user.display_name,
          role,
          ...(only.branch_id ? { branch_id: only.branch_id } : {}),
          ...(only.classroom_id ? { classroom_id: only.classroom_id } : {}),
        },
      });
    },
    onSuccess: () => {
      void refresh();
      toast.success(t('invited'));
    },
  });
  return (
    <div className="flex flex-col items-start gap-3 rounded-md border border-default bg-primary-100 p-4">
      <p>{t(invitationIsOver(user) ? 'invitationOverHelp' : 'invitationOpen')}</p>
      <Failure error={send.error} />
      {role ? (
        <Button variant="secondary" loading={send.isPending} onClick={() => send.mutate()}>
          {t('resend')}
        </Button>
      ) : (
        <p className="text-secondary">{t('resendNeedsOneRole')}</p>
      )}
    </div>
  );
}

function AccountStep({
  kind,
  user,
  onClose,
}: {
  kind: 'deactivate' | 'reactivate';
  user: User;
  onClose: () => void;
}) {
  const t = useTranslations('staff');
  const api = useApi();
  const { refresh } = useUserKeys(user.id);
  const refusal = useStaffRefusal();
  const step = useMutation({
    mutationFn: () => {
      const options = { params: { id: user.id } };
      return kind === 'deactivate'
        ? api.request('post', '/users/{id}/deactivate', options)
        : api.request('post', '/users/{id}/reactivate', options);
    },
    onSuccess: () => {
      void refresh();
      toast.success(t(`${kind}.done`));
      onClose();
    },
  });
  return (
    <Confirm
      title={t(`${kind}.title`, { name: user.display_name })}
      body={t(`${kind}.body`)}
      action={t(`${kind}.action`)}
      destructive={kind === 'deactivate'}
      pending={step.isPending}
      failure={
        <Failure
          error={step.error}
          message={refusal(step.error, { STATE_TRANSITION_INVALID: 'lastOwner' })}
        />
      }
      onConfirm={() => step.mutate()}
      onClose={onClose}
    />
  );
}

function Roles({ user, self, manages }: PartProps) {
  const t = useTranslations();
  const { can } = useViewer();
  const text = useRoleText();
  const [adding, setAdding] = useState(false);
  const [taking, setTaking] = useState<RoleAssignment | null>(null);
  const takes = !self && manages && can('role-assignment:delete');
  return (
    <Panel title={t('staff.rolesTitle')}>
      {user.roles.length === 0 ? (
        <p className="text-secondary">{t('staff.noRole')}</p>
      ) : (
        <ul className="divide-y divide-default">
          {user.roles.map((row) => {
            const role = text.role(row.role);
            const place = text.place(row);
            return (
              <li key={row.id} className="flex items-center justify-between gap-4 py-2">
                <span>
                  <span className="font-medium">{role}</span>
                  {place ? (
                    <span className="block text-body-sm text-secondary">
                      <bdi>{place}</bdi>
                    </span>
                  ) : null}
                </span>
                {/* A family's access belongs to the child's record. */}
                {takes && isStaffRole(row.role) ? (
                  <Button
                    variant="ghost"
                    aria-label={`${t('common.remove')}: ${[role, place].filter(Boolean).join(' ')}`}
                    onClick={() => setTaking(row)}
                  >
                    {t('common.remove')}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {manages && user.status !== 'DEACTIVATED' && can('role-assignment:create') ? (
        <Button
          variant="secondary"
          icon={<Plus />}
          className="self-start"
          onClick={() => setAdding(true)}
        >
          {t('staff.addRole')}
        </Button>
      ) : null}
      {adding ? <AddRole user={user} onClose={() => setAdding(false)} /> : null}
      {taking ? <TakeRole user={user} row={taking} onClose={() => setTaking(null)} /> : null}
    </Panel>
  );
}

function TakeRole({
  user,
  row,
  onClose,
}: {
  user: User;
  row: RoleAssignment;
  onClose: () => void;
}) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useUserKeys(user.id);
  const refusal = useStaffRefusal();
  const text = useRoleText();
  const take = useMutation({
    mutationFn: () =>
      api.request('delete', '/users/{id}/roles/{roleAssignmentId}', {
        params: { id: user.id, roleAssignmentId: row.id },
      }),
    onSuccess: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Confirm
      title={t('staff.takeTitle', { role: text.role(row.role) })}
      body={t(user.roles.length === 1 ? 'staff.takeLast' : 'staff.takeBody')}
      action={t('common.remove')}
      pending={take.isPending}
      failure={
        <Failure
          error={take.error}
          message={refusal(take.error, { STATE_TRANSITION_INVALID: 'lastOwner' })}
        />
      }
      onConfirm={() => take.mutate()}
      onClose={onClose}
    />
  );
}

function Sessions({ userId }: { userId: string }) {
  const t = useTranslations('staff');
  const sessions = useSessions(userId);
  return (
    <Panel title={t('sessions')}>
      <Loaded query={sessions}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">{t('noSessions')}</p>
          ) : (
            <ul className="divide-y divide-default">
              {rows.map((row) => (
                <Session key={row.id} userId={userId} row={row} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </Panel>
  );
}

function Session({ userId, row }: { userId: string; row: UserSession }) {
  const t = useTranslations('staff');
  const locale = useLocale();
  const api = useApi();
  const { refresh } = useUserKeys(userId);
  const device = row.device ?? t('unknownDevice');
  const end = useMutation({
    mutationFn: () =>
      api.request('delete', '/users/{id}/sessions/{jti}', {
        params: { id: userId, jti: row.id },
      }),
    onSuccess: () => {
      void refresh();
      toast.success(t('sessionEnded'));
    },
  });
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex items-center justify-between gap-4">
        <span className="min-w-0">
          <bdi className="font-medium">{device}</bdi>
          <span className="block text-body-sm text-secondary">
            {t('lastUsed', { time: formatDateTime(row.last_used_at, locale) })}
          </span>
          {row.ip ? (
            <span className="block text-body-sm text-secondary">
              <bdi>{row.ip}</bdi>
            </span>
          ) : null}
        </span>
        {row.current ? (
          <Badge tone="info" icon={MonitorSmartphone}>
            {t('thisDevice')}
          </Badge>
        ) : (
          <Button
            variant="ghost"
            loading={end.isPending}
            aria-label={`${t('endSession')}: ${device}`}
            onClick={() => end.mutate()}
          >
            {t('endSession')}
          </Button>
        )}
      </div>
      <Failure error={end.error} />
    </li>
  );
}
