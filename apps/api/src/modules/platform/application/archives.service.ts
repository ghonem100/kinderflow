/**
 * Full exports of a nursery that leaves or asks for its data (KF-S7-PLAT-005). Anybody of the
 * platform may have one made. Taking it along means reading all there is, so it takes an open
 * break-glass grant (BR-17), and the owners know of both.
 */
import { Injectable } from '@nestjs/common';

import type { TenantArchive } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { FieldCipher } from '../../../shared-kernel/crypto/field-cipher.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { ObjectStore, type Link } from '../../../shared-kernel/storage/object-store.ts';
import type { TenantJobData } from '../../../shared-kernel/tenancy/worker-tenancy.ts';
import { TenantRegistry } from '../../tenancy/index.ts';
import { archiveKey } from '../domain/archive.ts';

export const TENANT_ARCHIVES_QUEUE = 'tenant-archives';
export const MAKE = 'make';
export interface ArchiveJob extends TenantJobData {
  readonly archiveId: string;
}

@Injectable()
export class ArchivesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: TenantRegistry,
    private readonly queues: QueueRegistry,
    private readonly store: ObjectStore,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditWriter,
  ) {}

  /** `requestKey` names the request: the same one gets the same archive. */
  async request(
    tenantId: string,
    { staffId, reason }: { readonly staffId: string; readonly reason: string },
    requestKey: string,
  ): Promise<TenantArchive> {
    await this.requireTenant(tenantId);
    const row = await this.prisma.unitOfWork(tenantId, async () => {
      const db = this.prisma.client.tenantArchive;
      const data = { tenantId, requestedBy: staffId, reason, requestKey };
      const { count } = await db.createMany({ data: [data], skipDuplicates: true });
      const row = await db.findFirstOrThrow({ where: { requestKey } });
      if (count === 1) await this.record(row.id, { step: 'requested', reason });
      return row;
    });
    // A repeated request brings back a job that got lost.
    if (row.status === 'pending')
      await this.queues
        .queue<ArchiveJob>(TENANT_ARCHIVES_QUEUE)
        .add(MAKE, { tenantId, archiveId: row.id }, { jobId: row.id, removeOnComplete: true });
    return row;
  }

  /** Newest first. */
  async list(tenantId: string, { after, take }: Keyset): Promise<TenantArchive[]> {
    await this.requireTenant(tenantId);
    return this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.tenantArchive.findMany({
        where: after === null ? {} : { id: { lt: after } },
        orderBy: { id: 'desc' },
        take,
      }),
    );
  }

  async download(staffId: string, id: string): Promise<Link & { readonly key: string }> {
    const [found] = await this.prisma.unitOfWork(
      null,
      () => rawSql().$queryRaw<{ tenantId: string }[]>`
        SELECT tenant_id::text AS "tenantId" FROM tenant_archives WHERE id = ${id}::uuid`,
    );
    if (!found) throw new AppError('RESOURCE_NOT_FOUND');
    const { tenantId } = found;
    return this.prisma.unitOfWork(tenantId, async () => {
      const db = this.prisma.client;
      const now = new Date();
      const grant = await db.breakGlassGrant.findFirst({
        where: { requestedBy: staffId, closedAt: null, expiresAt: { gt: now } },
      });
      // The same answer as for one that does not exist: so it is without a grant.
      if (!grant) throw new AppError('RESOURCE_NOT_FOUND');
      const row = await db.tenantArchive.findFirstOrThrow({ where: { id } });
      if (row.status !== 'ready' || row.expiresAt! <= now)
        throw new AppError('STATE_TRANSITION_INVALID', {
          detail: row.status === 'pending' ? 'It is not ready yet.' : 'There is no file.',
        });
      const key = this.cipher.decrypt('tenant_archives.key', row.sealedKey!);
      const name = `kinderflow-export-${row.requestedAt.toISOString().slice(0, 10)}.kfx`;
      const at = archiveKey(tenantId, id, row.checksum!);
      const link = this.store.readLink(at, 'application/octet-stream', name);
      await this.record(id, { step: 'downloaded', grant_id: grant.id });
      return { ...link, key };
    });
  }

  private async requireTenant(id: string): Promise<void> {
    const tenant = await this.prisma.unitOfWork(null, () => this.registry.find(id));
    if (!tenant || tenant.status === 'DELETED') throw new AppError('RESOURCE_NOT_FOUND');
  }

  private record(id: string, after: Record<string, string>): Promise<void> {
    return this.audit.write({
      action: 'SEC-DATA-001',
      entityType: 'tenant_archives',
      entityId: id,
      after,
      recordValues: Object.keys(after),
    });
  }
}
