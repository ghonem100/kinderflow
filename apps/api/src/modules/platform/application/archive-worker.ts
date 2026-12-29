/**
 * Makes the full export of a nursery, and takes it away again after a week (KF-S7-PLAT-005).
 * Worker process.
 *
 * The rows are read in one transaction, as they were at one moment. Row-level security limits
 * each query to the nursery, and the query says so once more. The photos and documents are not
 * in the file: it lists them, and they are copied from the storage by their keys.
 */
import { createHash } from 'node:crypto';

import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'bullmq';

import { Prisma } from '../../../generated/prisma/client.ts';
import { runWithAuditContext } from '../../../shared-kernel/audit/audit-context.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { FieldCipher } from '../../../shared-kernel/crypto/field-cipher.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { ZipWriter } from '../../../shared-kernel/files/zip.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { isFinalAttempt } from '../../../shared-kernel/queue/queue-policy.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { ObjectStore } from '../../../shared-kernel/storage/object-store.ts';
import { TENANT_SCOPED_TABLES } from '../../../shared-kernel/tenancy/model-manifest.generated.ts';
import {
  archiveKey,
  KEPT_DAYS,
  LEFT_OUT,
  seal,
  SEALED_COLUMNS,
  SECRET_COLUMNS,
  type ArchiveFile,
  type ArchiveManifest,
} from '../domain/archive.ts';
import { TENANT_ARCHIVES_QUEUE, type ArchiveJob } from './archives.service.ts';

const SWEEP = 'sweep';
const HOUR_MS = 3_600_000;
/** Rows in one file. A longer table has several. */
const AT_ONCE = 5_000;

