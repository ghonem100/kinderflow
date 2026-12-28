'use client';

import {
  CONSENT_TYPE,
  childCreateRequestSchema,
  type RequestBodyOf,
  type ResponseBodyOf,
} from '@kf/contracts';
import { Button, Input, Skeleton, buttonVariants, cn } from '@kf/ui';
import { CircleCheck, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ChildNameFields } from '@/components/children/child-forms';
import { ConsentQuestion, answersFrom } from '@/components/children/consents';
import { today, useChildKeys, useGuardians } from '@/components/children/data';
import { GuardianPicker, type PickedGuardian } from '@/components/children/guardian-picker';
import { Account, LinkFields } from '@/components/children/guardians';
import { MedicalFields } from '@/components/children/medical';
import { PlacementFields } from '@/components/children/placement';
import { Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { ApiError } from '@/lib/api/error';
import { draftStore } from '@/lib/api/persist';
import { useApi } from '@/lib/api/provider';
import { answersOf, fillIn, type Schema } from '@/lib/forms';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';

type Body = RequestBodyOf<'/children', 'post'>;
type Admitted = ResponseBodyOf<'/children', 'post'>['data'];

const STEPS = ['child', 'guardians', 'classroom'] as const;
const MAX_GUARDIANS = 10;
const MAX_RECORDS = 30;

interface Draft {
  /** Goes with the content, so that sending it again after a restart cannot admit the child twice. */
  readonly key: string;
  readonly step: number;
  /** One entry for each guardian: someone registered before, or null for a new person. */
  readonly guardians: readonly (PickedGuardian | null)[];
  readonly records: number;
  readonly answers: Readonly<Record<string, string | boolean>>;
  /** An ID number was typed. The number itself is never kept on the device. */
  readonly hadIds: boolean;
}

const isId = (name: string) => name.endsWith('/national_id');

/** The contract's rules, and BR-04: one guardian is primary. */
const schema: Schema = {
  safeParse(value) {
    const parsed = childCreateRequestSchema.safeParse(value);
    const { guardians = [] } = value as { guardians?: { is_primary?: boolean }[] };
    const issues = parsed.success ? [] : [...parsed.error.issues];
    if (guardians.some(({ is_primary }) => is_primary)) return parsed;
    return { success: false, error: { issues: [...issues, { path: ['guardians'] }] } };
  },
};

function shape(values: Record<string, unknown>): Record<string, unknown> {
  const { consents, placement_override, ...rest } = values;
  const answers = answersFrom(consents);
  const overrides = Object.keys(placement_override ?? {}).length > 0;
  return {
    ...rest,
    ...(answers.length > 0 ? { consents: answers } : {}),
    ...(overrides ? { placement_override } : {}),
  };
}

/** Child, guardians, classroom (Design §07). One request at the end admits the child. */
export function AdmissionWizard({ userId }: { userId: string }) {
  const t = useTranslations();
  const store = useMemo(() => draftStore<Draft>('admission', userId), [userId]);
  const [draft, setDraft] = useState<Draft | null>();
  const [admitted, setAdmitted] = useState<Admitted | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    void store.read().then(setDraft);
  }, [store]);

  const restart = () => {
    void store.drop();
    setDraft(null);
    setAdmitted(null);
    setAttempt((count) => count + 1);
  };

  return (
    <div className="max-w-form">
      <h1 className="text-h1 font-semibold">{t('sections.admissions')}</h1>
      {admitted ? (
        <Done child={admitted} onAnother={restart} />
      ) : draft === undefined ? (
        <Skeleton className="mt-6 h-kiosk-action w-full" />
      ) : (
        <Wizard
          key={attempt}
          draft={draft}
          onChange={(next) => void store.write(next)}
          onRestart={restart}
          onDone={(child) => {
            void store.drop();
            setAdmitted(child);
          }}
        />
      )}
    </div>
  );
}

const SAVE_DELAY_MS = 300;

