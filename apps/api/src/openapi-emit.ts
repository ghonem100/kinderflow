/**
 * `pnpm --filter @kf/api openapi:emit` / `openapi:check`.
 *
 * Builds the real application (no listen, no connections), writes the
 * generated spec to `dist/openapi.json` for the CI diff, then diffs it against
 * `@kf/contracts`. Exits 1 on any divergence (acceptance criterion 3).
 *
 * The environment here is a FIXED PLACEHOLDER SET: emitting a spec must not
 * need a real credential, and nothing connects — every client is lazy. The
 * values are syntactically valid so the real config schema still runs.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { createApp } from './bootstrap.ts';
import { loadConfig } from './shared-kernel/config/config.schema.ts';
import { diffAgainstContract } from './shared-kernel/openapi/contract-diff.ts';
import { readContractOperations } from './shared-kernel/openapi/contract-reader.ts';
import { buildOpenApiDocument } from './shared-kernel/openapi/swagger.ts';

const EMIT_ENV = {
  NODE_ENV: 'test',
  KF_LOG_LEVEL: 'warn',
  KF_DATABASE_URL: 'postgresql://kf_api:placeholder@127.0.0.1:1/openapi_emit',
  KF_REDIS_URL: 'redis://127.0.0.1:1',
  KF_S3_ENDPOINT: 'http://127.0.0.1:1',
  KF_S3_REGION: 'placeholder',
  KF_S3_ACCESS_KEY_ID: 'placeholder',
  KF_S3_SECRET_ACCESS_KEY: 'placeholder',
  KF_S3_BUCKET_MEDIA: 'placeholder',
} as const;

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.join(here, 'openapi.json');

const app = await createApp({ config: loadConfig(EMIT_ENV) });
await app.init();
const document = buildOpenApiDocument(app);
await app.close();

fs.writeFileSync(outFile, `${JSON.stringify(document, null, 2)}\n`);
process.stdout.write(`openapi: wrote ${path.relative(process.cwd(), outFile)}\n`);

const diff = diffAgainstContract(document, readContractOperations());
process.stdout.write(`openapi: ${diff.matched.length} served operation(s) match @kf/contracts\n`);
if (diff.pending.length > 0) {
  process.stdout.write(
    `openapi: ${diff.pending.length} contract operation(s) not served yet: ${diff.pending.join(', ')}\n`,
  );
}
if (diff.failures.length > 0) {
  process.stderr.write(
    `openapi: DIVERGES from @kf/contracts:\n  - ${diff.failures.join('\n  - ')}\n`,
  );
  process.exit(1);
}
