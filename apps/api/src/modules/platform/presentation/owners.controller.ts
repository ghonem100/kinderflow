import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { OwnersService } from '../application/owners.service.ts';
import { OwnerInviteDto, OwnerSecondFactorResetDto } from './tenant.dto.ts';
import { ownerView } from './views.ts';

const scope = 'platform';

@Controller('platform/tenants/:id')
export class OwnersController {
  constructor(private readonly owners: OwnersService) {}

  @Get('owners')
  @ApiContract(fromContract(OPERATIONS, 'platformTenantOwnerList', { scope }))
  async list(@Param('id', IdParamPipe) id: string) {
    return { data: (await this.owners.list(id)).map(ownerView) };
  }

  @Post('owner-invitation')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'platformTenantOwnerInvite', { scope }))
  async invite(@Param('id', IdParamPipe) id: string, @Body() body: OwnerInviteDto) {
    return { data: ownerView(await this.owners.invite(id, body)) };
  }

  @Post('owners/:user_id/reset-second-factor')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'platformTenantOwnerResetSecondFactor', { scope }))
  async resetSecondFactor(
    @Param('id', IdParamPipe) id: string,
    @Param('user_id', IdParamPipe) userId: string,
    @Body() { reason }: OwnerSecondFactorResetDto,
  ) {
    return { data: ownerView(await this.owners.resetSecondFactor(id, userId, reason)) };
  }
}
