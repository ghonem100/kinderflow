/**
 * Checks and prepares the uploaded files, and frees the storage of deleted ones
 * (KF-S2-MEDIA-003, -005). Worker process. A queue of its own, because a picture keeps a
 * core busy (SAD §10.1).
 */
import { createHash } from 'node:crypto';

import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import type { MediaAsset } from '../../../generated/prisma/client.ts';
import { runWithAuditContext } from '../../../shared-kernel/audit/audit-context.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { ObjectStore } from '../../../shared-kernel/storage/object-store.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import type { TenantJobData } from '../../../shared-kernel/tenancy/worker-tenancy.ts';
import { StorageQuota } from '../../tenancy/index.ts';
import { OBJECTS } from '../domain/files.ts';
import { prepareFile, UnfitFile, type PreparedFile } from './prepare-file.ts';

export const MEDIA_QUEUE = 'media';
const SWEEP = 'sweep';
const SWEEP_EVERY_MS = 3600 * 1000;
const DAY_MS = 24 * SWEEP_EVERY_MS;

interface ProcessJob extends TenantJobData {
  readonly mediaId: string;
}
type Raw = Pick<PrismaService['base'], '$queryRaw'>;

@Injectable()
export class MediaWorker implements OnApplicationBootstrap {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    events: DomainEvents,
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly store: ObjectStore,
    private readonly quota: StorageQuota,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(MediaWorker.name);
    // One job for one upload, however often the event arrives.
    events.on('MediaUploaded', ({ data, tenantId }) =>
      Promise.resolve(() =>
        this.queues
          .queue<ProcessJob>(MEDIA_QUEUE)
          .add('process', { tenantId, mediaId: data.media_id }, { jobId: data.media_id }),
      ),
    );
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(MEDIA_QUEUE, (job: Job<ProcessJob>) =>
      job.name === SWEEP ? this.tick() : this.process(job.data),
    );
    await this.queues
      .queue(MEDIA_QUEUE)
      .upsertJobScheduler(
        SWEEP,
        { every: SWEEP_EVERY_MS },
        { name: SWEEP, data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** The database is not held while the file is fetched and drawn. */
  async process({ tenantId, mediaId }: ProcessJob): Promise<void> {
    const asset = await this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.mediaAsset.findFirst({
        where: { id: mediaId, status: 'PROCESSING', deletedAt: null },
      }),
    );
    if (!asset) return;
    let prepared: PreparedFile | null;
    try {
      const bytes = await this.store.read(`${asset.storageKey}/upload`);
      if (!bytes) throw new UnfitFile('the upload is gone');
      prepared = await prepareFile(bytes, asset.mime);
    } catch (error) {
      if (!(error instanceof UnfitFile)) throw error;
      this.logger.warn({ media_id: mediaId, reason: error.message }, 'file quarantined');
      prepared = null;
    }
    if (prepared) await this.keep(asset, prepared);
    await runWithAuditContext({ actorId: null, traceId: `media-${mediaId}`, ip: null }, () =>
      this.prisma.unitOfWork(tenantId, () =>
        prepared ? this.ready(asset, prepared) : this.quarantine(asset),
      ),
    );
    // The person's link to it may still work, so the checked file is under another key.
    await this.store.remove(`${asset.storageKey}/upload`);
  }

  private async keep({ storageKey, mime }: MediaAsset, { file, thumb }: PreparedFile) {
    await this.store.write(`${storageKey}/file`, file, mime);
    if (thumb) await this.store.write(`${storageKey}/thumb`, thumb, 'image/webp');
  }

  private async ready({ id }: MediaAsset, { file, thumb }: PreparedFile): Promise<void> {
    const sizeBytes = file.length + (thumb?.length ?? 0);
    await this.quota.grow(sizeBytes);
    await this.prisma.client.mediaAsset.updateMany({
      where: { id, status: 'PROCESSING' },
      data: {
        status: 'READY',
        sizeBytes,
        sha256: createHash('sha256').update(file).digest('hex'),
        variants: { file: file.length, ...(thumb && { thumb: thumb.length }) },
      },
    });
  }

  /** The person who uploaded it sees the status. The file itself is not kept. */
  private async quarantine({ id }: MediaAsset): Promise<void> {
    const { count } = await this.prisma.client.mediaAsset.updateMany({
      where: { id, status: 'PROCESSING' },
      data: { status: 'QUARANTINED' },
    });
    if (count === 0) return;
    await this.outbox.publish('MediaQuarantined', { media_id: id });
    await this.audit.write({
      action: 'MEDIA-QUARANTINED',
      entityType: 'media_assets',
      entityId: id,
    });
  }

  /** The next tick is the retry. */
  private async tick(): Promise<void> {
    await this.sweep().catch((err: unknown) =>
      this.logger.error({ err }, 'files could not be swept; trying again'),
    );
  }

  /**
   * Frees the storage of files that were deleted a while ago, and of uploads that nothing
   * used within a day. Returns how many.
   */
  async sweep(now = new Date()): Promise<number> {
    const tenants = await this.prisma.base.$queryRaw<{ tenant_id: string }[]>`
      SELECT media_sweep_tenants() AS tenant_id`;
    let swept = 0;
    for (const { tenant_id: tenantId } of tenants)
      while (await this.prisma.unitOfWork(tenantId, () => this.purgeOne(now))) swept += 1;
    return swept;
  }

  /** The row stays locked while the objects go, so nothing can start to use the file. */
  private async purgeOne(now: Date): Promise<boolean> {
    const deletedBefore = new Date(now.getTime() - this.config.media.purgeAfterDays * DAY_MS);
    const unusedBefore = new Date(now.getTime() - DAY_MS);
    const tx = getTenantStore()!.tx as unknown as Raw;
    const [row] = await tx.$queryRaw<{ id: string; storage_key: string }[]>`
      SELECT id, storage_key FROM media_assets
       WHERE status <> 'PURGED'
         AND (deleted_at < ${deletedBefore}
              OR (deleted_at IS NULL AND attached_at IS NULL AND created_at < ${unusedBefore}))
       ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!row) return false;
    for (const name of OBJECTS) await this.store.remove(`${row.storage_key}/${name}`);
    await tx.$queryRaw`
      UPDATE media_assets SET status = 'PURGED', deleted_at = COALESCE(deleted_at, now())
       WHERE id = ${row.id}::uuid RETURNING id`;
    return true;
  }
}
