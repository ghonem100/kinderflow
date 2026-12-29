import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { PageQueryDto, Paginator } from '../../../shared-kernel/http/pagination.ts';
import { ConversationsService } from '../application/conversations.service.ts';
import { MessagesService } from '../application/messages.service.ts';
import {
  contactView,
  conversationView,
  escalationView,
  messageView,
} from './conversation-views.ts';
import {
  ConversationCreateDto,
  ConversationEscalateDto,
  ConversationListQueryDto,
  ConversationReadDto,
  MessageCreateDto,
} from './conversations.dto.ts';

const scope = 'child';

@Controller()
export class ConversationsController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly messages: MessagesService,
    private readonly paginator: Paginator,
  ) {}

  @Get('children/:id/message-contacts')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'childMessageContactList', { scope }))
  async contacts(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const contacts = await this.conversations.contacts(tenantOf(req), accessOf(req), id);
    return { data: contacts.map(contactView) };
  }

  @Get('conversations')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'conversationList', { scope }))
  list(@Req() req: Request, @Query() query: ConversationListQueryDto) {
    const childId = query['filter[child_id]'];
    return this.paginator.page(
      'conversations',
      query,
      (keyset) => this.conversations.list(tenantOf(req), accessOf(req), childId, keyset),
      conversationView,
    );
  }

  @Post('conversations')
  @ApiContract(fromContract(OPERATIONS, 'conversationCreate', { scope }))
  async open(@Req() req: Request, @Body() body: ConversationCreateDto) {
    const seen = await this.conversations.open(tenantOf(req), accessOf(req), body);
    return { data: conversationView(seen) };
  }

  @Get('conversations/:id')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'conversationGet', { scope }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const seen = await this.conversations.get(tenantOf(req), accessOf(req), id);
    return { data: conversationView(seen) };
  }

  @Get('conversations/:id/messages')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'conversationMessageList', { scope }))
  read(@Req() req: Request, @Param('id', IdParamPipe) id: string, @Query() query: PageQueryDto) {
    return this.paginator.page(
      'messages',
      query,
      (keyset) => this.messages.list(tenantOf(req), accessOf(req), id, keyset),
      (message) => messageView(message),
    );
  }

  @Post('conversations/:id/messages')
  @ApiContract(fromContract(OPERATIONS, 'conversationMessageCreate', { scope }))
  async send(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: MessageCreateDto,
  ) {
    return { data: messageView(await this.messages.send(tenantOf(req), accessOf(req), id, body)) };
  }

  @Post('conversations/:id/messages/:messageId/recall')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'conversationMessageRecall', { scope }))
  async recall(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('messageId', IdParamPipe) messageId: string,
  ) {
    const message = await this.messages.recall(tenantOf(req), accessOf(req), id, messageId);
    return { data: messageView(message) };
  }

  @Post('conversations/:id/read')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'conversationRead', { scope }))
  markRead(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() { message_id: upTo }: ConversationReadDto,
  ): Promise<void> {
    return this.messages.read(tenantOf(req), accessOf(req), id, upTo);
  }

  @Post('conversations/:id/escalate')
  @ApiContract(fromContract(OPERATIONS, 'conversationEscalate', { scope }))
  async escalate(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: ConversationEscalateDto,
  ) {
    const row = await this.conversations.escalate(tenantOf(req), accessOf(req), id, body);
    return { data: escalationView(row) };
  }
}
