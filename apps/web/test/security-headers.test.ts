import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { contentSecurityPolicy, TOAST_STYLE } from '../lib/security-headers';

const policy = (options = {}) =>
  contentSecurityPolicy({ nonce: 'abc', mediaOrigin: undefined, development: false, ...options });

describe('content security policy (KF-S7-QA-004)', () => {
  test('no script without the nonce, no frame around it', () => {
    const scripts = /script-src ([^;]*)/.exec(policy())![1];
    expect(scripts).toBe("'self' 'nonce-abc' 'strict-dynamic'");
    expect(policy()).toContain("frame-ancestors 'none'");
    expect(policy()).not.toContain('unsafe-eval');
  });

  test('only the origin of the setting gets in', () => {
    const it = policy({ mediaOrigin: 'https://media.test/bucket;script-src *' });
    expect(it).toContain("img-src 'self' blob: data: https://media.test;");
    expect(it).toContain("connect-src 'self' https://media.test;");
    expect(it).not.toContain('script-src *');
  });

  test('the style of the toasts is the one that is allowed', () => {
    const ui = createRequire(
      path.resolve(import.meta.dirname, '../../../packages/ui/package.json'),
    );
    const code = readFileSync(ui.resolve('sonner'), 'utf8');
    const css = JSON.parse(/^__insertCSS\((".*")\);?$/m.exec(code)![1]!) as string;
    const hash = createHash('sha256').update(css).digest('base64');
    expect(TOAST_STYLE).toBe(`'sha256-${hash}'`);
  });
});
