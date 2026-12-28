/**
 * The PIN that keeps a tablet in gate mode (Design §4.1, §11).
 *
 * It belongs to the device: the receptionist chooses it when gate mode starts, so
 * leaving works without a network. It keeps a parent at the counter out of the
 * console. It is not a security boundary: the API authorizes every request.
 */
import { createStore } from 'zustand/vanilla';

export const PIN_LENGTH = 4;
const MAX_MISSES = 5;
const PAUSE_MS = 60_000;
const KEY = 'kf-gate-lock';
const ITERATIONS = 100_000;

interface Stored {
  readonly salt: string;
  readonly hash: string;
  /** On while the tablet is in gate mode. */
  readonly locked: boolean;
  readonly misses: number;
  /** No more tries before this time. */
  readonly pausedUntil: number;
}

export interface GateLock {
  /** False until the browser has read it: the server cannot know. */
  readonly known: boolean;
  readonly hasPin: boolean;
  readonly locked: boolean;
}

export type UnlockResult = 'ok' | 'wrong' | 'paused';

export const gateLock = createStore<GateLock>(() => ({
  known: false,
  hasPin: false,
  locked: false,
}));

function read(): Stored | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null;
  } catch {
    return null;
  }
}

const publish = () => {
  const stored = read();
  gateLock.setState({ known: true, hasPin: stored !== null, locked: stored?.locked ?? false });
};

function write(next: Stored | null): void {
  if (next) localStorage.setItem(KEY, JSON.stringify(next));
  else localStorage.removeItem(KEY);
  publish();
}

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

async function digest(pin: string, salt: string): Promise<string> {
  const encode = (text: string) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey('raw', encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encode(salt), iterations: ITERATIONS },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}

/** Follows other tabs. Returns the function that stops. */
export function watchGateLock(): () => void {
  publish();
  const changed = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) publish();
  };
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
}

/** Sets the PIN and starts gate mode. */
export async function lockWithNewPin(pin: string): Promise<void> {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  write({ salt, hash: await digest(pin, salt), locked: true, misses: 0, pausedUntil: 0 });
}

/** Starts gate mode with the PIN this device already has. */
export function lockAgain(): void {
  const stored = read();
  if (stored) write({ ...stored, locked: true });
}

/** Guessing is slowed down: after five misses the pad rests for a minute. */
export async function unlock(pin: string, now: number = Date.now()): Promise<UnlockResult> {
  const stored = read();
  if (!stored) return 'ok';
  if (now < stored.pausedUntil) return 'paused';
  if ((await digest(pin, stored.salt)) === stored.hash) {
    write({ ...stored, locked: false, misses: 0, pausedUntil: 0 });
    return 'ok';
  }
  const misses = stored.misses + 1;
  const paused = misses >= MAX_MISSES;
  write({ ...stored, misses: paused ? 0 : misses, pausedUntil: paused ? now + PAUSE_MS : 0 });
  return paused ? 'paused' : 'wrong';
}

/** After a password sign-in, or when someone else takes the device. */
export const forgetGateLock = (): void => write(null);
