'use client';

import {
  announcementCreateRequestSchema,
  announcementUpdateRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { Button, Input, Select, Textarea, toast } from '@kf/ui';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { ApiErrorCard } from '@/components/api-error-card';
import { usePlaces, versionTag } from '@/components/children/data';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import type { Schema } from '@/lib/forms';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import { useRefreshAnnouncements, type Announcement } from './data';

const EVERYONE = 'everyone';
/** One control holds the audience: the nursery, a branch, or a classroom with its branch. */
const valueOf = ({ branch_id, classroom_id }: Announcement['audience']) =>
  branch_id ? [branch_id, ...(classroom_id ? [classroom_id] : [])].join('/') : EVERYONE;
const audienceOf = (value: unknown) => {
  if (typeof value !== 'string') return undefined;
  if (value === EVERYONE) return { branch_id: null, classroom_id: null };
  const [branch_id = null, classroom_id = null] = value.split('/');
  return { branch_id, classroom_id };
};

/** A language with neither a title nor a text is not written. Half of it is a mistake. */
const shape = ({ audience, content, ...rest }: Record<string, unknown>) => {
  const texts = (content ?? {}) as Record<string, Record<string, string> | undefined>;
  const written = (language: string) =>
    Object.keys(texts[language] ?? {}).length > 0 ? texts[language] : null;
  return {
    ...rest,
    content: { ar: written('ar'), en: written('en') },
    audience: audienceOf(audience),
  };
};
const inOneLanguage = (schema: Schema): Schema => ({
  safeParse: (body) => {
    const parsed = schema.safeParse(body);
    const { content } = body as { content?: Announcement['content'] };
    if (!content || content.ar || content.en) return parsed;
    const issues = parsed.success ? [] : parsed.error.issues;
    return { success: false, error: { issues: [...issues, { path: ['content'] }] } };
  },
});

/** Writes a draft. It reaches nobody before a manager or an owner publishes it. */
export function WriteAnnouncement({
  corrects,
  onClose,
}: {
  /** The published announcement that this one follows. */
  corrects?: Announcement;
  onClose: () => void;
}) {
  const t = useTranslations('announcements');
  const api = useApi();
  const router = useRouter();
  const { can, surface } = useViewer();
  const refresh = useRefreshAnnouncements();
  const form = useForm({
    schema: inOneLanguage(announcementCreateRequestSchema),
    shape: (values) => ({
      ...shape(values),
      ...(corrects ? { follows_id: corrects.id } : {}),
    }),
    send: (body: RequestBodyOf<'/announcements', 'post'>) =>
      api.request('post', '/announcements', { body }),
    onDone: (answer) => {
      void refresh();
      onClose();
      if (!can('announcement:read')) toast.success(t('sentForApproval'));
      else if (answer) router.push(recordHref(surface, 'announcements', answer.data.id));
    },
  });
  return (
    <Sheet title={t(corrects ? 'correct' : 'write')} onClose={onClose}>
      <Fields form={form} audience={corrects?.audience} action={t('saveDraft')} />
    </Sheet>
  );
}

export function EditAnnouncement({
  announcement,
  onClose,
}: {
  announcement: Announcement;
  onClose: () => void;
}) {
  const t = useTranslations();
  const api = useApi();
  const refresh = useRefreshAnnouncements();
  const { id, version, content, audience } = announcement;
  const form = useForm({
    schema: inOneLanguage(announcementUpdateRequestSchema),
    shape,
    changesOnly: true,
    send: (body: RequestBodyOf<'/announcements/{id}', 'patch'>) =>
      api.request('patch', '/announcements/{id}', {
        params: { id },
        ifMatch: versionTag(version),
        body,
      }),
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('announcements.edit')} onClose={onClose}>
      <Fields form={form} audience={audience} content={content} action={t('common.save')} />
    </Sheet>
  );
}

function Fields({
  form,
  audience,
  content,
  action,
}: {
  form: Pick<
    ReturnType<typeof useForm<never, unknown>>,
    'handlers' | 'failure' | 'pending' | 'messageFor'
  >;
  audience?: Announcement['audience'] | undefined;
  content?: Announcement['content'];
  action: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const { is } = useViewer();
  const { branches, classrooms, error, retry } = usePlaces();
  const missing = form.messageFor('/content');
  if (error) return <ApiErrorCard error={error} onRetry={retry} />;
  // The control takes its first value from these, so it waits for them.
  if (!classrooms) return null;
  return (
    <form {...form.handlers} noValidate className="flex flex-col gap-6">
      <Failure error={form.failure} />
      <Select
        label={t('announcements.audience')}
        name="/audience"
        requiredText={t('common.required')}
        defaultValue={audience ? valueOf(audience) : ''}
        error={form.messageFor('/audience')}
      >
        <option value="">{t('common.choose')}</option>
        {is('OWNER') ? <option value={EVERYONE}>{t('announcements.everyone')}</option> : null}
        {branches?.map(({ id, name }) => (
          <option key={id} value={id}>
            {t('announcements.familiesOf', { place: name[locale] })}
          </option>
        ))}
        {classrooms.map(({ id, branch_id, name }) => (
          <option key={id} value={`${branch_id}/${id}`}>
            {t('announcements.familiesOf', { place: name[locale] })}
          </option>
        ))}
      </Select>
      <fieldset
        data-pointer="/content"
        tabIndex={-1}
        aria-describedby={missing ? 'content-problem' : 'content-help'}
        className="flex min-w-0 flex-col gap-6 outline-none"
      >
        <legend className="sr-only">{t('announcements.text')}</legend>
        <p id="content-help" className="text-secondary">
          {t('announcements.languages')}
        </p>
        {missing ? (
          <p id="content-problem" role="alert" className="text-danger-600">
            {missing}
          </p>
        ) : null}
        {(['ar', 'en'] as const).map((language) => (
          <div key={language} className="flex flex-col gap-4">
            <Input
              label={t(`announcements.title.${language}`)}
              name={`/content/${language}/title`}
              lang={language}
              dir={language === 'ar' ? 'rtl' : 'ltr'}
              maxLength={200}
              defaultValue={content?.[language]?.title ?? ''}
              error={form.messageFor(`/content/${language}/title`)}
            />
            <Textarea
              label={t(`announcements.body.${language}`)}
              name={`/content/${language}/body`}
              lang={language}
              dir={language === 'ar' ? 'rtl' : 'ltr'}
              rows={5}
              maxLength={4000}
              defaultValue={content?.[language]?.body ?? ''}
              error={form.messageFor(`/content/${language}/body`)}
            />
          </div>
        ))}
      </fieldset>
      <p className="text-secondary">{t('announcements.notYet')}</p>
      <Button type="submit" loading={form.pending} className="min-h-touch-lg">
        {action}
      </Button>
    </form>
  );
}
