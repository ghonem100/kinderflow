'use client';

import { STAFF_ROLES, USER_STATUS } from '@kf/contracts';
import { formatDate } from '@kf/i18n';
import { Button, Input, STATUS, Select, StatusBadge } from '@kf/ui';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useStaff } from '@/components/audit/data';
import { BranchFilter, TextLink } from '@/components/billing/parts';
import { usePlaces } from '@/components/children/data';
import { Loaded } from '@/components/children/section';
import { DataTable } from '@/components/data-table';
import { useViewer } from '@/components/roles';
import { recordHref } from '@/lib/surfaces';
import { invitationIsOver, useRoleText, type RoleAssignment, type User } from './data';
import { InviteSheet } from './forms';

const NO_FILTERS = { name: '', role: '', branch: '', status: '' };

/** Everyone who works here. A nursery has few enough people to filter them on the page. */
export function StaffList() {
  const t = useTranslations();
  const locale = useLocale();
  const { can, surface } = useViewer();
  const staff = useStaff();
  const { classrooms } = usePlaces();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [inviting, setInviting] = useState(false);
  const change = (some: Partial<typeof NO_FILTERS>) => setFilters({ ...filters, ...some });

  const branchOf = ({ branch_id, classroom_id }: RoleAssignment) =>
    branch_id ?? classrooms?.find(({ id }) => id === classroom_id)?.branch_id;
  const name = filters.name.trim().toLocaleLowerCase();
  const shows = ({ display_name, email, status, roles }: User) =>
    (!name ||
      display_name.toLocaleLowerCase().includes(name) ||
      email.toLocaleLowerCase().includes(name)) &&
    (filters.status ? status === filters.status : status !== 'DEACTIVATED') &&
    (!filters.role || roles.some(({ role }) => role === filters.role)) &&
    (!filters.branch || roles.some((role) => branchOf(role) === filters.branch));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.staff')}</h1>
        {can('user:create') ? (
          <Button icon={<Plus />} onClick={() => setInviting(true)}>
            {t('staff.invite')}
          </Button>
        ) : null}
      </div>
      <search className="my-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          type="search"
          label={t('staff.search')}
          dir="auto"
          maxLength={100}
          value={filters.name}
          onChange={({ target }) => change({ name: target.value })}
        />
        <Select
          label={t('staff.role')}
          value={filters.role}
          onChange={({ target }) => change({ role: target.value })}
        >
          <option value="">{t('staff.allRoles')}</option>
          {STAFF_ROLES.map((role) => (
            <option key={role} value={role}>
              {t(`staff.roles.${role}`)}
            </option>
          ))}
        </Select>
        <BranchFilter value={filters.branch} onChange={(branch) => change({ branch })} />
        <Select
          label={t('fields.status')}
          value={filters.status}
          onChange={({ target }) => change({ status: target.value })}
        >
          <option value="">{t('staff.current')}</option>
          {USER_STATUS.map((status) => (
            <option key={status} value={status}>
              {STATUS.UserStatus[status][locale]}
            </option>
          ))}
        </Select>
      </search>
      <Loaded query={staff}>
        {(everyone) => {
          const rows = everyone.filter(shows);
          return rows.length === 0 ? (
            <div className="flex flex-col items-start gap-4">
              <p className="text-secondary">{t('staff.none')}</p>
              <Button variant="secondary" onClick={() => setFilters(NO_FILTERS)}>
                {t('children.clear')}
              </Button>
            </div>
          ) : (
            <DataTable
              caption={t('sections.staff')}
              rows={rows}
              rowKey={({ id }) => id}
              columns={[
                {
                  id: 'name',
                  label: t('children.name'),
                  cell: ({ id, display_name, email }) => (
                    <span className="min-w-0">
                      <TextLink href={recordHref(surface, 'staff', id)}>
                        <bdi>{display_name}</bdi>
                      </TextLink>
                      <span className="block text-body-sm break-all text-secondary">
                        <bdi>{email}</bdi>
                      </span>
                    </span>
                  ),
                },
                {
                  id: 'roles',
                  label: t('staff.role'),
                  cell: ({ roles }) => <RoleLines roles={roles} />,
                },
                {
                  id: 'status',
                  label: t('fields.status'),
                  cell: (user) => (
                    <span className="flex flex-col items-start gap-1">
                      <StatusBadge of="UserStatus" value={user.status} locale={locale} />
                      {invitationIsOver(user) ? (
                        <span className="text-body-sm text-warning-600">
                          {t('staff.invitationOver')}
                        </span>
                      ) : null}
                    </span>
                  ),
                },
                {
                  id: 'seen',
                  label: t('staff.lastSeen'),
                  cell: ({ last_login_at: at }) => (at ? formatDate(at, locale) : t('staff.never')),
                },
              ]}
            />
          );
        }}
      </Loaded>
      {inviting ? <InviteSheet onClose={() => setInviting(false)} /> : null}
    </>
  );
}

function RoleLines({ roles }: { roles: readonly RoleAssignment[] }) {
  const t = useTranslations('staff');
  const text = useRoleText();
  if (roles.length === 0) return <span className="text-secondary">{t('noRole')}</span>;
  return (
    <ul>
      {roles.map((row) => {
        const place = text.place(row);
        return (
          <li key={row.id}>
            {text.role(row.role)}
            {place ? (
              <span className="block text-body-sm text-secondary">
                <bdi>{place}</bdi>
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
