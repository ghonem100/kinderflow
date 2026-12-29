/**
 * What the browser may do with a page of ours (KF-S7-QA-004, Blueprint §10).
 *
 * A script runs only with the nonce of its response, so one that got into a page does nothing.
 * Style attributes stay allowed: React writes them for positions and widths, and they cannot
 * run code. A <style> element needs the nonce too.
 */
interface Options {
  readonly nonce: string;
  /** Where photos and documents are stored: read by <img>, written by `fetch`. */
  readonly mediaOrigin: string | undefined;
  readonly development: boolean;
}

/**
 * The toast library adds this one <style> when it loads, and takes no nonce. The hash is that of
 * its text: a new version fails test/security-headers.test.ts, which says the new one.
 */
export const TOAST_STYLE = "'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY='";

/** An empty <style>: the same library adds the element first and its text after. */
const EMPTY_STYLE = "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='";

export function contentSecurityPolicy({ nonce, mediaOrigin, development }: Options): string {
  // Only the origin, so that a path or a stray `;` in the setting cannot change the policy.
  const media = mediaOrigin ? [new URL(mediaOrigin).origin] : [];
  const directives: Record<string, readonly string[]> = {
    'default-src': ["'self'"],
    // The development server compiles in the browser.
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    'style-src': [
      "'self'",
      ...(development ? ["'unsafe-inline'"] : [`'nonce-${nonce}'`, TOAST_STYLE, EMPTY_STYLE]),
    ],
    'style-src-attr': ["'unsafe-inline'"],
    'img-src': ["'self'", 'blob:', 'data:', ...media],
    'media-src': ["'self'", 'blob:', ...media],
    'connect-src': ["'self'", ...media, ...(development ? ['ws:'] : [])],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'self'"],
    'frame-src': ["'none'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}

/** The same for every response. The gate's scanner needs the camera; nothing needs the rest. */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  // Ignored over plain HTTP, so it does no harm in development.
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), geolocation=(), microphone=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
