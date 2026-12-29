/** A stand-in for the children endpoints, with the rules that the screens react to. */
import type { components } from '@kf/contracts';
import type { BrowserContext, Route } from '@playwright/test';
import { problem } from './support';

type Schemas = components['schemas'];

const at = '2026-12-01T08:00:00Z';
export const BRANCH = '0198f2c4-7d1e-7abc-8def-00000000b001';
export const OTHER_BRANCH = '0198f2c4-7d1e-7abc-8def-00000000b002';
export const ROOM = '0198f2c4-7d1e-7abc-8def-00000000c001';
export const FULL_ROOM = '0198f2c4-7d1e-7abc-8def-00000000c002';
export const LAYLA = '0198f2c4-7d1e-7abc-8def-0000000000c1';
export const MONA = '0198f2c4-7d1e-7abc-8def-0000000000d1';

const stamps = { version: 1, created_at: at, updated_at: at };
const branch = (id: string, ar: string, en: string) => ({
  id,
  name: { ar, en },
  status: 'ACTIVE',
  ...stamps,
});
const room = (id: string, branch_id: string, ar: string, en: string) => ({
  id,
  branch_id,
  name: { ar, en },
  status: 'ACTIVE',
  capacity: 20,
  age_range: { min_months: 24, max_months: 48 },
  ...stamps,
});

export const child = (
  id: string,
  ar: string,
  en: string,
  more: Partial<Schemas['ChildFull']> = {},
): Schemas['ChildFull'] => ({
  id,
  view: 'full',
  name: { ar, en },
  date_of_birth: '2023-10-05',
  status: 'ENROLLED',
  branch_id: BRANCH,
  classroom_id: ROOM,
  enrolled_on: '2026-09-01',
  photo_media_id: null,
  photo_thumb_url: null,
  alerts: [],
  placement_override_reason: null,
  withdrawn_on: null,
  withdrawal_reason: null,
  retention_until: null,
  ...stamps,
  ...more,
});

export const guardian = (
  id: string,
  full_name: string,
  more: Partial<Schemas['GuardianFull']> = {},
): Schemas['GuardianFull'] => ({
  id,
  view: 'full',
  full_name,
  phone: '+201012345678',
  email: null,
  national_id_masked: null,
  account: 'none',
  ...stamps,
  ...more,
});

export const pickup = (
  full_name: string,
  status: Schemas['AuthorizedPickup']['status'],
  more: Partial<Schemas['AuthorizedPickup']> = {},
): Schemas['AuthorizedPickup'] => ({
  id: crypto.randomUUID(),
  child_id: LAYLA,
  full_name,
  relationship: 'خالة',
  phone: '+201112345678',
  national_id_masked: '••••4321',
  national_id: null,
  identity_descriptor: null,
  photo_media_id: null,
  photo_thumb_url: null,
  status,
  valid_until: null,
  approved_at: status === 'active' ? at : null,
  ...stamps,
  ...more,
});

export const ALLERGY = {
  id: '0198f2c4-7d1e-7abc-8def-0000000000e1',
  category: 'ALLERGY',
  summary: 'حساسية من الفول السوداني',
} as const;

export interface Call {
  readonly method: string;
  /** Without `/api/v1`. */
  readonly path: string;
  readonly query: URLSearchParams;
  readonly body: unknown;
  readonly headers: Record<string, string>;
}

type Answer = object | null | undefined;

export function defaults() {
  return {
    children: [
      child(LAYLA, 'ليلى أحمد', 'Layla Ahmed', { alerts: [ALLERGY] }),
      child('0198f2c4-7d1e-7abc-8def-0000000000c2', 'عمر حسن', 'Omar Hassan'),
    ] as Schemas['Child'][],
    guardians: [
      {
        relationship: 'MOTHER',
        is_primary: true,
        guardian: guardian(MONA, 'منى سالم', {
          email: 'mona@example.com',
          national_id_masked: '••••1234',
        }),
      },
    ] as Schemas['ChildGuardian'][],
    pickups: [
      pickup('سارة سالم', 'pending_approval'),
      pickup('كريم أحمد', 'active'),
    ] as Schemas['AuthorizedPickup'][],
    medical: [
      {
        ...ALLERGY,
        view: 'full',
        child_id: LAYLA,
        notes: 'تحمل قلم إبينفرين في الحقيبة',
        is_alert: true,
        ...stamps,
      },
    ] as Schemas['MedicalRecord'][],
    consents: {
      version: 3,
      consents: [
        { type: 'PHOTO_INTERNAL', granted: true, granted_by: MONA, decided_at: at },
        { type: 'PHOTO_GROUP', granted: false, granted_by: MONA, decided_at: at },
        { type: 'DATA_PROCESSING', granted: false, granted_by: null, decided_at: null },
      ],
    } as Schemas['ConsentSet'],
    documents: [] as Schemas['ChildDocument'][],
    medications: [] as Schemas['MedicationAuthorization'][],
  };
}

