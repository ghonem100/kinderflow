/**
 * HTTP entry point (KF-S0-API-001).
 *
 * Configuration is validated BEFORE Nest is constructed: a bad environment
 * exits 1 with every offending variable named, having opened no connection
 * and printed no value (acceptance criterion 1).
 *
 * `.env` is not read here. Locally, `pnpm --filter @kf/api dev` passes the
 * repo-root `.env` with Node's `--env-file-if-exists`; in staging/production
 * the Coolify secret store sets the environment directly (Blueprint §9).
 */
import process from 'node:process';

import { createApp } from './bootstrap.ts';
import { ConfigError, loadConfig, type AppConfig } from './shared-kernel/config/config.schema.ts';

function configOrExit(): AppConfig {
  try {
    return loadConfig(process.env);
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`${err.message}\n`);
      process.exit(1);
    }
    throw err;
  }
}

const config = configOrExit();
const app = await createApp({ config });
await app.listen(config.http.port);
