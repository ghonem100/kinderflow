/**
 * Jobs that failed for good (KF-S8-OPS-004), for docs/09_Deployment/runbooks/queues.md.
 *
 *   node dist/dead-letters.js                      what waits in each queue
 *   node dist/dead-letters.js show  <queue>        each entry: error, attempts, nursery
 *   node dist/dead-letters.js retry <queue> <id…>  back to its queue, or `all`
 *   node dist/dead-letters.js drop  <queue> <id…>  away for good, or `all`
 *
 * The payload is never printed, because it can name people.
 */
import process from 'node:process';

import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

import { loadConfig } from './shared-kernel/config/config.schema.ts';
import type { DeadLetterEntry } from './shared-kernel/queue/dead-letter.ts';
import {
  deadLetterQueueName,
  defaultJobOptions,
  DLQ_SUFFIX,
} from './shared-kernel/queue/queue-policy.ts';

const USAGE = 'usage: node dist/dead-letters.js [show <queue> | retry|drop <queue> <id…|all>]';
/** What `redact` leaves of a password link. Sent again, it would be a broken email. */
const REMOVED = '"[removed]"';

const config = loadConfig(process.env);
const redis = new Redis(config.redis.url, { maxRetriesPerRequest: null });
const { prefix } = config.queue;
const open: Queue[] = [];
const queueOf = (name: string): Queue => {
  const queue = new Queue(name, {
    connection: redis,
    prefix,
    defaultJobOptions: defaultJobOptions(config),
  });
  open.push(queue);
  return queue;
};
const say = (line: string) => process.stdout.write(`${line}\n`);

async function namesWithDeadLetters(): Promise<string[]> {
  const names: string[] = [];
  for await (const keys of redis.scanStream({ match: `${prefix}:*${DLQ_SUFFIX}:meta` }))
    for (const key of keys as string[])
      names.push(key.slice(prefix.length + 1, -`${DLQ_SUFFIX}:meta`.length));
  return names.sort();
}

const entriesOf = (name: string) =>
  queueOf(deadLetterQueueName(name)).getJobs(['waiting', 'delayed'], 0, -1, true);

async function list(): Promise<void> {
  let total = 0;
  for (const name of await namesWithDeadLetters()) {
    const { length } = await entriesOf(name);
    total += length;
    if (length > 0) say(`${name}\t${length}`);
  }
  if (total === 0) say('Nothing waits.');
}

async function show(name: string): Promise<void> {
  for (const { id, data } of await entriesOf(name)) {
    const { error, jobName, attemptsMade, reason, failedAt, tenantId } = data as DeadLetterEntry;
    say(
      [
        id,
        failedAt,
        jobName,
        `${attemptsMade}×`,
        reason,
        error.code ?? error.name,
        tenantId ?? '-',
      ].join('\t'),
    );
  }
}

async function settle(verb: 'retry' | 'drop', name: string, ids: string[]): Promise<void> {
  const entries = await entriesOf(name);
  const chosen = ids.includes('all') ? entries : entries.filter(({ id }) => ids.includes(id!));
  if (chosen.length < ids.length && !ids.includes('all'))
    throw new Error('There is no entry with one of these ids. Nothing was changed.');
  const source = queueOf(name);
  for (const entry of chosen) {
    const { jobName, data, maxAttempts } = entry.data as DeadLetterEntry;
    if (verb === 'retry') {
      if (JSON.stringify(data)?.includes(REMOVED)) {
        say(`${entry.id}\tskipped: it held a secret link, which is not kept. Ask for a new one.`);
        continue;
      }
      // The same id twice is one job, should this stop before the entry is gone.
      await source.add(jobName, data, { jobId: `retry_${entry.id}`, attempts: maxAttempts });
    }
    await entry.remove();
    say(`${entry.id}\t${verb === 'retry' ? 'sent back' : 'dropped'}`);
  }
}

try {
  const [verb, name, ...ids] = process.argv.slice(2);
  if (verb === undefined) await list();
  else if (verb === 'show' && name && ids.length === 0) await show(name);
  else if ((verb === 'retry' || verb === 'drop') && name && ids.length > 0)
    await settle(verb, name, ids);
  else {
    process.stderr.write(`${USAGE}\n`);
    process.exitCode = 2;
  }
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exitCode = 1;
} finally {
  await Promise.all(open.map((queue) => queue.close()));
  redis.disconnect();
}
