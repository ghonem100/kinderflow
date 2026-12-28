import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { ClassroomService } from '../application/classroom.service.ts';
import { ClassroomCreateDto, ClassroomListQueryDto, ClassroomUpdateDto } from './tenancy.dto.ts';
import { classroomView } from './views.ts';

const scope = 'classroom';

@Controller('classrooms')
export class ClassroomController {
  constructor(
    private readonly classrooms: ClassroomService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'classroomList', { scope }))
  list(@Req() req: Request, @Query() query: ClassroomListQueryDto) {
    const filter = { branchId: query['filter[branch_id]'], status: query['filter[status]'] };
    return this.paginator.page(
      'classroom',
      query,
      (keyset) => this.classrooms.list(tenantOf(req), accessOf(req), filter, keyset),
      classroomView,
    );
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'classroomCreate', { scope }))
  async create(@Req() req: Request, @Body() body: ClassroomCreateDto) {
    return {
      data: classroomView(await this.classrooms.create(tenantOf(req), accessOf(req), body)),
    };
  }

  @Get(':id')
  @ApiContract(fromContract(OPERATIONS, 'classroomGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: classroomView(await this.classrooms.get(tenantOf(req), accessOf(req), id)) };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'classroomUpdate', { scope }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: ClassroomUpdateDto,
  ) {
    const version = versionOf(req);
    const row = await this.classrooms.update(tenantOf(req), accessOf(req), id, version, body);
    return { data: classroomView(row) };
  }

  @Post(':id/archive')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'classroomArchive', { scope }))
  async archive(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const row = await this.classrooms.archive(tenantOf(req), accessOf(req), id, versionOf(req));
    return { data: classroomView(row) };
  }
}
