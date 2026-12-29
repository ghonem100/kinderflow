/**
 * KF-S5-AI-002 to -007 — a model beside the template, with a fake one: what it costs, what
 * happens when it fails, and who learns of it. NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import {
  DraftSchedule,
  REPORTS_QUEUE,
} from '../dist/modules/activities/application/draft-schedule.js';
import { ActivitiesWorkerModule } from '../dist/modules/activities/index.js';
import { AiCostReport } from '../dist/modules/ai/application/cost-report.js';
import { LlmError } from '../dist/modules/ai/application/llm-provider.js';
import { PromptRegistry } from '../dist/modules/ai/application/prompt-registry.js';
import { AiWorkerModule } from '../dist/modules/ai/index.js';
import { FakeProvider } from '../dist/modules/ai/infrastructure/fake.provider.js';
import { OutboxWorkerModule } from '../dist/shared-kernel/outbox/outbox.module.js';
import { QueueRegistry } from '../dist/shared-kernel/queue/queue.registry.js';
import { getTenantStore } from '../dist/shared-kernel/tenancy/tenant-context.js';
import { log } from './support/activities.mjs';
import { noonZone } from './support/attendance.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { keysOf, nurseryKit, ok, refused } from './support/nursery.mjs';

const kf = authHarness();
const { nursery: anyNursery } = nurseryKit(kf);
before(() =>
  kf.start([ActivitiesWorkerModule, AiWorkerModule, OutboxWorkerModule], {
    KF_AI_PROVIDER: 'fake',
    KF_AI_TIMEOUT_MS: '1000',
    KF_QUEUE_BACKOFF_MS: '10',
  }),
);
after(() => kf.stop());

/** Every request to the model, and what it answers when a test says so. */
const real = FakeProvider.prototype.generate;
let calls = [];
let answer = real;
FakeProvider.prototype.generate = function (request, signal) {
  assert.equal(getTenantStore(), undefined, 'a request is never inside a transaction');
  calls.push(request);
  return answer.call(this, request, signal);
};
beforeEach(() => {
  calls = [];
  answer = real;
  return kf.clearRateLimits();
});

/** Where it is noon, with AI on, a teacher, and a child with a lunch and a mood. */
async function nursery({ enabled = true, tokens } = {}) {
  const place = await anyNursery();
  const { id, branch, room } = place;
  await kf.sql(`UPDATE branches SET timezone = $2, closing_time = '12:30' WHERE id = $1`, [
    branch,
    noonZone(),
  ]);
  if (tokens !== undefined) await limit(id, tokens);
  const owner = await place.as('OWNER');
  if (enabled) {
    const { version } = ok(await owner.get('/ai/settings'));
    ok(await owner.patch('/ai/settings', { drafting_enabled: true }, version));
  }
  const teacher = await place.as('TEACHER', { classroomId: room });
  const child = await place.admit();
  const { date } = ok(await log(teacher, child, 'MEAL'), 201);
  ok(await log(teacher, child, 'MOOD'), 201);
  const report = async (of = child) => {
    const all = ok(await teacher.get(`/daily-reports?filter[date]=${date}`));
    return ok(await teacher.get(`/daily-reports/${all.find((it) => it.child.id === of.id).id}`));
  };
  const redraft = ({ id: of, version }) =>
    teacher.post(`/daily-reports/${of}/request-draft`, undefined, version);
  const drafts = () => kf.sql('SELECT * FROM report_drafts WHERE tenant_id = $1 ORDER BY id', [id]);
  const usage = async () =>
    (await kf.sql('SELECT * FROM ai_usage_daily WHERE tenant_id = $1', [id]))[0];
  const job = { tenantId: id, classroomId: room, date };
  return { ...place, owner, teacher, child, date, report, redraft, drafts, usage, job };
}
const limit = (tenantId, tokens) =>
  kf.sql(
    `UPDATE subscriptions SET limit_overrides = jsonb_build_object('ai_tokens_daily', $2::int)
      WHERE tenant_id = $1`,
    [tenantId, tokens],
  );

