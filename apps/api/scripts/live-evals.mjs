/**
 * `pnpm --filter @kf/api evals:live [days]` — the golden days of the report prompt with a
 * real model (KF-S5-QA-001). Run it before a new prompt version or model is used, and put
 * the numbers in the pull request. It costs money. The days are made up, so nothing about
 * a child leaves.
 *
 * Needs a build, and KF_AI_API_KEY in the environment. It checks every answer as the API
 * does and shows how long it took. Whether the Arabic reads well, a person has to say:
 * the texts are printed for that.
 */
import console from 'node:console';
import process from 'node:process';

import { answerSchema, checkDraft } from '../dist/modules/ai/domain/check-draft.js';
import { PROMPT_VERSION, systemPrompt, userPrompt } from '../dist/modules/ai/domain/prompt.js';
import { AnthropicProvider } from '../dist/modules/ai/infrastructure/anthropic.provider.js';
import { GOLDEN_DAYS } from '../test/support/golden-days.mjs';

const { KF_AI_API_KEY: apiKey, KF_AI_MODEL: model = 'claude-opus-5-5' } = process.env;
if (!apiKey) {
  console.error('KF_AI_API_KEY is not set. Nothing was sent.');
  process.exit(1);
}
const AT_ONCE = 4;
const languages = ['ar', 'en'];
const provider = new AnthropicProvider({ model, apiKey });
const waiting = GOLDEN_DAYS.slice(0, Number(process.argv[2] ?? GOLDEN_DAYS.length));
const results = [];

async function lane() {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const { name, day } = next;
    const started = Date.now();
    try {
      const { output, usage } = await provider.generate(
        {
          system: systemPrompt(languages),
          input: userPrompt(day),
          schema: answerSchema(languages),
        },
        globalThis.AbortSignal.timeout(120_000),
      );
      const { text, problem = null } = checkDraft(output, day.events, languages);
      results.push({ name, problem, ms: Date.now() - started, usage });
      console.log(`\n## ${name}: ${problem ?? 'passed'}`);
      console.log(text ? `${text.ar}\n${text.en}` : JSON.stringify(output));
    } catch (err) {
      results.push({ name, problem: err.code ?? err.name, ms: Date.now() - started });
      console.log(`\n## ${name}: ${err.code ?? err.name}`);
    }
  }
}
await Promise.all(Array.from({ length: AT_ONCE }, lane));

const times = results.map(({ ms }) => ms).sort((a, b) => a - b);
const at = (share) => times[Math.min(times.length - 1, Math.floor(times.length * share))];
const sum = (key) => results.reduce((total, { usage }) => total + (usage?.[key] ?? 0), 0);
const failed = results.filter(({ problem }) => problem !== null);
console.log(`\nprompt ${PROMPT_VERSION}, ${model}`);
console.log(`passed at the first try: ${results.length - failed.length} of ${results.length}`);
for (const { name, problem } of failed) console.log(`- ${name}: ${problem}`);
console.log(`time: median ${at(0.5)} ms, p95 ${at(0.95)} ms`);
console.log(`tokens: ${sum('inputTokens')} in, ${sum('outputTokens')} out`);
process.exitCode = failed.length > results.length / 10 ? 1 : 0;
