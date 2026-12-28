import { Controller, Get, Param, Req } from '@nestjs/common';
import { OPERATIONS, type components } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { rosterChildView } from '../../children/index.ts';
import { RosterService } from '../application/roster.service.ts';

@Controller('classrooms')
export class RosterController {
  constructor(private readonly rosters: RosterService) {}

  /**
   * An accountant may open a classroom but not a child's alerts, so for them the list of children is empty.
   */
  @Get(':id/roster')
  @ApiContract(fromContract(OPERATIONS, 'classroomRosterGet', { scope: 'classroom' }))
  async roster(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
  ): Promise<{ data: components['schemas']['ClassroomRoster'] }> {
    const { classroom, staff, children, present } = await this.rosters.of(
      tenantOf(req),
      accessOf(req),
      id,
      principalOf(req).permissions.has('medical:read'),
    );
    return {
      data: {
        classroom_id: classroom.id,
        capacity: classroom.capacity,
        staff: staff.map(({ userId, fullName }) => ({
          user_id: userId,
          display_name: fullName,
          role: 'TEACHER',
        })),
        children: children.map(rosterChildView),
        ratio: { children_present: present, staff_assigned: staff.length },
      },
    };
  }
}
