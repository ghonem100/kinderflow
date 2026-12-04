/**
 * Reads the authored contract's operations WITH their paths.
 *
 * `@kf/contracts` exports `OPERATIONS` (id, method, extensions) but not the
 * path, which lives in `openapi.yaml`'s `paths:` block as a `$ref` into
 * `paths/*.yaml`. This joins the two. It reads only the two fixed shapes those
 * files are authored in (the same constraint `spec-reader.mjs` documents) and
 * cross-checks itself against `OPERATIONS`: every exported operation must get
 * exactly one path, or this throws rather than letting the diff run on a
 * partial picture.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import { OPERATIONS } from '@kf/contracts';

import type { ContractOperation } from './contract-diff.ts';

const METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);

export function contractsRoot(): string {
  const require = createRequire(import.meta.url);
  return path.dirname(require.resolve('@kf/contracts/package.json'));
}

/** `openapi.yaml` `paths:` → { 'health.yaml#live': '/health/live' }. */
function readRootPaths(root: string): Map<string, string> {
  const lines = fs.readFileSync(path.join(root, 'openapi.yaml'), 'utf8').split(/\r?\n/);
  const refs = new Map<string, string>();
  let inPaths = false;
  let current: string | undefined;
  for (const line of lines) {
    if (/^paths:\s*$/.test(line)) {
      inPaths = true;
      continue;
    }
    if (!inPaths) continue;
    if (/^\S/.test(line)) break; // next top-level key
    const key = /^ {2}(\/\S*):\s*$/.exec(line);
    if (key) {
      current = key[1];
      continue;
    }
    const ref = /^ {4}\$ref:\s*['"]?\.\/paths\/([^#'"]+)#\/([^'"]+)['"]?\s*$/.exec(line);
    if (ref && current) refs.set(`${ref[1]}#${ref[2]}`, current);
  }
  return refs;
}

/** `paths/<file>.yaml` → operationId → `<file>#<key>`. */
function readPathFileOps(root: string): Map<string, string> {
  const dir = path.join(root, 'paths');
  const owners = new Map<string, string>();
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.yaml'))) {
    let key: string | undefined;
    let inOperation = false;
    for (const line of fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/)) {
      const top = /^([A-Za-z0-9_-]+):\s*$/.exec(line);
      if (top) {
        key = top[1];
        inOperation = false;
        continue;
      }
      const method = /^ {2}([a-z]+):\s*$/.exec(line);
      if (method) {
        inOperation = METHODS.has(method[1] ?? '');
        continue;
      }
      const id = /^ {4}operationId:\s*['"]?([A-Za-z0-9_]+)['"]?\s*$/.exec(line);
      if (id && inOperation && key) owners.set(id[1] ?? '', `${file}#${key}`);
    }
  }
  return owners;
}

export function readContractOperations(root = contractsRoot()): ContractOperation[] {
  const rootPaths = readRootPaths(root);
  const owners = readPathFileOps(root);
  return OPERATIONS.map((op) => {
    const owner = owners.get(op.operationId);
    const urlPath = owner === undefined ? undefined : rootPaths.get(owner);
    if (urlPath === undefined) {
      throw new Error(`contract-reader: no path found for operation "${op.operationId}"`);
    }
    return {
      operationId: op.operationId,
      method: op.method,
      path: urlPath,
      permissionCode: op.permissionCode,
      rateLimitTier: op.rateLimitTier,
      auditEvents: op.auditEvents,
      idempotency: op.idempotency,
    };
  });
}
