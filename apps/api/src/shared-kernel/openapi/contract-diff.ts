/**
 * Generated spec ⟷ `@kf/contracts` diff (KF-S0-API-001 acceptance criterion 3).
 *
 * For every operation the API SERVES, the contract must have an operation with
 * the same operationId, method and path, and identical values for the four
 * extensions. Any difference is a failure.
 *
 * Operations the contract defines but the API does not serve yet (the `/auth`
 * operations are Sprint 1) are reported as PENDING, not failures — the
 * contract is spec-first and runs ahead of the code by design. The reverse is
 * never allowed: an endpoint the contract does not define is a failure.
 */
import type { OpenAPIObject } from '@nestjs/swagger';

export interface ContractOperation {
  readonly operationId: string;
  readonly method: string;
  readonly path: string;
  readonly permissionCode: string;
  readonly rateLimitTier: string;
  readonly auditEvents: readonly string[];
  readonly idempotency: string;
}

export interface ContractDiff {
  readonly failures: readonly string[];
  readonly pending: readonly string[];
  readonly matched: readonly string[];
}

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function diffAgainstContract(
  document: OpenAPIObject,
  contract: readonly ContractOperation[],
): ContractDiff {
  const failures: string[] = [];
  const matched: string[] = [];
  const byId = new Map(contract.map((op) => [op.operationId, op]));
  const served = new Set<string>();

  for (const [path, item] of Object.entries(document.paths ?? {})) {
    for (const method of METHODS) {
      const op = (item as Record<string, Record<string, unknown> | undefined>)[method];
      if (!op) continue;
      const id = typeof op['operationId'] === 'string' ? op['operationId'] : undefined;
      const where = `${method.toUpperCase()} ${path}`;
      if (!id) {
        failures.push(`${where}: no operationId (missing @ApiContract)`);
        continue;
      }
      served.add(id);
      const expected = byId.get(id);
      if (!expected) {
        failures.push(
          `${where} (${id}): not defined in @kf/contracts — contract first (workflow §4 rule 2)`,
        );
        continue;
      }
      const checks: [string, unknown, unknown][] = [
        ['method', method, expected.method],
        ['path', path, expected.path],
        ['x-permission-code', op['x-permission-code'], expected.permissionCode],
        ['x-rate-limit-tier', op['x-rate-limit-tier'], expected.rateLimitTier],
        ['x-audit-events', op['x-audit-events'], expected.auditEvents],
        ['x-idempotency', op['x-idempotency'], expected.idempotency],
      ];
      const publicExpected = expected.permissionCode === 'public';
      const publicActual = Array.isArray(op['security']) && op['security'].length === 0;
      checks.push(['security: [] (public)', publicActual, publicExpected]);

      const diffs = checks.filter(([, actual, want]) => !same(actual, want));
      for (const [field, actual, want] of diffs) {
        failures.push(
          `${id}: ${field} is ${JSON.stringify(actual)}, contract says ${JSON.stringify(want)}`,
        );
      }
      if (diffs.length === 0) matched.push(id);
    }
  }

  const pending = contract.filter((op) => !served.has(op.operationId)).map((op) => op.operationId);
  return { failures, pending, matched };
}
