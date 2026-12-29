/**
 * Naps under way. The API takes a nap when it has ended, with both times, so the
 * start stays on this device until then. It outlives a reload and a sign-out,
 * like the write queue: it is somebody's work.
 */
import { createStore } from 'zustand/vanilla';
import { dayIn } from '../attendance/view';

const KEY = 'kf-naps';

export interface Nap {
  readonly childId: string;
  readonly startedAt: string;
}

function read(): readonly Nap[] {
  if (typeof window === 'undefined') return [];
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Nap[]).filter(
      ({ childId, startedAt }) => childId && !Number.isNaN(Date.parse(startedAt)),
    );
  } catch {
    return [];
  }
}

export const naps = createStore<readonly Nap[]>(read);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', ({ key }) => {
    if (key === KEY) naps.setState(read(), true);
  });
}

function save(next: readonly Nap[]): void {
  naps.setState(next, true);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage may be blocked. The naps then live as long as the page.
  }
}

/** A child who already sleeps keeps the first time. */
export function startNaps(childIds: readonly string[], startedAt: string): void {
  const sleeping = new Set(naps.getState().map(({ childId }) => childId));
  save([
    ...naps.getState(),
    ...childIds.filter((id) => !sleeping.has(id)).map((childId) => ({ childId, startedAt })),
  ]);
}

export function endNaps(childIds: readonly string[]): void {
  save(naps.getState().filter(({ childId }) => !childIds.includes(childId)));
}

export function restoreNaps(ended: readonly Nap[]): void {
  endNaps(ended.map(({ childId }) => childId));
  save([...naps.getState(), ...ended]);
}

/** Nobody ended it on the day it started, so when the child woke is not known. */
export const isForgotten = (
  { startedAt }: Nap,
  timeZone: string,
  now: number = Date.now(),
): boolean => dayIn(timeZone, startedAt) !== dayIn(timeZone, now);
