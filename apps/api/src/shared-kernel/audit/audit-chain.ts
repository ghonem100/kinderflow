/**
 * The per-tenant audit hash chain (KF-S0-API-004; RBAC §6 "Tamper protection").
 *
 *     row_hash = SHA-256( prev_hash ‖ canonical(row) )
 *
 * Pure functions, no I/O. The writer and the verifier share `computeRowHash`,
 * so the two cannot disagree about what is covered.
 *
 * WHAT THE CHAIN PROVES. Editing, deleting, inserting or reordering any row
 * breaks a link, and `verifyAuditChain` names the first broken one.
 *
 * WHAT IT CANNOT PROVE ALONE. The hash is not keyed, so someone able to rewrite
 * the whole tail can recompute it, and cutting rows off the END leaves a
 * shorter but valid chain. Both are what the daily external anchor of the chain
 * head is for (RBAC §6; Sprint 7): pass the anchored head as `expectedHead`.
 */
import { createHash } from 'node:crypto';

import type { AuditDiff } from './audit-diff.ts';
import { canonicalJson } from './canonical-json.ts';

/** Bump when the canonical form changes; old rows keep verifying under theirs. */
const HASH_FORMAT = 'kf-audit-v1';

/** `prev_hash` of a tenant's first entry. */
export const GENESIS_HASH = '0'.repeat(64);

export interface AuditRowContent {
  readonly id: string;
  /** Null on the platform chain. */
  readonly tenantId: string | null;
  /** 1-based position in the tenant's chain. */
  readonly chainSeq: number;
  /** Branch the event concerns; null for a tenant-wide one. */
  readonly branchId: string | null;
  readonly actorId: string | null;
  readonly action: string;
  readonly entityType: string | null;
  readonly entityId: string | null;
  readonly diff: AuditDiff;
  readonly traceId: string;
  readonly ip: string | null;
  readonly occurredAt: Date;
  /** The break-glass grant it was done under. */
  readonly breakGlassId: string | null;
}

export interface AuditRow extends AuditRowContent {
  readonly prevHash: string;
  readonly rowHash: string;
}

export function computeRowHash(prevHash: string, row: AuditRowContent): string {
  // Listed field by field: spreading `row` would silently pull prev/row hash or
  // any future column into the digest.
  const canonical = canonicalJson({
    format: HASH_FORMAT,
    id: row.id,
    tenantId: row.tenantId,
    chainSeq: row.chainSeq,
    branchId: row.branchId,
    actorId: row.actorId,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    diff: row.diff,
    traceId: row.traceId,
    ip: row.ip,
    occurredAt: row.occurredAt.toISOString(),
    // Absent rather than null: entries from before there was such a thing keep their hash.
    ...(row.breakGlassId !== null && { breakGlassId: row.breakGlassId }),
  });
  return createHash('sha256').update(prevHash).update(canonical).digest('hex');
}

/** A position in a chain: the last entry already known to be good. */
export interface ChainHead {
  readonly chainSeq: number;
  readonly rowHash: string;
}

export const GENESIS_HEAD: ChainHead = Object.freeze({ chainSeq: 0, rowHash: GENESIS_HASH });

export type ChainBreakReason =
  /** An entry is missing, duplicated or out of order at this position. */
  | 'SEQUENCE_MISMATCH'
  /** The entry does not point at the one before it. */
  | 'PREV_HASH_MISMATCH'
  /** The entry's own content no longer matches its hash. */
  | 'ROW_HASH_MISMATCH'
  /** The chain ends before, or differently from, the anchored head. */
  | 'HEAD_MISMATCH';

export type ChainVerification =
  | { readonly ok: true; readonly head: ChainHead; readonly checked: number }
  | {
      readonly ok: false;
      readonly checked: number;
      readonly brokenAt: {
        readonly chainSeq: number;
        /** Null when the entry that should be here is missing. */
        readonly id: string | null;
        readonly reason: ChainBreakReason;
      };
    };

export interface VerifyOptions {
  /** Start after this entry instead of at genesis (e.g. older partitions archived). */
  readonly from?: ChainHead;
  /** Externally anchored head the chain must reach; detects a truncated tail. */
  readonly expectedHead?: ChainHead;
}

/** Verifies rows given in chain order. Stops at the first broken link. */
export async function verifyAuditChain(
  rows: Iterable<AuditRow> | AsyncIterable<AuditRow>,
  { from = GENESIS_HEAD, expectedHead }: VerifyOptions = {},
): Promise<ChainVerification> {
  let head = from;
  let checked = 0;
  let anchorSeen = expectedHead === undefined;
  const broken = (
    chainSeq: number,
    id: string | null,
    reason: ChainBreakReason,
  ): ChainVerification => ({ ok: false, checked, brokenAt: { chainSeq, id, reason } });

  for await (const row of rows) {
    const expectedSeq = head.chainSeq + 1;
    if (row.chainSeq !== expectedSeq) return broken(expectedSeq, null, 'SEQUENCE_MISMATCH');
    if (row.prevHash !== head.rowHash) return broken(row.chainSeq, row.id, 'PREV_HASH_MISMATCH');
    if (computeRowHash(row.prevHash, row) !== row.rowHash) {
      return broken(row.chainSeq, row.id, 'ROW_HASH_MISMATCH');
    }
    if (expectedHead?.chainSeq === row.chainSeq) {
      if (expectedHead.rowHash !== row.rowHash) {
        return broken(row.chainSeq, row.id, 'HEAD_MISMATCH');
      }
      anchorSeen = true;
    }
    head = { chainSeq: row.chainSeq, rowHash: row.rowHash };
    checked += 1;
  }

  if (!anchorSeen) return broken(head.chainSeq + 1, null, 'HEAD_MISMATCH');
  return { ok: true, head, checked };
}
