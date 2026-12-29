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
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import {
  fingerprintOf,
  Idempotency,
  idempotencyKeyOf,
  requestUuid,
} from '../../../shared-kernel/http/idempotency.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { BalancesService } from '../application/balances.service.ts';
import { CreditNotesService } from '../application/credit-notes.service.ts';
import { PaymentsService } from '../application/payments.service.ts';
import { balanceView, noteView, paymentView } from './payment-views.ts';
import {
  CreditApplyDto,
  CreditNoteCreateDto,
  CreditNoteListQueryDto,
  CreditNoteRejectDto,
  PaymentCreateDto,
  PaymentListQueryDto,
  PaymentReverseDto,
} from './payments.dto.ts';

/** What names a request that moves money. The path is part of it. */
const requestOf = (req: Request, operation: string, body: object, id?: string) => ({
  operation,
  callerId: principalOf(req).userId,
  key: idempotencyKeyOf(req),
  body: id === undefined ? body : { id, ...body },
});

/** There is no route that changes or removes a payment (PAY-001). */
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'paymentList', { scope: 'child' }))
  list(@Req() req: Request, @Query() query: PaymentListQueryDto) {
    const filter = {
      guardianId: query['filter[guardian_id]'],
      method: query['filter[method]'],
      from: query['filter[from]'],
      to: query['filter[to]'],
    };
    return this.paginator.page(
      'payments',
      query,
      (keyset) => this.payments.list(tenantOf(req), accessOf(req), filter, keyset),
      paymentView,
    );
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'paymentCreate', { scope: 'branch' }))
  create(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: PaymentCreateDto,
  ) {
    const request = requestOf(req, 'paymentCreate', body);
    const requestKey = requestUuid('payment', fingerprintOf(request));
    return this.idempotency.run(request, res, async () => ({
      data: paymentView(await this.payments.record(tenantOf(req), accessOf(req), body, requestKey)),
    }));
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'paymentGet', { scope: 'child' }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: paymentView(await this.payments.get(tenantOf(req), accessOf(req), id)) };
  }

  @Post(':id/reverse')
  @ApiContract(fromContract(OPERATIONS, 'paymentReverse', { scope: 'branch' }))
  reverse(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id', IdParamPipe) id: string,
    @Body() body: PaymentReverseDto,
  ) {
    const request = requestOf(req, 'paymentReverse', body, id);
    const requestKey = requestUuid('payment', fingerprintOf(request));
    return this.idempotency.run(request, res, async () => {
      const [tenantId, access] = [tenantOf(req), accessOf(req)];
      const row = await this.payments.reverse(tenantId, access, id, body.reason, requestKey);
      return { data: paymentView(row) };
    });
  }
}

/** Never cached (PAY-005). */
@Controller()
export class BalancesController {
  constructor(
    private readonly balances: BalancesService,
    private readonly payments: PaymentsService,
    private readonly idempotency: Idempotency,
  ) {}

  @Get('guardians/:id/balance')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'guardianBalanceGet', { scope: 'child' }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: balanceView(await this.balances.of(tenantOf(req), accessOf(req), id)) };
  }

  @Get('me/balance')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'myBalanceGet', { scope: 'self' }))
  async mine(@Req() req: Request) {
    return {
      data: balanceView(await this.balances.mine(tenantOf(req), principalOf(req).userId)),
    };
  }

  @Post('guardians/:id/apply-credit')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'guardianCreditApply', { scope: 'branch' }))
  applyCredit(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id', IdParamPipe) id: string,
    @Body() body: CreditApplyDto,
  ) {
    const request = requestOf(req, 'guardianCreditApply', body, id);
    return this.idempotency.run(request, res, async () => ({
      data: balanceView(
        await this.payments.applyCredit(tenantOf(req), accessOf(req), id, body.allocations),
      ),
    }));
  }
}

@Controller('credit-notes')
export class CreditNotesController {
  constructor(
    private readonly notes: CreditNotesService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'creditNoteList', { scope: 'child' }))
  list(@Req() req: Request, @Query() query: CreditNoteListQueryDto) {
    const filter = { status: query['filter[status]'], invoiceId: query['filter[invoice_id]'] };
    return this.paginator.page(
      'credit-notes',
      query,
      (keyset) => this.notes.list(tenantOf(req), accessOf(req), filter, keyset),
      noteView,
    );
  }

  @Post()
  @ApiContract(fromContract(OPERATIONS, 'creditNoteCreate', { scope: 'tenant' }))
  create(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: CreditNoteCreateDto,
  ) {
    const request = requestOf(req, 'creditNoteCreate', body);
    const requestKey = requestUuid('credit-note', fingerprintOf(request));
    return this.idempotency.run(request, res, async () => ({
      data: noteView(await this.notes.request(tenantOf(req), accessOf(req), body, requestKey)),
    }));
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'creditNoteApprove', { scope: 'tenant' }))
  async approve(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: noteView(await this.notes.approve(tenantOf(req), accessOf(req), id)) };
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'creditNoteReject', { scope: 'tenant' }))
  async reject(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() { note }: CreditNoteRejectDto,
  ) {
    return { data: noteView(await this.notes.reject(tenantOf(req), accessOf(req), id, note)) };
  }
}
