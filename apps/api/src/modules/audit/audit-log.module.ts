import { Module } from '@nestjs/common';

import { IamModule } from '../iam/index.ts';
import { AuditLogService } from './application/audit-log.service.ts';
import { AuditLogController } from './presentation/audit-log.controller.ts';

@Module({
  imports: [IamModule],
  controllers: [AuditLogController],
  providers: [AuditLogService],
})
export class AuditLogModule {}