test('AI-007 — off until the owner turns it on, and only the owner can', async () => {
  const place = await nursery({ enabled: false });
  const { id, owner, teacher, manager, report, redraft, parentOf, child } = place;
  const before_ = ok(await owner.get('/ai/settings'));
  assert.deepEqual(before_, {
    is_available: true,
    drafting_enabled: false,
    output_language: 'BOTH',
    version: before_.version,
  });
  for (const client of [teacher, manager, await parentOf(child.id)]) {
    refused(await client.get('/ai/settings'), 403);
    refused(await client.patch('/ai/settings', { drafting_enabled: true }, 1), 403);
    refused(await client.get('/ai/usage'), 403);
  }
  assert.equal((await report()).drafting.uses_ai, false);
  const template = ok(await redraft(await report()));
  assert.equal(template.content_source, 'TEMPLATE');
  assert.equal(template.drafting.is_fallback, false);
  assert.equal(calls.length, 0);

  const set = (body, version) => owner.patch('/ai/settings', body, version);
  refused(await set({ drafting_enabled: true }, before_.version + 7), 409, 'VERSION_CONFLICT');
  refused(await set({ output_language: 'FR' }, before_.version), 422, 'VALIDATION_FAILED');
  const on = ok(await set({ drafting_enabled: true, output_language: 'EN' }, before_.version));
  assert.deepEqual([on.drafting_enabled, on.output_language], [true, 'EN']);
  const [audit] = await kf.auditRows(id, 'AI-SETTINGS-UPDATED');
  assert.deepEqual(audit.diff.drafting_enabled, { before: false, after: true });

  // The same day, now from the model, and in the one language that the owner chose.
  const written = ok(await redraft(template));
  assert.equal(written.content_source, 'AI');
  assert.equal(written.content.ar, null);
  assert.match(written.content.en, /^Laila’s day at nursery\nMeals for Laila: lunch/);
  assert.equal(calls.length, 1);
});

test('AI-003 to -006 — a draft by the model, what it is made of, and what it cost', async () => {
  const { id, owner, teacher, child, report, redraft, drafts, usage } = await nursery();
  const waiting = await report();
  assert.deepEqual(waiting.drafting, {
    uses_ai: true,
    can_redraft: true,
    redrafts_left: null,
    is_fallback: false,
    activity_ids: [],
  });
  const written = ok(await redraft(waiting));
  assert.equal(written.status, 'PENDING_REVIEW');
  assert.equal(written.content_source, 'AI');
  assert.match(written.content.ar, /^يوم ليلى في الحضانة\nوجبات ليلى: الغداء/);
  assert.equal(written.drafting.activity_ids.length, 2);
  assert.deepEqual(
    [...written.drafting.activity_ids].sort(),
    written.activities.map((it) => it.id).sort(),
  );
  for (const { system, input } of calls)
    for (const value of ['Laila', 'ليلى', 'Ahmed', child.id, id])
      assert.equal(`${system}${input}`.includes(value), false, value);

  // The source of every draft is in the database (AI-002), and not on a screen (FL-10).
  const [row] = await drafts();
  const [prompt] = await kf.sql('SELECT * FROM prompt_versions WHERE id = $1', [
    row.prompt_version_id,
  ]);
  assert.equal(prompt.version, '1.0.0');
  assert.deepEqual([row.source, row.model, row.is_fallback], ['AI', 'fake', false]);
  assert.ok(row.input_tokens > 0 && row.output_tokens > 0 && row.latency_ms >= 0);
  const names = /model|prompt|token|cost|latency|hash/;
  assert.deepEqual(
    keysOf(written).filter((key) => names.test(key)),
    [],
  );

  const day = await usage();
  assert.deepEqual(
    [day.input_tokens, day.output_tokens, day.reserved_tokens, day.draft_count],
    [row.input_tokens, row.output_tokens, 0, 1],
  );
  const seen = ok(await owner.get('/ai/usage'));
  assert.equal(seen.tokens_daily_limit, null);
  assert.equal(seen.tokens_left_today, null);
  assert.equal(seen.tokens_used_today, row.input_tokens + row.output_tokens);
  assert.equal(seen.days.length, 1);

  // The same day again: no second request, no second draft, and the version stays.
  const again = ok(await redraft(written));
  assert.equal(again.version, written.version);
  assert.equal(calls.length, 1);
  assert.equal((await drafts()).length, 1);
  // Also after a teacher changed the text: what comes back was already paid for.
  const path = `/daily-reports/${written.id}`;
  ok(await teacher.post(`${path}/open`));
  const edited = ok(
    await teacher.patch(path, { content: { ar: null, en: 'Mine' } }, written.version),
  );
  assert.equal(ok(await redraft(edited)).content.en, written.content.en);
  assert.equal(calls.length, 1);
  // Another entry makes another day.
  ok(await log(teacher, child, 'NOTE'), 201);
  const more = ok(await redraft(await report()));
  assert.equal(more.drafting.activity_ids.length, 3);
  assert.equal(calls.length, 2);
});

