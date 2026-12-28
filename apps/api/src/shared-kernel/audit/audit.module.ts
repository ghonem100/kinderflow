import { Global, Module } from '@nestjs/common';

import { AuditWriter } from './audit-writer.ts';
import { PrismaAuditWriter } from './prisma-audit-writer.ts';

/** Provides the `AuditWriter` port to every module, in the API and the worker. */
@Global()
@Module({
  providers: [{ provide: AuditWriter, useClass: PrismaAuditWriter }],
  exports: [AuditWriter],
})
export class AuditModule {}
