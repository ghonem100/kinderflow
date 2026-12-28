/**
 * The children of one branch, kept on the device so that the gate and the
 * classroom work without a network (API Contract §5, KF-S3-SYNC-006).
 *
 * It holds who may collect each child, the only permitted copy of that list, so
 * it also remembers when it was last confirmed. IndexedDB is the copy that lasts;
 * the store is for rendering. Signing out removes both.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { RosterBranch, RosterChild, RosterToday, SyncState } from './types';

const REFRESH_EVERY_MS = 60_000;
const PHOTOS_AT_ONCE = 6;

export type RosterSurface = 'gate' | 'teacher';

interface Header {
  readonly userId: string;
  readonly branchId: string | null;
  readonly token: string;
  readonly branch: RosterBranch;
  readonly classrooms: SyncState['classrooms'];
  readonly staleAfterMs: number;
  /** This device's clock when the server last answered. */
  readonly confirmedAt: number;
}

interface RosterDb extends DBSchema {
  header: { key: string; value: Header };
  children: { key: string; value: RosterChild };
  photos: { key: string; value: Blob };
}

export interface RosterState {
  /** `empty`: nothing on the device yet. */
  readonly status: 'opening' | 'empty' | 'ready';
  readonly header: Header | null;
  readonly children: ReadonlyMap<string, RosterChild>;
  /** Object URLs by media id. */
  readonly photos: ReadonlyMap<string, string>;
  /** Why the last refresh failed. Null after a good one. */
  readonly error: unknown;
  /** Set when the person works in several branches and this device needs one of them. */
  readonly choices: readonly string[] | null;
}

export interface Roster {
  readonly store: StoreApi<RosterState>;
  /** Asks for what changed. Never rejects. */
  refresh(): Promise<void>;
  /** Answers `choices`. */
  choose(branchId: string): Promise<void>;
  /** Puts events the server accepted on the roster, by child, before the next refresh. */
  applyToday(changes: ReadonlyMap<string, RosterToday>): Promise<void>;
  start(): () => void;
}

export interface RosterOptions {
  readonly surface: RosterSurface;
  readonly currentUser: () => string | null;
  /** The branches this person records in. Null: the server decides, as for a teacher. */
  readonly branches: () => Promise<readonly string[] | null>;
  readonly load: (request: {
    readonly branchId: string | null;
    readonly since: string | null;
  }) => Promise<SyncState>;
  readonly loadPhoto?: (url: string) => Promise<Blob>;
}

const openRoster = (surface: RosterSurface): Promise<IDBPDatabase<RosterDb>> =>
  openDB<RosterDb>(`kf-roster-${surface}`, 1, {
    upgrade: (db) => {
      db.createObjectStore('header');
      db.createObjectStore('children', { keyPath: 'id' });
      db.createObjectStore('photos');
    },
  });

const STORES = ['header', 'children', 'photos'] as const;

/** Forgets the children, whose record holds health alerts, on every surface. */
export async function clearRosters(): Promise<void> {
  await Promise.all(
    (['gate', 'teacher'] as const).map(async (surface) => {
      const db = await openRoster(surface);
      const tx = db.transaction(STORES, 'readwrite');
      await Promise.all([...STORES.map((name) => tx.objectStore(name).clear()), tx.done]);
      db.close();
    }),
  );
}

