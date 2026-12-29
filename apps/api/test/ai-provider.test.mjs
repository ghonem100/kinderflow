/** KF-S5-AI-001 — the adapter of Claude against a stand-in for the network, and the switch. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { InTurn } from '../dist/modules/ai/application/in-turn.js';
import { answerSchema } from '../dist/modules/ai/domain/check-draft.js';
import { AnthropicProvider } from '../dist/modules/ai/infrastructure/anthropic.provider.js';
import { ConfigError, loadConfig } from '../dist/shared-kernel/config/config.schema.js';
import { OFFLINE_ENV } from './support/app-harness.mjs';

const REQUEST = { system: 'rules', input: '{"events":[]}', schema: answerSchema(['en']) };
const message = (more = {}) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content: [
    { type: 'thinking', thinking: '', signature: 'x' },
    { type: 'text', text: '{"en":[]}' },
  ],
  stop_reason: 'end_turn',
  usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 5 },
  ...more,
});
/** Answers every request with `reply`, and keeps what was sent. */
function provider(reply) {
  const sent = [];
  const fetch = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    if (reply === 'hang')
      return new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason));
      });
    if (reply === 'broken') throw new TypeError('fetch failed');
    return globalThis.Response.json(reply.body, { status: reply.status ?? 200 });
  };
  return {
    sent,
    ask: (ms = 5_000) =>
      new AnthropicProvider({ model: 'claude-opus-5-5', apiKey: 'test', fetch }).generate(
        REQUEST,
        globalThis.AbortSignal.timeout(ms),
      ),
  };
}

describe('the adapter', () => {
  test('sends the prompt, the schema and nothing more', async () => {
    const claude = provider({ body: message() });
    assert.deepEqual(await claude.ask(), {
      output: { en: [] },
      model: 'claude-opus-5-5',
      usage: { inputTokens: 15, outputTokens: 20 },
    });
    const [{ output_config: output, ...rest }] = claude.sent;
    assert.deepEqual(rest, {
      model: 'claude-opus-5-5',
      max_tokens: 16_000,
      system: 'rules',
      messages: [{ role: 'user', content: '{"events":[]}' }],
    });
    assert.equal(output.effort, 'low');
    assert.equal(output.format.type, 'json_schema');
    assert.deepEqual(output.format.schema.required, ['en']);
    assert.equal(output.format.schema.additionalProperties, false);
  });
  test('an answer that is cut off, refused or no JSON is paid for and not used', async () => {
    for (const more of [
      { stop_reason: 'max_tokens' },
      { stop_reason: 'refusal', content: [] },
      { stop_reason: 'schema_enforcement_failed' },
      { content: [{ type: 'text', text: '{"en":' }] },
    ]) {
      const { output, usage } = await provider({ body: message(more) }).ask();
      assert.equal(output, undefined);
      assert.equal(usage.outputTokens, 20);
    }
  });
  test('says what went wrong, whether to ask again, and not what was sent', async () => {
    const error = { type: 'error', error: { type: 'x', message: 'echo of the request' } };
    const cases = [
      ['hang', 'timeout', true],
      ['broken', 'connection', true],
      [{ status: 429, body: error }, 'rate_limited', true],
      [{ status: 529, body: error }, 'http_529', true],
      [{ status: 400, body: error }, 'http_400', false],
      [{ status: 401, body: error }, 'http_401', false],
    ];
    for (const [reply, code, isTransient] of cases) {
      const claude = provider(reply);
      await assert.rejects(claude.ask(reply === 'hang' ? 50 : 5_000), (err) => {
        assert.deepEqual([err.name, err.code, err.isTransient], ['LlmError', code, isTransient]);
        assert.doesNotMatch(err.stack, /echo of the request/);
        return true;
      });
      assert.equal(claude.sent.length, 1, 'no retry of its own');
    }
  });
});

describe('the configuration', () => {
  const load = (env) => loadConfig({ ...OFFLINE_ENV, ...env }).ai;
  const refused = (env, name) =>
    assert.throws(
      () => load(env),
      (err) => err instanceof ConfigError && err.problems.some((it) => it.startsWith(`${name}:`)),
    );
  test('AI is off unless somebody turns it on', () => {
    assert.equal(load({}).provider, 'none');
  });
  test('a real model needs a key and the agreement, everywhere', () => {
    const KF_AI_PROVIDER = 'anthropic';
    refused({ KF_AI_PROVIDER, KF_AI_ZERO_RETENTION_CONFIRMED: 'true' }, 'KF_AI_API_KEY');
    refused({ KF_AI_PROVIDER, KF_AI_API_KEY: 'x' }, 'KF_AI_ZERO_RETENTION_CONFIRMED');
    const ai = load({
      KF_AI_PROVIDER,
      KF_AI_API_KEY: 'x',
      KF_AI_ZERO_RETENTION_CONFIRMED: 'true',
    });
    assert.deepEqual([ai.provider, ai.model], ['anthropic', 'claude-opus-5-5']);
  });
  test('the fake never writes to a real family', () => {
    assert.equal(load({ KF_AI_PROVIDER: 'fake' }).model, 'fake');
    const deployed = {
      NODE_ENV: 'production',
      KF_JWT_PRIVATE_KEY: '',
      KF_AI_PROVIDER: 'fake',
    };
    assert.throws(() => load(deployed), ConfigError);
  });
});

test('one nursery has so many requests at a time, and others do not wait for it', async () => {
  const turns = new InTurn(2);
  let running = 0;
  let most = 0;
  const task = async () => {
    running += 1;
    most = Math.max(most, running);
    await delay(5);
    running -= 1;
  };
  const failing = turns.run('a', () => Promise.reject(new Error('x')));
  await Promise.all([
    assert.rejects(failing),
    ...Array.from({ length: 7 }, () => turns.run('a', task)),
  ]);
  assert.equal(most, 2);
  const started = [];
  await Promise.all([
    turns.run('a', () => delay(20)),
    turns.run('a', () => delay(20)),
    turns.run('a', async () => started.push('a')),
    turns.run('b', async () => started.push('b')),
  ]);
  assert.deepEqual(started, ['b', 'a']);
});
