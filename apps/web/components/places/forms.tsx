'use client';

import {
  branchCreateRequestSchema,
  branchUpdateRequestSchema,
  classroomCreateRequestSchema,
  classroomUpdateRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { Button, Input, Textarea, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { ChildNameFields } from '@/components/children/child-forms';
import { versionTag } from '@/components/children/data';
import { Choice, Failure } from '@/components/forms/parts';
import { Confirm, Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { useRefreshPlaces, type Branch, type Classroom } from './data';

function useSaved(onClose: () => void) {
  const t = useTranslations('common');
  const refresh = useRefreshPlaces();
  return () => {
    void refresh();
    toast.success(t('saved'));
    onClose();
  };
}

export function BranchSheet({ branch, onClose }: { branch?: Branch; onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const form = useForm({
    schema: branch ? branchUpdateRequestSchema : branchCreateRequestSchema,
    changesOnly: Boolean(branch),
    send: async (body: RequestBodyOf<'/branches', 'post'>) => {
      if (branch) {
        await api.request('patch', '/branches/{id}', {
          params: { id: branch.id },
          ifMatch: versionTag(branch.version),
          body,
        });
      } else await api.request('post', '/branches', { body });
    },
    onDone: useSaved(onClose),
  });
  return (
    <Sheet title={t(branch ? 'places.editBranch' : 'places.addBranch')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <ChildNameFields {...(branch ? { name: branch.name } : {})} messageFor={form.messageFor} />
        <Input
          type="time"
          label={t('places.closing')}
          helper={t('places.closingHelp')}
          name="/closing_time"
          requiredText={t('common.required')}
          defaultValue={branch?.closing_time}
          error={form.messageFor('/closing_time')}
        />
        <Input
          label={t('places.grace')}
          helper={t('places.graceHelp')}
          name="/late_pickup_grace_minutes"
          data-integer
          inputMode="numeric"
          autoComplete="off"
          defaultValue={branch?.late_pickup_grace_minutes ?? 0}
          error={form.messageFor('/late_pickup_grace_minutes')}
        />
        <Input
          type="tel"
          label={t('places.phone')}
          name="/phone"
          data-nullable
          dir="ltr"
          defaultValue={branch?.phone ?? ''}
          error={form.messageFor('/phone')}
        />
        <Textarea
          label={t('places.address')}
          name="/address"
          data-nullable
          dir="auto"
          rows={2}
          maxLength={500}
          defaultValue={branch?.address ?? ''}
          error={form.messageFor('/address')}
        />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

type RoomSheetProps = { readonly onClose: () => void } & (
  | { readonly branchId: string; readonly room?: never }
  | { readonly room: Classroom; readonly branchId?: never }
);

export function ClassroomSheet({ branchId, room, onClose }: RoomSheetProps) {
  const t = useTranslations();
  const api = useApi();
  const form = useForm({
    schema: room ? classroomUpdateRequestSchema : classroomCreateRequestSchema,
    changesOnly: Boolean(room),
    send: async (body: RequestBodyOf<'/classrooms', 'post'>) => {
      if (room) {
        await api.request('patch', '/classrooms/{id}', {
          params: { id: room.id },
          ifMatch: versionTag(room.version),
          body: body as RequestBodyOf<'/classrooms/{id}', 'patch'>,
        });
      } else await api.request('post', '/classrooms', { body });
    },
    onDone: useSaved(onClose),
  });
  const number = (name: string, label: string, value: number | undefined, helper?: string) => (
    <Input
      label={label}
      helper={helper}
      name={name}
      data-integer
      inputMode="numeric"
      autoComplete="off"
      requiredText={t('common.required')}
      defaultValue={value}
      error={form.messageFor(name)}
    />
  );
  return (
    <Sheet title={t(room ? 'places.editRoom' : 'places.addRoom')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        {branchId ? <input type="hidden" name="/branch_id" value={branchId} /> : null}
        <ChildNameFields {...(room ? { name: room.name } : {})} messageFor={form.messageFor} />
        {number('/capacity', t('places.capacity'), room?.capacity, t('places.capacityHelp'))}
        {number(
          '/age_range/min_months',
          t('places.fromAge'),
          room?.age_range.min_months,
          t('places.agesHelp'),
        )}
        {number(
          '/age_range/max_months',
          t('places.toAge'),
          room?.age_range.max_months,
          t('places.toAgeHelp'),
        )}
        {room ? null : (
          <Choice
            legend={t('fields.status')}
            name="/status"
            defaultValue="ACTIVE"
            options={[
              { value: 'ACTIVE', label: t('places.open'), helper: t('places.openHelp') },
              { value: 'DRAFT', label: t('places.draft'), helper: t('places.draftHelp') },
            ]}
          />
        )}
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

type Step = { readonly onClose: () => void } & (
  | { readonly kind: 'archive-branch'; readonly place: Branch }
  | { readonly kind: 'archive-room' | 'open-room'; readonly place: Classroom }
);

/** Archiving a place, which cannot be undone, and opening a draft classroom. */
export function PlaceStep({ kind, place: { id, name, version }, onClose }: Step) {
  const t = useTranslations('places');
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshPlaces();
  const step = useMutation({
    mutationFn: async () => {
      const options = { params: { id }, ifMatch: versionTag(version) };
      if (kind === 'archive-branch') {
        await api.request('post', '/branches/{id}/archive', options);
      } else if (kind === 'archive-room') {
        await api.request('post', '/classrooms/{id}/archive', options);
      } else {
        await api.request('patch', '/classrooms/{id}', { ...options, body: { status: 'ACTIVE' } });
      }
    },
    onSuccess: useSaved(onClose),
    // Somebody else's change is the usual reason, and a second press then works on it.
    onError: () => void refresh(),
  });
  return (
    <Confirm
      title={t(`${kind}.title`, { name: name[locale] })}
      body={t(`${kind}.body`)}
      action={t(`${kind}.action`)}
      destructive={kind !== 'open-room'}
      pending={step.isPending}
      failure={<Failure error={step.error} />}
      onConfirm={() => step.mutate()}
      onClose={onClose}
    />
  );
}
