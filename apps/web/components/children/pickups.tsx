'use client';

import {
  pickupCreateRequestSchema,
  pickupUpdateRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { formatDate } from '@kf/i18n';
import { Badge, Button, Input, toast, type BadgeProps } from '@kf/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Ban, CalendarX2, CircleCheck, Clock } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { today, useChildKeys, versionTag, type AuthorizedPickup } from './data';
import { Action, Contact } from './guardians';
import { Avatar, FileField, PhotoStatus } from './media';
import { Card, Loaded } from './section';

type Open = { kind: 'add' } | { kind: 'edit' | 'remove'; pickup: AuthorizedPickup };

export function Pickups({ childId }: { childId: string }) {
  const t = useTranslations('pickups');
  const api = useApi();
  const { can, is } = useViewer();
  const { key } = useChildKeys(childId);
  const [open, setOpen] = useState<Open | null>(null);
  const [ids, setIds] = useState(false);
  const pickups = useQuery({
    queryKey: key('pickups', { ids }),
    queryFn: ({ signal }) =>
      api.request('get', '/children/{id}/authorized-pickups', {
        params: { id: childId },
        query: { include: ids ? 'national_id' : null },
        signal,
      }),
    select: ({ data }) => data,
    // Full ID numbers leave memory with the screen. Each reading of them is audited,
    // so they are not read again just because the window got the focus back.
    ...(ids ? { gcTime: 0, refetchOnWindowFocus: false } : {}),
  });
  const mayVerify = is('OWNER') || is('BRANCH_MANAGER');
  const close = () => setOpen(null);
  return (
    <>
      <p className="mb-4 text-secondary">{t('intro')}</p>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {can('pickup:create') ? (
          <Button variant="secondary" onClick={() => setOpen({ kind: 'add' })}>
            {t('add')}
          </Button>
        ) : null}
        {mayVerify && pickups.data?.some(({ national_id_masked }) => national_id_masked) ? (
          <>
            <Button variant="ghost" aria-describedby="ids-help" onClick={() => setIds(!ids)}>
              {t(ids ? 'hideIds' : 'showIds')}
            </Button>
            <span id="ids-help" className="text-body-sm text-secondary">
              {t('showIdsHelp')}
            </span>
          </>
        ) : null}
      </div>
      <Loaded query={pickups}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">{t('empty')}</p>
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {rows.map((pickup) => (
                <PickupCard key={pickup.id} pickup={pickup}>
                  <PickupActions pickup={pickup} onOpen={setOpen} />
                </PickupCard>
              ))}
            </ul>
          )
        }
      </Loaded>
      {open?.kind === 'add' ? (
        <PickupSheet childId={childId} pickup={null} onClose={close} />
      ) : null}
      {open?.kind === 'edit' ? (
        <PickupSheet childId={childId} pickup={open.pickup} onClose={close} />
      ) : null}
      {open?.kind === 'remove' ? <RemovePickup pickup={open.pickup} onClose={close} /> : null}
    </>
  );
}

const STATUS_BADGE: Readonly<
  Record<AuthorizedPickup['status'], Required<Pick<BadgeProps, 'tone' | 'icon'>>>
> = {
  active: { tone: 'success', icon: CircleCheck },
  pending_approval: { tone: 'warning', icon: Clock },
  inactive: { tone: 'danger', icon: Ban },
};

interface PickupCardProps {
  readonly pickup: AuthorizedPickup;
  /** Shown above the person, such as the child's name in the approval queue. */
  readonly heading?: ReactNode;
  readonly children?: ReactNode;
}