test('AI-005 — whatever the model does, there is a draft', async () => {
  const usageOf = { inputTokens: 100, outputTokens: 10 };
  const says = (output) => () => ({ output, model: 'fake', usage: usageOf });
  const bad = {
    malformed: [says('not json'), 2],
    'an event that never happened': [
      says({
        ar: [{ text: 'النوم.', events: ['e1'] }],
        en: [{ text: 'A nap.', events: ['e1'] }],
      }),
      2,
    ],
    'the wrong language': [
      async function (request, signal) {
        const good = await real.call(this, request, signal);
        return { ...good, output: { ar: good.output.en, en: good.output.ar } };
      },
      2,
    ],
    'a server that is down': [() => Promise.reject(new LlmError('http_529', true)), 2],
    'a request that is wrong': [() => Promise.reject(new LlmError('http_400', false)), 1],
    'a bug of ours': [() => Promise.reject(new TypeError('x is undefined')), 1],
  };
  for (const [name, [reply, tries]] of Object.entries(bad)) {
    const { report, redraft, drafts, usage } = await nursery();
    calls = [];
    answer = reply;
    const draft = ok(await redraft(await report()));
    assert.deepEqual(
      [draft.status, draft.content_source, draft.drafting.is_fallback],
      ['PENDING_REVIEW', 'TEMPLATE', true],
      name,
    );
    assert.match(draft.content.en, /^Laila’s day at nursery\nMeals: lunch/);
    assert.equal(calls.length, tries, name);
    const [row] = await drafts();
    assert.deepEqual([row.is_fallback, row.model, row.input_tokens], [true, null, null]);
    // What an answer cost is booked, also when nobody could use it.
    const day = await usage();
    assert.deepEqual([day.reserved_tokens, day.draft_count], [0, 0], name);
    if (name === 'malformed') assert.equal(day.input_tokens, 200);
    // The next time the model writes it.
    answer = real;
    const next = ok(await redraft(draft));
    assert.deepEqual([next.content_source, next.drafting.is_fallback], ['AI', false], name);
  }
});

test('AI-005 — a slow model does not keep a teacher', async () => {
  const { report, redraft } = await nursery();
  answer = (_request, signal) =>
    new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new LlmError('timeout', true)));
    });
  const started = Date.now();
  const draft = ok(await redraft(await report()));
  assert.equal(draft.drafting.is_fallback, true);
  assert.ok(Date.now() - started < 4_000);
});

test('AI-004 — a change in the meantime wins, and the teacher is told', async () => {
  const { child, teacher, report, redraft } = await nursery();
  const first = ok(await redraft(await report()));
  ok(await teacher.post(`/daily-reports/${first.id}/open`));
  ok(await log(teacher, child, 'NOTE'), 201);
  let edited;
  answer = async function (request, signal) {
    // The report is not locked while the model writes.
    edited = ok(
      await teacher.patch(
        `/daily-reports/${first.id}`,
        { content: { ar: null, en: 'Mine' } },
        first.version,
      ),
    );
    return real.call(this, request, signal);
  };
  refused(await redraft(first), 409, 'VERSION_CONFLICT');
  const now = await report();
  assert.deepEqual([now.version, now.content.en], [edited.version, 'Mine']);
});