interface WizardProps {
  readonly draft: Draft | null;
  readonly onChange: (draft: Draft) => void;
  readonly onRestart: () => void;
  readonly onDone: (child: Admitted) => void;
}

interface GuardianRow {
  readonly key: string;
  readonly picked: PickedGuardian | null;
}
const guardianRow = (picked: PickedGuardian | null): GuardianRow => ({
  key: crypto.randomUUID(),
  picked,
});
const rowsOf = (count: number) => Array.from({ length: count }, () => crypto.randomUUID());

function Wizard({ draft, onChange, onRestart, onDone }: WizardProps) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys('');
  const [step, setStep] = useState(draft?.step ?? 0);
  // Rows have keys of their own, so removing one keeps what was typed in the others.
  const [guardians, setGuardians] = useState(() => (draft?.guardians ?? [null]).map(guardianRow));
  const [records, setRecords] = useState(() => rowsOf(draft?.records ?? 0));
  // What a delayed save reads: the state when it runs, not when it was asked for.
  const latest = useRef({
    step,
    guardians: guardians.map(({ picked }) => picked),
    records: records.length,
  });
  useEffect(() => {
    latest.current = {
      step,
      guardians: guardians.map(({ picked }) => picked),
      records: records.length,
    };
  });
  const parts = useRef<(HTMLDivElement | null)[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const key = useRef(draft?.key ?? crypto.randomUUID());
  // A restored draft may have been sent just before the browser closed.
  const sent = useRef({ key: draft?.key, again: true });

  const form = useForm({
    schema,
    shape,
    send: (body: Body) => {
      sent.current = { key: key.current, again: sent.current.key === key.current };
      return api.request('post', '/children', { body, idempotencyKey: key.current });
    },
    // "Duplicate" for a key sent before means that its first request is still running.
    retry: (count, error) =>
      count < 3 &&
      sent.current.again &&
      error instanceof ApiError &&
      error.code === 'DUPLICATE_RESOURCE',
    onDone: (result) => {
      clearTimeout(saving.current);
      void refresh();
      if (result) onDone(result.data);
    },
    reveal: (element) => {
      const index = parts.current.findIndex((part) => part?.contains(element));
      if (index >= 0) setStep(index);
    },
  });

  useEffect(() => {
    const node = form.handlers.ref.current;
    if (draft && node) fillIn(node, draft.answers);
    // Once, into the form as it first appears.
  }, []);

  const saving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = () => {
    clearTimeout(saving.current);
    saving.current = setTimeout(() => {
      const node = form.handlers.ref.current;
      if (!node) return;
      const answers = Object.entries(answersOf(node));
      onChange({
        key: key.current,
        ...latest.current,
        answers: Object.fromEntries(answers.filter(([name]) => !isId(name))),
        hadIds: answers.some(([name, value]) => isId(name) && value !== ''),
      });
    }, SAVE_DELAY_MS);
  };

  const changed = () => {
    key.current = crypto.randomUUID();
    save();
  };

  const opened = useRef(false);
  useEffect(() => {
    // Opening the form is not a change.
    if (opened.current) changed();
    opened.current = true;
  }, [guardians, records]);
  useEffect(() => () => clearTimeout(saving.current), []);

  const go = (next: number) => {
    setStep(next);
    save();
    // The new step's title is read out, and Tab continues from there.
    requestAnimationFrame(() => heading.current?.focus());
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    const last = step === STEPS.length - 1;
    if (last) return form.handlers.onSubmit(event);
    event.preventDefault();
    const part = parts.current[step];
    if (part && form.checkPart(part)) go(step + 1);
  };

  const current = STEPS[step] ?? 'child';
  const primaryProblem = form.messageFor('/guardians');
  const part = (index: number) => ({
    hidden: step !== index,
    ref: (node: HTMLDivElement | null) => {
      parts.current[index] = node;
    },
  });

  return (
    <>
      <ol className="mt-6 grid grid-cols-3 gap-2">
        {STEPS.map((id, index) => (
          <li
            key={id}
            aria-current={index === step ? 'step' : undefined}
            className={cn(
              'border-t-2 pt-2 text-body-sm',
              index <= step ? 'border-primary-600' : 'border-strong',
              index === step ? 'font-semibold' : 'text-secondary',
            )}
          >
            {t(`admission.steps.${id}`)}
          </li>
        ))}
      </ol>

      {draft ? (
        <div className="mt-6 flex flex-col items-start gap-3 rounded-md bg-primary-100 p-4">
          <p>{t('admission.restored')}</p>
          {draft.hadIds ? <p className="font-medium">{t('admission.restoredIds')}</p> : null}
          <Button variant="secondary" onClick={onRestart}>
            {t('admission.startOver')}
          </Button>
        </div>
      ) : null}

      <form
        {...form.handlers}
        onSubmit={submit}
        onInput={changed}
        noValidate
        aria-labelledby="admission-step"
        className="mt-6 rounded-md bg-surface p-4 shadow-1 sm:p-6"
      >
        <p className="text-body-sm text-secondary">
          {t('admission.step', { step: step + 1, total: STEPS.length })}
        </p>
        <h2
          ref={heading}
          id="admission-step"
          tabIndex={-1}
          className="mb-4 text-h2 font-semibold outline-none"
        >
          {t(`admission.steps.${current}`)}
        </h2>
        <Failure error={form.failure} />

        <div {...part(0)}>
          <div className="flex flex-col gap-4">
            <ChildNameFields messageFor={form.messageFor} />
            <Input
              label={t('fields.dateOfBirth')}
              name="/date_of_birth"
              type="date"
              max={today()}
              requiredText={t('common.required')}
              error={form.messageFor('/date_of_birth')}
            />
            <h3 className="mt-2 text-h3 font-semibold">{t('admission.health')}</h3>
            <p className="text-secondary">{t('admission.healthIntro')}</p>
            {records.map((key, index) => (
              <Row
                key={key}
                title={t('admission.record', { number: index + 1 })}
                onRemove={() => {
                  form.forget();
                  setRecords(records.filter((row) => row !== key));
                }}
              >
                <MedicalFields at={`/medical_records/${index}`} messageFor={form.messageFor} />
              </Row>
            ))}
            {records.length < MAX_RECORDS ? (
              <Button
                variant="secondary"
                icon={<Plus />}
                className="self-start"
                onClick={() => setRecords([...records, ...rowsOf(1)])}
              >
                {t('admission.addRecord')}
              </Button>
            ) : null}
          </div>
        </div>

        <div {...part(1)}>
          <div className="flex flex-col gap-4">
            <div
              role="group"
              aria-label={t('admission.steps.guardians')}
              aria-describedby={primaryProblem ? 'primary-problem' : undefined}
              data-pointer="/guardians"
              tabIndex={-1}
              className="flex flex-col gap-4 outline-none"
            >
              {primaryProblem ? (
                <p
                  id="primary-problem"
                  className="rounded-md bg-danger-100 p-3 font-medium text-danger-600"
                >
                  {primaryProblem}
                </p>
              ) : null}
              {guardians.map(({ key, picked }, index) => (
                <Row
                  key={key}
                  title={t('admission.guardian', { number: index + 1 })}
                  {...(guardians.length > 1
                    ? {
                        onRemove: () => {
                          form.forget();
                          setGuardians(guardians.filter((row) => row.key !== key));
                        },
                      }
                    : {})}
                >
                  <GuardianPicker
                    at={`/guardians/${index}`}
                    picked={picked}
                    onPick={(guardian) => {
                      form.forget();
                      setGuardians(
                        guardians.map((row) => (row.key === key ? { key, picked: guardian } : row)),
                      );
                    }}
                    taken={guardians.flatMap((row) => row.picked?.id ?? [])}
                    messageFor={form.messageFor}
                  />
                  <LinkFields
                    at={`/guardians/${index}`}
                    primary={index === 0}
                    messageFor={form.messageFor}
                  />
                </Row>
              ))}
            </div>
            {guardians.length < MAX_GUARDIANS ? (
              <Button
                variant="secondary"
                icon={<Plus />}
                className="self-start"
                onClick={() => setGuardians([...guardians, guardianRow(null)])}
              >
                {t('admission.addGuardian')}
              </Button>
            ) : null}
            <h3 className="mt-2 text-h3 font-semibold">{t('children.tabs.consents')}</h3>
            <p className="text-secondary">{t('admission.consentsIntro')}</p>
            {CONSENT_TYPE.map((type) => (
              <ConsentQuestion key={type} type={type} />
            ))}
          </div>
        </div>

        <div {...part(2)}>
          <div className="flex flex-col gap-4">
            <PlacementFields
              branch={String(draft?.answers['/branch_id'] ?? '')}
              classroom={String(draft?.answers['/classroom_id'] ?? '')}
              overrideReason={String(draft?.answers['/placement_override/reason'] ?? '')}
              helper={t('admission.classroomHelp')}
              messageFor={form.messageFor}
              problemAt={form.problemAt}
            />
            <h3 className="mt-2 text-h3 font-semibold">{t('admission.fees')}</h3>
            <p className="text-secondary">{t('admission.feesLater')}</p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-default pt-4">
          {step > 0 ? (
            <Button variant="secondary" onClick={() => go(step - 1)}>
              {t('admission.back')}
            </Button>
          ) : null}
          <Button type="submit" loading={form.pending}>
            {t(step === STEPS.length - 1 ? 'admission.submit' : 'admission.next')}
          </Button>
          <span className="text-body-sm text-secondary">{t('admission.saved')}</span>
        </div>
      </form>
    </>
  );
}

