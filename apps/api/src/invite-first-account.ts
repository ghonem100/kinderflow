/**
 * What `invite-platform-admin` and `invite-owner` share: an invitation from the server's
 * own command line, for an account that nobody in the application can invite. The API's
 * environment is needed, and a running worker, which is what sends email.
 */
import 'reflect-metadata';

import process from 'node:process';
import { parseArgs } from 'node:util';

import { NestFactory } from '@nestjs/core';
import { isEmail } from 'class-validator';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module.ts';
import { FirstAccounts, type FirstAccount } from './modules/iam/index.ts';
import { runWithAuditContext } from './shared-kernel/audit/audit-context.ts';
import { AuditWriter } from './shared-kernel/audit/audit-writer.ts';
import { loadConfig } from './shared-kernel/config/config.schema.ts';
import { PrismaService } from './shared-kernel/database/prisma.service.ts';
import { AppError } from './shared-kernel/errors/app-error.ts';

export interface Invitation {
  /** The name of the command, for the audit log. */
  readonly command: string;
  readonly account: FirstAccount;
  /** The code of the nursery, or null for the platform. */
  readonly nursery: string | null;
}

/** The nursery, if nobody runs it yet. Otherwise this would be a way to take it over. */
async function withoutOwner(prisma: PrismaService, slug: string): Promise<string> {
  const nursery = await prisma.unitOfWork(null, () =>
    prisma.client.organization.findUnique({ where: { slug }, select: { id: true } }),
  );
  if (!nursery) throw new Error('There is no nursery with this code.');
  const owners = await prisma.unitOfWork(nursery.id, () =>
    prisma.client.user.count({
      where: { status: { not: 'INVITED' }, roles: { some: { role: { code: 'OWNER' } } } },
    }),
  );
  if (owners > 0)
    throw new Error('This nursery has an owner who has signed in. They invite the next one.');
  return nursery.id;
}

async function invite({ command, account, nursery }: Invitation): Promise<string> {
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
    const prisma = app.get(PrismaService);
    const context = { actorId: null, traceId: command, ip: null };
    const { send } = await runWithAuditContext(context, async () => {
      const tenantId = nursery === null ? null : await withoutOwner(prisma, nursery);
      return prisma.unitOfWork(tenantId, async () => {
        const invited = await app.get(FirstAccounts, { strict: false }).invite(account);
        await app.get(AuditWriter, { strict: false }).write({
          action: 'USER-INVITED',
          entityType: 'users',
          entityId: invited.userId,
        });
        return invited;
      });
    });
    if (!(await send())) throw new Error('The email could not be queued. Run this again.');
    return 'Invited. The link in the email works for 7 days.';
  } catch (error) {
    if (error instanceof AppError && error.code === 'DUPLICATE_RESOURCE')
      throw new Error('This address already has an account there.', { cause: error });
    throw error;
  } finally {
    await app.close();
  }
}

/** The arguments of the command line, or null when they are not right. */
export type ReadArguments = (positionals: readonly string[]) => Omit<Invitation, 'command'> | null;

export const person = (
  email?: string,
  name?: string,
): { email: string; fullName: string } | null =>
  isEmail(email) && name && name.length <= 120 ? { email: email!, fullName: name } : null;

export async function main(command: string, usage: string, read: ReadArguments): Promise<void> {
  const wanted = read(parseArgs({ allowPositionals: true }).positionals);
  if (!wanted) {
    process.stderr.write(`usage: node dist/${command}.js ${usage}\n`);
    process.exitCode = 2;
    return;
  }
  try {
    process.stdout.write(`${await invite({ command, ...wanted })}\n`);
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = 1;
  }
}
