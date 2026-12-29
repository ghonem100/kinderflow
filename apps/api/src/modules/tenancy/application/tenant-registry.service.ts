/** The nurseries themselves, as the platform sees them (KF-S1-TENANT-008; API Contract §2.17). */
import { Injectable } from '@nestjs/common';
import type { LifecycleStatus, PlanCode } from '@kf/contracts';

import type { Organization, Prisma } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireWritten } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { DEFAULT_SETTINGS } from '../domain/rules.ts';
import { toTimeColumn } from '../../../shared-kernel/time/calendar.ts';

export type Tenant = Organization;

export interface NewTenant {
  readonly slug: string;
  readonly name: { readonly ar: string; readonly en: string };
  readonly plan: PlanCode;
  readonly contact_phone?: string;
}

@Injectable()
export class TenantRegistry {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Inside the unit of work of the tenant that is being made: row-level security lets
   * an organization be inserted only under its own id.
   */
  async create(request: NewTenant): Promise<Tenant> {
    const id = getTenantStore()!.tenantId!;
    const plan = await this.prisma.client.subscriptionPlan.findFirst({
      where: { code: request.plan, isActive: true },
    });
    if (!plan)
      throw new AppError('VALIDATION_FAILED', {
        errors: [{ pointer: '/plan', code: 'plan', message: 'This plan is not on offer.' }],
      });
    const tenant = await this.prisma.client.organization.create({
      data: {
        id,
        slug: request.slug,
        nameAr: request.name.ar,
        nameEn: request.name.en,
        contactPhone: request.contact_phone ?? null,
      },
    });
    const { locale, timezone, quietHours, billingCycleDay, retentionYears } = DEFAULT_SETTINGS;
    await this.prisma.client.tenantSettings.create({
      data: {
        tenantId: id,
        locale,
        timezone,
        quietHoursStart: toTimeColumn(quietHours.start),
        quietHoursEnd: toTimeColumn(quietHours.end),
        billingCycleDay,
        retentionYears,
      },
    });
    await this.prisma.client.subscription.create({ data: { tenantId: id, planId: plan.id } });
    return tenant;
  }

  /** Inside a unit of work of that tenant, or of the platform. */
  find(id: string): Promise<Tenant | null> {
    return this.prisma.client.organization.findFirst({ where: { id, deletedAt: null } });
  }

  /** Inside a unit of work of that tenant. */
  async change(
    id: string,
    version: number,
    data: Prisma.OrganizationUpdateManyMutationInput,
  ): Promise<Tenant> {
    const { count } = await this.prisma.client.organization.updateMany({
      where: { id, version, deletedAt: null },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
    return this.prisma.client.organization.findUniqueOrThrow({ where: { id } });
  }

  /** Inside a unit of work of the platform. */
  async named(ids: readonly string[]): Promise<ReadonlyMap<string, Tenant>> {
    const rows = await this.prisma.client.organization.findMany({
      where: { id: { in: [...ids] } },
    });
    return new Map(rows.map((row) => [row.id, row]));
  }

  list(status: LifecycleStatus | undefined, { after, take }: Keyset): Promise<Tenant[]> {
    return this.prisma.client.organization.findMany({
      where: {
        deletedAt: null,
        ...(status && { status }),
        ...(after !== null && { id: { gt: after } }),
      },
      orderBy: { id: 'asc' },
      take,
    });
  }
}
