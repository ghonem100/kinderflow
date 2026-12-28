/**
 * `AuditWriter`: the only way to put a row in the audit log (KF-S0-API-004;
 * RBAC §6 "audit writer is the only path"; Domain Part 7).
 *
 * The port has no update and no delete, and it never will: the log is
 * append-only in code here, and in grants in the database.
 */
import type { AuditDiffInput } from './audit-diff.ts';
import type { ChainVerification, VerifyOptions } from './audit-chain.ts';

export interface AuditEntry extends Omit<AuditDiffInput, 'entityType'> {
  /** Stable event code, e.g. `SEC-PERM-001` (RBAC §7). */
  readonly action: string;
  /** Table name of the affected entity; null when the event has none. */
  readonly entityType?: string | null;
  readonly entityId?: string | null;
  /**
   * Branch the event concerns. Set it whenever there is one: a branch manager
   * sees only entries carrying their own branch (RBAC §6).
   */
  readonly branchId?: string | null;
}

/** Abstract class rather than interface, so it is its own DI token. */
export abstract class AuditWriter {
  /**
   * Appends one entry to the current tenant's chain, INSIDE the caller's
   * `withTenant` (or `withPlatform`) transaction: the change and its audit row commit or roll back
   * together. Pass raw `before`/`after` snapshots; the diff is minimized here.
   *
   * Call it last in the use case. It holds the tenant's chain lock until commit,
   * so work done after it makes the tenant's other audited writes wait.
   */
  abstract write(entry: AuditEntry): Promise<void>;

  /** Re-verifies the current tenant's stored chain. Must run in a unit of work. */
  abstract verifyChain(options?: VerifyOptions): Promise<ChainVerification>;
}

export class AuditContextMissingError extends Error {
  readonly code = 'AUDIT_CONTEXT_MISSING';

  constructor(missing: 'tenant' | 'actor') {
    super(
      missing === 'tenant'
        ? 'Audit log used outside a tenant unit of work. Call it inside withTenant(...) or withPlatform(...) (ADR-010).'
        : 'Audit entry written with no actor/trace context. HTTP requests get one from ' +
            'AuditContextInterceptor; wrap background work in runWithAuditContext(...).',
    );
    this.name = 'AuditContextMissingError';
  }
}

export class InvalidAuditEntryError extends Error {
  readonly code = 'AUDIT_ENTRY_INVALID';

  constructor(field: string) {
    // Never echo the value: it may be the personal data that must not leak.
    super(`Invalid audit entry: ${field}`);
    this.name = 'InvalidAuditEntryError';
  }
}
