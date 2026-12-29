/**
 * Registers the prompt that this code holds (KF-S5-AI-002). A process does not start when
 * the version is there with another hash: drafts would say that they were made with a
 * prompt that they were not made with.
 *
 * With AI off nothing is registered. Without a database the process starts, as it does
 * otherwise, and registers before the first draft.
 */
import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { PROMPT_HASH, PROMPT_ID, PROMPT_VERSION } from '../domain/prompt.ts';

export class PromptChangedError extends Error {
  constructor(name: string) {
    super(
      `the prompt ${name} is registered with another content: a changed prompt needs a new ` +
        'version (modules/ai/domain/prompt.ts)',
    );
    this.name = 'PromptChangedError';
  }
}

@Injectable()
export class PromptRegistry implements OnApplicationBootstrap {
  private registered: string | undefined;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PromptRegistry.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.ai.provider === 'none') return;
    await this.id().catch((err: unknown) => {
      if (err instanceof PromptChangedError) throw err;
      this.logger.warn({ err }, 'the prompt is not registered yet; before the first draft it is');
    });
  }

  /** The row of `prompt_versions` for the prompt in this code. */
  async id(): Promise<string> {
    if (this.registered !== undefined) return this.registered;
    const [row] = await this.prisma.base.$queryRaw<{ id: string; content_hash: string }[]>`
      SELECT id, content_hash
        FROM register_prompt_version(${PROMPT_ID}, ${PROMPT_VERSION}, ${PROMPT_HASH})`;
    if (row!.content_hash !== PROMPT_HASH)
      throw new PromptChangedError(`${PROMPT_ID}@${PROMPT_VERSION}`);
    this.registered = row!.id;
    return row!.id;
  }
}
