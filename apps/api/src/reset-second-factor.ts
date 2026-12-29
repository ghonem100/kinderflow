/**
 * `node dist/reset-second-factor.js <email>` takes the authenticator app off a platform
 * account whose owner lost the phone and the recovery codes. The next sign-in sets up a new
 * one. Make sure first, by voice or in person, that it is they who ask.
 *
 * It ends every session of the account. The API's environment is needed, and a running
 * worker, which is what sends the email about it.
 */
import 'reflect-metadata';

import process from 'node:process';
import { parseArgs } from 'node:util';

import { NestFactory } from '@nestjs/core';
import { isEmail } from 'class-validator';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module.ts';
import { FirstAccounts, SecondFactorService } from './modules/iam/index.ts';
import { runWithAuditContext } from './shared-kernel/audit/audit-context.ts';
import { loadConfig } from './shared-kernel/config/config.schema.ts';
import { PrismaService } from './shared-kernel/database/prisma.service.ts';

async function run(email: string): Promise<string> {
  const app = await NestFactory.createApplicationContext(
    AppModule.forRoot({ config: loadConfig(process.env) }),
    { bufferLogs: true },
  );
  app.useLogger(app.get(Logger));
  try {
    const context = { actorId: null, traceId: 'reset-second-factor', ip: null };
    const send = await runWithAuditContext(context, () =>
      app.get(PrismaService).unitOfWork(null, async () => {
        const userId = await app.get(FirstAccounts, { strict: false }).idOf(email);
        return userId && app.get(SecondFactorService, { strict: false }).remove(userId);
      }),
    );
    if (!send) throw new Error('No platform account with this address has an authenticator app.');
    const isTold = await send();
    return `Removed. The next sign-in sets up a new app.${isTold ? '' : ' The email about it could not be queued.'}`;
  } finally {
    await app.close();
  }
}

const [email] = parseArgs({ allowPositionals: true }).positionals;
if (!isEmail(email)) {
  process.stderr.write('usage: node dist/reset-second-factor.js <email>\n');
  process.exitCode = 2;
} else {
  try {
    process.stdout.write(`${await run(email!)}\n`);
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = 1;
  }
}
