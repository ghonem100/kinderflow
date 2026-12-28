import { beforeEach, describe, expect, it } from 'vitest';
import {
  forgetGateLock,
  gateLock,
  lockAgain,
  lockWithNewPin,
  unlock,
  watchGateLock,
} from '@/lib/gate/lock';

const MINUTE = 60_000;

beforeEach(() => {
  localStorage.clear();
  watchGateLock()();
});

describe('gate lock', () => {
  it('locks with a PIN and opens only with the same one', async () => {
    expect(gateLock.getState()).toEqual({ known: true, hasPin: false, locked: false });
    await lockWithNewPin('4821');
    expect(gateLock.getState()).toEqual({ known: true, hasPin: true, locked: true });
    expect(await unlock('0000')).toBe('wrong');
    expect(gateLock.getState().locked).toBe(true);
    expect(await unlock('4821')).toBe('ok');
    expect(gateLock.getState()).toEqual({ known: true, hasPin: true, locked: false });
    lockAgain();
    expect(gateLock.getState().locked).toBe(true);
  });

  it('does not store the PIN itself', async () => {
    await lockWithNewPin('4821');
    expect(JSON.stringify({ ...localStorage })).not.toContain('"4821"');
  });

  it('rests for a minute after five misses, also for the right PIN', async () => {
    await lockWithNewPin('4821');
    const now = Date.now();
    for (const expected of ['wrong', 'wrong', 'wrong', 'wrong', 'paused']) {
      expect(await unlock('1111', now)).toBe(expected);
    }
    expect(await unlock('4821', now + MINUTE - 1)).toBe('paused');
    expect(await unlock('4821', now + MINUTE)).toBe('ok');
  });

  it('is gone when the device changes hands', async () => {
    await lockWithNewPin('4821');
    forgetGateLock();
    expect(gateLock.getState()).toMatchObject({ hasPin: false, locked: false });
  });
});
