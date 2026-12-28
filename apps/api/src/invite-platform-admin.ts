/**
 * `node dist/invite-platform-admin.js <email> <name>` emails someone an invitation to
 * be a SUPER_ADMIN.
 *
 * The first one can only come from here: no endpoint makes platform staff. Running it
 * again before the invitation is accepted sends a new link. The API's environment is
 * needed, and a running worker, which is what sends email.
 */
import 'reflect-metadata';

import process from 'node:process';
import { parseArgs } from 'node:util';

import { NestFactory } from '@nestjs/core';
import { isEmail } from 'class-validator';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module.ts';
import { FirstAccounts } from './modules/iam/index.ts';
import { runWithAuditContext } from './shared-kernel/audit/audit-context.ts';
import { AuditWriter } from './shared-kernel/audit/audit-writer.ts';
import { loadConfig } from './shared-kernel/config/config.schema.ts';
import { PrismaService } from './shared-kernel/database/prisma.service.ts';
import { AppError } from './shared-kernel/errors/app-error.ts';

const USAGE = 'usage: node dist/invite-platform-admin.js <email> <name>';

async function run(email: string, fullName: string): Promise<string> {
  const config = loadConfig(process.env);
  // Without one, every process signs with a key of its own, and the API would refuse
  // the link.
  if (!config.jwt.privateKeyPem)
    throw new Error('Set KF_JWT_PRIVATE_KEY, with the same value for the API and this command.');
  const app = await NestFactory.createApplicationContext(AppModule.forRoot({ config }), {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  try {
    const context = { actorId: null, traceId: 'invite-platform-admin', ip: null };
    const { send } = await runWithAuditContext(context, () =>
      app.get(PrismaService).unitOfWork(null, async () => {
        const invited = await app.get(FirstAccounts, { strict: false }).invite({
          email,
          fullName,
          role: 'SUPER_ADMIN',
        });
        await app.get(AuditWriter, { strict: false }).write({
          action: 'USER-INVITED',
          entityType: 'users',
          entityId: invited.userId,
        });
        return invited;
      }),
    );
    if (!(await send())) throw new Error('The email could not be queued. Run this again.');
    return 'Invited. The link in the email works for 7 days.';
  } catch (error) {
    if (error instanceof AppError && error.code === 'DUPLICATE_RESOURCE')
      throw new Error('This address already has a platform account.', { cause: error });
    throw error;
  } finally {
    await app.close();
  }
}

const [email, name] = parseArgs({ allowPositionals: true }).positionals;
if (!isEmail(email) || !name || name.length > 120) {
  process.stderr.write(`${USAGE}\n`);
  process.exitCode = 2;
} else {
  try {
    process.stdout.write(`${await run(email!, name)}\n`);
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = 1;
  }
}
