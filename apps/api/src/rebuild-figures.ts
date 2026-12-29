/**
 * `node dist/rebuild-figures.js [tenant-id]` throws the daily figures of one nursery, or of
 * all of them, away and works them out again from the domain tables (KF-S7-ANLY-002). Safe
 * while the API and the worker run: the dashboard shows gaps until it is done.
 */
import 'reflect-metadata';

import process from 'node:process';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { ProjectionModule, Projector } from './modules/analytics/index.ts';
import { ConfigModule } from './shared-kernel/config/config.module.ts';
import { loadConfig } from './shared-kernel/config/config.schema.ts';
import { DatabaseModule } from './shared-kernel/database/database.module.ts';
import { PrismaService } from './shared-kernel/database/prisma.service.ts';
import { LoggingModule } from './shared-kernel/logging/logging.module.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const [only, ...more] = process.argv.slice(2);
if (more.length > 0 || (only !== undefined && !UUID.test(only))) {
  process.stderr.write('usage: node dist/rebuild-figures.js [tenant-id]\n');
  process.exit(2);
}

const config = loadConfig(process.env);

@Module({
  imports: [
    ConfigModule.forRoot(config),
    LoggingModule.forRoot(config),
    DatabaseModule,
    ProjectionModule,
  ],
})
class RebuildModule {}

const app = await NestFactory.createApplicationContext(RebuildModule, { logger: ['error'] });
try {
  const prisma = app.get(PrismaService);
  const tenants = await prisma.unitOfWork(null, () =>
    prisma.client.organization.findMany({
      where: { deletedAt: null, ...(only !== undefined && { id: only }) },
      select: { id: true },
    }),
  );
  if (only !== undefined && tenants.length === 0) throw new Error('There is no such nursery.');
  for (const { id } of tenants) {
    await app.get(Projector, { strict: false }).rebuild(id);
    process.stdout.write(`${id}\n`);
  }
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exitCode = 1;
} finally {
  await app.close();
}
