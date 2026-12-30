import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearRosters, createRoster, isStale, type RosterOptions } from '@/lib/attendance/roster';
import { childIdFrom, searchChildren } from '@/lib/attendance/search';
import type { RosterChild, SyncState } from '@/lib/attendance/types';
import { childNow, fromLocalInput, mayCollect, toLocalInput } from '@/lib/attendance/view';
import type { QueuedEvent } from '@/lib/offline/queue';

const NOON = Date.parse('2026-12-28T10:00:00Z');
const CAIRO = 'Africa/Cairo';
const ID = '0198f2c4-7d1e-7abc-8def-0000000000c1';

const child = (id: string, ar = 'ليلى أحمد', en = 'Layla Ahmed'): RosterChild => ({
  id,
  name: { ar, en },
  classroom_id: null,
  alerts: [],
  photo_media_id: null,
  photo_thumb_url: null,
  today: { state: 'absent', last_event: null },
  pickups: [],
});

const state = (extra: Partial<SyncState> = {}): SyncState => ({
  sync_token: 't1',
  full: true,
  generated_at: new Date(NOON).toISOString(),
  pickup_stale_after_minutes: 60,
  branch: {
    id: 'b1',
    name: { ar: 'المعادي', en: 'Maadi' },
    timezone: CAIRO,
    closing_time: '16:00',
    late_pickup_grace_minutes: 15,
    phone: null,
  },
  classrooms: [],
  children: [],
  removed_child_ids: [],
  ...extra,
});

let user = 'u1';
let stop = () => {};
function open(load: RosterOptions['load'], branches: readonly string[] | null = ['b1']) {
  const roster = createRoster({
    surface: 'gate',
    currentUser: () => user,
    branches: () => Promise.resolve(branches),
    load,
  });
  stop = roster.start();
  return roster;
}

afterEach(async () => {
  stop();
  user = 'u1';
  vi.restoreAllMocks();
  await clearRosters();
});

