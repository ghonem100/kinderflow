import { Module, type Provider } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../shared-kernel/config/config.schema.ts';
import { FeatureFlags, PlanService, TenancyModule } from '../tenancy/index.ts';
import { AiQuota } from './application/ai-quota.ts';
import { AiSettingsService } from './application/ai-settings.ts';
import { AiCostReport } from './application/cost-report.ts';
import { DayWriter } from './application/day-writer.ts';
import { LlmProvider } from './application/llm-provider.ts';
import { PromptRegistry } from './application/prompt-registry.ts';
import { AnthropicProvider } from './infrastructure/anthropic.provider.ts';
import { FakeProvider } from './infrastructure/fake.provider.ts';
import { AiController } from './presentation/ai.controller.ts';

/** With `none` nobody is asked, and the fake is there so that nothing can go out. */
const provider: Provider = {
  provide: LlmProvider,
  inject: [APP_CONFIG],
  useFactory: ({ ai }: AppConfig): LlmProvider =>
    ai.provider === 'anthropic'
      ? new AnthropicProvider({ model: ai.model, apiKey: ai.apiKey! })
      : new FakeProvider(),
};
const writing: Provider[] = [provider, AiQuota, AiSettingsService, DayWriter, PromptRegistry];

@Module({
  imports: [TenancyModule],
  controllers: [AiController],
  providers: writing,
  exports: [DayWriter],
})
export class AiModule {}

/** Worker process. */
@Module({ providers: [...writing, AiCostReport, FeatureFlags, PlanService], exports: [DayWriter] })
export class AiWorkerModule {}
