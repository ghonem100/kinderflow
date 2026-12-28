/**
 * How much storage a nursery uses, against its plan (KF-S2-MEDIA-005; BR-21). All inside
 * a unit of work. Read here because the Media module depends on this one.
 *
 * A deleted file counts until the sweep has freed its storage.
 */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { PlanService } from './plan.service.ts';

const GB = 1024 ** 3;
const WARN_AT = 0.9;
/** A little longer than an upload link lives. */
const UPLOAD_MS = 15 * 60_000;

@Injectable()
export class StorageQuota {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanService,
    private readonly outbox: Outbox,
  ) {}

  /** Bytes, as stored after processing. */
  async inUse(): Promise<number> {
    const { _sum: sum } = await this.prisma.client.mediaAsset.aggregate({
      _sum: { sizeBytes: true },
      where: { status: 'READY' },
    });
    return sum.sizeBytes ?? 0;
  }

  /** Before an upload link is given out. Uploads on their way count as announced. */
  async requireRoom(bytes: number): Promise<void> {
    const active = await this.plans.active();
    const limit = active && active.limits.storage_gb;
    if (active && limit === null) return;
    await this.hold();
    const used = await this.inUse();
    const coming = await this.prisma.client.mediaAsset.aggregate({
      _sum: { sizeBytes: true },
      where: {
        deletedAt: null,
        OR: [
          { status: 'PROCESSING' },
          { status: 'UPLOADING', createdAt: { gt: new Date(Date.now() - UPLOAD_MS) } },
        ],
      },
    });
    const allowed = (limit ?? 0) * GB;
    if (used + (coming._sum.sizeBytes ?? 0) + bytes <= allowed) return;
    throw new AppError('STORAGE_QUOTA_EXCEEDED', {
      status: 422,
      detail:
        `${(used / GB).toFixed(1)} GB of the ${limit ?? 0} GB in the plan are in use. ` +
        'A larger plan has more storage.',
    });
  }

  /** Before a file starts to count. Warns once each time the use crosses 90 %. */
  async grow(bytes: number): Promise<void> {
    const limit = (await this.plans.active())?.limits.storage_gb;
    if (limit == null) return;
    await this.hold();
    const before = await this.inUse();
    const mark = limit * GB * WARN_AT;
    if (before < mark && before + bytes >= mark)
      await this.outbox.publish('StorageQuotaWarning', {
        used_bytes: before + bytes,
        limit_bytes: limit * GB,
      });
  }

  /** Until the transaction ends, so that two files cannot be counted side by side. */
  private async hold(): Promise<void> {
    const { tx, tenantId } = getTenantStore()!;
    const raw = tx as unknown as Pick<PrismaService['base'], '$queryRaw'>;
    await raw.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`storage|${tenantId}`}, 0))::text`;
  }
}
