/**
 * Container HEALTHCHECK for the web image (KF-S0-OPS-003): the Next server
 * answers. `/` with no session renders the public page, so it needs no cookie.
 */
/* global fetch, AbortSignal -- Node 22 globals; the base ESLint config targets plain ES. */
import process from 'node:process';

const port = process.env.PORT ?? '3001';
try {
  const res = await fetch(`http://127.0.0.1:${port}/`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(3_000),
  });
  process.exit(res.status < 500 ? 0 : 1);
} catch {
  process.exit(1);
}
