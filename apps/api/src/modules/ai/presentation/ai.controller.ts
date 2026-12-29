import { Body, Controller, Get, Header, Patch, Req } from '@nestjs/common';
import { OPERATIONS, type components } from '@kf/contracts';
import type { Request } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { tenantOf } from '../../../shared-kernel/auth/principal.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { versionOf } from '../../../shared-kernel/http/if-match.ts';
import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import { AiQuota, type UsageReport } from '../application/ai-quota.ts';
import { AiSettingsService, type AiSettings } from '../application/ai-settings.ts';
import { AiSettingsUpdateDto } from './ai.dto.ts';

type Schemas = components['schemas'];
const scope = 'tenant';

/** Nothing here names a model or a prompt: those belong to the platform (FL-10). */
@Controller('ai')
export class AiController {
  constructor(
    private readonly settings: AiSettingsService,
    private readonly quota: AiQuota,
    private readonly prisma: PrismaService,
  ) {}

  @Get('usage')
  @Header('Cache-Control', 'private, no-store')
  @ApiContract(fromContract(OPERATIONS, 'aiUsageGet', { scope }))
  async usage(@Req() req: Request) {
    const report = await this.prisma.unitOfWork(tenantOf(req), () => this.quota.report());
    return { data: usageView(report) };
  }

  @Get('settings')
  @Header('Cache-Control', 'private, no-cache')
  @ApiContract(fromContract(OPERATIONS, 'aiSettingsGet', { scope }))
  async get(@Req() req: Request) {
    return { data: settingsView(await this.settings.get(tenantOf(req))) };
  }

  @Patch('settings')
  @ApiContract(fromContract(OPERATIONS, 'aiSettingsUpdate', { scope }))
  async update(@Req() req: Request, @Body() body: AiSettingsUpdateDto) {
    return { data: settingsView(await this.settings.update(tenantOf(req), versionOf(req), body)) };
  }
}

const settingsView = (settings: AiSettings): Schemas['AiSettings'] => ({
  is_available: settings.isAvailable,
  drafting_enabled: settings.draftingEnabled,
  output_language: settings.outputLanguage,
  version: settings.version,
});

const usageView = (report: UsageReport): Schemas['AiUsage'] => ({
  tokens_daily_limit: report.limit,
  tokens_used_today: report.used,
  tokens_left_today: report.left,
  resets_at: report.resetsAt.toISOString(),
  days: report.days.map((day) => ({
    date: isoDay(day.date),
    input_tokens: day.inputTokens,
    output_tokens: day.outputTokens,
    draft_count: day.draftCount,
    cost_usd_micros: day.costUsdMicros,
  })),
});
