/** KF-S0-FE-005 — the API client, tokens, cache policy and error mapping. */
import { ALL_ERROR_CODES, ERRORS, OPERATIONS, type OperationContract } from '@kf/contracts';
import { MESSAGES } from '@kf/i18n';
import { QueryClient } from '@tanstack/react-query';
import {
  persistQueryClientRestore,
  persistQueryClientSave,
} from '@tanstack/react-query-persist-client';
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { MissingIdempotencyKeyError, createApi } from '@/lib/api/client';
import { ApiError, errorMessageKey } from '@/lib/api/error';
import { persistOptions } from '@/lib/api/persist';
import { queryKey, resourceKey, shouldRetry } from '@/lib/api/query';
import { createAccessTokens } from '@/lib/api/tokens';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const problem = (status: number, code: string) =>
  json(status, { type: 'about:blank', title: code, status, code, trace_id: 'trace-from-server' });

function setup(
  responses: (() => Response | Promise<Response>)[],
  overrides: { refresh?: () => Promise<string | null>; operations?: OperationContract[] } = {},
) {
  const sent: { url: string; headers: Headers }[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(input), headers: new Headers(init?.headers) });
    const next = responses.shift();
    if (!next) throw new Error('unexpected request');
    return next();
  });
  const tokens = createAccessTokens(overrides.refresh ?? (() => Promise.resolve(null)));
  const api = createApi({
    baseUrl: 'https://kf.test/api/v1',
    language: 'ar',
    tokens,
    fetch,
    ...(overrides.operations ? { operations: overrides.operations } : {}),
  });
  return { api, tokens, sent, fetch };
}