export function PickupCard({ pickup, heading, children }: PickupCardProps) {
  const t = useTranslations('pickups');
  const locale = useLocale();
  const { valid_until: lastDay } = pickup;
  const expired = pickup.status === 'active' && lastDay !== null && lastDay < today();
  const id = pickup.national_id ?? pickup.national_id_masked;
  return (
    <Card>
      {heading}
      <div className="flex items-center gap-4">
        <Avatar
          name={pickup.full_name}
          thumb={pickup.photo_thumb_url}
          mediaId={pickup.photo_media_id}
          size="lg"
        />
        <div className="min-w-0">
          <h3 className="font-semibold">
            <bdi>{pickup.full_name}</bdi>
          </h3>
          <p dir="auto" className="text-body-sm text-secondary">
            {pickup.relationship}
          </p>
        </div>
        {expired ? (
          // The gate refuses this person, whatever the status says.
          <Badge tone="danger" icon={CalendarX2} className="ms-auto">
            {t('expired')}
          </Badge>
        ) : (
          <Badge {...STATUS_BADGE[pickup.status]} className="ms-auto">
            {t(`status.${pickup.status}`)}
          </Badge>
        )}
      </div>
      {pickup.status === 'pending_approval' ? (
        <p className="font-medium text-warning-600">{t('pendingWarning')}</p>
      ) : null}
      {lastDay ? (
        <p className="text-body-sm text-secondary">
          {t(lastDay < today() ? 'ended' : 'until', { date: formatDate(lastDay, locale) })}
        </p>
      ) : null}
      <PhotoStatus mediaId={pickup.photo_thumb_url ? null : pickup.photo_media_id} />
      <Contact phone={pickup.phone} />
      {id ? (
        <p className="text-body-sm text-secondary">
          {t('idNumber')}: <bdi dir="ltr">{id}</bdi>
        </p>
      ) : null}
      {pickup.identity_descriptor ? (
        <p className="text-body-sm text-secondary">
          {t('descriptor')}: <bdi>{pickup.identity_descriptor}</bdi>
        </p>
      ) : null}
      {children}
    </Card>
  );
}

interface PickupActionsProps {
  readonly pickup: AuthorizedPickup;
  readonly onOpen: (open: Open) => void;
}

function PickupActions({ pickup, onOpen }: PickupActionsProps) {
  const t = useTranslations();
  const { can, is } = useViewer();
  const api = useApi();
  const { refresh } = useChildKeys(pickup.child_id);
  const approve = useApprove(pickup);
  const suspend = useMutation({
    mutationFn: (is_active: boolean) =>
      api.request('patch', '/children/{id}/authorized-pickups/{pickupId}', {
        params: { id: pickup.child_id, pickupId: pickup.id },
        ifMatch: versionTag(pickup.version),
        body: { is_active },
      }),
    onSettled: () => refresh(),
  });
  const pending = pickup.status === 'pending_approval';
  if (!can('pickup:update') && !(pending && can('pickup:approve'))) return null;
  return (
    <>
      <Failure error={approve.error ?? suspend.error} />
      <div className="-mx-3 -mb-2 flex flex-wrap items-center border-t border-default pt-2">
        {pending && can('pickup:approve') ? (
          <Button className="mx-3" loading={approve.isPending} onClick={() => approve.mutate()}>
            {t('pickups.approve')}
          </Button>
        ) : null}
        {can('pickup:update') ? (
          <Action onClick={() => onOpen({ kind: 'edit', pickup })}>{t('common.edit')}</Action>
        ) : null}
        {/* A parent may change or remove an entry, but not decide whether it counts. */}
        {!pending && can('pickup:update') && !is('PARENT') ? (
          <Button
            variant="ghost"
            className="px-3 text-body-sm"
            loading={suspend.isPending}
            onClick={() => suspend.mutate(pickup.status === 'inactive')}
          >
            {t(pickup.status === 'inactive' ? 'pickups.resume' : 'pickups.suspend')}
          </Button>
        ) : null}
        {can('pickup:delete') ? (
          <Action onClick={() => onOpen({ kind: 'remove', pickup })}>{t('common.remove')}</Action>
        ) : null}
      </div>
    </>
  );
}

/** Lets a person collect the child. A 409 means that the entry changed since it was read. */
export function useApprove(pickup: AuthorizedPickup) {
  const t = useTranslations('pickups');
  const api = useApi();
  const { refresh } = useChildKeys(pickup.child_id);
  return useMutation({
    mutationFn: () =>
      api.request('post', '/children/{id}/authorized-pickups/{pickupId}/approve', {
        params: { id: pickup.child_id, pickupId: pickup.id },
        ifMatch: versionTag(pickup.version),
      }),
    onSuccess: () => toast.success(t('approved', { name: pickup.full_name })),
    onSettled: () => refresh(),
  });
}

interface PickupSheetProps {
  readonly childId: string;
  readonly pickup: AuthorizedPickup | null;
  readonly onClose: () => void;
}

