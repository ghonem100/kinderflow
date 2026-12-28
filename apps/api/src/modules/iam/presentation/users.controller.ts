import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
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
import { accessOf, principalOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { UserService } from '../application/user.service.ts';
import { assignmentView, sessionView, userView } from './user.view.ts';
import { RoleGrantDto, UserInviteDto, UserListQueryDto, UserUpdateDto } from './users.dto.ts';

@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UserService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'userList', { scope: 'self' }))
  list(@Req() req: Request, @Query() query: UserListQueryDto) {
    return this.paginator.page(
      'user',
      query,
      (keyset) => this.users.list(principalOf(req), query['filter[status]'], keyset),
      userView,
    );
  }

  @Post('invite')
  @ApiContract(fromContract(OPERATIONS, 'userInvite', { scope: 'branch' }))
  async invite(@Req() req: Request, @Body() body: UserInviteDto) {
    return { data: userView(await this.users.invite(principalOf(req), accessOf(req), body)) };
  }

  @Get(':id')
  @ApiContract(fromContract(OPERATIONS, 'userGet', { scope: 'self' }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: userView(await this.users.get(principalOf(req), id)) };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'userUpdate', { scope: 'branch' }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: UserUpdateDto,
  ) {
    const version = versionOf(req);
    const user = await this.users.update(principalOf(req), accessOf(req), id, version, body);
    return { data: userView(user) };
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'userDeactivate', { scope: 'tenant' }))
  async deactivate(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: userView(await this.users.deactivate(principalOf(req), accessOf(req), id)) };
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'userReactivate', { scope: 'tenant' }))
  async reactivate(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: userView(await this.users.reactivate(principalOf(req), accessOf(req), id)) };
  }

  @Get(':id/sessions')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'userSessionList'))
  async sessions(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: (await this.users.openSessions(principalOf(req), id)).map(sessionView) };
  }

  @Delete(':id/sessions/:jti')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'userSessionRevoke'))
  endSession(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('jti', IdParamPipe) sessionId: string,
  ): Promise<void> {
    return this.users.endSession(principalOf(req), id, sessionId);
  }

  @Post(':id/roles')
  @ApiContract(fromContract(OPERATIONS, 'userRoleGrant', { scope: 'branch' }))
  async giveRole(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: RoleGrantDto,
  ) {
    const row = await this.users.giveRole(principalOf(req), accessOf(req), id, body);
    return { data: assignmentView(row) };
  }

  @Delete(':id/roles/:roleAssignmentId')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'userRoleRevoke', { scope: 'tenant' }))
  takeRole(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('roleAssignmentId', IdParamPipe) assignmentId: string,
  ): Promise<void> {
    return this.users.takeRole(principalOf(req), accessOf(req), id, assignmentId);
  }
}
