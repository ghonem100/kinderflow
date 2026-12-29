import { beforeEach, describe, expect, it } from 'vitest';
import { PRESETS, QUICK_TYPES, emptyDraft, mealAt, payloadOf } from '@/lib/activity/entry';
import { endNaps, isForgotten, naps, restoreNaps, startNaps } from '@/lib/activity/naps';

describe('payloadOf', () => {
  it('is incomplete until the one choice is made', () => {
    for (const type of QUICK_TYPES) expect(payloadOf(emptyDraft(type, 'LUNCH'))).toBeNull();
  });

  it('builds one payload for each type', () => {
    const draft = emptyDraft('MEAL', 'LUNCH');
    expect(payloadOf({ ...draft, preset: 'MOST' })).toEqual({
      meal: 'LUNCH',
      amount_eaten: 'MOST',
    });
    expect(payloadOf({ ...draft, preset: 'ALL', text: ' رز ' })).toMatchObject({ items: 'رز' });
    expect(payloadOf({ ...draft, type: 'DIAPER', preset: 'WET' })).toEqual({ kind: 'WET' });
    expect(payloadOf({ ...draft, type: 'MOOD', preset: 'HAPPY' })).toEqual({ mood: 'HAPPY' });
    expect(payloadOf({ ...draft, type: 'LEARNING', preset: 'ART' })).toEqual({ area: 'ART' });
    expect(payloadOf({ ...draft, type: 'NOTE', text: '  ' })).toBeNull();
    expect(payloadOf({ ...draft, type: 'NOTE', text: 'نص' })).toEqual({ text: 'نص' });
  });

  it('suggests the meal of the hour', () => {
    expect(['08:00', '10:30', '13:59', '14:30'].map(mealAt)).toEqual([
      'BREAKFAST',
      'LUNCH',
      'LUNCH',
      'SNACK',
    ]);
  });

  it('has no preset name twice, because the labels share one list', () => {
    const all = Object.values(PRESETS).flat();
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('naps', () => {
  beforeEach(() => endNaps(naps.getState().map(({ childId }) => childId)));

  it('keeps the first start, and survives in storage', () => {
    startNaps(['1', '2'], '2026-12-29T10:00:00.000Z');
    startNaps(['1', '3'], '2026-12-29T11:00:00.000Z');
    expect(naps.getState().map(({ startedAt }) => startedAt.slice(11, 13))).toEqual([
      '10',
      '10',
      '11',
    ]);
    expect(JSON.parse(localStorage.getItem('kf-naps') ?? '[]')).toEqual(naps.getState());
  });

  it('puts back what an undo needs', () => {
    startNaps(['1'], '2026-12-29T10:00:00.000Z');
    const [nap] = naps.getState();
    endNaps(['1']);
    expect(naps.getState()).toEqual([]);
    restoreNaps([nap!]);
    expect(naps.getState()).toEqual([nap]);
  });

  it('knows a nap that nobody ended, by the nursery’s day', () => {
    const nap = { childId: '1', startedAt: '2026-12-28T21:30:00.000Z' };
    const now = Date.parse('2026-12-28T22:30:00.000Z');
    expect(isForgotten(nap, 'Etc/UTC', now)).toBe(false);
    expect(isForgotten(nap, 'Africa/Cairo', now)).toBe(true);
  });
});