interface RowProps {
  readonly title: string;
  readonly onRemove?: () => void;
  readonly children: ReactNode;
}

const Row = ({ title, onRemove, children }: RowProps) => {
  const t = useTranslations('common');
  return (
    <fieldset className="min-w-0 flex flex-col gap-4 rounded-md border border-default p-4">
      <legend className="px-1 font-semibold">{title}</legend>
      {children}
      {onRemove ? (
        <Button
          variant="ghost"
          className="self-start"
          aria-label={`${t('remove')}: ${title}`}
          onClick={onRemove}
        >
          {t('remove')}
        </Button>
      ) : null}
    </fieldset>
  );
};

function Done({ child, onAnother }: { child: Admitted; onAnother: () => void }) {
  const t = useTranslations('admission');
  const locale = useLocale();
  const guardians = useGuardians(child.id);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <div className="mt-6 flex flex-col gap-4 rounded-md bg-surface p-6 shadow-1">
      <CircleCheck aria-hidden className="size-8 text-success-600" />
      <h2 ref={title} tabIndex={-1} className="text-h2 font-semibold outline-none">
        {t('done', { name: child.name[locale] })}
      </h2>
      <div className="flex flex-wrap gap-3">
        <Link href={recordHref('console', 'children', child.id)} className={buttonVariants()}>
          {t('openRecord')}
        </Link>
        <Button variant="secondary" onClick={onAnother}>
          {t('another')}
        </Button>
      </div>
      <h3 className="mt-2 text-h3 font-semibold">{t('inviteTitle')}</h3>
      <p className="text-secondary">{t('inviteBody')}</p>
      <Loaded query={guardians}>
        {(rows) => (
          <ul className="flex flex-col gap-4">
            {rows.map(({ guardian }) =>
              guardian.view === 'full' ? (
                <li key={guardian.id} className="flex flex-col gap-2">
                  <span className="font-medium">
                    <bdi>{guardian.full_name}</bdi>
                  </span>
                  <Account childId={child.id} guardian={guardian} />
                </li>
              ) : null,
            )}
          </ul>
        )}
      </Loaded>
    </div>
  );
}