async function fetchPhoto(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The photo answered ${response.status}`);
  return response.blob();
}

/** True when the list of who may collect a child is too old to trust (GATE-005). */
export function isStale({ header }: RosterState, now: number): boolean {
  if (!header) return true;
  const age = now - header.confirmedAt;
  // A clock that was moved back proves nothing about the list's age.
  return age < 0 || age > header.staleAfterMs;
}

const photosOf = (child: RosterChild): (readonly [string, string])[] =>
  [child, ...child.pickups].flatMap(({ photo_media_id: id, photo_thumb_url: url }) =>
    id && url ? [[id, url] as const] : [],
  );

const photoIds = (children: Iterable<RosterChild>): Set<string> =>
  new Set(
    [...children].flatMap((child) =>
      [child, ...child.pickups].flatMap(({ photo_media_id: id }) => id ?? []),
    ),
  );

export function createRoster({
  surface,
  currentUser,
  branches,
  load,
  loadPhoto = fetchPhoto,
}: RosterOptions): Roster {
  const store = createStore<RosterState>(() => ({
    status: 'opening',
    header: null,
    children: new Map(),
    photos: new Map(),
    error: null,
    choices: null,
  }));

  let opened: Promise<IDBPDatabase<RosterDb>> | undefined;
  const db = () => (opened ??= openRoster(surface));

  /** What the device already has, unless it was another person's. */
  async function restore(): Promise<void> {
    const database = await db();
    const header = await database.get('header', 'current');
    if (!header || header.userId !== currentUser()) {
      const tx = database.transaction(STORES, 'readwrite');
      await Promise.all([...STORES.map((name) => tx.objectStore(name).clear()), tx.done]);
      store.setState({ status: 'empty' });
      return;
    }
    const [children, ids, blobs] = await Promise.all([
      database.getAll('children'),
      database.getAllKeys('photos'),
      database.getAll('photos'),
    ]);
    store.setState({
      status: 'ready',
      header,
      children: new Map(children.map((child) => [child.id, child])),
      photos: new Map(
        blobs.map((blob, index) => [ids[index] ?? '', URL.createObjectURL(blob)] as const),
      ),
    });
  }

  /** Accepted by the server while a refresh was under way, whose answer may be from before. */
  const newer = new Map<string, RosterToday>();

  async function save(state: SyncState, branchId: string | null): Promise<void> {
    const header: Header = {
      userId: currentUser() ?? '',
      branchId,
      token: state.sync_token,
      branch: state.branch,
      classrooms: state.classrooms,
      staleAfterMs: state.pickup_stale_after_minutes * 60_000,
      confirmedAt: Date.now(),
    };
    const children = new Map(state.full ? [] : store.getState().children);
    for (const id of state.removed_child_ids) children.delete(id);
    const received = state.children.map((child) => {
      const today = newer.get(child.id);
      return today ? { ...child, today } : child;
    });
    for (const child of received) children.set(child.id, child);

    const tx = (await db()).transaction(['header', 'children'], 'readwrite');
    const rows = tx.objectStore('children');
    if (state.full) await rows.clear();
    await Promise.all([
      ...state.removed_child_ids.map((id) => rows.delete(id)),
      ...received.map((child) => rows.put(child)),
      // Last, so that a token never claims children that were not saved.
      tx.objectStore('header').put(header, 'current'),
      tx.done,
    ]);
    store.setState({ status: 'ready', header, children, error: null });
  }

  /** Links live for five minutes, so the files themselves are kept. A photo never blocks. */
  async function savePhotos(changed: readonly RosterChild[]): Promise<void> {
    const wanted = photoIds(store.getState().children.values());
    for (const [id, url] of store.getState().photos) {
      if (wanted.has(id)) continue;
      await (await db()).delete('photos', id);
      const photos = new Map(store.getState().photos);
      photos.delete(id);
      store.setState({ photos });
      URL.revokeObjectURL(url);
    }
    const missing = [...new Map(changed.flatMap(photosOf))].filter(
      ([id]) => !store.getState().photos.has(id),
    );
    const next = async (): Promise<void> => {
      for (let photo = missing.shift(); photo; photo = missing.shift()) {
        const [id, url] = photo;
        const blob = await loadPhoto(url).catch(() => null);
        if (!blob) continue;
        await (await db()).put('photos', blob, id);
        store.setState(({ photos }) => ({
          photos: new Map(photos).set(id, URL.createObjectURL(blob)),
        }));
      }
    };
    await Promise.all(Array.from({ length: PHOTOS_AT_ONCE }, next));
  }

  let chosen: string | null = null;
  /** The branch to ask for, or `undefined` when a person must choose first. */
  async function branchToLoad(): Promise<string | null | undefined> {
    const allowed = await branches();
    if (allowed === null) return null;
    const wanted = chosen ?? store.getState().header?.branchId ?? null;
    if (wanted && allowed.includes(wanted)) return wanted;
    if (allowed.length === 1) return allowed[0];
    store.setState({ choices: allowed });
    return undefined;
  }

  let running: Promise<void> | undefined;
  let again = false;

  async function run(): Promise<void> {
    do {
      again = false;
      newer.clear();
      try {
        const branchId = await branchToLoad();
        if (branchId === undefined) return;
        const { header } = store.getState();
        const since = header && header.branchId === branchId ? header.token : null;
        const state = await load({ branchId, since });
        await save(state, branchId);
        void savePhotos(state.children).catch(() => undefined);
      } catch (error) {
        store.setState({ error });
      }
    } while (again);
  }

  function refresh(): Promise<void> {
    if (!navigator.onLine) return Promise.resolve();
    // An answer that is already under way may predate what the caller knows about.
    if (running) again = true;
    return (running ??= run().finally(() => {
      running = undefined;
    }));
  }

  function choose(branchId: string): Promise<void> {
    chosen = branchId;
    store.setState({ choices: null });
    return refresh();
  }

  async function applyToday(changes: ReadonlyMap<string, RosterToday>): Promise<void> {
    if (running) {
      for (const [id, today] of changes) newer.set(id, today);
      // The next answer knows about them.
      again = true;
    }
    const children = new Map(store.getState().children);
    const changed = [...changes].flatMap(([id, today]) => {
      const child = children.get(id);
      return child ? [{ ...child, today }] : [];
    });
    if (changed.length === 0) return;
    for (const child of changed) children.set(child.id, child);
    store.setState({ children });
    const tx = (await db()).transaction('children', 'readwrite');
    await Promise.all([...changed.map((child) => tx.store.put(child)), tx.done]);
  }

  function start() {
    let stopped = false;
    const update = () => void refresh();
    const wake = () => {
      if (document.visibilityState === 'visible') update();
    };
    const timer = setInterval(wake, REFRESH_EVERY_MS);
    window.addEventListener('online', update);
    document.addEventListener('visibilitychange', wake);
    void restore()
      // Storage may be blocked. The roster then lives as long as the page.
      .catch(() => store.setState({ status: 'empty' }))
      .then(() => {
        if (!stopped) update();
      });
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('online', update);
      document.removeEventListener('visibilitychange', wake);
      for (const url of store.getState().photos.values()) URL.revokeObjectURL(url);
      store.setState({ photos: new Map() });
    };
  }

  return { store, refresh, choose, applyToday, start };
}