describe('roster', () => {
  it('keeps an accepted event when an answer from before it arrives later', async () => {
    let arrive: (state: SyncState) => void = () => {};
    const today: RosterChild['today'] = {
      state: 'present',
      last_event: { event_id: 'e1', direction: 'CHECK_IN', occurred_at: new Date().toISOString() },
    };
    const load = vi
      .fn<RosterOptions['load']>()
      .mockResolvedValueOnce(state({ children: [child('1')] }))
      .mockImplementationOnce(() => new Promise((resolve) => (arrive = resolve)))
      .mockResolvedValue(state({ children: [{ ...child('1'), today }] }));
    const roster = open(load);
    await vi.waitFor(() => expect(roster.store.getState().status).toBe('ready'));
    const seen: (string | undefined)[] = [];
    const done = roster.refresh();
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await roster.applyToday(new Map([['1', today]]));
    roster.store.subscribe(({ children }) => seen.push(children.get('1')?.today.state));
    arrive(state({ children: [child('1')] }));
    await done;
    expect(load).toHaveBeenCalledTimes(3);
    expect(new Set(seen)).toEqual(new Set(['present']));
  });

  it('asks for changes since the last answer and merges them', async () => {
    const load = vi
      .fn<RosterOptions['load']>()
      .mockResolvedValueOnce(state({ children: [child('1'), child('2')] }))
      .mockResolvedValue(
        state({
          sync_token: 't2',
          full: false,
          children: [child('3')],
          removed_child_ids: ['1'],
        }),
      );
    const roster = open(load);
    await vi.waitFor(() => expect(roster.store.getState().children.size).toBe(2));
    await roster.refresh();
    expect(load.mock.calls).toEqual([
      [{ branchId: 'b1', since: null }],
      [{ branchId: 'b1', since: 't1' }],
    ]);
    expect([...roster.store.getState().children.keys()]).toEqual(['2', '3']);

    // A full answer replaces everything.
    load.mockResolvedValue(state({ children: [child('9')] }));
    await roster.refresh();
    expect([...roster.store.getState().children.keys()]).toEqual(['9']);
  });

  it('opens from the device without a network, but only for the same person', async () => {
    const first = open(() => Promise.resolve(state({ children: [child('1')] })));
    await vi.waitFor(() => expect(first.store.getState().status).toBe('ready'));
    stop();

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const offline = vi.fn<RosterOptions['load']>();
    const again = open(offline);
    await vi.waitFor(() => expect(again.store.getState().children.size).toBe(1));
    stop();
    user = 'u2';
    const other = open(offline);
    await vi.waitFor(() => expect(other.store.getState().status).toBe('empty'));
    expect(offline).not.toHaveBeenCalled();
  });

  it('keeps the old list when a refresh fails', async () => {
    const load = vi
      .fn<RosterOptions['load']>()
      .mockResolvedValueOnce(state({ children: [child('1')] }))
      .mockRejectedValue(new Error('503'));
    const roster = open(load);
    await vi.waitFor(() => expect(roster.store.getState().status).toBe('ready'));
    await roster.refresh();
    expect(roster.store.getState()).toMatchObject({ status: 'ready', error: expect.any(Error) });
    expect(roster.store.getState().children.size).toBe(1);
  });

  it('asks which branch when there are several, and starts over in another one', async () => {
    const load = vi.fn<RosterOptions['load']>(() => Promise.resolve(state()));
    const roster = open(load, ['b1', 'b2']);
    await vi.waitFor(() => expect(roster.store.getState().choices).toEqual(['b1', 'b2']));
    expect(load).not.toHaveBeenCalled();
    await roster.choose('b2');
    await roster.choose('b1');
    expect(load.mock.calls).toEqual([
      [{ branchId: 'b2', since: null }],
      [{ branchId: 'b1', since: null }],
    ]);
  });

  it('is stale after the limit, and when the clock was moved back', async () => {
    const roster = open(() => Promise.resolve(state()));
    await vi.waitFor(() => expect(roster.store.getState().status).toBe('ready'));
    const now = Date.now();
    expect(isStale(roster.store.getState(), now + 59 * 60_000)).toBe(false);
    expect(isStale(roster.store.getState(), now + 61 * 60_000)).toBe(true);
    expect(isStale(roster.store.getState(), now - 60 * 60_000)).toBe(true);
  });
});

