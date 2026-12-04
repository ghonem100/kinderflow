/**
 * Structured logging (KF-S0-API-001 requirement 2; Sprint 0 Guide §4; SAD §9).
 *
 *   · JSON lines via pino (nestjs-pino), one per event.
 *   · `trace_id` on every line written inside a request: pino-http's request id,
 *     taken from `X-Request-Id` or generated, and echoed in the response header
 *     and in every error body.
 *   · `tenant_id` enrichment: inside a tenant unit of work (ADR-010
 *     `withTenant`) the mixin reads the ambient AsyncLocalStorage; at the HTTP
 *     edge `TenantContextGuard` assigns it to the request logger. Either way the
 *     line carries the tenant, and never from anything the client sent.
 *   · Redaction: fixed credential paths plus a deep PII walk (redaction.ts).
 */
import { Module, type DynamicModule } from '@nestjs/common';
import { LoggerModule, type Params } from 'nestjs-pino';
import type { DestinationStream } from 'pino';
import type { Options } from 'pino-http';

import { getTenantId } from '../tenancy/tenant-context.ts';
import type { AppConfig } from '../config/config.schema.ts';
import { REDACTED, REDACT_PATHS, redactDeep } from './redaction.ts';
import { resolveRequestId } from './request-id.ts';

/** Probes are polled every few seconds; logging each would drown real traffic. */
const QUIET_PATHS = /\/health\/(live|ready)$/;

export interface LoggingOptions {
  /** Tests capture output here. Production writes to stdout. */
  readonly destination?: DestinationStream;
}

export function pinoParams(config: AppConfig, options: LoggingOptions = {}): Params {
  const http: Options = {
    level: config.log.level,
    // Request id → `trace_id`, everywhere pino-http writes it.
    genReqId: resolveRequestId,
    customAttributeKeys: { reqId: 'trace_id' },
    quietReqLogger: true,
    autoLogging: { ignore: (req) => QUIET_PATHS.test(req.url?.split('?')[0] ?? '') },
    redact: { paths: [...REDACT_PATHS], censor: REDACTED },
    mixin: () => {
      const tenantId = getTenantId();
      return tenantId === undefined ? {} : { tenant_id: tenantId };
    },
    formatters: {
      level: (label: string) => ({ level: label }),
      log: (object: Record<string, unknown>) => redactDeep(object) as Record<string, unknown>,
    },
    serializers: {
      // Method and PATH only: no query (PII by design — see redaction.ts),
      // no headers (credentials), no remote address (personal data).
      req: (req: { method?: string; url?: string }) => ({
        method: req.method,
        path: (req.url ?? '').split('?')[0],
      }),
      res: (res: { statusCode?: number | null; raw?: { statusCode?: number } }) => ({
        status: res.statusCode ?? res.raw?.statusCode,
      }),
    },
  };
  return {
    pinoHttp: options.destination === undefined ? http : [http, options.destination],
    // `TenantContextGuard` assigns `tenant_id`; carry it onto the completion line too.
    assignResponse: true,
  };
}

@Module({})
export class LoggingModule {
  static forRoot(config: AppConfig, options: LoggingOptions = {}): DynamicModule {
    return {
      module: LoggingModule,
      imports: [LoggerModule.forRoot(pinoParams(config, options))],
      exports: [LoggerModule],
    };
  }
}
