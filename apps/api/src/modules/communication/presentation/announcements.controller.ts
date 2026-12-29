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
import { OPERATIONS, type components } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import {
  AnnouncementsService,
  type SeenAnnouncement,
} from '../application/announcements.service.ts';
import {
  AnnouncementCreateDto,
  AnnouncementListQueryDto,
  AnnouncementUpdateDto,
} from './announcements.dto.ts';

const scope = 'child';

const text = (title: string | null, body: string | null) =>
  title === null || body === null ? null : { title, body };

const announcementView = (row: SeenAnnouncement): components['schemas']['Announcement'] => ({
  id: row.id,
  status: row.publishedAt === null ? 'DRAFT' : 'PUBLISHED',
  content: { ar: text(row.titleAr, row.bodyAr), en: text(row.titleEn, row.bodyEn) },
  audience: { branch_id: row.branchId, classroom_id: row.classroomId },
  follows_id: row.followsId,
  author: row.isStaff ? { id: row.author.id, name: row.author.fullName } : null,
  published_at: row.publishedAt?.toISOString() ?? null,
  created_at: row.createdAt.toISOString(),
  version: row.version,
});

@Controller('announcements')
export class AnnouncementsController {
  constructor(
    private readonly announcements: AnnouncementsService,
    private readonly paginator: Paginator,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'announcementList', { scope }))
  list(@Req() req: Request, @Query() query: AnnouncementListQueryDto) {
    const status = query['filter[status]'];
    return this.paginator.page(
      'announcements',
      query,
      (keyset) => this.announcements.list(tenantOf(req), accessOf(req), status, keyset),
      announcementView,
    );
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'announcementCreate', { scope: 'classroom' }))
  async create(@Req() req: Request, @Body() body: AnnouncementCreateDto) {
    const row = await this.announcements.create(tenantOf(req), accessOf(req), body);
    return { data: announcementView(row) };
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'announcementGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return {
      data: announcementView(await this.announcements.get(tenantOf(req), accessOf(req), id)),
    };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'announcementUpdate', { scope: 'branch' }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: AnnouncementUpdateDto,
  ) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    const row = await this.announcements.update(tenantId, access, id, version, body);
    return { data: announcementView(row) };
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'announcementRemove', { scope: 'branch' }))
  remove(@Req() req: Request, @Param('id', IdParamPipe) id: string): Promise<void> {
    return this.announcements.remove(tenantOf(req), accessOf(req), id);
  }

  @Post(':id/publish')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'announcementPublish', { scope: 'branch' }))
  async publish(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    const row = await this.announcements.publish(tenantId, access, id, version);
    return { data: announcementView(row) };
  }
}
