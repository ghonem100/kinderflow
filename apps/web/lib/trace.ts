/**
 * The trace id an error boundary shows (Design §16).
 *
 * Next.js strips server errors down to `digest` before they reach the browser,
 * and keeps a digest that is already set. An error that knows its API trace id
 * therefore carries it as the digest, and the id survives the trip.
 */
export class TracedError extends Error {
  readonly digest: string;

  constructor(message: string, traceId: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'TracedError';
    this.digest = traceId;
  }
}

/** A browser-side error has no digest, so it gets an id that is also logged. */
export const traceIdOf = (error: Error & { digest?: string }): string =>
  error.digest ?? crypto.randomUUID();
