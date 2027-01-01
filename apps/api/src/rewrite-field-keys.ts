/**
 * `node dist/rewrite-field-keys.js` encrypts every stored value again that is not under the
 * first key of `KF_FIELD_KEYS`; `--check` only counts them
 * (docs/09_Deployment/runbooks/secret-rotation.md). The API's environment is needed.
 *
 * Safe while the API and the worker run: a value that somebody changes meanwhile is left as
 * they wrote it. Stopped halfway, it goes on where it was. The version of a record stays,
 * because nothing that anybody sees has changed.
 */
import 'reflect-metadata';

import process from 'node:process';
import { parseArgs } from 'node:util';

import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module.ts';
import { Prisma } from './generated/prisma/client.ts';
import { runWithAuditContext } from './shared-kernel/audit/audit-context.ts';
import { AuditWriter } from './shared-kernel/audit/audit-writer.ts';
import { loadConfig } from './shared-kernel/config/config.schema.ts';
import { FieldCipher, type EncryptedField } from './shared-kernel/crypto/field-cipher.ts';
import { PrismaService } from './shared-kernel/database/prisma.service.ts';
import { rawSql } from './shared-kernel/database/raw.ts';

/** Deleted rows too. A new encrypted column does not compile until it is here. */
const COLUMNS: Readonly<
  Record<EncryptedField, { readonly table: string; readonly column: string }>
> = {
  'guardians.national_id': { table: 'guardians', column: 'national_id_ciphertext' },
  'authorized_pickups.national_id': {
    table: 'authorized_pickups',
    column: 'national_id_ciphertext',
  },
  'medical_records.notes': { table: 'medical_records', column: 'notes_ciphertext' },
  'mfa_enrollments.secret': { table: 'mfa_enrollments', column: 'secret_ciphertext' },
  'tenant_archives.key': { table: 'tenant_archives', column: 'sealed_key' },
};
const FIELDS = Object.keys(COLUMNS) as EncryptedField[];
const BATCH = 200;

interface Count {
  /** Found under an older key. */
  old: number;
  rewritten: number;
  /** Under a key that is not in `KF_FIELD_KEYS`, or damaged. */
  unreadable: number;
}

class Rewriter {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditWriter,
    private readonly onlyCount: boolean,
  ) {}

  async run(): Promise<ReadonlyMap<EncryptedField, Count>> {
    const totals = new Map(FIELDS.map((field) => [field, { old: 0, rewritten: 0, unreadable: 0 }]));
    const nurseries = await this.prisma.unitOfWork(null, () =>
      this.prisma.client.organization.findMany({ select: { id: true } }),
    );
    // Null: the accounts of the platform's own staff.
    for (const tenantId of [null, ...nurseries.map(({ id }) => id)])
      for (const field of FIELDS) await this.column(tenantId, field, totals.get(field)!);
    return totals;
  }

  private async column(
    tenantId: string | null,
    field: EncryptedField,
    total: Count,
  ): Promise<void> {
    let after: string | null = null;
    do {
      after = await this.prisma.unitOfWork(tenantId, () =>
        this.batch(tenantId, field, after, total),
      );
    } while (after !== null);
  }

  /** The id to go on from, or null at the end. */
  private async batch(
    tenantId: string | null,
    field: EncryptedField,
    after: string | null,
    total: Count,
  ): Promise<string | null> {
    const table = Prisma.raw(`"${COLUMNS[field].table}"`);
    const column = Prisma.raw(`"${COLUMNS[field].column}"`);
    const rows = await rawSql().$queryRaw<{ id: string; value: string }[]>`
      SELECT id::text, ${column} AS value FROM ${table}
      WHERE ${column} IS NOT NULL
        AND tenant_id IS NOT DISTINCT FROM ${tenantId}::uuid
        AND (${after}::uuid IS NULL OR id > ${after}::uuid)
      ORDER BY id LIMIT ${BATCH}`;
    let rewritten = 0;
    for (const { id, value } of rows) {
      if (this.cipher.isCurrent(value)) continue;
      total.old += 1;
      const clear = this.open(field, value);
      if (clear === null) {
        total.unreadable += 1;
        process.stderr.write(`${COLUMNS[field].table} ${id}: cannot be read\n`);
        continue;
      }
      if (this.onlyCount) continue;
      rewritten += await rawSql().$executeRaw`
        UPDATE ${table} SET ${column} = ${this.cipher.encrypt(field, clear)}
        WHERE id = ${id}::uuid AND ${column} = ${value}`;
    }
    if (rewritten > 0)
      await this.audit.write({
        action: 'FIELD-KEYS-REWRITTEN',
        entityType: 'organizations',
        entityId: tenantId,
        after: { field, count: rewritten },
        recordValues: ['field', 'count'],
      });
    total.rewritten += rewritten;
    return rows.length < BATCH ? null : rows.at(-1)!.id;
  }

  private open(field: EncryptedField, value: string): string | null {
    try {
      return this.cipher.decrypt(field, value);
    } catch {
      return null;
    }
  }
}

async function run(onlyCount: boolean): Promise<boolean> {
  const config = loadConfig(process.env);
  if (!config.fieldKeys) throw new Error('Set KF_FIELD_KEYS, as the API has it.');
  const app = await NestFactory.createApplicationContext(AppModule.forRoot({ config }), {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  try {
    const rewriter = new Rewriter(
      app.get(PrismaService),
      app.get(FieldCipher, { strict: false }),
      app.get(AuditWriter, { strict: false }),
      onlyCount,
    );
    const context = { actorId: null, traceId: 'rewrite-field-keys', ip: null };
    const totals = await runWithAuditContext(context, () => rewriter.run());
    let left = 0;
    for (const [field, { old, rewritten, unreadable }] of totals) {
      left += old - rewritten;
      process.stdout.write(
        `${field}\t${old} under an older key\t${rewritten} written again\t${unreadable} unreadable\n`,
      );
    }
    process.stdout.write(
      left === 0
        ? 'Everything is under the first key.\n'
        : `${left} are not under the first key.${onlyCount ? '' : ' Run this again.'}\n`,
    );
    return left === 0;
  } finally {
    await app.close();
  }
}

try {
  const { values } = parseArgs({ options: { check: { type: 'boolean', default: false } } });
  if (!(await run(values.check))) process.exitCode = 1;
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exitCode = 1;
}
