import { Controller, Get, Param, Req } from '@nestjs/common';
import { OPERATIONS, type components } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { RosterService } from '../application/roster.service.ts';

@Controller('classrooms')
export class RosterController {
  constructor(private readonly rosters: RosterService) {}

  /** Children arrive with Sprint 2 and today's ratio with Sprint 3. */
  @Get(':id/roster')
  @ApiContract(fromContract(OPERATIONS, 'classroomRosterGet', { scope: 'classroom' }))
  async roster(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
  ): Promise<{ data: components['schemas']['ClassroomRoster'] }> {
    const { classroom, staff } = await this.rosters.of(tenantOf(req), accessOf(req), id);
    return {
      data: {
        classroom_id: classroom.id,
        capacity: classroom.capacity,
        staff: staff.map(({ userId, fullName }) => ({
          user_id: userId,
          display_name: fullName,
          role: 'TEACHER',
        })),
        children: [],
        ratio: null,
      },
    };
  }
}
