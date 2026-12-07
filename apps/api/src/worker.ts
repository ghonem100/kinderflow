/**
 * Worker entry point (Blueprint §3 "BullMQ workers"; Sprint 0 Guide §4).
 *
 * Same image, different command: `node dist/worker.js`. KF-S0-API-001 provides
 * the entry point and its config/logging bootstrap only; the queues, the
 * `system-heartbeat` job and the DLQ proof are `KF-S0-API-002`. Workers
 * establish tenant context with `tenantProcessor` (ADR-010), never from HTTP.
 */
import 'reflect-metadata';

import process from 'node:process';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

import { ConfigModule } from './shared-kernel/config/config.module.ts';
import { ConfigError, loadConfig, type AppConfig } from './shared-kernel/config/config.schema.ts';
import { DatabaseModule } from './shared-kernel/database/database.module.ts';
import { LoggingModule } from './shared-kernel/logging/logging.module.ts';
import { RedisModule } from './shared-kernel/redis/redis.module.ts';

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
  ],
})
class WorkerModule {}

const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
app.useLogger(app.get(Logger));
app.flushLogs();
app.enableShutdownHooks();
app.get(Logger).log('worker started (no queues registered until KF-S0-API-002)', 'Worker');
