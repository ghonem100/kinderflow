/** A stand-in for daily reports: the states, the version check, and "read before approve" (UXD-04). */
import type { BrowserContext, Route } from '@playwright/test';
import type { ActivityEntry } from '../components/activity/data';
import type {
  DailyReport,
  MediaRef,
  PublishedReport,
  ReportContent,
} from '../components/reports/data';
import { problem } from './support';

export const TIMEZONE = 'Africa/Cairo';
const uuid = (n: number, kind: string) =>
  `0198f2c4-7d1e-7abc-8def-0000000${kind}${String(n).padStart(4, '0')}`;
export const reportId = (n: number) => uuid(n, 'f');
export const photoId = (n: number) => uuid(n, '9');
export const thumbOf = (id: string) => `https://media.kinderflow.test/${id}/thumb`;
const fullOf = (id: string) => `https://media.kinderflow.test/${id}/full`;
export const photo = (n: number): MediaRef => ({ id: photoId(n), thumb_url: thumbOf(photoId(n)) });

type Child = DailyReport['child'];
export const TEXT: ReportContent = {
  ar: 'أكل عمر معظم الغداء ونام من 12:10 إلى 13:40.',
  en: 'Omar ate most of his lunch and slept from 12:10 to 13:40.',
};
export const TEACHER = 'منى سالم';

export interface FakeReport extends Omit<DailyReport, 'preview' | 'coverage'> {
  readonly missing: DailyReport['coverage']['missing'];
  readonly media: MediaRef[];
}

export const report = (
  n: number,
  child: Child,
  more: Partial<FakeReport> & Pick<FakeReport, 'date' | 'classroom_id'>,
): FakeReport => ({
  id: reportId(n),
  child: { id: child.id, name: child.name },
  status: 'PENDING_REVIEW',
  content: TEXT,
  content_source: 'TEMPLATE',
  missing: [],
  activities: [],
  media: [],
  opened_at: null,
  review_note: null,
  approved_at: null,
  approved_by: null,
  published_at: null,
  is_stale: false,
  drafting: {
    uses_ai: false,
    can_redraft: true,
    redrafts_left: null,
    is_fallback: false,
    activity_ids: [],
  },
  version: 1,
  ...more,
});

/** One function for the preview and for the family, as on the server. */
function published(row: FakeReport): PublishedReport | null {
  if (!row.content) return null;
  return {
    id: row.id,
    child: row.child,
    date: row.date,
    timezone: TIMEZONE,
    content: row.content,
    teacher_name: row.approved_by?.display_name ?? null,
    activities: row.activities.map(
      ({ id, type, payload, payload_version, occurred_at, media }) => ({
        ...{ id, type, payload, payload_version, occurred_at, media },
      }),
    ) as PublishedReport['activities'],
    media: row.media,
    published_at: row.published_at,
  };
}

const full = ({ missing, media: _, ...row }: FakeReport): DailyReport => ({
  ...row,
  coverage: { activity_count: row.activities.length, missing },
  preview: published({ ...row, missing, media: _ }),
});

/** What only the answer for one report holds. */
const DETAILS = [
  'content',
  'is_stale',
  'drafting',
  'approved_by',
  'activities',
  'preview',
] as const;

export interface FakeReports {
  rows: FakeReport[];
  readonly calls: { method: string; path: string; body: unknown }[];
  /** Every file that a browser asked storage or the API for. */
  readonly media: string[];
  /** What the draft writer makes of the entries of a day. */
  write: (entries: readonly ActivityEntry[]) => ReportContent;
  published: () => PublishedReport[];
  /** A new draft is ready once this resolves. */
  writing: Promise<void>;
  /** Then the template writes the draft. */
  aiIsDown: boolean;
}

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNkYPj/n4GBgYmBgYGBgQEADgQBAWf0y+oAAAAASUVORK5CYII=',
  'base64',
);

