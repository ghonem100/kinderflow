/**
 * Checks every chain of the audit log each night, and keeps its head outside the database
 * (KF-S7-PLAT-006; RBAC §6; SEC-PLAT-003). Worker process.
 *
 * The chain shows a changed, removed or inserted entry. It cannot show that its end was cut
 * off, or that somebody computed all of it anew. The anchor does: the head of last night has
 * to be in the chain of tonight. It is in a storage that whoever can write to the database
 * or its backups cannot write to (`KF_ANCHOR_S3_*`).
 *
 * A broken chain gets no new anchor. The job fails, which leaves it in the dead-letter queue,
 * and it says so again every night until somebody has looked into it.
 */
import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { PrismaService } from '../database/prisma.service.ts';
import { rawSql } from '../database/raw.ts';
import { Mailer } from '../mail/mailer.ts';
import { NonRetryableJobError } from '../queue/queue-policy.ts';
import { QueueRegistry } from '../queue/queue.registry.ts';
import { Bucket } from '../storage/object-store.ts';
import type { ChainHead, ChainVerification } from './audit-chain.ts';
import { runWithAuditContext } from './audit-context.ts';
import { AuditWriter } from './audit-writer.ts';

export const AUDIT_CHAIN_QUEUE = 'audit-chain';
/** 02:00 UTC: before the nurseries open, after the day has ended for all of them. */
const NIGHTLY = '0 2 * * *';
const PLATFORM = 'platform';

const anchorSchema = z.object({
  chain: z.string(),
  seq: z.int().min(1),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  checked_at: z.iso.datetime(),
});
type Anchor = z.infer<typeof anchorSchema>;
type Break = Extract<ChainVerification, { ok: false }>['brokenAt'];

@Injectable()
export class ChainCheck implements OnApplicationBootstrap {
  private readonly anchors: Bucket | null;
  private readonly oncall: string | undefined;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly mailer: Mailer,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ChainCheck.name);
    this.anchors = config.anchors && new Bucket(config.anchors);
    this.oncall = config.oncallEmail;
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(AUDIT_CHAIN_QUEUE, () => this.check(), { concurrency: 1 });
    await this.queues
      .queue(AUDIT_CHAIN_QUEUE)
      .upsertJobScheduler(
        AUDIT_CHAIN_QUEUE,
        { pattern: NIGHTLY, tz: 'UTC' },
        { name: 'check', data: {}, opts: { removeOnComplete: true } },
      );
  }

  /** Every chain is looked at, also after one that is broken or could not be read. */
  async check(now = new Date()): Promise<void> {
    if (!this.anchors) this.logger.warn('no storage for anchors: a cut-off log would not show');
    const tenants = await this.prisma.unitOfWork(
      null,
      () => rawSql().$queryRaw<{ id: string }[]>`
        SELECT id::text FROM organizations ORDER BY id`,
    );
    let broken = 0;
    const failures: unknown[] = [];
    for (const tenantId of [null, ...tenants.map(({ id }) => id)]) {
      try {
        const problem = await this.checkOne(tenantId, now);
        if (!problem) continue;
        broken += 1;
        await this.alert(tenantId, problem);
      } catch (error) {
        this.logger.error({ err: error, chain: tenantId ?? PLATFORM }, 'a chain was not checked');
        failures.push(error);
      }
    }
    // Trying again would find the same and wake people once more.
    if (broken > 0) throw new NonRetryableJobError(`${broken} broken audit chains`);
    if (failures.length > 0) throw failures[0];
    this.logger.info({ chains: tenants.length + 1 }, 'the audit log is intact');
  }

  /** What is wrong with it, or null, and then its head is the new anchor. */
  private async checkOne(tenantId: string | null, now: Date): Promise<Break | null> {
    const chain = tenantId ?? PLATFORM;
    const last = await this.lastAnchor(chain);
    const result = await this.prisma.snapshot(tenantId, () =>
      this.audit.verifyChain(last ? { expectedHead: last } : {}),
    );
    if (!result.ok) return result.brokenAt;
    const { chainSeq: seq, rowHash: hash } = result.head;
    if (!this.anchors || seq === 0) return null;
    // Expected once in the life of a nursery. Otherwise somebody removed the anchor.
    if (!last) this.logger.warn({ chain, seq }, 'the first anchor of this chain');
    const anchor: Anchor = { chain, seq, hash, checked_at: now.toISOString() };
    const body = Buffer.from(JSON.stringify(anchor));
    await this.anchors.write(
      `chains/${chain}/${now.toISOString().slice(0, 10)}.json`,
      body,
      'application/json',
    );
    await this.anchors.write(latestOf(chain), body, 'application/json');
    return null;
  }

  private async lastAnchor(chain: string): Promise<ChainHead | null> {
    const bytes = await this.anchors?.read(latestOf(chain));
    if (!bytes) return null;
    const anchor = anchorSchema.parse(JSON.parse(bytes.toString()));
    if (anchor.chain !== chain) throw new Error(`the anchor of ${chain} is of another chain`);
    return { chainSeq: anchor.seq, rowHash: anchor.hash };
  }

  private async alert(tenantId: string | null, { id, chainSeq, reason }: Break): Promise<void> {
    const chain = tenantId ?? PLATFORM;
    // Operations are called by this line. It comes first: the rest may fail.
    this.logger.error(
      { security_event: 'SEC-PLAT-003', severity: 'critical', chain, chain_seq: chainSeq, reason },
      'the audit log is not intact',
    );
    if (this.oncall)
      await this.mailer.send({
        template: 'audit-chain-broken',
        to: this.oncall,
        locale: 'ar',
        params: { chain, position: String(chainSeq), problem: reason },
      });
    const context = { actorId: null, traceId: `chain-check-${chain}`, ip: null };
    const after = { chain, chain_seq: chainSeq, reason };
    await runWithAuditContext(context, () =>
      this.prisma.unitOfWork(null, () =>
        this.audit.write({
          action: 'SEC-PLAT-003',
          entityType: 'audit_log',
          entityId: id,
          after,
          recordValues: Object.keys(after),
        }),
      ),
    );
  }
}

const latestOf = (chain: string): string => `chains/${chain}/latest.json`;
