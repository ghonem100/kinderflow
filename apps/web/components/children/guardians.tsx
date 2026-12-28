'use client';

import {
  guardianLinkRequestSchema,
  guardianLinkUpdateRequestSchema,
  guardianUpdateRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { Badge, Button, Input, STATUS, Select, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Checkbox, EnumOptions, Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { ApiError } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { useChildKeys, useGuardians, versionTag, type ChildGuardian } from './data';
import { GuardianPicker, type PickedGuardian } from './guardian-picker';
import { Avatar } from './media';
import { Card, Loaded } from './section';

type Open = { kind: 'add' } | { kind: 'details' | 'link' | 'unlink'; row: ChildGuardian };

export function Guardians({ childId }: { childId: string }) {
  const t = useTranslations('guardians');
  const { can } = useViewer();
  const guardians = useGuardians(childId);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      {can('guardian:create') ? (
        <Button variant="secondary" className="mb-4" onClick={() => setOpen({ kind: 'add' })}>
          {t('add')}
        </Button>
      ) : null}
      <Loaded query={guardians}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">{t('empty')}</p>
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {rows.map((row) => (
                <GuardianCard key={row.guardian.id} childId={childId} row={row} onOpen={setOpen} />
              ))}
            </ul>
          )
        }
      </Loaded>
      {open?.kind === 'add' ? <AddGuardian childId={childId} onClose={close} /> : null}
      {open?.kind === 'details' && open.row.guardian.view === 'full' ? (
        <EditGuardian childId={childId} guardian={open.row.guardian} onClose={close} />
      ) : null}
      {open?.kind === 'link' ? <EditLink childId={childId} row={open.row} onClose={close} /> : null}
      {open?.kind === 'unlink' ? <Unlink childId={childId} row={open.row} onClose={close} /> : null}
    </>
  );
}

interface GuardianCardProps {
  readonly childId: string;
  readonly row: ChildGuardian;
  readonly onOpen: (open: Open) => void;
}

function GuardianCard({ childId, row, onOpen }: GuardianCardProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { can, is } = useViewer();
  const parent = is('PARENT');
  const { guardian, relationship, is_primary } = row;
  return (
    <Card>
      <div className="flex items-center gap-3">
        <Avatar name={guardian.full_name} />
        <div>
          <h3 className="font-semibold">
            <bdi>{guardian.full_name}</bdi>
          </h3>
          <p className="text-body-sm text-secondary">
            {STATUS.GuardianRelationship[relationship][locale]}
          </p>
        </div>
        {is_primary ? (
          <Badge tone="info" icon={Star} className="ms-auto">
            {t('guardians.primary')}
          </Badge>
        ) : null}
      </div>
      <Contact phone={guardian.phone} email={guardian.email} />
      {guardian.view === 'full' ? (
        <>
          {guardian.national_id_masked ? (
            <p className="text-body-sm text-secondary">
              {t('fields.nationalId')}: <bdi dir="ltr">{guardian.national_id_masked}</bdi>
            </p>
          ) : null}
          {parent ? null : <Account childId={childId} guardian={guardian} />}
        </>
      ) : null}
      {can('guardian:update') && guardian.view === 'full' ? (
        <div className="-mx-3 -mb-2 flex flex-wrap border-t border-default pt-2">
          <Action onClick={() => onOpen({ kind: 'details', row })}>{t('common.edit')}</Action>
          {/* Who is a guardian of whom is for the nursery to say. */}
          {parent ? null : (
            <>
              <Action onClick={() => onOpen({ kind: 'link', row })}>{t('guardians.link')}</Action>
              <Action onClick={() => onOpen({ kind: 'unlink', row })}>
                {t('guardians.unlink')}
              </Action>
            </>
          )}
        </div>
      ) : null}
    </Card>
  );
}

export const Action = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <Button variant="ghost" className="px-3 text-body-sm" onClick={onClick}>
    {children}
  </Button>
);

export function Contact({ phone, email }: { phone: string; email?: string | null }) {
  const link = 'focus-ring rounded-sm text-primary-600 underline underline-offset-4';
  return (
    <p className="flex flex-wrap gap-x-6 gap-y-2">
      <a href={`tel:${phone}`} dir="ltr" className={link}>
        {phone}
      </a>
      {email ? (
        <a href={`mailto:${email}`} dir="ltr" className={`${link} break-all`}>
          {email}
        </a>
      ) : null}
    </p>
  );
}

type FullGuardian = Extract<ChildGuardian['guardian'], { view: 'full' }>;

/** Whether the guardian can sign in, and the way to invite them. */
export function Account({ childId, guardian }: { childId: string; guardian: FullGuardian }) {
  const t = useTranslations('guardians');
  const { can } = useViewer();
  const api = useApi();
  const { refresh } = useChildKeys(childId);
  const invite = useMutation({
    mutationFn: () =>
      api.request('post', '/guardians/{id}/invite', { params: { id: guardian.id } }),
    onSuccess: () => {
      toast.success(t('invited', { email: guardian.email ?? '' }));
      void refresh();
    },
  });
  const taken = invite.error instanceof ApiError && invite.error.code === 'DUPLICATE_RESOURCE';
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-body-sm text-secondary">{t(`account.${guardian.account}`)}</p>
      <Failure error={invite.error} message={taken ? t('emailTaken') : undefined} />
      {guardian.account === 'active' || !can('guardian:update') ? null : guardian.email ? (
        <Button variant="secondary" loading={invite.isPending} onClick={() => invite.mutate()}>
          {t(guardian.account === 'invited' ? 'inviteAgain' : 'invite')}
        </Button>
      ) : (
        <p className="text-body-sm text-secondary">{t('inviteNeedsEmail')}</p>
      )}
    </div>
  );
}