describe('request headers', () => {
  it('sends the token, language, request id, idempotency key and version', async () => {
    const { api, tokens, sent } = setup([() => json(200, {})]);
    tokens.set('token-1');
    await api.request('post', '/auth/password/forgot', {
      body: { email: 'a@example.com' },
      idempotencyKey: 'key-1',
      ifMatch: '"3"',
    });
    const headers = sent[0]?.headers;
    expect(sent[0]?.url).toBe('https://kf.test/api/v1/auth/password/forgot');
    expect(headers?.get('Authorization')).toBe('Bearer token-1');
    expect(headers?.get('Accept-Language')).toBe('ar');
    expect(headers?.get('X-Request-Id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(headers?.get('Idempotency-Key')).toBe('key-1');
    expect(headers?.get('If-Match')).toBe('"3"');
  });
});

describe('idempotency', () => {
  const operations = OPERATIONS.map((op) =>
    op.operationId === 'authPasswordForgot' ? { ...op, idempotency: 'required' } : op,
  );
  const body = { email: 'a@example.com' };

  it('refuses a call without a key when the spec requires one', async () => {
    const { api, fetch } = setup([], { operations });
    await expect(api.request('post', '/auth/password/forgot', { body })).rejects.toThrow(
      MissingIdempotencyKeyError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends it when the key is there', async () => {
    const { api, sent } = setup([() => json(202, {})], { operations });
    await api.request('post', '/auth/password/forgot', { body, idempotencyKey: 'key-2' });
    expect(sent[0]?.headers.get('Idempotency-Key')).toBe('key-2');
  });
});

describe('session', () => {
  const ME = { data: { id: 'user-1' } };
  const expired = () => problem(401, 'AUTH_TOKEN_EXPIRED');

  it('fetches a token before the first call that needs one', async () => {
    const { api, sent } = setup([() => json(200, ME)], {
      refresh: () => Promise.resolve('token-1'),
    });
    await api.request('get', '/auth/me');
    expect(sent.map(({ headers }) => headers.get('Authorization'))).toEqual(['Bearer token-1']);
  });

  it('refreshes once after a 401 and repeats the call with the new token', async () => {
    const { api, tokens, sent } = setup([expired, () => json(200, ME)], {
      refresh: () => Promise.resolve('token-2'),
    });
    tokens.set('token-1');
    await expect(api.request('get', '/auth/me')).resolves.toEqual(ME);
    expect(sent.map(({ headers }) => headers.get('Authorization'))).toEqual([
      'Bearer token-1',
      'Bearer token-2',
    ]);
    expect(sent[0]?.headers.get('X-Request-Id')).toBe(sent[1]?.headers.get('X-Request-Id'));
  });

  it('shares one refresh between concurrent calls', async () => {
    const refresh = vi.fn(() => Promise.resolve('token-2'));
    const { api, tokens } = setup([expired, expired, () => json(200, ME), () => json(200, ME)], {
      refresh,
    });
    tokens.set('token-1');
    await Promise.all([api.request('get', '/auth/me'), api.request('get', '/auth/me')]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('gives up with the original error when there is no session', async () => {
    const refresh = vi.fn(() => Promise.resolve(null));
    const { api, tokens, fetch } = setup([expired], { refresh });
    tokens.set('token-1');
    await expect(api.request('get', '/auth/me')).rejects.toMatchObject({
      code: 'AUTH_TOKEN_EXPIRED',
    });
    expect(refresh).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('reports a refresh that could not be made as its own failure', async () => {
    const { api, fetch } = setup([], { refresh: () => Promise.reject(new Error('down')) });
    await expect(api.request('get', '/auth/me')).rejects.toThrow('down');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never refreshes for a public call', async () => {
    const refresh = vi.fn(() => Promise.resolve('token-2'));
    const { api } = setup([() => problem(401, 'AUTH_INVALID_CREDENTIALS')], { refresh });
    const body = { email: 'a@example.com', password: 'wrong-password' };
    await expect(api.request('post', '/auth/login', { body })).rejects.toThrow(ApiError);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('accepts a 202 without a body', async () => {
    const { api } = setup([() => new Response(null, { status: 202 })]);
    const body = { email: 'a@example.com' };
    await expect(api.request('post', '/auth/password/forgot', { body })).resolves.toBeUndefined();
  });
});

describe('errors', () => {
  const failure = async (respond: () => Response | Promise<Response>) => {
    const { api, sent } = setup([respond]);
    const error = await api.request('get', '/health/ready').catch((cause: unknown) => cause);
    return { error: error as ApiError, sent };
  };

  it('carries the code and the server trace id from a problem document', async () => {
    const { error } = await failure(() => problem(503, 'SERVICE_UNAVAILABLE'));
    expect(error).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
    expect(error.digest).toBe('trace-from-server');
    expect(errorMessageKey(error)).toBe('errors.service_unavailable');
  });

  it('falls back to the request id when the network fails', async () => {
    const { error, sent } = await failure(() => Promise.reject(new TypeError('failed to fetch')));
    expect(error).toMatchObject({ status: null, code: null });
    expect(error.digest).toBe(sent[0]?.headers.get('X-Request-Id'));
    expect(errorMessageKey(error)).toBe('errors.offline');
  });

  it('handles an unknown code and a non-problem body', async () => {
    const unknownCode = await failure(() => problem(418, 'SOMETHING_NEW'));
    expect(errorMessageKey(unknownCode.error)).toBe('errors.unknown');
    const html = await failure(() => new Response('<html>', { status: 502 }));
    expect(errorMessageKey(html.error)).toBe('errors.unknown');
    expect(errorMessageKey(new Error('bug'))).toBe('errors.unknown');
  });

  it('has a message in both languages for every catalog code, and no others', () => {
    const expected = ALL_ERROR_CODES.map((code) => ERRORS[code].i18nKey.replace('errors.', ''));
    for (const { errors } of Object.values(MESSAGES)) {
      expect(Object.keys(errors).sort()).toEqual([...expected, 'offline', 'unknown'].sort());
    }
  });
});

describe('query policy', () => {
  it('builds keys that a resource key matches', () => {
    const client = new QueryClient();
    client.setQueryData(queryKey('teacher', 'roster', { classroom: '1' }), []);
    client.setQueryData(queryKey('teacher', 'reports'), []);
    const matched = client.getQueryCache().findAll({ queryKey: resourceKey('teacher', 'roster') });
    expect(matched).toHaveLength(1);
  });

  it('retries network and server failures twice, never a 4xx', () => {
    const error = (status: number | null) =>
      new ApiError({ status, problem: null, requestId: 'r' });
    expect(shouldRetry(0, error(null))).toBe(true);
    expect(shouldRetry(1, error(503))).toBe(true);
    expect(shouldRetry(2, error(503))).toBe(false);
    expect(shouldRetry(0, error(403))).toBe(false);
  });

  it('keeps only opted-in queries on the device', async () => {
    const source = new QueryClient();
    const load = (resource: string, offline: boolean) =>
      source.fetchQuery({
        queryKey: queryKey('parent', resource),
        queryFn: () => resource,
        meta: { offline },
      });
    await Promise.all([load('feed', true), load('invoices', false)]);
    await persistQueryClientSave({ queryClient: source, ...persistOptions('parent') });

    const restored = new QueryClient();
    // The persister throttles writes; wait for this one to land.
    await vi.waitFor(async () => {
      await persistQueryClientRestore({ queryClient: restored, ...persistOptions('parent') });
      expect(restored.getQueryData(queryKey('parent', 'feed'))).toBe('feed');
    });
    expect(restored.getQueryData(queryKey('parent', 'invoices'))).toBeUndefined();
  });
});