export async function fakeReports(
  context: BrowserContext,
  rows: FakeReport[],
): Promise<FakeReports> {
  const api: FakeReports = {
    rows,
    calls: [],
    media: [],
    write: () => TEXT,
    writing: Promise.resolve(),
    aiIsDown: false,
    published: () =>
      api.rows
        .filter(({ status }) => status === 'PUBLISHED')
        .map((row) => published(row)!)
        .sort((a, b) => b.date.localeCompare(a.date)),
  };
  const now = () => new Date().toISOString();

  await context.route(/\/api\/v1\/daily-reports(\?|\/|$)/, async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const [, id, step] = url.pathname.replace('/api/v1/', '').split('/');
    const method = request.method();
    const body = (request.postDataJSON() ?? null) as Record<string, unknown> | null;
    api.calls.push({ method, path: url.pathname.replace('/api/v1', ''), body });
    if (!id) {
      const data = api.rows
        .filter(
          (row) =>
            row.date === url.searchParams.get('filter[date]') &&
            row.classroom_id === (url.searchParams.get('filter[classroom_id]') ?? row.classroom_id),
        )
        .map((row) => {
          const summary: Partial<DailyReport> = full(row);
          for (const key of DETAILS) delete summary[key];
          return summary;
        });
      return route.fulfill({ json: { data, meta: { limit: 100, next_cursor: null } } });
    }
    const row = api.rows.find((candidate) => candidate.id === id);
    if (!row) return route.fulfill(problem(404, 'RESOURCE_NOT_FOUND'));
    const answer = (change: Partial<FakeReport>) => {
      const next = { ...row, ...change };
      api.rows = api.rows.map((candidate) => (candidate === row ? next : candidate));
      return route.fulfill({ json: { data: full(next) } });
    };
    if (method === 'GET') return answer({});
    if (step === 'open') {
      return row.content
        ? answer({ opened_at: row.opened_at ?? now() })
        : route.fulfill(problem(409, 'STATE_TRANSITION_INVALID'));
    }
    if (request.headers()['if-match'] !== `"${row.version}"`) {
      return route.fulfill(problem(409, 'VERSION_CONFLICT'));
    }
    if (row.status === 'PUBLISHED') return route.fulfill(problem(422, 'REPORT_ALREADY_APPROVED'));
    const version = row.version + 1;
    if (method === 'PATCH') {
      return answer({
        content: body?.content as ReportContent,
        content_source: 'EDITED',
        status: 'PENDING_REVIEW',
        version,
      });
    }
    if (step === 'request-draft') {
      const { drafting } = row;
      if (!drafting.can_redraft) return route.fulfill(problem(422, 'AI_QUOTA_EXCEEDED'));
      await api.writing;
      const left = drafting.redrafts_left === null ? null : drafting.redrafts_left - 1;
      return answer({
        content: api.write(row.activities),
        content_source: drafting.uses_ai && !api.aiIsDown ? 'AI' : 'TEMPLATE',
        drafting: {
          ...drafting,
          redrafts_left: left,
          can_redraft: left !== 0,
          is_fallback: drafting.uses_ai && api.aiIsDown,
          activity_ids: row.activities.map(({ id: used }) => used),
        },
        status: 'PENDING_REVIEW',
        is_stale: false,
        opened_at: null,
        version,
      });
    }
    if (row.status !== 'PENDING_REVIEW') {
      return route.fulfill(problem(409, 'STATE_TRANSITION_INVALID'));
    }
    if (step === 'reject') {
      return answer({ status: 'DRAFTING', review_note: String(body?.note), version });
    }
    if (!row.opened_at) return route.fulfill(problem(422, 'REPORT_NOT_OPENED'));
    return answer({
      status: 'PUBLISHED',
      approved_at: now(),
      published_at: now(),
      approved_by: { id: uuid(1, 'a'), display_name: TEACHER },
      version,
    });
  });

  await context.route(/\/api\/v1\/media\/[0-9a-f-]{36}$/, (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1)!;
    api.media.push(id);
    return route.fulfill({
      json: {
        data: {
          id,
          status: 'READY',
          links: { url: fullOf(id), thumb_url: thumbOf(id), expires_at: now() },
        },
      },
    });
  });
  await context.route('https://media.kinderflow.test/**', (route) => {
    api.media.push(new URL(route.request().url()).pathname.split('/')[1]!);
    return route.fulfill({ contentType: 'image/png', body: PIXEL });
  });
  return api;
}
