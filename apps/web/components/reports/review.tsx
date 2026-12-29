'use client';

import type { RequestBodyOf } from '@kf/contracts';
import { formatDate, formatDateTime, formatTime } from '@kf/i18n';
import { Button, StatusBadge, Textarea, toast } from '@kf/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, FileText, RefreshCw, TriangleAlert, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useDescribe } from '@/components/activity/describe';
import { Timeline, showActivity } from '@/components/activity/timeline';
import { useBranchZone } from '@/components/attendance/manager/data';
import { RosterReady } from '@/components/attendance/parts';
import { usePlaces, versionTag } from '@/components/children/data';
import { Loaded } from '@/components/children/section';
import { Checkbox, Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { useMissing } from '@/components/teacher/care';
import { logFor } from '@/lib/activity/preselect';
import { useApi } from '@/lib/api/provider';
import { resourceKey } from '@/lib/api/query';
import { useTimeZone } from '@/lib/attendance/provider';
import { isolate } from '@/lib/isolate';
import { dayIn } from '@/lib/attendance/view';
import { changedIn, contentOf, outdated, textsOf, type Language, type Texts } from './content';
import { useReport, type DailyReport } from './data';
import { ReportView } from './report-view';

export function TeacherReview({ id }: { id: string }) {
  return (
    <RosterReady>
      <TeacherReport id={id} />
    </RosterReady>
  );
}

function TeacherReport({ id }: { id: string }) {
  const timeZone = useTimeZone();
  return <Review id={id} zoneOf={() => timeZone} />;
}

export function ManagerReview({ id }: { id: string }) {
  const { classrooms } = usePlaces();
  const zone = useBranchZone();
  return (
    <Review
      id={id}
      zoneOf={({ classroom_id }) =>
        zone(classrooms?.find((room) => room.id === classroom_id)?.branch_id)
      }
    />
  );
}

function Review({ id, zoneOf }: { id: string; zoneOf: (report: DailyReport) => string }) {
  const t = useTranslations('reports');
  const { surface } = useViewer();
  const { query, put } = useReport(id);
  return (
    <div className="flex max-w-content flex-col gap-4">
      <Link
        href={`/${surface}/reports`}
        className="focus-ring inline-flex min-h-touch items-center gap-1 self-start rounded-md font-medium text-primary-600"
      >
        <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" />
        {t('back')}
      </Link>
      <Loaded query={query}>
        {(report) => (
          <Report
            report={report}
            timeZone={zoneOf(report)}
            put={put}
            reload={() => void query.refetch()}
          />
        )}
      </Loaded>
    </div>
  );
}

interface ReportProps {
  readonly report: DailyReport;
  readonly timeZone: string;
  readonly put: ReturnType<typeof useReport>['put'];
  readonly reload: () => void;
}

function Report(props: ReportProps) {
  const t = useTranslations('reports');
  const locale = useLocale();
  const { report, timeZone } = props;
  const { child, date, status, content, activities, preview } = report;
  const published = status === 'APPROVED' || status === 'PUBLISHED';
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-h1 font-semibold">
            <bdi>{child.name[locale]}</bdi>
          </h1>
          <p className="text-secondary">
            {formatDate(`${date}T12:00:00Z`, locale, { timeZone: 'UTC' })}
          </p>
        </div>
        <StatusBadge of="ReportStatus" value={status} locale={locale} />
      </header>
      {published ? (
        <>
          <p className="text-secondary">
            {t('approvedBy', {
              name: isolate(report.approved_by?.display_name ?? ''),
              time: report.approved_at
                ? formatDateTime(report.approved_at, locale, { timeZone })
                : '',
            })}
          </p>
          {preview ? <ReportView report={preview} /> : null}
        </>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
          <div className="flex min-w-0 flex-col gap-4">
            <Coverage report={report} timeZone={timeZone} />
            {content ? <Draft {...props} /> : <NoDraft {...props} />}
          </div>
          {activities.length > 0 ? (
            // Before the text on a phone would hide it; the sources come after what they explain.
            <section className="rounded-lg border border-default bg-surface p-4 shadow-1">
              <h2 className="mb-4 text-h3 font-semibold">{t('sources')}</h2>
              <Timeline activities={activities} timeZone={timeZone} anchored />
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}

/** What the text is made of and what the day lacks. No score (Design §12). */
function Coverage({ report, timeZone }: { report: DailyReport; timeZone: string }) {
  const t = useTranslations('reports');
  const { surface } = useViewer();
  const describeMissing = useMissing();
  const { activity_count, missing } = report.coverage;
  const today = report.date === dayIn(timeZone, Date.now());
  return (
    <div className="flex flex-col items-start gap-2">
      <p>{t('basedOn', { count: activity_count })}</p>
      {missing.length > 0 ? (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>{describeMissing(missing)}</span>
          {surface === 'teacher' && today ? (
            <Link
              href="/teacher/log"
              onClick={() => logFor(report.child.id)}
              className="focus-ring inline-flex min-h-touch items-center rounded-md font-medium text-primary-600 underline underline-offset-4"
            >
              {t('logNow')}
            </Link>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

function Notice({
  tone,
  icon: Icon,
  title,
  children,
}: {
  tone: 'ai' | 'warning';
  icon: typeof FileText;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className={`rounded-lg p-4 ${tone === 'ai' ? 'bg-ai-100' : 'bg-warning-100'}`}>
      <p className="flex items-center gap-2 font-semibold">
        <Icon
          aria-hidden
          className={`size-5 shrink-0 ${tone === 'ai' ? 'text-ai-600' : 'text-warning-600'}`}
        />
        {title}
      </p>
      {children}
    </div>
  );
}

/** Which entries the draft was made from. Each leads to the entry itself (Design §12). */
function Provenance({ report, timeZone }: Pick<ReportProps, 'report' | 'timeZone'>) {
  const t = useTranslations('reports');
  const locale = useLocale();
  const clock = (moment: string) => formatTime(moment, locale, { timeZone });
  const describe = useDescribe(clock);
  // An entry that was deleted since is no longer there to be shown. The draft is stale then.
  const used = report.drafting.activity_ids.flatMap(
    (id) => report.activities.find((activity) => activity.id === id) ?? [],
  );
  if (used.length === 0) return null;
  return (
    <ul aria-label={t('madeFrom')} className="mt-3 flex flex-wrap gap-2">
      {used.map(({ id, type, payload, occurred_at }) => (
        <li key={id}>
          <button
            type="button"
            onClick={() => showActivity(id)}
            className="focus-ring inline-flex min-h-touch items-center gap-2 rounded-full border border-ai-600 bg-surface px-4 text-body-sm font-medium"
          >
            {describe(type, payload).title}
            <span className="text-secondary">{clock(occurred_at)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Design §12: the counter stays away until the quota is nearly used up. */
const NEAR_LIMIT = 5;

function Quota({ report }: Pick<ReportProps, 'report'>) {
  const t = useTranslations('reports');
  const { can_redraft, redrafts_left: left } = report.drafting;
  if (!can_redraft) {
    return <p className="mt-1">{[t('quotaUsed'), report.content && t('quotaEdit')].join(' ')}</p>;
  }
  return left !== null && left <= NEAR_LIMIT ? (
    <p className="mt-1 text-body-sm">{t('quotaLeft', { count: left })}</p>
  ) : null;
}

/** A model takes up to half a minute. The template answers at once and needs no words. */
const Drafting = () => {
  const t = useTranslations('reports');
  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg bg-ai-100 p-4">
      <p className="font-medium">{t('drafting')}</p>
      <div aria-hidden className="h-2 w-full animate-skeleton rounded-full bg-ai-600" />
    </div>
  );
};

function useDraftRequest({ report, put, reload }: ReportProps) {
  const api = useApi();
  return useMutation({
    mutationFn: () =>
      api.request('post', '/daily-reports/{id}/request-draft', {
        params: { id: report.id },
        ifMatch: versionTag(report.version),
      }),
    onSuccess: put,
    onError: reload,
  });
}

function NoDraft(props: ReportProps) {
  const t = useTranslations('reports');
  const { can } = useViewer();
  const draft = useDraftRequest(props);
  const { activities, drafting } = props.report;
  const possible = can('report:update') && activities.length > 0;
  return (
    <>
      <p className="text-secondary">{t(possible ? 'noDraft' : 'empty')}</p>
      <Failure error={draft.error} />
      {draft.isPending && drafting.uses_ai ? <Drafting /> : null}
      {possible ? (
        <div>
          <Button
            disabled={!drafting.can_redraft}
            loading={draft.isPending}
            onClick={() => draft.mutate()}
          >
            {t('draftNow')}
          </Button>
          <Quota report={props.report} />
        </div>
      ) : null}
    </>
  );
}

/** Tells once that the end of the text has been on the screen. */
function useReadToEnd(onRead: () => void) {
  const end = useRef<HTMLDivElement>(null);
  const read = useRef(onRead);
  useEffect(() => {
    read.current = onRead;
  });
  useEffect(() => {
    if (!end.current) return;
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        seen.disconnect();
        read.current();
      },
      // The navigation at the bottom of a phone covers what is under it.
      { rootMargin: '0% 0% -12% 0%' },
    );
    seen.observe(end.current);
    return () => seen.disconnect();
  }, []);
  return end;
}

/** The text in an editable state (Design §12, edit first), and the way to the family. */
function Draft(props: ReportProps) {
  const t = useTranslations('reports');
  const { report, put, reload } = props;
  const { can, is } = useViewer();
  const api = useApi();
  const router = useRouter();
  const params = { id: report.id };
  const ifMatch = versionTag(report.version);

  /** What was typed, and the text it started from. Null while nothing was typed. */
  const [typed, setTyped] = useState<{ now: Texts; read: Texts } | null>(null);
  const [keep, setKeep] = useState(false);
  const [step, setStep] = useState<'preview' | 'reject' | 'redraft' | null>(null);
  const server = textsOf(report.content);
  const now = typed?.now ?? server;
  const old = typed ? outdated(now, typed.read) : null;
  const content = contentOf(now, typed?.read ?? server, keep);
  const changed = changedIn(now, server).length > 0;
  // Someone else changed the text under what was typed here.
  const overtaken = typed !== null && changedIn(typed.read, server).length > 0;
  const mayEdit = can('report:update');
  const { drafting } = report;

  const opened = report.opened_at !== null;
  const open = useMutation({
    mutationFn: () => api.request('post', '/daily-reports/{id}/open', { params }),
    onSuccess: put,
  });
  // A new draft replaces the text and has to be read again, so it gets a new marker.
  const [seen, setSeen] = useState<string | null>(null);
  const textKey = JSON.stringify(server);
  const failedOnce = open.isError;
  const { mutate: markOpened } = open;
  useEffect(() => {
    if (seen !== null && !opened && !failedOnce) markOpened();
  }, [seen, opened, failedOnce, markOpened]);

  type Body = RequestBodyOf<'/daily-reports/{id}', 'patch'>;
  const save = useMutation({
    mutationFn: (body: Body) =>
      api.request('patch', '/daily-reports/{id}', { params, ifMatch, body }),
    onSuccess: async (answer) => {
      setTyped(null);
      setKeep(false);
      await put(answer);
    },
    onError: reload,
  });
  // A report that was sent back goes up for review again when it is saved.
  const mustSave = changed || report.status === 'DRAFTING';
  const goOn = () => {
    if (!mustSave) return setStep('preview');
    if (content) save.mutate({ content }, { onSuccess: () => setStep('preview') });
  };
  const edit = (language: Language) => (text: string) =>
    setTyped({ now: { ...now, [language]: text }, read: typed?.read ?? server });

  const ready = opened && content !== null && !overtaken && (mayEdit || !mustSave);
  return (
    <>
      {report.status === 'DRAFTING' && report.review_note ? (
        <Notice tone="warning" icon={Undo2} title={t('sentBack')}>
          <p dir="auto" className="mt-1">
            {report.review_note}
          </p>
        </Notice>
      ) : null}
      <Notice
        tone="ai"
        icon={FileText}
        title={
          report.content_source === 'AI'
            ? t('draftAi', { count: drafting.activity_ids.length })
            : t(report.content_source === 'EDITED' ? 'draftEdited' : 'draftWritten')
        }
      >
        <p className="mt-1">{t(report.content_source === 'AI' ? 'draftAiHint' : 'draftHint')}</p>
        <Provenance report={report} timeZone={props.timeZone} />
        {mayEdit && !report.is_stale ? (
          <Button
            variant="ghost"
            icon={<RefreshCw />}
            className="mt-1 -ms-3 px-3"
            disabled={!drafting.can_redraft}
            onClick={() => setStep('redraft')}
          >
            {t('redraft')}
          </Button>
        ) : null}
        {mayEdit ? <Quota report={report} /> : null}
      </Notice>
      {drafting.is_fallback ? (
        <Notice tone="warning" icon={TriangleAlert} title={t('fallback')}>
          <p className="mt-1">{t('fallbackHint')}</p>
        </Notice>
      ) : null}
      {report.is_stale ? (
        <Notice tone="warning" icon={TriangleAlert} title={t('stale')}>
          <p className="mt-1">{t(mayEdit ? 'staleHint' : 'staleManager')}</p>
          {mayEdit ? (
            <Button
              variant="secondary"
              className="mt-3"
              disabled={!drafting.can_redraft}
              onClick={() => setStep('redraft')}
            >
              {t('redraft')}
            </Button>
          ) : null}
        </Notice>
      ) : null}
      {overtaken ? (
        <Notice tone="warning" icon={TriangleAlert} title={t('overtaken')}>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setTyped(null)}>
              {t('takeTheirs')}
            </Button>
            <Button variant="secondary" onClick={() => setTyped({ now, read: server })}>
              {t('keepMine')}
            </Button>
          </div>
        </Notice>
      ) : null}

      {(['ar', 'en'] as const).map((language) =>
        mayEdit ? (
          <Textarea
            key={language}
            label={t(`text.${language}`)}
            lang={language}
            dir={language === 'ar' ? 'rtl' : 'ltr'}
            rows={6}
            maxLength={5000}
            value={now[language]}
            onChange={({ target }) => edit(language)(target.value)}
            className="[&_textarea]:field-sizing-content [&_textarea]:min-h-[6rem]"
          />
        ) : now[language] ? (
          <section key={language}>
            <h2 className="text-body-sm font-medium text-secondary">{t(`text.${language}`)}</h2>
            <p
              lang={language}
              dir={language === 'ar' ? 'rtl' : 'ltr'}
              className="mt-1 whitespace-pre-line"
            >
              {now[language]}
            </p>
          </section>
        ) : null,
      )}
      <End key={textKey} onSeen={() => setSeen(textKey)} />

      {old ? (
        <Checkbox
          label={t(`stillRight.${old}`)}
          helper={t(`stillRightHint.${old}`)}
          checked={keep}
          onChange={({ target }) => setKeep(target.checked)}
        />
      ) : null}
      {content === null ? (
        <p role="alert" className="text-danger-600">
          {t('textMissing')}
        </p>
      ) : null}
      <Failure error={save.error ?? open.error} />
      {open.error ? (
        <Button variant="secondary" className="self-start" onClick={() => open.mutate()}>
          {t('openAgain')}
        </Button>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row-reverse sm:justify-end">
        <Button
          className="min-h-touch-lg"
          disabled={!ready}
          loading={save.isPending}
          aria-describedby={opened ? undefined : 'read-first'}
          onClick={goOn}
        >
          {t('continue')}
        </Button>
        {mayEdit && changed ? (
          <Button
            variant="secondary"
            className="min-h-touch-lg"
            disabled={content === null || overtaken || save.isPending}
            onClick={() =>
              content &&
              save.mutate({ content }, { onSuccess: () => toast.success(t('savedDraft')) })
            }
          >
            {t('saveDraft')}
          </Button>
        ) : null}
        {is('BRANCH_MANAGER') && report.status === 'PENDING_REVIEW' ? (
          <Button variant="secondary" className="min-h-touch-lg" onClick={() => setStep('reject')}>
            {t('reject')}
          </Button>
        ) : null}
      </div>
      {opened ? null : (
        <p id="read-first" className="text-secondary">
          {t('readFirst')}
        </p>
      )}

      {step === 'preview' && report.preview ? (
        <Preview
          {...props}
          onClose={() => setStep(null)}
          onApproved={() => router.push(`/${is('BRANCH_MANAGER') ? 'console' : 'teacher'}/reports`)}
        />
      ) : null}
      {step === 'reject' ? <Reject {...props} onClose={() => setStep(null)} /> : null}
      {step === 'redraft' ? (
        <Redraft
          {...props}
          loses={changed || report.content_source === 'EDITED'}
          onDone={() => {
            setTyped(null);
            setStep(null);
          }}
          onClose={() => setStep(null)}
        />
      ) : null}
    </>
  );
}

function End({ onSeen }: { onSeen: () => void }) {
  const end = useReadToEnd(onSeen);
  return <div ref={end} aria-hidden data-testid="end-of-text" className="h-px" />;
}

/** The last look, at the very component the family gets (BR-13). */
function Preview({
  report,
  put,
  reload,
  onClose,
  onApproved,
}: ReportProps & { onClose: () => void; onApproved: () => void }) {
  const t = useTranslations('reports');
  const locale = useLocale();
  const api = useApi();
  const { surface } = useViewer();
  const queries = useQueryClient();
  const approve = useMutation({
    mutationFn: () =>
      api.request('post', '/daily-reports/{id}/approve', {
        params: { id: report.id },
        ifMatch: versionTag(report.version),
      }),
    onSuccess: (answer) => {
      toast.success(t('approved', { name: report.child.name[locale] }));
      onApproved();
      void put(answer);
      // Its entries can no longer be corrected (FL-07), but the log kept on the device offers it.
      void queries.invalidateQueries({ queryKey: resourceKey(surface, 'activities') });
    },
    onError: reload,
  });
  if (!report.preview) return null;
  return (
    <Sheet title={t('previewTitle')} guarded={false} onClose={onClose}>
      <div className="flex min-h-full flex-col gap-6">
        <div className="flex-1">
          <ReportView report={report.preview} />
        </div>
        <div className="flex flex-col gap-3 border-t border-default pt-4">
          <p className="text-secondary">{t('approveHint')}</p>
          <Failure error={approve.error} />
          <Button
            className="min-h-touch-lg"
            loading={approve.isPending}
            onClick={() => approve.mutate()}
          >
            {t('approve')}
          </Button>
          <Button variant="secondary" className="min-h-touch-lg" onClick={onClose}>
            {t('backToText')}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

function Reject({ report, put, reload, onClose }: ReportProps & { onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const [note, setNote] = useState('');
  const reject = useMutation({
    mutationFn: () =>
      api.request('post', '/daily-reports/{id}/reject', {
        params: { id: report.id },
        ifMatch: versionTag(report.version),
        body: { note: note.trim() },
      }),
    onSuccess: (answer) => {
      toast.success(t('reports.rejected'));
      onClose();
      void put(answer);
    },
    onError: reload,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (note.trim()) reject.mutate();
  };
  return (
    <Sheet title={t('reports.reject')} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Failure error={reject.error} />
        <Textarea
          label={t('reports.rejectNote')}
          helper={t('reports.rejectNoteHelp')}
          maxLength={500}
          value={note}
          onChange={({ target }) => setNote(target.value)}
        />
        <Button type="submit" disabled={!note.trim()} loading={reject.isPending}>
          {t('reports.reject')}
        </Button>
      </form>
    </Sheet>
  );
}

function Redraft({
  loses,
  onDone,
  onClose,
  ...props
}: ReportProps & { loses: boolean; onDone: () => void; onClose: () => void }) {
  const t = useTranslations('reports');
  const draft = useDraftRequest(props);
  return (
    <Confirm
      title={t('redraftTitle')}
      body={t(loses ? 'redraftLoses' : 'redraftBody')}
      action={t('redraft')}
      destructive={loses}
      pending={draft.isPending}
      failure={
        <>
          {draft.isPending && props.report.drafting.uses_ai ? <Drafting /> : null}
          <Failure error={draft.error} />
        </>
      }
      onConfirm={() => draft.mutate(undefined, { onSuccess: onDone })}
      onClose={onClose}
    />
  );
}
