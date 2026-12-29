/**
 * The web app's one path to the API (Blueprint §2, API Contract §1).
 *
 * `@kf/contracts` provides the typed call. This adds what the web app decides
 * for itself: a request id, the device's time, a token when there is none, one refresh after a 401, the idempotency rule from
 * the spec, and failures as thrown `ApiError`s.
 */
import {
  BREAK_GLASS_HEADER,
  OPERATIONS,
  createClient,
  type HttpMethod,
  type OperationContract,
  type PathsFor,
  type RequestBodyOf,
  type RequestOptions,
  type ResponseBodyOf,
} from '@kf/contracts';
import { ApiError } from './error';
import type { AccessTokens } from './tokens';

type Init<M extends HttpMethod, P extends PathsFor<M>> = RequestOptions & {
  /** The grant under which platform staff read a nursery. Every such call is in its audit log. */
  readonly breakGlass?: string;
} & ([RequestBodyOf<P, M>] extends [never] ? { body?: never } : { body: RequestBodyOf<P, M> });

export interface ApiOptions {
  /** Absolute URL with the `/api/v1` prefix. */
  readonly baseUrl: string;
  readonly language: 'ar' | 'en';
  readonly tokens: AccessTokens;
  readonly fetch?: typeof globalThis.fetch;
  /** The spec's operation manifest. Tests pass their own. */
  readonly operations?: readonly OperationContract[];
}

/** A programming mistake, not an API answer: the call never leaves the device. */
export class MissingIdempotencyKeyError extends Error {
  constructor(operationId: string) {
    super(`${operationId} is marked x-idempotency: required; pass an idempotencyKey`);
    this.name = 'MissingIdempotencyKeyError';
  }
}

export function createApi({
  baseUrl,
  language,
  tokens,
  fetch = globalThis.fetch,
  operations = OPERATIONS,
}: ApiOptions) {
  async function request<M extends HttpMethod, P extends PathsFor<M>>(
    method: M,
    path: P,
    ...[init]: [RequestBodyOf<P, M>] extends [never] ? [init?: Init<M, P>] : [init: Init<M, P>]
  ): Promise<ResponseBodyOf<P, M>> {
    const operation = operations.find((op) => op.method === method && op.path === path);
    if (operation?.idempotency === 'required' && !init?.idempotencyKey) {
      throw new MissingIdempotencyKeyError(operation.operationId);
    }

    const requestId = crypto.randomUUID();
    const send = (token: string | null) =>
      createClient({
        baseUrl,
        language,
        getAccessToken: () => token,
        fetch: (input, options) => {
          const headers = new Headers(options?.headers);
          headers.set('X-Request-Id', requestId);
          // Lets the server correct events from a device whose clock is wrong (API Contract §1).
          headers.set('X-Device-Time', new Date().toISOString());
          if (init?.breakGlass) headers.set(BREAK_GLASS_HEADER, init.breakGlass);
          return fetch(input, { ...options, headers });
        },
      }).request(method, path, init as Init<M, P>);

    // Sign-in and refresh are public: their 401 is an answer, not an expired session.
    const needsSession = operation?.permissionCode !== 'public';
    let token = tokens.get();
    if (needsSession && token === null) token = await tokens.refresh(null);
    let result = await send(token);

    if (needsSession && token !== null && !result.ok && result.status === 401) {
      const renewed = await tokens.refresh(token);
      if (renewed) result = await send(renewed);
    }

    if (result.ok) return result.data;
    throw new ApiError(
      { status: result.status, problem: result.problem, requestId },
      'cause' in result ? { cause: result.cause } : undefined,
    );
  }

  return { request };
}

export type Api = ReturnType<typeof createApi>;
