import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { GuardianService } from '../application/guardian.service.ts';
import {
  GuardianLinkDto,
  GuardianLinkUpdateDto,
  GuardianListQueryDto,
  GuardianUpdateDto,
} from './children.dto.ts';
import { foundGuardianView, guardianView, linkView } from './views.ts';

const scope = 'child';

@Controller('children/:id/guardians')
export class ChildGuardiansController {
  constructor(private readonly guardians: GuardianService) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'childGuardianList', { scope }))
  async list(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const access = accessOf(req);
    const links = await this.guardians.listOf(tenantOf(req), access, id);
    return { data: links.map((link) => linkView(access, link)) };
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'childGuardianAdd', { scope }))
  async add(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: GuardianLinkDto,
  ) {
    const access = accessOf(req);
    return { data: linkView(access, await this.guardians.add(tenantOf(req), access, id, body)) };
  }

  @Patch(':guardianId')
  @ApiContract(fromContract(OPERATIONS, 'childGuardianUpdate', { scope }))
  async change(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('guardianId', IdParamPipe) guardianId: string,
    @Body() body: GuardianLinkUpdateDto,
  ) {
    const access = accessOf(req);
    const link = await this.guardians.changeLink(tenantOf(req), access, id, guardianId, body);
    return { data: linkView(access, link) };
  }

  @Delete(':guardianId')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'childGuardianRemove', { scope }))
  remove(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('guardianId', IdParamPipe) guardianId: string,
  ): Promise<void> {
    return this.guardians.unlink(tenantOf(req), accessOf(req), id, guardianId);
  }
}

@Controller('guardians')
export class GuardiansController {
  constructor(
    private readonly guardians: GuardianService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'guardianList', { scope }))
  list(@Req() req: Request, @Query() query: GuardianListQueryDto) {
    const access = accessOf(req);
    return this.paginator.page(
      'guardian',
      query,
      (keyset) => this.guardians.list(tenantOf(req), access, query.q, keyset),
      (found) => foundGuardianView(access, found),
    );
  }

  @Get(':id')
  @ApiContract(fromContract(OPERATIONS, 'guardianGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const access = accessOf(req);
    return { data: guardianView(access, await this.guardians.get(tenantOf(req), access, id)) };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'guardianUpdate', { scope }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: GuardianUpdateDto,
  ) {
    const access = accessOf(req);
    const seen = await this.guardians.update(tenantOf(req), access, id, versionOf(req), body);
    return { data: guardianView(access, seen) };
  }

  @Post(':id/invite')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'guardianInvite', { scope }))
  async invite(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const access = accessOf(req);
    return { data: guardianView(access, await this.guardians.invite(tenantOf(req), access, id)) };
  }
}
