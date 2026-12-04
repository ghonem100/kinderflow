/**
 * Boot-time assertion: every route handler declares its contract
 * (Sprint 0 Guide §6 "startup assertion"; Blueprint §3 "Guards pipeline").
 *
 * A handler without `@ApiContract` would otherwise reach the PermissionGuard
 * with no code to enforce. The guard denies it, but finding that out from a 403
 * in production is too late — so the app refuses to START instead.
 */
import type { INestApplication } from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { PATH_METADATA } from '@nestjs/common/constants.js';
import { isPermissionCode } from '@kf/contracts';

import { API_CONTRACT_METADATA, type ApiContractSpec } from '../auth/api-contract.decorator.ts';

export function assertRoutesDeclareContracts(app: INestApplication): void {
  const discovery = app.get(DiscoveryService);
  const scanner = app.get(MetadataScanner);
  const reflector = app.get(Reflector);
  const problems: string[] = [];

  for (const wrapper of discovery.getControllers()) {
    const instance = wrapper.instance as Record<string, unknown> | undefined;
    if (!instance) continue;
    const prototype = Object.getPrototypeOf(instance) as object;
    for (const name of scanner.getAllMethodNames(prototype)) {
      const handler = (prototype as Record<string, unknown>)[name];
      if (typeof handler !== 'function') continue;
      if (reflector.get(PATH_METADATA, handler) === undefined) continue; // not a route
      const spec = reflector.get<ApiContractSpec | undefined>(API_CONTRACT_METADATA, handler);
      const where = `${wrapper.name}.${name}`;
      if (!spec) {
        problems.push(`${where}: no @ApiContract`);
      } else if (
        spec.permission !== 'public' &&
        spec.permission !== 'authenticated' &&
        !isPermissionCode(spec.permission)
      ) {
        problems.push(`${where}: permission "${spec.permission}" is not in @kf/contracts`);
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(`Routes without a valid contract declaration:\n  - ${problems.join('\n  - ')}`);
  }
}