test('AI-006 — the quota: no request above it, a clear refusal, and two at once', async () => {
  const { id, owner, teacher, admit, report, redraft, usage, job } = await nursery({
    tokens: 5_000,
  });
  assert.equal((await report()).drafting.redrafts_left, 1);
  const other = await admit();
  ok(await log(teacher, other, 'MOOD'), 201);
  // Both ask while the first is still being written.
  answer = async function (...args) {
    await delay(500);
    return real.apply(this, args);
  };
  const both = await Promise.all([redraft(await report()), redraft(await report(other))]);
  // A first draft always comes. The second had to do without the model.
  const [ai, template] = both
    .map((res) => ok(res))
    .sort((a) => (a.content_source === 'AI' ? -1 : 1));
  assert.deepEqual([ai.content_source, template.content_source], ['AI', 'TEMPLATE']);
  assert.equal(template.drafting.is_fallback, true);
  assert.equal(calls.length, 1);
  assert.equal((await usage()).reserved_tokens, 0);

  await limit(id, 1_000);
  const seen = ok(await owner.get('/ai/usage'));
  assert.equal(seen.tokens_daily_limit, 1_000);
  assert.ok(seen.tokens_left_today < 1_000);
  assert.ok(new Date(seen.resets_at) > new Date());
  const waiting = ok(await teacher.get(`/daily-reports/${template.id}`));
  assert.deepEqual([waiting.drafting.redrafts_left, waiting.drafting.can_redraft], [0, false]);
  const no = await redraft(waiting);
  refused(no, 422, 'AI_QUOTA_EXCEEDED');
  assert.match(no.body.detail, /^\d+ tokens of the daily AI quota/);
  assert.equal(ok(await teacher.get(`/daily-reports/${template.id}`)).version, waiting.version);

  // The schedule takes the template, and that is no failure.
  const late = await admit();
  ok(await log(teacher, late, 'MOOD'), 201);
  const empty = await report(late);
  assert.deepEqual([empty.drafting.redrafts_left, empty.drafting.can_redraft], [0, true]);
  await kf.app.get(DraftSchedule).draft(job);
  const drafted = await report(late);
  assert.deepEqual([drafted.content_source, drafted.drafting.is_fallback], ['TEMPLATE', true]);
  assert.equal(calls.length, 1);
});

test('AI-004 — the schedule asks once for each child, and a failed model is an alert', async () => {
  const good = await nursery();
  const second = await good.admit();
  ok(await log(good.teacher, second, 'MOOD'), 201);
  await kf.app.get(DraftSchedule).draft(good.job);
  await kf.app.get(DraftSchedule).draft(good.job);
  assert.equal(calls.length, 2);
  for (const child of [undefined, second])
    assert.equal((await good.report(child)).content_source, 'AI');

  const failing = await nursery();
  calls = [];
  answer = () => Promise.reject(new LlmError('http_529', true));
  await kf.app.get(DraftSchedule).queueDue();
  const dead = kf.app.get(QueueRegistry).deadLetterQueue(REPORTS_QUEUE);
  let job;
  for (let i = 0; i < 100 && !job; i++) {
    job = (await dead.getJobs()).find(
      ({ data }) => data.data.classroomId === failing.job.classroomId,
    );
    if (!job) await delay(100);
  }
  assert.ok(job, 'it is in the DLQ');
  assert.equal(calls.length, 2, 'the job is not tried again');
  const draft = await failing.report();
  assert.deepEqual([draft.status, draft.drafting.is_fallback], ['PENDING_REVIEW', true]);
});

test('AI-006 — the nightly report adds up to the usage of every nursery', async () => {
  const { id, report, redraft, usage } = await nursery();
  ok(await redraft(await report()));
  await kf.sql(
    `UPDATE ai_usage_daily SET date = '2026-03-01', cost_usd_micros = 9000000 WHERE tenant_id = $1`,
    [id],
  );
  const lines = [];
  const costs = kf.app.get(AiCostReport);
  const { logger } = costs;
  costs.logger = {
    info: (line) => lines.push(['info', line]),
    error: (line) => lines.push(['error', line]),
  };
  try {
    await costs.report(new Date('2026-03-02T03:00:00Z'));
  } finally {
    costs.logger = logger;
  }
  const row = await usage();
  assert.deepEqual(lines, [
    [
      'error',
      {
        day: '2026-03-01',
        tenant_id: id,
        input_tokens: row.input_tokens,
        output_tokens: row.output_tokens,
        draft_count: 1,
        cost_usd_micros: 9_000_000,
      },
    ],
    ['info', { day: '2026-03-01', tenants: 1, cost_usd_micros: 9_000_000 }],
  ]);
});

test('AI-002 — a prompt that changed without a new version stops the start', async () => {
  const registry = kf.app.get(PromptRegistry);
  await registry.onApplicationBootstrap();
  const [{ content_hash: hash }] = await kf.sql('SELECT content_hash FROM prompt_versions');
  await kf.sql('UPDATE prompt_versions SET content_hash = $1', ['f'.repeat(64)]);
  try {
    registry.registered = undefined;
    await assert.rejects(registry.onApplicationBootstrap(), { name: 'PromptChangedError' });
  } finally {
    await kf.sql('UPDATE prompt_versions SET content_hash = $1', [hash]);
  }
});
