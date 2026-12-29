/**
 * Claude, over the Messages API. The configuration lets it start only with a confirmed
 * zero-retention agreement (`KF_AI_ZERO_RETENTION_CONFIRMED`).
 *
 * - The model has to be one that is offered without retention. Claude Opus 5.5 is, and
 *   newer ones may not be: the request is then refused with a 400.
 * - No server-side fallback to another model: a draft records the model that wrote it, and
 *   the agreement names the models. The standard template is the fallback.
 * - Thinking cannot be switched off, so the effort is low. The family's report is short.
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

import {
  LlmError,
  LlmProvider,
  type LlmAnswer,
  type LlmRequest,
} from '../application/llm-provider.ts';

/** Thinking counts too. The timeout is what really ends a long answer. */
const MAX_TOKENS = 16_000;

export class AnthropicProvider extends LlmProvider {
  readonly model: string;
  private readonly client: Anthropic;

  constructor(options: { readonly model: string; readonly apiKey: string; fetch?: typeof fetch }) {
    super();
    this.model = options.model;
    this.client = new Anthropic({
      apiKey: options.apiKey,
      // The writer asks a second time itself, and counts what the first one cost.
      maxRetries: 0,
      logLevel: 'off',
      ...(options.fetch && { fetch: options.fetch }),
    });
  }

  async generate({ system, input, schema }: LlmRequest, signal: AbortSignal): Promise<LlmAnswer> {
    const message = await this.client.messages
      .create(
        {
          model: this.model,
          max_tokens: MAX_TOKENS,
          system,
          messages: [{ role: 'user', content: input }],
          output_config: { effort: 'low', format: zodOutputFormat(schema) },
        },
        { signal },
      )
      .catch((error: unknown) => {
        throw toLlmError(error);
      });
    const { usage } = message;
    return {
      // Anything but a full answer is a bad one, and is paid for.
      output: message.stop_reason === 'end_turn' ? jsonOf(message.content) : undefined,
      model: message.model,
      usage: {
        inputTokens:
          usage.input_tokens +
          (usage.cache_creation_input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0),
        outputTokens: usage.output_tokens,
      },
    };
  }
}

function jsonOf(content: readonly Anthropic.ContentBlock[]): unknown {
  const text = content.map((block) => (block.type === 'text' ? block.text : '')).join('');
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The message of an API error can repeat the request, so only its kind is kept. */
function toLlmError(error: unknown): LlmError {
  if (error instanceof Anthropic.APIUserAbortError) return new LlmError('timeout', true);
  if (error instanceof Anthropic.APIConnectionError) return new LlmError('connection', true);
  if (error instanceof Anthropic.RateLimitError) return new LlmError('rate_limited', true);
  if (error instanceof Anthropic.APIError) {
    const status = error.status ?? 0;
    return new LlmError(`http_${status}`, status >= 500);
  }
  return new LlmError('unknown', false);
}
