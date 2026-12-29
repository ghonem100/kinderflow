/**
 * Worker entry point (Blueprint §3 "BullMQ workers"; Sprint 0 Guide §4).
 *
 * Same build, different command: `node dist/worker.js` (the API is
 * `node dist/main.js`). Workers establish tenant context with
 * `tenantProcessor` (ADR-010), never from HTTP.
 *
 * Shutdown is explicit rather than `enableShutdownHooks()`: on SIGTERM/SIGINT
 * the queue registry DRAINS first (stop fetching, finish in-flight jobs), and
 * only then is the Nest context closed. With Nest's own hooks the order of
 * `onModuleDestroy` across modules decides whether Prisma disconnects under a
 * running job; here it cannot (KF-S0-API-002 "graceful shutdown drains").
 */
import 'reflect-metadata';

import process from 'node:process';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

import { ActivitiesWorkerModule } from './modules/activities/index.ts';
import { AiWorkerModule } from './modules/ai/index.ts';
import { AnalyticsWorkerModule } from './modules/analytics/index.ts';
import { AttendanceWorkerModule } from './modules/attendance/index.ts';
import { BillingWorkerModule } from './modules/billing/index.ts';
import { ChildrenWorkerModule } from './modules/children/index.ts';
import { CommunicationWorkerModule } from './modules/communication/index.ts';
import { MediaWorkerModule } from './modules/media/index.ts';
import { PlatformWorkerModule } from './modules/platform/index.ts';
import { AuditModule, AuditWorkerModule } from './shared-kernel/audit/audit.module.ts';
import { ConfigModule } from './shared-kernel/config/config.module.ts';
import { ConfigError, loadConfig, type AppConfig } from './shared-kernel/config/config.schema.ts';
import { DatabaseModule } from './shared-kernel/database/database.module.ts';
import { LoggingModule } from './shared-kernel/logging/logging.module.ts';
import { MailModule, MailWorkerModule } from './shared-kernel/mail/mail.module.ts';
import { OutboxWorkerModule } from './shared-kernel/outbox/outbox.module.ts';
import { QueueModule } from './shared-kernel/queue/queue.module.ts';
import { QueueRegistry } from './shared-kernel/queue/queue.registry.ts';
import { SystemHeartbeatModule } from './shared-kernel/queue/system-heartbeat.ts';
import { RedisModule } from './shared-kernel/redis/redis.module.ts';
import { StorageModule } from './shared-kernel/storage/object-store.ts';

let config: AppConfig;
try {
  config = loadConfig(process.env);
} catch (err) {
  if (err instanceof ConfigError) {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
  throw err;
}

@Module({
  imports: [
    ConfigModule.forRoot(config),
    LoggingModule.forRoot(config),
    DatabaseModule,
    RedisModule,
    StorageModule,
    AuditModule,
    AuditWorkerModule,
    QueueModule,
    SystemHeartbeatModule,
    MailWorkerModule,
    OutboxWorkerModule,
    MailModule,
    ActivitiesWorkerModule,
    AiWorkerModule,
    AnalyticsWorkerModule,
    AttendanceWorkerModule,
    BillingWorkerModule,
    ChildrenWorkerModule,
    CommunicationWorkerModule,
    MediaWorkerModule,
    PlatformWorkerModule,
  ],
})
class WorkerModule {}

const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
const logger = app.get(Logger);
app.useLogger(logger);
app.flushLogs();

let stopping = false;
const stop = async (signal: NodeJS.Signals): Promise<void> => {
  if (stopping) return;
  stopping = true;
  logger.log(`${signal} received; draining in-flight jobs`, 'Worker');
  try {
    await app.get(QueueRegistry).drain();
    await app.close();
    logger.log('worker stopped', 'Worker');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'worker shutdown failed', 'Worker');
    process.exit(1);
  }
};
process.once('SIGTERM', (s) => void stop(s));
process.once('SIGINT', (s) => void stop(s));

logger.log(`worker started as ${app.get(QueueRegistry).workerName}`, 'Worker');
