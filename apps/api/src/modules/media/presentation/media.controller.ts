import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { CallerAccess } from '../../../shared-kernel/auth/caller-access.ts';
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import {
  fingerprintOf,
  Idempotency,
  idempotencyKeyOf,
} from '../../../shared-kernel/http/idempotency.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { MediaOwners } from '../application/media-owners.ts';
import { MediaService } from '../application/media.service.ts';
import { MediaUploadRequestDto } from './media.dto.ts';
import { assetView, uploadView } from './views.ts';

@Controller('media')
export class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly owners: MediaOwners,
    private readonly callers: CallerAccess,
    private readonly idempotency: Idempotency,
  ) {}

  @Post('uploads')
  @ApiContract(fromContract(OPERATIONS, 'mediaUploadCreate'))
  async request(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: MediaUploadRequestDto,
  ) {
    const operation = 'mediaUploadCreate';
    const { create } = this.owners.of(body.owner_type);
    const access = await this.callers.require(req, create, operation);
    const request = { operation, callerId: access.userId, key: idempotencyKeyOf(req), body };
    return this.idempotency.run(request, res, async () => ({
      data: uploadView(
        await this.media.request(tenantOf(req), access, body, fingerprintOf(request)),
      ),
    }));
  }

  /** Only of the caller's own upload, so there is no further permission to ask for. */
  @Post('uploads/:id/complete')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'mediaUploadComplete'))
  async complete(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const { userId, tenantId } = principalOf(req);
    // Platform staff have no uploads.
    if (!tenantId) throw new AppError('RESOURCE_NOT_FOUND');
    return { data: assetView(await this.media.complete(tenantId, userId, id)) };
  }

  @Get(':id')
  @ApiContract(fromContract(OPERATIONS, 'mediaGet', { scope: 'child' }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const tenantId = tenantOf(req);
    const { read } = this.owners.of(await this.media.ownerTypeOf(tenantId, id));
    const access = await this.callers.require(req, read, 'mediaGet');
    return { data: assetView(await this.media.open(tenantId, access, id)) };
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'mediaRemove', { scope: 'child' }))
  remove(@Req() req: Request, @Param('id', IdParamPipe) id: string): Promise<void> {
    return this.media.remove(tenantOf(req), accessOf(req), id);
  }
}