@Injectable()
export class ArchiveWorker implements OnApplicationBootstrap {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly store: ObjectStore,
    private readonly cipher: FieldCipher,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(
      TENANT_ARCHIVES_QUEUE,
      async (job: Job<ArchiveJob>) => {
        if (job.name === SWEEP) return this.sweep();
        try {
          await this.make(job.data);
        } catch (error) {
          if (isFinalAttempt(job, error)) await this.giveUp(job.data);
          throw error;
        }
      },
      { concurrency: 1 },
    );
    await this.queues
      .queue(TENANT_ARCHIVES_QUEUE)
      .upsertJobScheduler(
        SWEEP,
        { every: HOUR_MS },
        { name: SWEEP, data: {}, opts: { removeOnComplete: true } },
      );
  }

  async make({ tenantId, archiveId: id }: ArchiveJob): Promise<void> {
    const waiting = await this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.tenantArchive.count({ where: { id, status: 'pending' } }),
    );
    if (waiting === 0) return;
    const { sealed, key } = seal(await this.prisma.snapshot(tenantId, () => this.pack(tenantId)));
    const checksum = sha256(sealed);
    const at = archiveKey(tenantId, id, checksum);
    await this.store.write(at, sealed, 'application/octet-stream');
    const kept = await this.finish(tenantId, id, { key, checksum, size: sealed.length }).catch(
      async (error: unknown) => {
        await this.store.remove(at);
        throw error;
      },
    );
    if (!kept) await this.store.remove(at);
  }

  /** False when another run was first. */
  private finish(
    tenantId: string,
    id: string,
    { key, checksum, size }: Record<'key' | 'checksum', string> & { readonly size: number },
  ): Promise<boolean> {
    const context = { actorId: null, traceId: `archive-${id}`, ip: null };
    return runWithAuditContext(context, () =>
      this.prisma.unitOfWork(tenantId, async () => {
        const now = new Date();
        const { count } = await this.prisma.client.tenantArchive.updateMany({
          where: { id, status: 'pending' },
          data: {
            status: 'ready',
            finishedAt: now,
            expiresAt: new Date(now.getTime() + KEPT_DAYS * 24 * HOUR_MS),
            sizeBytes: size,
            checksum,
            sealedKey: this.cipher.encrypt('tenant_archives.key', key),
          },
        });
        if (count === 0) return false;
        await this.outbox.publish('TenantExportCompleted', { export_id: id });
        const after = { step: 'completed', checksum, size_bytes: size };
        await this.audit.write({
          action: 'SEC-DATA-001',
          entityType: 'tenant_archives',
          entityId: id,
          after,
          recordValues: Object.keys(after),
        });
        return true;
      }),
    );
  }

  /** The file first: a row without a key and with a file would keep it forever. */
  async sweep(now = new Date()): Promise<void> {
    const over = await this.prisma.unitOfWork(
      null,
      () => rawSql().$queryRaw<{ id: string; tenantId: string; checksum: string }[]>`
        SELECT id::text, tenant_id::text AS "tenantId", checksum FROM tenant_archives
         WHERE status = 'ready' AND expires_at <= ${now.toISOString()}::timestamptz
         ORDER BY expires_at LIMIT 100`,
    );
    for (const { id, tenantId, checksum } of over) {
      await this.store.remove(archiveKey(tenantId, id, checksum));
      await this.prisma.unitOfWork(tenantId, () =>
        this.prisma.client.tenantArchive.updateMany({
          where: { id },
          data: { status: 'expired', sealedKey: null },
        }),
      );
    }
  }

  private async giveUp({ tenantId, archiveId: id }: ArchiveJob): Promise<void> {
    await this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.tenantArchive.updateMany({
        where: { id, status: 'pending' },
        data: { status: 'failed' },
      }),
    );
  }

  /** The ZIP. Inside the transaction that reads. */
  private async pack(tenantId: string): Promise<Buffer> {
    const zip = new ZipWriter();
    const files: ArchiveFile[] = [];
    const add = (name: string, lines: readonly string[]) => {
      const bytes = Buffer.from(lines.map((line) => `${line}\n`).join(''));
      files.push({ name, rows: lines.length, bytes: bytes.length, sha256: sha256(bytes) });
      zip.add({ name, bytes });
    };
    const [nursery] = await rawSql().$queryRaw<{ line: string; slug: string }[]>`
      SELECT to_jsonb(o)::text AS line, slug FROM organizations o WHERE id = ${tenantId}::uuid`;
    add('tables/organizations.jsonl', [nursery!.line]);
    for (const table of [...TENANT_SCOPED_TABLES].sort()) {
      if (table in LEFT_OUT) continue;
      let part = 0;
      for await (const lines of this.rowsOf(table)) {
        part += 1;
        add(`tables/${table}${part === 1 ? '' : `.${part}`}.jsonl`, lines);
      }
    }
    const media = await rawSql().$queryRaw<{ line: string }[]>`
      SELECT jsonb_build_object('id', id, 'key', storage_key, 'parts', variants,
               'filename', filename, 'mime', mime, 'sha256', trim(sha256))::text AS line
        FROM media_assets
       WHERE tenant_id = ${tenantId}::uuid AND status = 'READY' AND deleted_at IS NULL
       ORDER BY id`;
    add(
      'media.jsonl',
      media.map(({ line }) => line),
    );
    const manifest: ArchiveManifest = {
      format: 'kinderflow-tenant-export',
      version: 1,
      tenant: { id: tenantId, slug: nursery!.slug },
      exported_at: new Date().toISOString(),
      files,
      left_out: LEFT_OUT,
    };
    zip.add({ name: 'manifest.json', bytes: Buffer.from(JSON.stringify(manifest, null, 2)) });
    return zip.finish();
  }

  /** At least one part, so that an empty table is there too. */
  private async *rowsOf(table: string): AsyncGenerator<string[]> {
    const db = rawSql();
    // The names come from the generated manifest and the code, never from a request.
    const secret = [...(SECRET_COLUMNS[table] ?? [])];
    await db.$executeRaw(
      Prisma.raw(`DECLARE archive_rows NO SCROLL CURSOR FOR
      SELECT (to_jsonb(t) - '{${secret.join(',')}}'::text[])::text AS line
        FROM "${table}" t
       WHERE tenant_id = current_setting('app.tenant_id')::uuid`),
    );
    for (let first = true; ; first = false) {
      const rows = await db.$queryRaw<{ line: string }[]>(
        Prisma.raw(`FETCH ${AT_ONCE} FROM archive_rows`),
      );
      if (first || rows.length > 0) yield rows.map(({ line }) => this.opened(table, line));
      if (rows.length < AT_ONCE) break;
    }
    await db.$executeRaw(Prisma.raw('CLOSE archive_rows'));
  }

  private opened(table: string, line: string): string {
    const column = SEALED_COLUMNS[table];
    if (!column) return line;
    const { [column.from]: sealed, ...row } = JSON.parse(line) as Record<string, unknown>;
    const value = sealed === null ? null : this.cipher.decrypt(column.field, sealed as string);
    return JSON.stringify({ ...row, [column.to]: value });
  }
}

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
