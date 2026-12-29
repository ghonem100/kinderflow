/** A stand-in for branches, classrooms, staff and the plan, with the rules the screens react to. */
import type { components } from '@kf/contracts';
import type { BrowserContext, Route } from '@playwright/test';
import { fakeInbox } from './inbox-api';
import { USER_ID, problem } from './support';

type Schemas = components['schemas'];
type Row = { id: string; version: number };

const at = '2026-12-01T08:00:00Z';
const stamps = { version: 1, created_at: at, updated_at: at };
const id = (kind: string, n: number) =>
  `0198f2c4-7d1e-7abc-8def-00000000${kind}${String(n).padStart(3, '0')}`;

export const NASR = id('b', 1);
export const MAADI = id('b', 2);
export const SPARROWS = id('c', 1);
export const BEES = id('c', 2);
export const HODA = id('a', 1);
export const SAMEH = id('a', 2);
export const NEW = id('a', 3);

const branch = (key: string, ar: string, en: string): Schemas['Branch'] => ({
  id: key,
  name: { ar, en },
  status: 'ACTIVE',
  address: '12 شارع مكرم عبيد',
  phone: '+20222712345',
  location: null,
  timezone: 'Africa/Cairo',
  closing_time: '16:00',
  late_pickup_grace_minutes: 15,
  ...stamps,
});
const room = (
  key: string,
  branch_id: string,
  ar: string,
  en: string,
  more: Partial<Schemas['Classroom']> = {},
): Schemas['Classroom'] => ({
  id: key,
  branch_id,
  name: { ar, en },
  status: 'ACTIVE',
  capacity: 20,
  age_range: { min_months: 24, max_months: 42 },
  ...stamps,
  ...more,
});
const role = (
  n: number,
  code: string,
  place: { branch_id?: string; classroom_id?: string } = {},
): Schemas['RoleAssignment'] => ({
  id: id('d', n),
  role: code,
  scope: place.classroom_id ? 'classroom' : place.branch_id ? 'branch' : 'tenant',
  branch_id: place.branch_id ?? null,
  classroom_id: place.classroom_id ?? null,
});
const user = (
  key: string,
  display_name: string,
  email: string,
  roles: Schemas['RoleAssignment'][],
  more: Partial<Schemas['User']> = {},
): Schemas['User'] => ({
  id: key,
  email,
  display_name,
  phone: null,
  locale: null,
  status: 'ACTIVE',
  roles,
  last_login_at: '2026-12-28T06:30:00Z',
  invitation_expires_at: null,
  ...stamps,
  ...more,
});

export const defaults = () => ({
  branches: [branch(NASR, 'مدينة نصر', 'Nasr City'), branch(MAADI, 'المعادي', 'Maadi')],
  classrooms: [
    room(SPARROWS, NASR, 'العصافير', 'Sparrows'),
    room(BEES, NASR, 'النحل', 'Bees', { status: 'DRAFT', capacity: 12 }),
  ],
  users: [
    user(USER_ID, 'منى صالح', 'mona@example.com', [role(1, 'OWNER')]),
    user(HODA, 'هدى سمير', 'hoda@example.com', [role(2, 'TEACHER', { classroom_id: SPARROWS })]),
    user(SAMEH, 'سامح علي', 'sameh@example.com', [
      role(3, 'BRANCH_MANAGER', { branch_id: NASR }),
      role(4, 'ACCOUNTANT'),
    ]),
    user(NEW, 'سارة نبيل', 'sara@example.com', [role(5, 'RECEPTIONIST', { branch_id: NASR })], {
      status: 'INVITED',
      last_login_at: null,
      invitation_expires_at: '2026-12-02T08:00:00Z',
    }),
  ],
  sessions: [
    {
      id: id('e', 1),
      device: 'Chrome on Android',
      ip: '192.0.2.10',
      signed_in_at: at,
      last_used_at: at,
      expires_at: '2027-01-30T08:00:00Z',
      current: false,
    },
  ] as Schemas['UserSession'][],
  subscription: {
    plan: 'MEDIUM',
    starts_at: at,
    ends_at: null,
    limits: { max_children: 100, storage_gb: 50, ai_tokens_daily: null },
    usage: { children: 95, storage_bytes: 3 * 1024 ** 3, ai_tokens_today: null },
  } as Schemas['Subscription'],
});

