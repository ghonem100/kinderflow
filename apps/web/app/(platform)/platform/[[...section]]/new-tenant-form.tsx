'use client';

import {
  PLAN_CODE,
  platformTenantCreateRequestSchema,
  type RequestBodyOf,
  type ResponseBodyOf,
} from '@kf/contracts';
import { Button, Input, STATUS } from '@kf/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/fields';
import { ApiError, errorMessageKey } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { resourceKey } from '@/lib/api/query';

type Body = RequestBodyOf<'/platform/tenants', 'post'>;
type Provisioned = ResponseBodyOf<'/platform/tenants', 'post'>['data'];

/** Field names are JSON Pointers, so the schema's and the API's errors both point at them. */
const MESSAGES = {
  '/name/ar': 'nameAr',
  '/name/en': 'nameEn',
  '/slug': 'slug',
  '/plan': 'plan',
  '/owner/display_name': 'ownerName',
  '/owner/email': 'ownerEmail',
  '/contact_phone': 'phone',
} as const;
type Field = keyof typeof MESSAGES;
type Problems = Partial<Record<Field, (typeof MESSAGES)[Field] | 'slugTaken'>>;

const isField = (pointer: string): pointer is Field => Object.hasOwn(MESSAGES, pointer);

const problemsAt = (pointers: readonly string[]): Problems =>
  Object.fromEntries(pointers.filter(isField).map((field) => [field, MESSAGES[field]]));

function problemsFrom(error: unknown): Problems {
  if (!(error instanceof ApiError)) return {};
  if (isDuplicate(error)) return { '/slug': 'slugTaken' };
  return problemsAt((error.problem?.errors ?? []).map(({ pointer }) => pointer));
}

const isDuplicate = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'DUPLICATE_RESOURCE';

const slugFrom = (name: string): string =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .slice(0, 63)
    .replace(/^-|-$/g, '');

function bodyFrom(form: FormData): unknown {
  const text = (field: Field) => String(form.get(field) ?? '').trim();
  const phone = text('/contact_phone');
  return {
    slug: text('/slug'),
    name: { ar: text('/name/ar'), en: text('/name/en') },
    plan: text('/plan'),
    owner: { email: text('/owner/email'), display_name: text('/owner/display_name') },
    ...(phone ? { contact_phone: phone } : {}),
  };
}

export function NewTenantForm({ onCreated }: { onCreated: (result: Provisioned) => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const queries = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const attempt = useRef<{ body: string; key: string; resent: boolean } | null>(null);
  const [suggested, setSuggested] = useState('');
  const [typed, setTyped] = useState<string | null>(null);
  const [problems, setProblems] = useState<Problems>({});

  const create = useMutation({
    mutationFn: ({ body, key }: { body: Body; key: string }) =>
      api.request('post', '/platform/tenants', { body, idempotencyKey: key }),
    // "Duplicate" for a key sent before may only mean that its first request is still
    // running. Calling the code taken then would lead to a second nursery, so ask again.
    retry: (count, error) => count < 3 && attempt.current?.resent === true && isDuplicate(error),
    retryDelay: 1000,
    onSuccess: ({ data }) => {
      void queries.invalidateQueries({ queryKey: resourceKey('platform', 'tenants') });
      onCreated(data);
    },
    onError: (error) => show(problemsFrom(error)),
  });

  function show(found: Problems) {
    setProblems(found);
    const first = [...(form.current?.elements ?? [])].find(
      (element) => element instanceof HTMLInputElement && Object.hasOwn(found, element.name),
    );
    if (first instanceof HTMLElement) first.focus();
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (create.isPending) return;
    const parsed = platformTenantCreateRequestSchema.safeParse(
      bodyFrom(new FormData(event.currentTarget)),
    );
    if (parsed.success) {
      setProblems({});
      const body = parsed.data as Body;
      // The same nursery sent twice keeps its key, so a lost answer cannot create a second one.
      const text = JSON.stringify(body);
      const last = attempt.current;
      const resent = last?.body === text;
      const key = resent ? last.key : crypto.randomUUID();
      attempt.current = { body: text, key, resent };
      create.mutate({ body, key });
    } else {
      create.reset();
      show(problemsAt(parsed.error.issues.map(({ path }) => `/${path.join('/')}`)));
    }
  };

  const messageFor = (field: Field) => {
    const problem = problems[field];
    return problem ? t(`tenants.invalid.${problem}`) : undefined;
  };
  // A field that says what is wrong with it needs no second message above the form.
  const failure = create.error && Object.keys(problems).length === 0 ? create.error : null;
  const requiredText = t('tenants.required');

  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-4">
      {failure ? (
        <FormError>
          {t(errorMessageKey(failure))}
          {failure instanceof ApiError ? (
            <code dir="ltr" className="mt-1 block text-body-sm select-all">
              {failure.digest}
            </code>
          ) : null}
        </FormError>
      ) : null}
      <Input
        label={t('tenants.nameAr')}
        name="/name/ar"
        lang="ar"
        dir="rtl"
        maxLength={200}
        requiredText={requiredText}
        error={messageFor('/name/ar')}
      />
      <Input
        label={t('tenants.nameEn')}
        name="/name/en"
        lang="en"
        dir="ltr"
        maxLength={200}
        requiredText={requiredText}
        error={messageFor('/name/en')}
        onChange={(event) => setSuggested(slugFrom(event.target.value))}
      />
      <Input
        label={t('tenants.slug')}
        helper={t('tenants.slugHelp')}
        name="/slug"
        dir="ltr"
        maxLength={63}
        autoCapitalize="none"
        spellCheck={false}
        requiredText={requiredText}
        error={messageFor('/slug')}
        value={typed ?? suggested}
        // Emptying the field asks for the suggestion again.
        onChange={(event) => setTyped(event.target.value || null)}
      />
      <fieldset aria-describedby={problems['/plan'] ? 'plan-error' : undefined}>
        <legend className="text-body-sm font-medium text-secondary">
          {t('tenants.plan')} <span className="font-regular">({requiredText})</span>
        </legend>
        <div className="mt-1 flex flex-wrap gap-x-6">
          {PLAN_CODE.map((plan) => (
            <label key={plan} className="flex min-h-touch items-center gap-2">
              <input
                type="radio"
                name="/plan"
                value={plan}
                className="focus-ring size-5 accent-primary-600"
              />
              {STATUS.PlanCode[plan][locale]}
            </label>
          ))}
        </div>
        {problems['/plan'] ? (
          <p id="plan-error" className="text-body-sm text-danger-600">
            {messageFor('/plan')}
          </p>
        ) : null}
      </fieldset>
      <Input
        label={t('tenants.phone')}
        name="/contact_phone"
        type="tel"
        dir="ltr"
        maxLength={20}
        error={messageFor('/contact_phone')}
      />
      <h3 className="mt-2 text-h3 font-semibold">{t('tenants.ownerSection')}</h3>
      <Input
        label={t('tenants.ownerName')}
        name="/owner/display_name"
        dir="auto"
        maxLength={120}
        requiredText={requiredText}
        error={messageFor('/owner/display_name')}
      />
      <Input
        label={t('tenants.ownerEmail')}
        helper={t('tenants.ownerEmailHelp')}
        name="/owner/email"
        type="email"
        dir="ltr"
        maxLength={320}
        requiredText={requiredText}
        error={messageFor('/owner/email')}
      />
      <Button type="submit" loading={create.isPending} className="mt-2">
        {t('tenants.submit')}
      </Button>
    </form>
  );
}
