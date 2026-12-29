/**
 * Codes of an authenticator app (RFC 6238, with the values every app assumes: SHA-1, six
 * digits, thirty seconds), and the recovery codes for the day the phone is gone.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const STEP_SECONDS = 30;
/** One step early or late, for a clock that is off and a person who types slowly. */
const DRIFT_STEPS = 1;
/** The length of the hash, which RFC 4226 recommends. */
const SECRET_BYTES = 20;
const ISSUER = 'KinderFlow';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let text = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    for (; bits >= 5; bits -= 5) text += BASE32[(value >>> (bits - 5)) & 31];
    value &= (1 << bits) - 1;
  }
  return bits > 0 ? text + BASE32[(value << (5 - bits)) & 31] : text;
}

function fromBase32(text: string): Buffer {
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const letter of text) {
    value = (value << 5) | BASE32.indexOf(letter);
    bits += 5;
    if (bits < 8) continue;
    bits -= 8;
    bytes.push(value >>> bits);
    value &= (1 << bits) - 1;
  }
  return Buffer.from(bytes);
}

export const newSecret = (): string => base32(randomBytes(SECRET_BYTES));

/** What the QR code holds. */
export function otpauthUrl(secret: string, email: string): string {
  const label = `${ISSUER}:${encodeURIComponent(email)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${ISSUER}`;
}

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  const number = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(number).padStart(6, '0');
}

/**
 * The time step that a code belongs to, or null. A step that was used, or one before it, is
 * refused: whoever watched the code being typed cannot type it again.
 */
export function stepOf(
  secret: string,
  code: string,
  { now, lastUsed }: { readonly now: Date; readonly lastUsed: bigint | null },
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now.getTime() / 1000 / STEP_SECONDS);
  for (let step = current - DRIFT_STEPS; step <= current + DRIFT_STEPS; step += 1) {
    if (lastUsed !== null && BigInt(step) <= lastUsed) continue;
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code))) return step;
  }
  return null;
}

const RECOVERY_CODES = 10;
/** 80 bits, so that a plain hash of it is enough. */
const RECOVERY_BYTES = 10;

/** `ABCD-EFGH-IJKL-MNOP` */
export const newRecoveryCodes = (): string[] =>
  Array.from({ length: RECOVERY_CODES }, () =>
    base32(randomBytes(RECOVERY_BYTES)).match(/.{4}/g)!.join('-'),
  );

/** People leave out the hyphens, add spaces and type small letters. */
export const compactCode = (typed: string): string => typed.replace(/[\s-]/g, '').toUpperCase();

export const recoveryHash = (code: string): string =>
  createHash('sha256').update(compactCode(code)).digest('hex');
