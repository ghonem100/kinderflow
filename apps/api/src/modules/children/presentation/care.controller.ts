import { Body, Controller, Get, Param, Patch, Post, Put, Req } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { accessOf, tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { IdParamPipe } from '../../../shared-kernel/http/id-param.pipe.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { ConsentService } from '../application/consent.service.ts';
import { MedicalService } from '../application/medical.service.ts';
import {
  ConsentUpdateDto,
  MedicalRecordCreateDto,
  MedicalRecordUpdateDto,
} from './children.dto.ts';
import { consentSetView, medicalListView, medicalRecordView } from './views.ts';

const scope = 'child';

/** What the family told the nursery about health and consent. */
@Controller('children/:id')
export class CareController {
  constructor(
    private readonly medical: MedicalService,
    private readonly consents: ConsentService,
  ) {}

  @Get('medical-records')
  @ApiContract(fromContract(OPERATIONS, 'childMedicalRecordList', { scope }))
  async medicalRecords(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: medicalListView(await this.medical.list(tenantOf(req), accessOf(req), id)) };
  }

  @Post('medical-records')
  @ApiContract(fromContract(OPERATIONS, 'childMedicalRecordCreate', { scope }))
  async addMedicalRecord(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: MedicalRecordCreateDto,
  ) {
    const row = await this.medical.create(tenantOf(req), accessOf(req), id, body);
    return { data: medicalRecordView(row) };
  }

  @Patch('medical-records/:recId')
  @ApiContract(fromContract(OPERATIONS, 'childMedicalRecordUpdate', { scope }))
  async changeMedicalRecord(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Param('recId', IdParamPipe) recordId: string,
    @Body() body: MedicalRecordUpdateDto,
  ) {
    const [tenantId, access, version] = [tenantOf(req), accessOf(req), versionOf(req)];
    const row = await this.medical.update(tenantId, access, id, recordId, version, body);
    return { data: medicalRecordView(row) };
  }

  @Get('consents')
  @ApiContract(fromContract(OPERATIONS, 'childConsentsGet', { scope }))
  async consentSet(@Req() req: Request, @Param('id', IdParamPipe) id: string) {
    return { data: consentSetView(await this.consents.get(tenantOf(req), accessOf(req), id)) };
  }

  @Put('consents')
  @ApiContract(fromContract(OPERATIONS, 'childConsentsUpdate', { scope }))
  async answerConsents(
    @Req() req: Request,
    @Param('id', IdParamPipe) id: string,
    @Body() body: ConsentUpdateDto,
  ) {
    const version = versionOf(req, { min: 0 });
    const set = await this.consents.update(tenantOf(req), accessOf(req), id, version, body);
    return { data: consentSetView(set) };
  }
}