describe('what a child is doing now', () => {
  const event = (extra: Partial<QueuedEvent> = {}): QueuedEvent => ({
    seq: 1,
    clientEventId: 'e1',
    deviceRecordedAt: new Date(NOON).toISOString(),
    userId: 'u1',
    endpoint: 'attendance-events',
    payload: { child_id: '1', direction: 'CHECK_IN' },
    status: 'queued',
    batch: null,
    code: null,
    ...extra,
  });
  const now = (events: QueuedEvent[], today: RosterChild['today'] = child('1').today) =>
    childNow({ ...child('1'), today }, events, CAIRO, NOON);

  it('counts what waits on this device', () => {
    expect(now([event()])).toMatchObject({ state: 'present', waiting: true });
    expect(
      now([event(), event({ payload: { child_id: '1', direction: 'CHECK_OUT' } })]).state,
    ).toBe('left');
  });

  it('ignores refused attempts, answered events, other children and other days', () => {
    const none = [
      event({ payload: { child_id: '1', direction: 'CHECK_OUT', blocked_at_gate: true } }),
      event({ status: 'review' }),
      event({ payload: { child_id: '2', direction: 'CHECK_IN' } }),
      event({ deviceRecordedAt: '2026-12-27T10:00:00Z' }),
    ];
    expect(now(none)).toEqual({ state: 'absent', at: null, waiting: false });
  });

  it("does not show yesterday's state after a night offline", () => {
    const last_event = {
      event_id: 'x',
      direction: 'CHECK_IN',
      occurred_at: '2026-12-27T10:00:00Z',
    } as const;
    expect(now([], { state: 'present', last_event }).state).toBe('absent');
  });

  it('keeps a child of the evening here until the day ends at 03:00', () => {
    const at = (time: string) => Date.parse(`2026-12-28T${time}:00+02:00`);
    const came = {
      event_id: 'x',
      direction: 'CHECK_IN',
      occurred_at: '2026-12-27T10:00:00Z',
    } as const;
    const left = { ...came, direction: 'CHECK_OUT' } as const;
    const stateAt = (time: string, today: RosterChild['today'], events: QueuedEvent[] = []) =>
      childNow({ ...child('1'), today }, events, CAIRO, at(time)).state;
    const here = { state: 'present', last_event: came } as const;
    expect(stateAt('00:10', here)).toBe('present');
    expect(stateAt('02:59', here)).toBe('present');
    expect(stateAt('03:00', here)).toBe('absent');
    // Who left before midnight is not a child who left today.
    expect(stateAt('00:10', { state: 'left', last_event: left })).toBe('absent');

    const arrival = event({ deviceRecordedAt: came.occurred_at });
    const out = (deviceRecordedAt: string) =>
      event({ deviceRecordedAt, payload: { child_id: '1', direction: 'CHECK_OUT' } });
    const nobody = child('1').today;
    expect(stateAt('00:10', nobody, [arrival])).toBe('present');
    expect(stateAt('00:10', nobody, [arrival, out('2026-12-27T20:00:00Z')])).toBe('absent');
    expect(stateAt('00:10', here, [out('2026-12-27T22:05:00Z')])).toBe('left');
    expect(stateAt('10:00', here, [arrival])).toBe('absent');
  });

  it('lets a person collect up to and including the last day', () => {
    const person = (valid_until: string | null, status: 'active' | 'pending_approval' = 'active') =>
      mayCollect({ status, valid_until } as RosterChild['pickups'][number], CAIRO, NOON);
    expect(person(null)).toBe(true);
    expect(person('2026-12-28')).toBe(true);
    expect(person('2026-12-27')).toBe(false);
    expect(person(null, 'pending_approval')).toBe(false);
  });
});

describe('search', () => {
  const rows = [child('1'), child('2', 'أحمد عيسى', 'Ahmed Eissa'), child('3', 'فاطمة', 'Fatma')];
  const found = (query: string) => searchChildren(rows, query, 'ar').map(({ id }) => id);

  it('matches the start of any word, in both languages and all common spellings', () => {
    expect(found('احمد')).toEqual(['2', '1']);
    expect(found('أَحمد ليلي')).toEqual(['1']);
    expect(found('فاطمه')).toEqual(['3']);
    expect(found('EIS')).toEqual(['2']);
    expect(found('حمد')).toEqual([]);
    expect(found('ا')).toEqual([]);
  });

  it('reads only our own codes', () => {
    expect(childIdFrom(` KF1:${ID.toUpperCase()}\n`)).toBe(ID);
    expect(childIdFrom(ID)).toBeNull();
    expect(childIdFrom('https://example.com')).toBeNull();
  });
});

it('a time on the nursery clock survives the way to a moment and back', () => {
  expect(toLocalInput('2026-12-20T12:05:00Z', 'Africa/Cairo')).toBe('2026-12-20T14:05');
  expect(fromLocalInput('2026-12-20T14:05', 'Africa/Cairo')).toBe('2026-12-20T12:05:00.000Z');
  // Summer time in Egypt is an hour further ahead.
  expect(fromLocalInput('2026-07-01T14:05', 'Africa/Cairo')).toBe('2026-07-01T11:05:00.000Z');
  // The morning after the clocks changed: the first guess is still on the old offset.
  expect(fromLocalInput('2026-04-24T01:30', 'Africa/Cairo')).toBe('2026-04-23T22:30:00.000Z');
  expect(fromLocalInput('', 'Africa/Cairo')).toBe('');
});
