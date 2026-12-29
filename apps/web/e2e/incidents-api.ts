/** A stand-in for incidents: the states, the version check and what each side may see (BR-14). */
import type { BrowserContext } from '@playwright/test';
import type { Incident, IncidentReview } from '../components/incidents/data';
import { BRANCH, LAYLA, MONA, ROOM, defaults, fakeChildren } from './children-api';
import { problem } from './support';

const uuid = (n: number) => `0198f2c4-7d1e-7abc-8def-0000001c${String(n).padStart(4, '0')}`;
export const incidentId = uuid;
const TEACHER = { id: uuid(900), display_name: 'هدى علي' };
const MANAGER = { id: uuid(901), display_name: 'سامي فؤاد' };
export const minutesAgo = (count: number) => new Date(Date.now() - count * 60_000).toISOString();

export const incident = (
  n: number,
  more: Partial<Omit<Incident, 'review'>> & { review?: Partial<IncidentReview> } = {},
): Incident => ({
  id: uuid(n),
  child: { id: LAYLA, name: { ar: 'ليلى أحمد', en: 'Layla Ahmed' } },
  type: 'FALL',
  severity: 'MINOR',
  status: 'FILED',
  occurred_at: minutesAgo(50),
  description: 'سقطت من الأرجوحة على ركبتها.',
  actions_taken: 'غسلنا الجرح ووضعنا ضمادة.',
  media: [],
  approved_at: null,
  notified_at: null,
  acknowledgments: [],
  acknowledged_by_me: false,
  ...more,
  review: {
    branch_id: BRANCH,
    classroom_id: ROOM,
    filed_by: TEACHER,
    filed_at: minutesAgo(40),
    approved_by: null,
    contacts: [],
    closed_at: null,
    close_note: null,
    version: 3,
    ...more.review,
  },
});

type Body = Record<string, unknown>;

export async function fakeIncidents(
  context: BrowserContext,
  rows: Incident[],
  { family = false } = {},
) {
  const state = { rows };
  const api = await fakeChildren(
    context,
    defaults(),
    ({ method, path, query, body: sent, headers }) => {
      const [, root, id, step] = path.split('/');
      if (root === 'notifications') {
        const meta = { limit: 25, next_cursor: null, unread_count: 0, unacknowledged_count: 0 };
        return { json: { data: [], meta } };
      }
      if (root !== 'incidents') return undefined;
      const body = (sent ?? {}) as Body;
      const told = ({ status }: Incident) => !['FILED', 'UNDER_REVIEW'].includes(status);
      const visible = state.rows
        .filter((row) => !family || told(row))
        .map((row) => (family ? { ...row, review: null } : row));
      if (!id && method === 'GET') {
        const on = (name: string) => query.get(`filter[${name}]`) === 'true';
        const child = query.get('filter[child_id]');
        const data = visible.filter(
          (row) =>
            (!on('waiting') || !told(row)) &&
            (!on('unacknowledged') || (told(row) && row.acknowledgments.length === 0)) &&
            (!child || row.child.id === child),
        );
        return { json: { data, meta: { limit: 25, next_cursor: null } } };
      }
      if (!id) {
        const children = body.children as { child_id: string; description: string }[];
        const names = api.data.children;
        const named = children.findIndex(({ child_id, description }) =>
          names.some(
            (other) =>
              other.id !== child_id &&
              children.some((one) => one.child_id === other.id) &&
              description.includes(other.name.ar.split(' ')[0]!),
          ),
        );
        if (named >= 0) {
          const pointer = `/children/${named}/description`;
          const answer = problem(422, 'VALIDATION_FAILED');
          const errors = [{ pointer, code: 'names_other_child', message: '' }];
          return { ...answer, json: { ...answer.json, errors } };
        }
        const made = children.map(({ child_id, ...texts }, index) =>
          incident(500 + index, {
            ...(body as Partial<Incident>),
            ...texts,
            child: { id: child_id, name: names.find((row) => row.id === child_id)!.name },
          } as Partial<Omit<Incident, 'review'>>),
        );
        state.rows = [...state.rows, ...made];
        return { status: 201, json: { data: made } };
      }
      const row = state.rows.find((candidate) => candidate.id === id);
      if (!row || !visible.some((one) => one.id === id)) {
        return problem(404, 'RESOURCE_NOT_FOUND');
      }
      const answer = (change: Partial<Incident>, review: Partial<IncidentReview> = {}) => {
        const next = {
          ...row,
          ...change,
          review: { ...row.review!, version: row.review!.version + 1, ...review },
        };
        state.rows = state.rows.map((one) => (one === row ? next : one));
        return { json: { data: family ? { ...next, review: null } : next } };
      };
      const now = new Date().toISOString();
      if (method === 'GET') {
        // The worker tells the family after the approval was answered.
        const told: Incident =
          row.status === 'APPROVED' ? { ...row, status: 'NOTIFIED', notified_at: now } : row;
        state.rows = state.rows.map((one) => (one === row ? told : one));
        return { json: { data: family ? { ...told, review: null } : told } };
      }
      if (step === 'acknowledge') {
        const acknowledgment = {
          guardian_name: 'منى سالم',
          channel: 'IN_APP' as const,
          acknowledged_at: now,
        };
        return answer({
          status: 'ACKNOWLEDGED',
          acknowledged_by_me: true,
          acknowledgments: [...row.acknowledgments, acknowledgment],
        });
      }
      if (step === 'contacts') {
        const contact = {
          ...(body as { outcome: 'REACHED' | 'MISSED'; contacted_at: string }),
          id: uuid(700 + row.review!.contacts.length),
          guardian: { id: MONA, name: 'منى سالم' },
          note: (body.note as string | undefined) ?? null,
          recorded_by: MANAGER,
        };
        return answer({}, { contacts: [...row.review!.contacts, contact] });
      }
      if (headers['if-match'] !== `"${row.review!.version}"`) {
        return problem(409, 'VERSION_CONFLICT');
      }
      if (step === 'approve') {
        return answer({ status: 'APPROVED', approved_at: now }, { approved_by: MANAGER });
      }
      if (step === 'close') {
        return answer({ status: 'CLOSED' }, { closed_at: now, close_note: body.note as string });
      }
      return answer({ ...(body as Partial<Incident>), status: 'UNDER_REVIEW' });
    },
  );
  return {
    ...api,
    get rows() {
      return state.rows;
    },
    /** The writes about incidents. */
    sent: () => api.writes.filter(({ path }) => path.startsWith('/incidents')),
  };
}
