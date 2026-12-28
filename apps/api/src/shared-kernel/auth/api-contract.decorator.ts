/**
 * `@ApiContract` — the one decorator every route handler must carry
 * (KF-S0-API-001 requirement 6; Sprint 0 Guide §4 "Swagger").
 *
 * It does two jobs from ONE declaration, so they cannot drift apart:
 *
 *   1. Swagger: `operationId` plus the four contract extensions
 *      (`x-permission-code`, `x-rate-limit-tier`, `x-audit-events`,
 *      `x-idempotency`), and `security: []` for public routes. The emitted spec
 *      is diffed against `@kf/contracts` (`openapi:check`).
 *   2. Runtime: the permission the guard pipeline enforces.
 *
 * The permission is typed `PermissionCode | 'public' | 'authenticated'` — the
 * contract map's own literal union plus the two sentinels `openapi.yaml`
 * defines. A misspelt code does not compile; and a route WITHOUT this decorator
 * is refused at boot (`assertRoutesDeclareContracts`) and denied at runtime.
 */
import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiExtension, ApiOperation } from '@nestjs/swagger';
import type { OperationContract, PermissionCode } from '@kf/contracts';

import type { RouteScope } from './access.ts';

export type PermissionRequirement = PermissionCode | 'public' | 'authenticated';

export interface ApiContractSpec {
  readonly operationId: string;
  readonly permission: PermissionRequirement;
  readonly rateLimitTier: string;
  readonly auditEvents: readonly string[];
  readonly idempotency: 'required' | 'optional';
  readonly summary?: string;
  /** Required with a permission code; see `RouteScope`. Runtime only, not in the spec. */
  readonly scope?: RouteScope;
}

export const API_CONTRACT_METADATA = 'kf:api-contract';

export function ApiContract(spec: ApiContractSpec): MethodDecorator {
  return applyDecorators(
    SetMetadata(API_CONTRACT_METADATA, spec),
    ApiOperation({
      operationId: spec.operationId,
      ...(spec.summary === undefined ? {} : { summary: spec.summary }),
      ...(spec.permission === 'public' ? { security: [] } : {}),
    }),
    ApiExtension('x-permission-code', spec.permission),
    ApiExtension('x-rate-limit-tier', spec.rateLimitTier),
    ApiExtension('x-audit-events', [...spec.auditEvents]),
    ApiExtension('x-idempotency', spec.idempotency),
  );
}

/**
 * Builds the decorator from the contract's own row, so the handler restates
 * nothing the spec already says. Throws at import time if the id is unknown.
 */
export function fromContract(
  operations: readonly OperationContract[],
  operationId: string,
  extra: Pick<ApiContractSpec, 'summary' | 'scope'> = {},
): ApiContractSpec {
  const op = operations.find((o) => o.operationId === operationId);
  if (!op) throw new Error(`@ApiContract: operation "${operationId}" is not in @kf/contracts`);
  return {
    operationId: op.operationId,
    permission: op.permissionCode as PermissionRequirement,
    rateLimitTier: op.rateLimitTier,
    auditEvents: op.auditEvents,
    idempotency: op.idempotency as ApiContractSpec['idempotency'],
    ...extra,
  };
}
