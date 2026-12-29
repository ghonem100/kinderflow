import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import {
  fingerprintOf,
  Idempotency,
  idempotencyKeyOf,
} from '../../../shared-kernel/http/idempotency.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { IncidentsService } from '../application/incidents.service.ts';
import { incidentView } from './incident-views.ts';
import {
  IncidentCloseDto,
  IncidentContactCreateDto,
  IncidentCreateDto,
  IncidentListQueryDto,
  IncidentUpdateDto,
} from './incidents.dto.ts';

const scope = 'child';

@Controller('incidents')
export class IncidentsController {
  constructor(
    private readonly incidents: IncidentsService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'incidentList', { scope }))
  list(@Req() req: Request, @Query() query: IncidentListQueryDto) {
    const waiting = query['filter[waiting]'] === 'true';
    const filter = {
      status: query['filter[status]'],
      severity: query['filter[severity]'],
      branchId: query['filter[branch_id]'],
      childId: query['filter[child_id]'],
      waiting,
      unacknowledged: query['filter[unacknowledged]'] === 'true',
    };
    return this.paginator.page(
      // The queue runs the other way, so a cursor of one is none of the other.
      waiting ? 'incidents-waiting' : 'incidents',
      query,
      (keyset) => this.incidents.list(tenantOf(req), accessOf(req), filter, keyset),
      incidentView,
    );
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'incidentCreate', { scope }))
  file(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: IncidentCreateDto,
  ) {
    const access = accessOf(req);
    const request = {
      operation: 'incidentCreate',
      callerId: access.userId,
      key: idempotencyKeyOf(req),
      body,
    };
    const hash = fingerprintOf(request);
    const filingId = hash.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-8$3-a$4-$5');
    return this.idempotency.run(request, res, async () => ({
      data: (await this.incidents.file(tenantOf(req), access, filingId, body)).map(incidentView),
    }));
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'incidentGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: incidentView(await this.incidents.get(tenantOf(req), accessOf(req), id)) };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'incidentUpdate', { scope }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: IncidentUpdateDto,
  ) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    return { data: incidentView(await this.incidents.update(tenantId, access, id, version, body)) };
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'incidentApprove', { scope }))
  async approve(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    return { data: incidentView(await this.incidents.approve(tenantId, access, id, version)) };
  }

  @Post(':id/acknowledge')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'incidentAcknowledge', { scope }))
  async acknowledge(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const seen = await this.incidents.acknowledge(tenantOf(req), accessOf(req), id);
    return { data: incidentView(seen) };
  }

  @Post(':id/contacts')
  @ApiContract(fromContract(OPERATIONS, 'incidentContactCreate', { scope }))
  async contact(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: IncidentContactCreateDto,
  ) {
    const seen = await this.incidents.recordCall(tenantOf(req), accessOf(req), id, body);
    return { data: incidentView(seen) };
  }

  @Post(':id/close')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'incidentClose', { scope }))
  async close(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() { note }: IncidentCloseDto,
  ) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    return { data: incidentView(await this.incidents.close(tenantId, access, id, version, note)) };
  }
}
