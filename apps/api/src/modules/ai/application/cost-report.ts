/**
 * What AI cost yesterday, for each nursery (KF-S5-AI-006, TR-09). Worker process. It goes
 * to the log as numbers, and a nursery above `KF_AI_COST_ALERT_USD` is an error there,
 * which is what operations are alerted by. What a nursery pays is not known here until the
 * prices are decided (F1), so the threshold is an amount and not a margin.
 */
import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { DAY_MS, isoDay } from '../../../shared-kernel/time/calendar.ts';

export const AI_COST_QUEUE = 'ai-cost-report';

interface Row {
  readonly tenant_id: string;
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly draft_count: number;
  readonly cost_usd_micros: number;
}

@Injectable()
export class AiCostReport implements OnApplicationBootstrap {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly queues: QueueRegistry,
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AiCostReport.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queues.registerWorker(AI_COST_QUEUE, () => this.report(), { concurrency: 1 });
    await this.queues.queue(AI_COST_QUEUE).upsertJobScheduler(
      'nightly',
      // By then yesterday is over from Morocco to the Gulf.
      { pattern: '0 3 * * *', tz: 'UTC' },
      { name: 'nightly', data: {}, opts: { removeOnComplete: true } },
    );
  }

  async report(now = new Date()): Promise<void> {
    const day = isoDay(new Date(now.getTime() - DAY_MS));
    const rows = await this.prisma.base.$queryRaw<Row[]>`
      SELECT * FROM ai_usage_of_day(${day}::date)`;
    const alertAt = this.config.ai.costAlertUsd * 1_000_000;
    for (const row of rows) {
      const line = { day, ...row };
      if (row.cost_usd_micros > alertAt) this.logger.error(line, 'AI cost above the threshold');
      else this.logger.info(line, 'AI cost');
    }
    const total = rows.reduce((sum, row) => sum + row.cost_usd_micros, 0);
    this.logger.info({ day, tenants: rows.length, cost_usd_micros: total }, 'AI cost, all');
  }
}