interface GuardianFieldsProps {
  /** Where the profile sits in the body, such as `/profile`. */
  readonly at: string;
  readonly guardian?: FullGuardian;
  readonly messageFor: (name: string) => string | undefined;
}

export function GuardianFields({ at, guardian, messageFor }: GuardianFieldsProps) {
  const t = useTranslations();
  const masked = guardian?.national_id_masked;
  return (
    <>
      <Input
        label={t('fields.fullName')}
        name={`${at}/full_name`}
        dir="auto"
        maxLength={200}
        requiredText={t('common.required')}
        defaultValue={guardian?.full_name}
        error={messageFor(`${at}/full_name`)}
      />
      <Input
        label={t('fields.phone')}
        helper={t('fields.phoneHelp')}
        name={`${at}/phone`}
        type="tel"
        dir="ltr"
        maxLength={30}
        requiredText={t('common.required')}
        defaultValue={guardian?.phone}
        error={messageFor(`${at}/phone`)}
      />
      <Input
        label={t('fields.email')}
        name={`${at}/email`}
        type="email"
        dir="ltr"
        maxLength={320}
        data-nullable={guardian ? '' : undefined}
        defaultValue={guardian?.email ?? ''}
        error={messageFor(`${at}/email`)}
      />
      <Input
        label={t('fields.nationalId')}
        helper={
          masked ? t('fields.nationalIdKept', { masked: `\u2066${masked}\u2069` }) : undefined
        }
        name={`${at}/national_id`}
        dir="ltr"
        maxLength={30}
        autoComplete="off"
        error={messageFor(`${at}/national_id`)}
      />
    </>
  );
}

interface LinkFieldsProps {
  readonly at: string;
  readonly relationship?: string;
  readonly primary?: boolean;
  readonly messageFor: (name: string) => string | undefined;
}

export function LinkFields({ at, relationship, primary, messageFor }: LinkFieldsProps) {
  const t = useTranslations();
  return (
    <>
      <Select
        label={t('fields.relationship')}
        name={`${at}/relationship`}
        requiredText={t('common.required')}
        defaultValue={relationship}
        error={messageFor(`${at}/relationship`)}
      >
        <EnumOptions of="GuardianRelationship" />
      </Select>
      <Checkbox
        label={t('guardians.primary')}
        helper={t('guardians.primaryHelp')}
        name={`${at}/is_primary`}
        defaultChecked={primary}
      />
    </>
  );
}

interface SheetProps {
  readonly childId: string;
  readonly onClose: () => void;
}

function AddGuardian({ childId, onClose }: SheetProps) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(childId);
  const guardians = useGuardians(childId);
  const [picked, setPicked] = useState<PickedGuardian | null>(null);
  const form = useForm({
    schema: guardianLinkRequestSchema,
    send: (body: RequestBodyOf<'/children/{id}/guardians', 'post'>) =>
      api.request('post', '/children/{id}/guardians', { params: { id: childId }, body }),
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('guardians.add')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <GuardianPicker
          at=""
          picked={picked}
          onPick={(guardian) => {
            form.forget();
            setPicked(guardian);
          }}
          taken={guardians.data?.map(({ guardian }) => guardian.id) ?? []}
          messageFor={form.messageFor}
        />
        <LinkFields at="" messageFor={form.messageFor} />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

export function EditGuardian({
  childId,
  guardian,
  onClose,
}: SheetProps & { guardian: FullGuardian }) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(childId);
  const form = useForm({
    schema: guardianUpdateRequestSchema,
    changesOnly: true,
    send: (body: RequestBodyOf<'/guardians/{id}', 'patch'>) =>
      api.request('patch', '/guardians/{id}', {
        params: { id: guardian.id },
        ifMatch: versionTag(guardian.version),
        body,
      }),
    onDone: (saved) => {
      void refresh();
      if (saved) toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('guardians.editDetails', { name: guardian.full_name })} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <GuardianFields at="" guardian={guardian} messageFor={form.messageFor} />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

function EditLink({ childId, row, onClose }: SheetProps & { row: ChildGuardian }) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(childId);
  const form = useForm({
    schema: guardianLinkUpdateRequestSchema,
    changesOnly: true,
    send: (body: RequestBodyOf<'/children/{id}/guardians/{guardianId}', 'patch'>) =>
      api.request('patch', '/children/{id}/guardians/{guardianId}', {
        params: { id: childId, guardianId: row.guardian.id },
        body,
      }),
    onDone: (saved) => {
      void refresh();
      if (saved) toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('guardians.editLink', { name: row.guardian.full_name })} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <LinkFields
          at=""
          relationship={row.relationship}
          primary={row.is_primary}
          messageFor={form.messageFor}
        />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

function Unlink({ childId, row, onClose }: SheetProps & { row: ChildGuardian }) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(childId);
  const unlink = useMutation({
    mutationFn: () =>
      api.request('delete', '/children/{id}/guardians/{guardianId}', {
        params: { id: childId, guardianId: row.guardian.id },
      }),
    onSuccess: () => {
      void refresh();
      onClose();
    },
  });
  return (
    <Confirm
      title={t('guardians.unlinkTitle', { name: row.guardian.full_name })}
      body={t('guardians.unlinkBody')}
      action={t('guardians.unlink')}
      pending={unlink.isPending}
      failure={<Failure error={unlink.error} />}
      onConfirm={() => unlink.mutate()}
      onClose={onClose}
    />
  );
}