/**
 * Serves `defaults()` and records every write. `answer` may take a call over:
 * return the fulfilment, or undefined to leave it to the stand-in.
 */
export async function fakeChildren(
  context: BrowserContext,
  data = defaults(),
  answer: (call: Call) => Parameters<Route['fulfill']>[0] | undefined = () => undefined,
  /** Paths that a stand-in registered before this one answers. */
  handledBefore: (path: string) => boolean = () => false,
) {
  const api = { data, calls: [] as Call[], writes: [] as Call[], answer };
  await context.route('**/api/v1/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');
    // `fakeAuth` answers these.
    if (path.startsWith('/auth/') || handledBefore(path)) return route.fallback();
    const json = request.headers()['content-type'] === 'application/json';
    const call: Call = {
      method: request.method(),
      path,
      query: url.searchParams,
      body: json ? request.postDataJSON() : null,
      headers: request.headers(),
    };
    api.calls.push(call);
    if (call.method !== 'GET') api.writes.push(call);
    const taken = api.answer(call);
    if (taken) return route.fulfill(taken);
    if (call.method === 'DELETE') return route.fulfill({ status: 204 });
    const found = call.method === 'GET' ? read(api.data, call) : { data: call.body ?? {} };
    return route.fulfill(found ? { json: found } : problem(404, 'RESOURCE_NOT_FOUND'));
  });
  return api;
}

const page = (data: readonly object[]) => ({ data, meta: { limit: 25, next_cursor: null } });

/** What a manager's pages ask for besides children. A test that needs entries takes the call over. */
const EMPTY_LISTS = [
  '/attendance-reviews',
  '/attendance-amendments',
  '/announcements',
  '/incidents',
];

function read(data: ReturnType<typeof defaults>, { path, query }: Call): Answer {
  if (path === '/branches') {
    return page([
      branch(BRANCH, 'مدينة نصر', 'Nasr City'),
      branch(OTHER_BRANCH, 'المعادي', 'Maadi'),
    ]);
  }
  if (path === '/classrooms') {
    return page([
      room(ROOM, BRANCH, 'العصافير', 'Sparrows'),
      room(FULL_ROOM, BRANCH, 'الفراشات', 'Butterflies'),
      room('0198f2c4-7d1e-7abc-8def-00000000c003', OTHER_BRANCH, 'النحل', 'Bees'),
    ]);
  }
  if (path === '/children') {
    const q = query.get('q');
    const status = query.get('filter[status]');
    const classroom = query.get('filter[classroom_id]');
    return page(
      data.children.filter(
        (row) =>
          (!q || row.name.ar.includes(q) || row.name.en.includes(q)) &&
          (status ? row.status === status : row.status !== 'WITHDRAWN') &&
          (!classroom || row.classroom_id === classroom),
      ),
    );
  }
  if (path === '/guardians') {
    const q = query.get('q') ?? '';
    return page(
      data.guardians
        .filter(({ guardian: { full_name, phone } }) => full_name.includes(q) || phone.includes(q))
        .map(({ guardian }) => ({
          guardian,
          children: data.children.slice(0, 1).map(({ id, name }) => ({ id, name })),
        })),
    );
  }
  if (path === '/medication-authorizations') {
    return page(data.medications.filter(({ status }) => status === query.get('filter[status]')));
  }
  if (path === '/authorized-pickups') {
    return page(
      data.pickups
        .filter(({ status }) => status === query.get('filter[status]'))
        .map((row) => {
          const { id, name } = data.children.find((entry) => entry.id === row.child_id)!;
          return { pickup: row, child: { id, name }, branch_id: BRANCH };
        }),
    );
  }
  if (EMPTY_LISTS.includes(path)) return page([]);
  const [, root, id, part] = path.split('/');
  const record = data.children.find((row) => row.id === id);
  if (root !== 'children' || !record) return null;
  switch (part) {
    case undefined:
      return { data: record };
    case 'guardians':
      return { data: data.guardians };
    case 'authorized-pickups':
      return {
        data: data.pickups.map((row) =>
          query.get('include') === 'national_id' ? { ...row, national_id: '29001011234321' } : row,
        ),
      };
    case 'medical-records':
      return { data: data.medical };
    case 'medication-authorizations':
      return { data: data.medications };
    case 'consents':
      return { data: data.consents };
    case 'documents':
      return { data: data.documents };
    default:
      return null;
  }
}
