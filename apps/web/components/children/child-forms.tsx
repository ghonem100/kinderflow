'use client';

import {
  childUpdateRequestSchema,
  childWithdrawRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { Button, Input, Textarea, toast } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Failure } from '@/components/forms/parts';
import { Sheet } from '@/components/sheet';
import { ApiError } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { today, useChildKeys, versionTag, type ChildFull } from './data';
import { Avatar, FileField } from './media';
import { PlacementFields } from './placement';

interface ChildSheetProps {
  readonly child: ChildFull;
  readonly onClose: () => void;
}

/** An override without a reason is no override. */
const withoutEmptyOverride = ({ placement_override, ...rest }: Record<string, unknown>) =>
  placement_override && Object.keys(placement_override).length > 0
    ? { ...rest, placement_override }
    : rest;

export function EditChild({ child, onClose }: ChildSheetProps) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const { refresh } = useChildKeys(child.id);
  const [uploading, setUploading] = useState(false);
  const form = useForm({
    schema: childUpdateRequestSchema,
    changesOnly: true,
    shape: withoutEmptyOverride,
    send: (body: RequestBodyOf<'/children/{id}', 'patch'>) =>
      api.request('patch', '/children/{id}', {
        params: { id: child.id },
        ifMatch: versionTag(child.version),
        body,
      }),
    onDone: (saved) => {
      void refresh();
      if (saved) toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('children.edit')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <FileField
          name="/photo_media_id"
          label={t('fields.photo')}
          ownerType="child_photo"
          ownerId={child.id}
          current={child.photo_media_id}
          error={form.messageFor('/photo_media_id')}
          onUploading={setUploading}
          preview={(id) => <Avatar name={child.name[locale]} mediaId={id} size="lg" />}
        />
        <ChildNameFields name={child.name} messageFor={form.messageFor} />
        <Input
          label={t('fields.dateOfBirth')}
          name="/date_of_birth"
          type="date"
          max={today()}
          requiredText={t('common.required')}
          defaultValue={child.date_of_birth}
          error={form.messageFor('/date_of_birth')}
        />
        <PlacementFields
          branch={child.branch_id}
          classroom={child.classroom_id ?? ''}
          helper={t('children.moveHelp')}
          messageFor={form.messageFor}
          problemAt={form.problemAt}
        />
        <Button type="submit" loading={form.pending} disabled={uploading} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

export function ChildNameFields({
  name,
  messageFor,
}: {
  name?: ChildFull['name'];
  messageFor: (name: string) => string | undefined;
}) {
  const t = useTranslations();
  return (
    <>
      <Input
        label={t('fields.nameAr')}
        name="/name/ar"
        lang="ar"
        dir="rtl"
        maxLength={200}
        requiredText={t('common.required')}
        defaultValue={name?.ar}
        error={messageFor('/name/ar')}
      />
      <Input
        label={t('fields.nameEn')}
        name="/name/en"
        lang="en"
        dir="ltr"
        maxLength={200}
        requiredText={t('common.required')}
        defaultValue={name?.en}
        error={messageFor('/name/en')}
      />
    </>
  );
}

export function WithdrawChild({ child, onClose }: ChildSheetProps) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(child.id);
  const form = useForm({
    schema: childWithdrawRequestSchema,
    send: (body: RequestBodyOf<'/children/{id}/withdraw', 'post'>) =>
      api.request('post', '/children/{id}/withdraw', {
        params: { id: child.id },
        ifMatch: versionTag(child.version),
        body,
      }),
    onDone: () => {
      void refresh();
      onClose();
    },
  });
  return (
    <Sheet title={t('children.withdraw')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure
          error={form.failure}
          message={
            form.failure instanceof ApiError && form.failure.code === 'STATE_TRANSITION_INVALID'
              ? t('children.withdrawRefused')
              : undefined
          }
        />
        <p className="text-secondary">{t('children.withdrawBody')}</p>
        <Input
          label={t('children.withdrawnOn')}
          name="/withdrawn_on"
          type="date"
          max={today()}
          defaultValue={today()}
          error={form.messageFor('/withdrawn_on')}
        />
        <Textarea
          label={t('children.withdrawReason')}
          name="/reason"
          dir="auto"
          maxLength={500}
          requiredText={t('common.required')}
          error={form.messageFor('/reason')}
        />
        <Button type="submit" variant="destructive" loading={form.pending} className="mt-2">
          {t('children.withdrawSubmit')}
        </Button>
      </form>
    </Sheet>
  );
}
