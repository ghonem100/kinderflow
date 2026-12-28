import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { DocumentService } from '../application/document.service.ts';
import { ChildDocumentCreateDto } from './children.dto.ts';
import { documentView } from './views.ts';

const scope = 'child';

@Controller('children/:id/documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentService) {}

  @Get()
  @ApiContract(fromContract(OPERATIONS, 'childDocumentList', { scope }))
  async list(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const found = await this.documents.list(tenantOf(req), accessOf(req), id);
    return { data: found.map(documentView) };
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'childDocumentCreate', { scope }))
  async add(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: ChildDocumentCreateDto,
  ) {
    const filed = await this.documents.create(tenantOf(req), accessOf(req), id, body);
    return { data: documentView(filed) };
  }

  @Delete(':docId')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'childDocumentRemove', { scope }))
  remove(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('docId', IdParamPipe) documentId: string,
  ): Promise<void> {
    return this.documents.remove(tenantOf(req), accessOf(req), id, documentId);
  }
}
