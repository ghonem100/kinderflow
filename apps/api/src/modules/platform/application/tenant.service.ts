/**
 * Provisioning a nursery (KF-S1-TENANT-008; SAD §4.3).
 *
 * One transaction makes the organization, its settings, its subscription and its
 * owner, so a failure leaves nothing. Its id is derived from the request: when a
 * request comes again and Redis no longer knows it, the organization is found
 * instead of made twice.
 */
import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import type { LifecycleStatus } from '@kf/contracts';

import { Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { FirstAccounts } from '../../iam/index.ts';
import { TenantRegistry, type NewTenant, type Tenant } from '../../tenancy/index.ts';

export interface ProvisionRequest extends NewTenant {
  readonly owner: { readonly email: string; readonly display_name: string };
}

export interface Provisioned {
  readonly tenant: Tenant;
  readonly owner: { readonly userId: string; readonly email: string; readonly expiresAt: Date };
}

/** The first 16 bytes of the fingerprint as a UUIDv8, the version for home-made ones. */
function tenantIdFor(fingerprint: string): string {
  const bytes = createHash('sha256').update(`tenant:${fingerprint}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

@Injectable()
export class TenantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: TenantRegistry,
    private readonly accounts: FirstAccounts,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  list(status: LifecycleStatus | undefined, keyset: Keyset): Promise<Tenant[]> {
    return this.prisma.unitOfWork(null, () => this.registry.list(status, keyset));
  }

  async get(id: string): Promise<Tenant> {
    const tenant = await this.prisma.unitOfWork(null, () => this.registry.find(id));
    if (!tenant) throw new AppError('RESOURCE_NOT_FOUND');
    return tenant;
  }

  /** `fingerprint` names the caller, the key and the body (`fingerprintOf`). */
  async provision(fingerprint: string, request: ProvisionRequest): Promise<Provisioned> {
    const id = tenantIdFor(fingerprint);
    const { send, ...provisioned } = await this.create(id, request).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        return this.resume(id, request);
      throw error;
    });
    void send();
    return provisioned;
  }

  private create(id: string, request: ProvisionRequest) {
    return this.prisma.unitOfWork(id, async () => {
      const tenant = await this.registry.create(request);
      const invited = await this.inviteOwner(request);
      await this.outbox.publish('TenantProvisioned', { plan: request.plan });
      await this.audit.write({
        action: 'TENANT-PROVISIONED',
        entityType: 'organizations',
        entityId: id,
        after: { slug: tenant.slug, status: tenant.status, plan: request.plan },
        recordValues: ['slug', 'status', 'plan'],
      });
      return { tenant, ...invited };
    });
  }

  /**
   * Something unique exists already. When it is this very organization, an earlier
   * attempt committed and was not heard of again; its email may be lost too, so the
   * owner gets a new link. Otherwise the slug belongs to someone else.
   */
  private resume(id: string, request: ProvisionRequest) {
    return this.prisma.unitOfWork(id, async () => {
      const tenant = await this.registry.find(id);
      if (!tenant) throw new AppError('DUPLICATE_RESOURCE');
      return { tenant, ...(await this.inviteOwner(request)) };
    });
  }

  private async inviteOwner({ owner }: ProvisionRequest) {
    const { userId, expiresAt, send } = await this.accounts.invite({
      email: owner.email,
      fullName: owner.display_name,
      role: 'OWNER',
    });
    return { owner: { userId, email: owner.email.toLowerCase(), expiresAt }, send };
  }
}
