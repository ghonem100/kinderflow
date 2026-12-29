import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { Idempotency, idempotencyKeyOf } from '../../../shared-kernel/http/idempotency.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { PageQueryDto, Paginator } from '../../../shared-kernel/http/pagination.ts';
import { AuthorizationsService } from '../application/authorizations.service.ts';
import { CareDueService } from '../application/care-due.service.ts';
import { DosesService } from '../application/doses.service.ts';
import {
  AuthorizationCreateDto,
  AuthorizationListQueryDto,
  AuthorizationRevokeDto,
  DoseCreateDto,
} from './medication.dto.ts';
import { authorizationView, careDueView, doseView } from './medication-views.ts';

const scope = 'child';

@Controller()
export class MedicationController {
  constructor(
    private readonly authorizations: AuthorizationsService,
    private readonly doses: DosesService,
    private readonly care: CareDueService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get('medication-authorizations')
  @ApiContract(fromContract(OPERATIONS, 'medicationAuthorizationList', { scope }))
  queue(@Req() req: Request, @Query() query: AuthorizationListQueryDto) {
    const filter = { status: query['filter[status]'], branchId: query['filter[branch_id]'] };
    return this.paginator.page(
      'medication-authorizations',
      query,
      (keyset) => this.authorizations.list(tenantOf(req), accessOf(req), filter, keyset),
      authorizationView,
    );
  }

  @Get('children/:id/medication-authorizations')
  @ApiContract(fromContract(OPERATIONS, 'childMedicationAuthorizationList', { scope }))
  async list(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const rows = await this.authorizations.listOf(tenantOf(req), accessOf(req), id);
    return { data: rows.map(authorizationView) };
  }

  @Post('children/:id/medication-authorizations')
  @ApiContract(fromContract(OPERATIONS, 'childMedicationAuthorizationCreate', { scope }))
  async create(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: AuthorizationCreateDto,
  ) {
    const row = await this.authorizations.create(tenantOf(req), accessOf(req), id, body);
    return { data: authorizationView(row) };
  }

  @Post('children/:id/medication-authorizations/:authId/approve')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'childMedicationAuthorizationApprove', { scope }))
  async approve(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('authId', IdParamPipe) authId: string,
  ) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    const row = await this.authorizations.approve(tenantId, access, id, authId, version);
    return { data: authorizationView(row) };
  }

  @Post('children/:id/medication-authorizations/:authId/revoke')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'childMedicationAuthorizationRevoke', { scope }))
  async revoke(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('authId', IdParamPipe) authId: string,
    @Body() { reason }: AuthorizationRevokeDto,
  ) {
    const row = await this.authorizations.revoke(tenantOf(req), accessOf(req), id, authId, reason);
    return { data: authorizationView(row) };
  }

  @Post('medication-administrations')
  @ApiContract(fromContract(OPERATIONS, 'medicationAdministrationCreate', { scope: 'classroom' }))
  give(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: DoseCreateDto,
  ) {
    const request = {
      operation: 'medicationAdministrationCreate',
      callerId: principalOf(req).userId,
      key: idempotencyKeyOf(req),
      body,
    };
    const dose = {
      clientEventId: body.client_event_id,
      authorizationId: body.authorization_id,
      note: body.note?.trim() || null,
    };
    return this.idempotency.run(request, res, async () => ({
      data: doseView(await this.doses.give(tenantOf(req), accessOf(req), dose)),
    }));
  }

  @Get('children/:id/medication-administrations')
  @ApiContract(fromContract(OPERATIONS, 'childMedicationAdministrationList', { scope }))
  given(@Req() req: Request, @Param('id', IdParamPipe) id: string, @Query() query: PageQueryDto) {
    return this.paginator.page(
      'child-doses',
      query,
      (keyset) => this.doses.list(tenantOf(req), accessOf(req), id, keyset),
      doseView,
    );
  }

  @Get('classrooms/:id/care-due')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'classroomCareDueGet', { scope }))
  async due(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: careDueView(await this.care.of(tenantOf(req), accessOf(req), id)) };
  }
}
