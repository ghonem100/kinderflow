/** The port to a language model (KF-S5-AI-001; SAD §7.1). No other module calls one. */
import type { z } from 'zod';

export interface LlmRequest {
  readonly system: string;
  readonly input: string;
  readonly schema: z.ZodType;
}
export interface LlmUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}
export interface LlmAnswer {
  /** Parsed JSON, or undefined when there was none. Nobody has checked it yet. */
  readonly output: unknown;
  /** The one that answered. */
  readonly model: string;
  readonly usage: LlmUsage;
}

/** Why no answer came. Never holds what was sent. */
export class LlmError extends Error {
  readonly code: string;
  /** Whether asking again can help. */
  readonly isTransient: boolean;

  constructor(code: string, isTransient: boolean) {
    super(`the model gave no answer: ${code}`);
    this.name = 'LlmError';
    this.code = code;
    this.isTransient = isTransient;
  }
}

export abstract class LlmProvider {
  /** The name that a draft carries, and that the cache goes by. */
  abstract readonly model: string;
  /** One request, and no retry: the caller decides. Throws `LlmError`. */
  abstract generate(request: LlmRequest, signal: AbortSignal): Promise<LlmAnswer>;
}