function PickupSheet({ childId, pickup, onClose }: PickupSheetProps) {
  const t = useTranslations();
  const api = useApi();
  const { is } = useViewer();
  const { refresh } = useChildKeys(childId);
  const [uploading, setUploading] = useState(false);
  const form = useForm({
    schema: pickup ? pickupUpdateRequestSchema : pickupCreateRequestSchema,
    changesOnly: pickup !== null,
    send: (body: RequestBodyOf<'/children/{id}/authorized-pickups', 'post'>) =>
      pickup
        ? api.request('patch', '/children/{id}/authorized-pickups/{pickupId}', {
            params: { id: childId, pickupId: pickup.id },
            ifMatch: versionTag(pickup.version),
            body,
          })
        : api.request('post', '/children/{id}/authorized-pickups', {
            params: { id: childId },
            body,
          }),
    onDone: (saved) => {
      void refresh();
      if (saved) toast.success(t('common.saved'));
      onClose();
    },
  });
  const masked = pickup?.national_id_masked;
  const optional = pickup ? { 'data-nullable': '' } : {};
  return (
    <Sheet
      title={pickup ? t('pickups.edit', { name: pickup.full_name }) : t('pickups.add')}
      onClose={onClose}
    >
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        {is('PARENT') ? (
          <p className="rounded-md bg-warning-100 p-3">
            {t(pickup?.status === 'active' ? 'pickups.editWarning' : 'pickups.pendingWarning')}
          </p>
        ) : null}
        <FileField
          name="/photo_media_id"
          label={t('fields.photo')}
          ownerType="pickup_photo"
          ownerId={childId}
          current={pickup?.photo_media_id ?? null}
          error={form.messageFor('/photo_media_id')}
          onUploading={setUploading}
          preview={(id) => <Avatar name={pickup?.full_name ?? ''} mediaId={id} size="lg" />}
        />
        <Input
          label={t('fields.fullName')}
          name="/full_name"
          dir="auto"
          maxLength={200}
          requiredText={t('common.required')}
          defaultValue={pickup?.full_name}
          error={form.messageFor('/full_name')}
        />
        <Input
          label={t('fields.relationship')}
          helper={t('pickups.relationshipHelp')}
          name="/relationship"
          dir="auto"
          maxLength={100}
          requiredText={t('common.required')}
          defaultValue={pickup?.relationship}
          error={form.messageFor('/relationship')}
        />
        <Input
          label={t('fields.phone')}
          helper={t('fields.phoneHelp')}
          name="/phone"
          type="tel"
          dir="ltr"
          maxLength={30}
          requiredText={t('common.required')}
          defaultValue={pickup?.phone}
          error={form.messageFor('/phone')}
        />
        <Input
          label={t('fields.nationalId')}
          helper={
            masked ? t('fields.nationalIdKept', { masked: `\u2066${masked}\u2069` }) : undefined
          }
          name="/national_id"
          dir="ltr"
          maxLength={30}
          autoComplete="off"
          error={form.messageFor('/national_id')}
        />
        <Input
          label={t('pickups.descriptor')}
          helper={t('pickups.descriptorHelp')}
          name="/identity_descriptor"
          dir="auto"
          maxLength={300}
          defaultValue={pickup?.identity_descriptor ?? ''}
          error={form.messageFor('/identity_descriptor')}
          {...optional}
        />
        <Input
          label={t('pickups.validUntil')}
          helper={t('pickups.validUntilHelp')}
          name="/valid_until"
          type="date"
          dir="ltr"
          defaultValue={pickup?.valid_until ?? ''}
          error={form.messageFor('/valid_until')}
          {...optional}
        />
        <Button type="submit" loading={form.pending} disabled={uploading} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

interface RemovePickupProps {
  readonly pickup: AuthorizedPickup;
  /** The person was never approved, so this is an answer to a request. */
  readonly refusing?: boolean;
  readonly onClose: () => void;
}

export function RemovePickup({ pickup, refusing, onClose }: RemovePickupProps) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(pickup.child_id);
  const remove = useMutation({
    mutationFn: () =>
      api.request('delete', '/children/{id}/authorized-pickups/{pickupId}', {
        params: { id: pickup.child_id, pickupId: pickup.id },
      }),
    onSuccess: () => {
      void refresh();
      onClose();
    },
  });
  return (
    <Confirm
      title={t(refusing ? 'approvals.refuseTitle' : 'pickups.removeTitle', {
        name: pickup.full_name,
      })}
      body={t(refusing ? 'approvals.refuseBody' : 'pickups.removeBody')}
      action={t(refusing ? 'approvals.refuseShort' : 'common.remove')}
      pending={remove.isPending}
      failure={<Failure error={remove.error} />}
      onConfirm={() => remove.mutate()}
      onClose={onClose}
    />
  );
}