export interface Write {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

export async function fakePlaces(
  context: BrowserContext,
  { manager = false, data = defaults() } = {},
) {
  const api = { data, writes: [] as Write[], children: 1 };
  await fakeInbox(context);
  const roster = (key: string): Schemas['ClassroomRoster'] => ({
    classroom_id: key,
    capacity: data.classrooms.find((row) => row.id === key)!.capacity,
    staff: data.users
      .filter(({ roles }) => roles.some(({ classroom_id }) => classroom_id === key))
      .map(({ id: user_id, display_name }) => ({ user_id, display_name, role: 'TEACHER' })),
    children:
      key === SPARROWS && api.children > 0
        ? [
            {
              child_id: id('f', 1),
              name: { ar: 'ليلى أحمد', en: 'Layla Ahmed' },
              date_of_birth: '2024-02-05',
              photo_media_id: null,
              photo_thumb_url: null,
              alerts: [{ id: id('f', 2), category: 'ALLERGY', summary: 'فول سوداني' }],
            },
          ]
        : [],
    ratio: { children_present: api.children, staff_assigned: 1 },
  });
  const page = (rows: readonly object[]) => ({
    json: { data: rows, meta: { limit: 100, next_cursor: null } },
  });
  const one = (row: object | undefined) =>
    row ? { json: { data: row } } : problem(404, 'RESOURCE_NOT_FOUND');

  const answer = (route: Route): Parameters<Route['fulfill']>[0] | null => {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const [, root = '', key, part, last] = path.split('/');
    const body = (request.postDataJSON() ?? {}) as Record<string, never>;
    if (method !== 'GET') api.writes.push({ method, path, body: request.postDataJSON() });
    const stale = (row: Row) => request.headers()['if-match'] !== `"${row.version}"`;
    const change = <T extends Row>(row: T, changes: Partial<T>) => {
      Object.assign(row, changes, { version: row.version + 1 });
      return one(row);
    };
    switch (root) {
      case 'subscription':
        return one(data.subscription);
      case 'ai':
        return one({ tokens_daily_limit: null, tokens_used_today: 1200, days: [], resets_at: at });
      case 'roles':
        return one(
          ['OWNER', 'BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST', 'TEACHER'].map((code) => ({
            role: code,
            scope: 'tenant',
            permissions: [],
            assignable: !manager || ['RECEPTIONIST', 'TEACHER'].includes(code),
          })),
        );
      case 'branches':
      case 'classrooms': {
        const rows: (Schemas['Branch'] | Schemas['Classroom'])[] = data[root];
        if (method === 'POST' && !key) {
          const added = {
            ...rows[0]!,
            ...stamps,
            status: 'ACTIVE',
            ...body,
            id: id('9', rows.length),
          };
          rows.push(added as (typeof rows)[number]);
          return one(added);
        }
        if (!key) return page(manager && root === 'branches' ? rows.slice(0, 1) : rows);
        const row = rows.find((entry) => entry.id === key);
        if (!row) return one(undefined);
        if (part === 'roster') return one(roster(key));
        if (method === 'GET') return one(row);
        if (stale(row)) return problem(409, 'VERSION_CONFLICT');
        if (part !== 'archive') return change(row, body);
        if (root === 'classrooms' && key === SPARROWS && api.children > 0) {
          return problem(422, 'CLASSROOM_HAS_CHILDREN');
        }
        return change(row, { status: 'ARCHIVED' });
      }
      case 'users': {
        if (!key) return page(data.users);
        if (key === 'invite') {
          const { email, display_name, role: code, branch_id, classroom_id } = body;
          const known = data.users.find((row) => row.email === email);
          if (known && known.status !== 'INVITED') return problem(409, 'DUPLICATE_RESOURCE');
          const invited = {
            status: 'INVITED' as const,
            last_login_at: null,
            invitation_expires_at: '2099-01-01T08:00:00Z',
          };
          if (known) return change(known, invited);
          const roles = [role(20, code!, { branch_id: branch_id!, classroom_id: classroom_id! })];
          const added = user(id('a', 9), display_name!, email!, roles, invited);
          data.users.push(added);
          return one(added);
        }
        const row = data.users.find((entry) => entry.id === key);
        if (!row) return one(undefined);
        const lastOwner =
          row.roles.some(({ role: code }) => code === 'OWNER') &&
          problem(409, 'STATE_TRANSITION_INVALID');
        if (part === 'sessions') {
          if (method === 'GET') return page(data.sessions);
          data.sessions = data.sessions.filter((session) => session.id !== last);
          return { status: 204 };
        }
        if (part === 'roles') {
          if (method === 'DELETE') {
            row.roles = row.roles.filter((entry) => entry.id !== last);
            return { status: 204 };
          }
          const { role: code, ...place } = body as unknown as { role: string };
          if (row.roles.some((entry) => entry.role === code)) {
            return problem(409, 'DUPLICATE_RESOURCE');
          }
          row.roles.push(role(30, code, place));
          return one(row.roles.at(-1));
        }
        if (part === 'deactivate') return lastOwner || change(row, { status: 'DEACTIVATED' });
        if (part === 'reactivate') return change(row, { status: 'ACTIVE' });
        if (method === 'GET') return one(row);
        return stale(row) ? problem(409, 'VERSION_CONFLICT') : change(row, body);
      }
      default:
        return null;
    }
  };
  await context.route(
    /\/api\/v1\/(branches|classrooms|users|roles|subscription|ai\/usage)(\/|\?|$)/,
    (route) => {
      const fulfilment = answer(route);
      return fulfilment ? route.fulfill(fulfilment) : route.fallback();
    },
  );
  return api;
}
