/**
 * Closing a nursery and opening it again (KF-S7-PLAT-001; SAD §4.3; SEC-PLAT-002).
 *
 * Nothing here deletes anything. A requested deletion closes the nursery and says from when
 * its data may go; what deletes it does not exist yet.
 *
 * The change, the end of every session and the audit entry are one transaction. The entry is
 * in the log of the nursery, so its owners can read who did it and why.
 */
import { Injectable } from '@nestjs/common';
import type { LifecycleStatus } from '@kf/contracts';

import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid, requireVersion } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Mailer, mailLocale, type Mail } from '../../../shared-kernel/mail/mailer.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { BranchLeads, SessionService } from '../../iam/index.ts';
import { TenantRegistry, type Tenant } from '../../tenancy/index.ts';
import { TenantStates, type TenantState } from './tenant-state.ts';

const DAY_MS = 86_400_000;
export const DELETION_GRACE_DAYS = 30;

const OPEN: readonly LifecycleStatus[] = ['PROVISIONING', 'ACTIVE', 'PAST_DUE'];
const NOT_CLOSED = {
  suspendedAt: null,
  suspensionReason: null,
  parentsReadUntil: null,
  deletionRequestedAt: null,
  deletionReason: null,
  purgeAfter: null,
};

type LifecycleMail = 'nursery-suspended' | 'nursery-reactivated' | 'nursery-deletion-requested';
type Changes = Parameters<TenantRegistry['change']>[2];
interface Step {
  readonly from: readonly LifecycleStatus[];
  readonly data: (before: Tenant) => Changes & { readonly status: LifecycleStatus };
  readonly reason: string | null;
  readonly publish?: () => Promise<unknown>;
  /** What the email says besides the name and the nursery. */
  readonly mail: (timezone: string) => Pick<Mail<LifecycleMail>, 'template'> & {
    readonly params: Record<string, string | null>;
  };
}
export interface TenantDetail {
  readonly tenant: Tenant;
  readonly state: TenantState;
}

@Injectable()
export class LifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: TenantRegistry,
    private readonly states: TenantStates,
    private readonly sessions: SessionService,
    private readonly leads: BranchLeads,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
    private readonly mailer: Mailer,
  ) {}

  suspend(
    id: string,
    version: number,
    request: { readonly reason: string; readonly parent_read_only_days?: number },
  ): Promise<TenantDetail> {
    const now = new Date();
    const days = request.parent_read_only_days ?? 0;
    const parentsReadUntil = days > 0 ? new Date(now.getTime() + days * DAY_MS) : null;
    const until = parentsReadUntil?.toISOString() ?? null;
    return this.step(id, version, {
      from: OPEN,
      reason: request.reason,
      data: () => ({
        status: 'SUSPENDED',
        suspendedAt: now,
        suspensionReason: request.reason,
        parentsReadUntil,
      }),
      publish: () => this.outbox.publish('TenantSuspended', { parents_read_until: until }),
      mail: (timezone) => ({
        template: 'nursery-suspended',
        params: { reason: request.reason, parentsReadUntil: until, timezone },
      }),
    });
  }

  requestDeletion(
    id: string,
    version: number,
    request: { readonly reason: string; readonly confirm_slug: string },
  ): Promise<TenantDetail> {
    const now = new Date();
    const purgeAfter = new Date(now.getTime() + DELETION_GRACE_DAYS * DAY_MS);
    return this.step(id, version, {
      from: [...OPEN, 'SUSPENDED'],
      reason: request.reason,
      data: (before) => {
        requireValid(
          before.slug === request.confirm_slug
            ? null
            : {
                pointer: '/confirm_slug',
                code: 'mismatch',
                message: 'This is not the slug of the nursery.',
              },
        );
        return {
          ...NOT_CLOSED,
          status: 'PENDING_DELETION',
          deletionRequestedAt: now,
          deletionReason: request.reason,
          purgeAfter,
        };
      },
      publish: () =>
        this.outbox.publish('TenantDeletionRequested', { purge_after: purgeAfter.toISOString() }),
      mail: (timezone) => ({
        template: 'nursery-deletion-requested',
        params: { reason: request.reason, purgeAfter: purgeAfter.toISOString(), timezone },
      }),
    });
  }

  /** Those who were let in to read sign in again too, and can write then. */
  reactivate(id: string, version: number, reason: string | undefined): Promise<TenantDetail> {
    return this.step(id, version, {
      from: ['SUSPENDED', 'PENDING_DELETION'],
      reason: reason ?? null,
      data: () => ({ ...NOT_CLOSED, status: 'ACTIVE' }),
      mail: () => ({ template: 'nursery-reactivated', params: {} }),
    });
  }

  async get(id: string): Promise<TenantDetail> {
    const tenant = await this.find(id);
    return { tenant, state: await this.states.of(tenant.id) };
  }

  private async find(id: string): Promise<Tenant> {
    const tenant = await this.prisma.unitOfWork(null, () => this.registry.find(id));
    if (!tenant) throw new AppError('RESOURCE_NOT_FOUND');
    return tenant;
  }

  private async step(id: string, version: number, step: Step): Promise<TenantDetail> {
    // The registry says that it exists, before a context is opened for it.
    await this.find(id);
    const { detail, mails } = await this.prisma.unitOfWork(id, async () => {
      const before = await this.registry.find(id);
      if (!before) throw new AppError('RESOURCE_NOT_FOUND');
      requireVersion(before, version);
      if (!step.from.includes(before.status))
        throw new AppError('STATE_TRANSITION_INVALID', {
          detail: `A nursery that is ${before.status} cannot do this.`,
        });
      const data = step.data(before);
      const ended = await this.sessions.revokeTenant('TENANT_SUSPENDED');
      const tenant = await this.registry.change(id, version, data);
      await step.publish?.();
      const mails = await this.mails(tenant, step);
      const state = await this.states.current();
      const trace = (row: Tenant) => ({
        status: row.status,
        parents_read_until: row.parentsReadUntil?.toISOString() ?? null,
        purge_after: row.purgeAfter?.toISOString() ?? null,
      });
      await this.audit.write({
        action: 'SEC-PLAT-002',
        entityType: 'organizations',
        entityId: id,
        before: trace(before),
        after: { ...trace(tenant), reason: step.reason, sessions_ended: ended },
        recordValues: ['status', 'parents_read_until', 'purge_after', 'reason', 'sessions_ended'],
      });
      return { detail: { tenant, state }, mails };
    });
    for (const mail of mails) void this.mailer.send(mail);
    return detail;
  }

  private async mails(tenant: Tenant, step: Step): Promise<Mail[]> {
    const settings = await this.prisma.client.tenantSettings.findFirst();
    const { template, params } = step.mail(settings?.timezone ?? 'UTC');
    return (await this.leads.owners()).map(
      ({ fullName, email, locale }) =>
        ({
          template,
          to: email,
          locale: mailLocale(locale ?? settings?.locale),
          params: {
            name: fullName,
            nursery: { ar: tenant.nameAr, en: tenant.nameEn },
            ...params,
          },
        }) as unknown as Mail,
    );
  }
}
