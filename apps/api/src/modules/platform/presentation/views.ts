/** Rows to the bodies `@kf/contracts` describes. */
import type { components } from '@kf/contracts';

import type { BreakGlassGrant } from '../../../generated/prisma/client.ts';
import type { Tenant } from '../../tenancy/index.ts';
import type { AdminFlag } from '../application/flag-admin.service.ts';
import type { PlatformGrant } from '../application/break-glass.service.ts';
import type { TenantHealth } from '../application/health.service.ts';
import type { TenantDetail } from '../application/lifecycle.service.ts';
import type { TenantState } from '../application/tenant-state.ts';
import { statusOf } from '../domain/grant.ts';
import type { OwnerAccount } from '../../iam/index.ts';
import { setupSteps } from '../domain/setup.ts';

type Schemas = components['schemas'];

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;
const nameOf = (row: Pick<Tenant, 'nameAr' | 'nameEn'>) => ({ ar: row.nameAr, en: row.nameEn });

export const tenantView = (row: Tenant): Schemas['PlatformTenant'] => ({
  id: row.id,
  slug: row.slug,
  name: nameOf(row),
  status: row.status,
  contact_email: row.contactEmail,
  contact_phone: row.contactPhone,
  version: row.version,
  created_at: row.createdAt.toISOString(),
  updated_at: row.updatedAt.toISOString(),
});

export const ownerView = (row: OwnerAccount): Schemas['PlatformOwner'] => ({
  user_id: row.id,
  email: row.email,
  display_name: row.fullName,
  status: row.status,
  invitation_expires_at: iso(row.inviteExpiresAt),
  second_factor: row.mfaEnrollments.length > 0,
});

const usageView = (state: TenantState): Schemas['TenantUsage'] => ({
  branches: state.branches,
  children: state.children,
  staff: state.staff,
  storage_bytes: state.storage_bytes,
  ai_tokens_today: state.ai_tokens_today,
});

export const detailView = ({ tenant, state }: TenantDetail): Schemas['PlatformTenantDetail'] => ({
  ...tenantView(tenant),
  plan: state.plan,
  usage: usageView(state),
  limits: state.limits,
  last_active_at: iso(state.last_active_at),
  suspension:
    tenant.suspendedAt === null
      ? null
      : {
          since: tenant.suspendedAt.toISOString(),
          reason: tenant.suspensionReason!,
          parents_read_until: iso(tenant.parentsReadUntil),
        },
  deletion:
    tenant.deletionRequestedAt === null
      ? null
      : {
          requested_at: tenant.deletionRequestedAt.toISOString(),
          reason: tenant.deletionReason!,
          purge_after: tenant.purgeAfter!.toISOString(),
        },
});

export const setupView = ({ tenant, state }: TenantDetail): Schemas['TenantSetup'] => ({
  started_at: tenant.createdAt.toISOString(),
  first_invoice_at: iso(state.first_invoice_at),
  steps: setupSteps(state),
});

const progressOf = (state: TenantState): Schemas['TenantHealth']['setup'] => {
  const steps = setupSteps(state);
  return { done: steps.filter(({ done }) => done).length, steps: steps.length };
};

export const healthView = ({ tenant, state, traffic }: TenantHealth): Schemas['TenantHealth'] => ({
  tenant_id: tenant.id,
  name: nameOf(tenant),
  status: tenant.status,
  active_users_7d: state.active_users_7d,
  last_active_at: iso(state.last_active_at),
  waiting: state.waiting,
  requests_24h: traffic.requests,
  errors_24h: traffic.errors,
  usage: usageView(state),
  limits: state.limits,
  setup: progressOf(state),
});

export const flagView = (flag: AdminFlag): Schemas['PlatformFlag'] => ({
  key: flag.key,
  kind: flag.definition.kind,
  description: flag.definition.description,
  enabled: flag.enabled,
  updated_at: iso(flag.updatedAt),
  overrides: flag.overrides.map(({ tenant, enabled, updatedAt }) => ({
    tenant: { id: tenant.id, name: nameOf(tenant) },
    enabled,
    updated_at: updatedAt.toISOString(),
  })),
});

type GrantTimes = Pick<BreakGlassGrant, 'id' | 'reason' | 'startsAt' | 'expiresAt' | 'closedAt'>;

/** To the nursery, the platform is one: which member of its staff it was is not said. */
export const ownGrantView = (row: GrantTimes): Schemas['NurseryBreakGlassGrant'] => ({
  id: row.id,
  reason: row.reason,
  status: statusOf(row, new Date()),
  starts_at: row.startsAt.toISOString(),
  expires_at: row.expiresAt.toISOString(),
  closed_at: iso(row.closedAt),
});

export const grantView =
  (callerId: string) =>
  (row: PlatformGrant): Schemas['BreakGlassGrant'] => ({
    ...ownGrantView(row),
    tenant: { id: row.tenantId, name: nameOf(row) },
    requested_by: { id: row.requestedBy, name: row.requesterName },
    is_mine: row.requestedBy === callerId,
  });
