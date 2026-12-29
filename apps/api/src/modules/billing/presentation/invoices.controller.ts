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
import { accessOf, principalOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import {
  fingerprintOf,
  Idempotency,
  idempotencyKeyOf,
  requestUuid,
} from '../../../shared-kernel/http/idempotency.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { Paginator } from '../../../shared-kernel/http/pagination.ts';
import { AgingService } from '../application/aging.service.ts';
import { InvoiceCyclesService } from '../application/invoice-cycles.service.ts';
import { InvoicesService } from '../application/invoices.service.ts';
import {
  agingView,
  cycleView,
  invoiceListView,
  invoiceView,
  issueView,
  runView,
} from './invoice-views.ts';
import {
  BranchQueryDto,
  CycleParamDto,
  InvoiceGenerateDto,
  InvoiceIssueBatchDto,
  InvoiceListQueryDto,
  InvoiceUpdateDto,
} from './invoices.dto.ts';

const scope = 'tenant';

/** Making the drafts of a cycle. The accountant's, for the whole nursery. */
@Controller()
export class InvoiceCyclesController {
  constructor(
    private readonly cycles: InvoiceCyclesService,
    private readonly idempotency: Idempotency,
  ) {}

  @Post('invoices/generate-cycle')
  @HttpCode(202)
  @ApiContract(fromContract(OPERATIONS, 'invoiceGenerateCycle', { scope }))
  generate(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: InvoiceGenerateDto,
  ) {
    const { userId } = principalOf(req);
    const request = {
      operation: 'invoiceGenerateCycle',
      callerId: userId,
      key: idempotencyKeyOf(req),
      body,
    };
    const requestKey = requestUuid('invoice-run', fingerprintOf(request));
    return this.idempotency.run(request, res, async () => ({
      data: runView(await this.cycles.request(tenantOf(req), userId, body, requestKey)),
    }));
  }

  @Get('invoice-runs/:id')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'invoiceRunGet', { scope }))
  async run(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: runView(await this.cycles.run(tenantOf(req), id)) };
  }

  @Get('invoice-cycles/:cycle')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'invoiceCycleGet', { scope }))
  async cycle(
    @Req() req: Request,
    @Param() { cycle }: CycleParamDto,
    @Query() query: BranchQueryDto,
  ) {
    const branchId = query['filter[branch_id]'] ?? null;
    return { data: cycleView(await this.cycles.state(tenantOf(req), cycle, branchId)) };
  }
}

@Controller('invoices')
export class InvoicesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly paginator: Paginator,
    private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'invoiceList', { scope: 'child' }))
  list(@Req() req: Request, @Query() query: InvoiceListQueryDto) {
    const filter = {
      status: query['filter[status]'],
      open: query['filter[open]'],
      cycle: query['filter[cycle]'],
      branchId: query['filter[branch_id]'],
      childId: query['filter[child_id]'],
      guardianId: query['filter[guardian_id]'],
      overdueBucket: query['filter[overdue_bucket]'],
      flag: query['filter[flag]'],
      needsApproval: query['filter[needs_discount_approval]'],
      q: query.q,
    };
    return this.paginator.page(
      'invoices',
      query,
      (keyset) => this.invoices.list(tenantOf(req), accessOf(req), filter, keyset),
      invoiceListView,
    );
  }

  @Post('issue-batch')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'invoiceIssueBatch', { scope }))
  issueBatch(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: InvoiceIssueBatchDto,
  ) {
    const request = {
      operation: 'invoiceIssueBatch',
      callerId: principalOf(req).userId,
      key: idempotencyKeyOf(req),
      body,
    };
    return this.idempotency.run(request, res, async () => {
      const results = await this.invoices.issueBatch(tenantOf(req), accessOf(req), body.invoices);
      return { data: results.map(issueView) };
    });
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'invoiceGet', { scope: 'child' }))
  async get(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: invoiceView(await this.invoices.get(tenantOf(req), accessOf(req), id)) };
  }

  @Patch(':id')
  @ApiContract(fromContract(OPERATIONS, 'invoiceUpdate', { scope }))
  async update(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() { adjustments }: InvoiceUpdateDto,
  ) {
    const wanted = { id, version: versionOf(req) };
    const row = await this.invoices.adjust(tenantOf(req), accessOf(req), wanted, adjustments);
    return { data: invoiceView(row) };
  }

  @Post(':id/discard')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'invoiceDiscard', { scope }))
  async discard(@Req() req: Request, @Param('id', IdParamPipe) id: string): Promise<void> {
    await this.invoices.discard(tenantOf(req), accessOf(req), { id, version: versionOf(req) });
  }

  @Post(':id/approve-discount')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'invoiceDiscountApprove', { scope }))
  async approveDiscount(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const wanted = { id, version: versionOf(req) };
    const row = await this.invoices.approveDiscount(tenantOf(req), accessOf(req), wanted);
    return { data: invoiceView(row) };
  }

  @Post(':id/issue')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'invoiceIssue', { scope }))
  async issue(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    const wanted = { id, version: versionOf(req) };
    const row = await this.invoices.issue(tenantOf(req), accessOf(req), wanted);
    return { data: invoiceView(row) };
  }
}

@Controller('invoice-aging')
export class InvoiceAgingController {
  constructor(private readonly aging: AgingService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'invoiceAgingGet', { scope: 'branch' }))
  async ages(@Req() req: Request, @Query() query: BranchQueryDto) {
    const branchId = query['filter[branch_id]'] ?? null;
    return { data: agingView(await this.aging.of(tenantOf(req), accessOf(req), branchId)) };
  }
}
