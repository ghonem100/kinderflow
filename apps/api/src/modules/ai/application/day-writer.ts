/**
 * Lets a model write about a day (KF-S5-AI-004, -005). In three steps, so that no
 * transaction waits for a model: `current` and `reserve` inside a unit of work, `write`
 * outside of one, and what comes of it is stored by the caller in another.
 *
 * What it writes is a draft. Only a person publishes (BR-13).
 */
import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { answerSchema, checkDraft, NAME } from '../domain/check-draft.ts';
import { OUTPUT_LANGUAGES, type Day, type DayText, type OutputLanguage } from '../domain/day.ts';
import { systemPrompt, TOKENS_PER_DRAFT, userPrompt } from '../domain/prompt.ts';
import { AiQuota, type Reservation } from './ai-quota.ts';
import { AiSettingsService } from './ai-settings.ts';
import { InTurn } from './in-turn.ts';
import { LlmError, LlmProvider, type LlmUsage } from './llm-provider.ts';
import { PromptRegistry } from './prompt-registry.ts';

/** With which model and prompt a draft is written now. The same three give the same draft. */
export interface Writing {
  readonly promptVersionId: string;
  readonly model: string;
  readonly language: OutputLanguage;
}
export interface Written {
  /** With the name of the child in it, and without a title. */
  readonly text: DayText;
  readonly model: string;
  readonly usage: LlmUsage;
  readonly latencyMs: number;
}
export interface AiState {
  /** AI writes the next draft of this nursery. */
  readonly isOn: boolean;
  /** About how many drafts are left today. Null without a limit. */
  readonly draftsLeft: number | null;
  readonly tokensLeft: number | null;
}

const ATTEMPTS = 2;

@Injectable()
export class DayWriter {
  /** One nursery that drafts everything at once must not keep the others waiting. */
  private readonly turns = new InTurn(4);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly provider: LlmProvider,
    private readonly prompts: PromptRegistry,
    private readonly settings: AiSettingsService,
    private readonly quota: AiQuota,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(DayWriter.name);
  }

  /** Inside a unit of work. Null when the template writes. */
  async current(): Promise<Writing | null> {
    const { isAvailable, draftingEnabled, outputLanguage } = await this.settings.current();
    if (!isAvailable || !draftingEnabled) return null;
    return {
      promptVersionId: await this.prompts.id(),
      model: this.config.ai.model,
      language: outputLanguage,
    };
  }

  /** Inside a unit of work. */
  async state(): Promise<AiState> {
    const { isAvailable, draftingEnabled } = await this.settings.current();
    if (!isAvailable || !draftingEnabled)
      return { isOn: false, draftsLeft: null, tokensLeft: null };
    const { left } = await this.quota.now();
    return {
      isOn: true,
      draftsLeft: left === null ? null : Math.floor(left / TOKENS_PER_DRAFT),
      tokensLeft: left,
    };
  }

  /** Inside a unit of work. Null when the quota of today is used up. */
  reserve(): Promise<Reservation | null> {
    return this.quota.reserve();
  }

  /** Null when no usable text came. Then the template writes. */
  async write(day: Day, writing: Writing, reservation: Reservation): Promise<Written | null> {
    if (getTenantStore() !== undefined)
      throw new Error('a model is never asked inside a unit of work (KF-S5-AI-001)');
    return this.turns.run(reservation.tenantId, async () => {
      const usage = { inputTokens: 0, outputTokens: 0 };
      let text: DayText | null = null;
      const started = performance.now();
      try {
        text = await this.ask(day, writing.language, usage);
      } finally {
        await this.quota.settle(reservation, usage, text === null ? 0 : 1);
      }
      const latencyMs = Math.round(performance.now() - started);
      return text && { text, model: writing.model, usage, latencyMs };
    });
  }

  private async ask(
    day: Day,
    language: OutputLanguage,
    usage: { inputTokens: number; outputTokens: number },
  ): Promise<DayText | null> {
    const languages = OUTPUT_LANGUAGES[language];
    const request = {
      system: systemPrompt(languages),
      input: userPrompt(day),
      schema: answerSchema(languages),
    };
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      try {
        const answer = await this.provider.generate(
          request,
          AbortSignal.timeout(this.config.ai.timeoutMs),
        );
        usage.inputTokens += answer.usage.inputTokens;
        usage.outputTokens += answer.usage.outputTokens;
        const { text, problem } = checkDraft(answer.output, day.events, languages);
        if (text) return named(text, day);
        this.logger.warn({ attempt, problem }, 'the answer of the model was refused');
      } catch (err) {
        const { code, isTransient } =
          err instanceof LlmError ? err : { code: 'unknown', isTransient: false };
        this.logger.warn({ attempt, code }, 'the model gave no answer');
        if (!isTransient) return null;
      }
    }
    return null;
  }
}

function named({ ar, en }: DayText, { child }: Day): DayText {
  return {
    ar: ar && ar.replaceAll(NAME, () => child.first_name.ar),
    en: en && en.replaceAll(NAME, () => child.first_name.en),
  };
}
