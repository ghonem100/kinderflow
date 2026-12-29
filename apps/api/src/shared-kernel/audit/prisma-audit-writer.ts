/**
 * `AuditWriter` over Prisma (KF-S0-API-004).
 *
 * Raw SQL on the ADR-010 transaction client rather than the `AuditLog` model: the
 * insert goes through the `audit_log_append` function (below), and the head has
 * to be read in the same style, under the same lock.
 *
 * WHO INSERTS. The runtime role has no INSERT on `audit_log`. It may only
 * EXECUTE `audit_log_append`, a SECURITY DEFINER function owned by
 * `kf_audit_writer`, the role that holds INSERT and nothing else. That keeps the
 * row in the caller's transaction, which a second connection as
 * `kf_audit_writer` could not do.
 *
 * KEEPING THE CHAIN LINEAR. Appending is read-head-then-insert, so two writers
 * must not read the same head:
 *   · across transactions: a per-tenant advisory lock held until commit. The
 *     head is read in a LATER statement than the lock, so under READ COMMITTED
 *     it sees what the previous holder committed;
 *   · within one transaction: the lock is re-entrant and would let
 *     `Promise.all([write, write])` interleave, so appends queue per
 *     transaction client.
 */
import { Injectable } from '@nestjs/common';

import { getTenantStore, type TenantStore } from '../tenancy/tenant-context.ts';
import {
  computeRowHash,
  GENESIS_HEAD,
  verifyAuditChain,
  type AuditRow,
  type AuditRowContent,
  type ChainVerification,
  type VerifyOptions,
} from './audit-chain.ts';
import { getAuditContext } from './audit-context.ts';
import { buildAuditDiff, type AuditDiff } from './audit-diff.ts';
import {
  AuditContextMissingError,
  AuditWriter,
  InvalidAuditEntryError,
  type AuditEntry,
} from './audit-writer.ts';

type Tagged<R> = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<R>;

interface RawClient {
  $executeRaw: Tagged<number>;
  $queryRaw: Tagged<unknown>;
}

interface ClockRow {
  id: string;
  occurred_at: Date;
}

interface HeadRow {
  chain_seq: bigint;
  row_hash: string;
}

interface StoredRow {
  id: string;
  tenant_id: string | null;
  chain_seq: bigint;
  branch_id: string | null;
  actor_id: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  diff: AuditDiff;
  trace_id: string;
  ip: string | null;
  occurred_at: Date;
  prev_hash: string;
  row_hash: string;
  break_glass_id: string | null;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const ACTION = /^[A-Z][A-Z0-9]*(-[A-Z0-9]+)+$/;
const ENTITY_TYPE = /^[a-z][a-z0-9_]{0,62}$/;
const VERIFY_BATCH = 1000;

/** PostgreSQL returns uuids in lower case; hash the form that will be read back. */
function uuid(field: string, value: string): string {
  const lower = value.toLowerCase();
  if (!UUID.test(lower)) throw new InvalidAuditEntryError(`${field} is not a UUID`);
  return lower;
}

const optionalUuid = (field: string, value: string | null | undefined): string | null =>
  value == null ? null : uuid(field, value);

function requireTenant(): TenantStore {
  const store = getTenantStore();
  if (!store) throw new AuditContextMissingError('tenant');
  return store;
}

const rawClient = (store: TenantStore): RawClient => store.tx as unknown as RawClient;

/**
 * Last entry of a chain. Two statements rather than one `IS NOT DISTINCT FROM`,
 * which PostgreSQL cannot answer from an index.
 */
async function readHead(tx: RawClient, tenantId: string | null): Promise<HeadRow[]> {
  const rows =
    tenantId === null
      ? await tx.$queryRaw`
          SELECT chain_seq, row_hash FROM audit_log
           WHERE tenant_id IS NULL ORDER BY chain_seq DESC LIMIT 1`
      : await tx.$queryRaw`
          SELECT chain_seq, row_hash FROM audit_log
           WHERE tenant_id = ${tenantId}::uuid ORDER BY chain_seq DESC LIMIT 1`;
  return rows as HeadRow[];
}

@Injectable()
export class PrismaAuditWriter extends AuditWriter {
  /** Tail of the append queue of each open transaction. */
  private readonly queues = new WeakMap<object, Promise<void>>();

