/**
 * Small values that a client keeps for us and gives back unread, such as "what I have
 * until now". Signed and not encrypted: put nothing in them that the client may not know.
 */
import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';

@Injectable()
export class SignedTokens {
  private readonly key: Buffer;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const secret = config.jwt.privateKeyPem ?? randomBytes(32);
    this.key = Buffer.from(hkdfSync('sha256', secret, '', 'kf-signed-token', 32));
  }

  /** `kind` keeps a token of one use from working in another. */
  seal(kind: string, value: object): string {
    const text = Buffer.from(JSON.stringify(value));
    return `${text.toString('base64url')}.${this.mac(kind, text).toString('base64url')}`;
  }

  /** Null for anything that this server did not make for this `kind`. */
  open<T extends object>(kind: string, token: string): T | null {
    const [text = '', mac = ''] = token.split('.').map((part) => Buffer.from(part, 'base64url'));
    const bytes = Buffer.from(text);
    const given = Buffer.from(mac);
    if (given.length !== 32 || !timingSafeEqual(given, this.mac(kind, bytes))) return null;
    return JSON.parse(bytes.toString()) as T;
  }

  private mac(kind: string, text: Buffer): Buffer {
    return createHmac('sha256', this.key).update(`${kind}|`).update(text).digest();
  }
}
