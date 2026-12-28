import { Module } from '@nestjs/common';

import { AttendanceModule } from '../attendance/index.ts';
import { ChildrenModule } from '../children/index.ts';
import { IamModule } from '../iam/index.ts';
import { TenancyModule } from '../tenancy/index.ts';
import { RosterService } from './application/roster.service.ts';
import { RosterController } from './presentation/roster.controller.ts';

@Module({
  imports: [AttendanceModule, ChildrenModule, IamModule, TenancyModule],
  controllers: [RosterController],
  providers: [RosterService],
})
export class StaffModule {}