  async write(entry: AuditEntry): Promise<void> {
    const store = requireTenant();
    const context = getAuditContext();
    if (!context) throw new AuditContextMissingError('actor');

    if (entry.action.length > 64 || !ACTION.test(entry.action)) {
      throw new InvalidAuditEntryError('action is not an event code');
    }
    const entityType = entry.entityType ?? null;
    if (entityType !== null && !ENTITY_TYPE.test(entityType)) {
      throw new InvalidAuditEntryError('entityType is not a table name');
    }
    // Built now, not when the queue reaches it: the caller may mutate its objects.
    const body = {
      tenantId: optionalUuid('tenantId', store.tenantId),
      branchId: optionalUuid('branchId', entry.branchId),
      actorId: optionalUuid('actorId', context.actorId),
      action: entry.action,
      entityType,
      entityId: optionalUuid('entityId', entry.entityId),
      diff: buildAuditDiff({ ...entry, entityType }),
      traceId: context.traceId,
      ip: context.ip,
      breakGlassId: optionalUuid('breakGlassId', context.breakGlassId),
    };

    const previous = this.queues.get(store.tx) ?? Promise.resolve();
    const append = previous.then(() => this.append(rawClient(store), body));
    // The queue itself never rejects; the caller gets the error from `append`.
    this.queues.set(
      store.tx,
      append.catch(() => undefined),
    );
    await append;
  }

  async verifyChain(options: VerifyOptions = {}): Promise<ChainVerification> {
    const store = requireTenant();
    const after = (options.from ?? GENESIS_HEAD).chainSeq;
    return verifyAuditChain(this.readChain(store, after), options);
  }

  private async append(
    tx: RawClient,
    body: Omit<AuditRowContent, 'id' | 'chainSeq' | 'occurredAt'>,
  ): Promise<void> {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended('kf:audit-chain:' || ${body.tenantId ?? 'platform'}::text, 0))`;

    const [head] = await readHead(tx, body.tenantId);
    // Id and time come from the database too: one clock for every API instance.
    const [clock] = (await tx.$queryRaw`
      SELECT uuid_generate_v7()::text AS id,
             date_trunc('milliseconds', clock_timestamp()) AS occurred_at`) as [ClockRow];

    const prevHash = head?.row_hash ?? GENESIS_HEAD.rowHash;
    const row: AuditRowContent = {
      ...body,
      id: clock.id,
      chainSeq: Number(head?.chain_seq ?? 0) + 1,
      occurredAt: clock.occurred_at,
    };

    await tx.$executeRaw`
      SELECT audit_log_append(
        ${row.id}::uuid, ${row.tenantId}::uuid, ${row.chainSeq}::bigint,
        ${row.branchId}::uuid, ${row.actorId}::uuid, ${row.action}::text,
        ${row.entityType}::text, ${row.entityId}::uuid,
        ${JSON.stringify(row.diff)}::jsonb, ${row.traceId}::text, ${row.ip}::text,
        ${row.occurredAt.toISOString()}::timestamptz,
        ${prevHash}::text, ${computeRowHash(prevHash, row)}::text,
        ${row.breakGlassId}::uuid)`;
  }

  private async *readChain(store: TenantStore, after: number): AsyncGenerator<AuditRow> {
    let cursor = after;
    for (;;) {
      const tx = rawClient(store);
      const rows = (
        store.tenantId === null
          ? await tx.$queryRaw`
              SELECT id::text, tenant_id::text, chain_seq, branch_id::text, actor_id::text,
                     action, entity_type, entity_id::text, diff, trace_id, ip, occurred_at,
                     prev_hash, row_hash, break_glass_id::text
                FROM audit_log
               WHERE tenant_id IS NULL AND chain_seq > ${cursor}::bigint
               ORDER BY chain_seq
               LIMIT ${VERIFY_BATCH}::int`
          : await tx.$queryRaw`
              SELECT id::text, tenant_id::text, chain_seq, branch_id::text, actor_id::text,
                     action, entity_type, entity_id::text, diff, trace_id, ip, occurred_at,
                     prev_hash, row_hash, break_glass_id::text
                FROM audit_log
               WHERE tenant_id = ${store.tenantId}::uuid AND chain_seq > ${cursor}::bigint
               ORDER BY chain_seq
               LIMIT ${VERIFY_BATCH}::int`
      ) as StoredRow[];
      for (const r of rows) {
        yield {
          id: r.id,
          tenantId: r.tenant_id,
          chainSeq: Number(r.chain_seq),
          branchId: r.branch_id,
          actorId: r.actor_id,
          action: r.action,
          entityType: r.entity_type,
          entityId: r.entity_id,
          diff: r.diff,
          traceId: r.trace_id,
          ip: r.ip,
          occurredAt: r.occurred_at,
          prevHash: r.prev_hash,
          rowHash: r.row_hash,
          breakGlassId: r.break_glass_id,
        };
      }
      if (rows.length < VERIFY_BATCH) return;
      cursor = Number(rows[rows.length - 1]!.chain_seq);
    }
  }
}
