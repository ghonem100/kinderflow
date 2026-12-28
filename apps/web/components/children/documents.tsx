'use client';

import { childDocumentCreateRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { formatDate } from '@kf/i18n';
import { Badge, Button, Input, STATUS, Select, StatusBadge, toast } from '@kf/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CalendarX2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { EnumOptions, Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { today, useChildKeys, type ChildDocument } from './data';
import { Action } from './guardians';
import { FileField, useMedia } from './media';
import { Card, Loaded } from './section';

export function Documents({ childId }: { childId: string }) {
  const t = useTranslations('documents');
  const api = useApi();
  const { can } = useViewer();
  const { key } = useChildKeys(childId);
  const [open, setOpen] = useState<ChildDocument | 'new' | null>(null);
  const documents = useQuery({
    queryKey: key('documents'),
    queryFn: ({ signal }) =>
      api.request('get', '/children/{id}/documents', { params: { id: childId }, signal }),
    select: ({ data }) => data,
  });
  return (
    <>
      {can('document:create') ? (
        <Button variant="secondary" className="mb-4" onClick={() => setOpen('new')}>
          {t('add')}
        </Button>
      ) : null}
      <Loaded query={documents}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">{t('empty')}</p>
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {rows.map((document) => (
                <DocumentCard
                  key={document.id}
                  document={document}
                  onRemove={() => setOpen(document)}
                />
              ))}
            </ul>
          )
        }
      </Loaded>
      {open === 'new' ? <AddDocument childId={childId} onClose={() => setOpen(null)} /> : null}
      {open && open !== 'new' ? (
        <RemoveDocument childId={childId} document={open} onClose={() => setOpen(null)} />
      ) : null}
    </>
  );
}

function DocumentCard({ document, onRemove }: { document: ChildDocument; onRemove: () => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const { can } = useViewer();
  const { type, title, expires_on, media } = document;
  // The list says how the check went when it was read. Ask on, while it still runs.
  const checking = media.status === 'UPLOADING' || media.status === 'PROCESSING';
  const { data } = useMedia(checking ? media.id : null);
  const status = data?.status ?? media.status;
  const expired = expires_on !== null && expires_on < today();
  return (
    <Card>
      <p className="text-body-sm text-secondary">{STATUS.ChildDocumentType[type][locale]}</p>
      <h3 className="font-semibold" dir="auto">
        {title}
      </h3>
      {expired ? (
        <div>
          <Badge tone="warning" icon={CalendarX2}>
            {t('documents.expired', { date: formatDate(expires_on, locale) })}
          </Badge>
        </div>
      ) : expires_on ? (
        <p className="text-body-sm text-secondary">
          {t('documents.expires', { date: formatDate(expires_on, locale) })}
        </p>
      ) : null}
      {status === 'READY' ? null : (
        <div>
          <StatusBadge of="MediaStatus" value={status} locale={locale} />
        </div>
      )}
      <div className="-mx-3 -mb-2 flex flex-wrap border-t border-default pt-2">
        {status === 'READY' ? <OpenDocument mediaId={media.id} /> : null}
        {can('document:delete') ? <Action onClick={onRemove}>{t('common.remove')}</Action> : null}
      </div>
    </Card>
  );
}

/** Links live five minutes, so one is asked for when the document is opened. */
function OpenDocument({ mediaId }: { mediaId: string }) {
  const t = useTranslations('documents');
  const api = useApi();
  const open = useMutation({
    mutationFn: async (tab: Window | null) => {
      const { data } = await api
        .request('get', '/media/{id}', { params: { id: mediaId } })
        .catch((error: unknown) => {
          tab?.close();
          throw error;
        });
      const url = data.links?.url;
      if (url) (tab ?? window).location.assign(url);
      else tab?.close();
    },
  });
  return (
    <div>
      <Button
        variant="ghost"
        className="px-3 text-body-sm"
        loading={open.isPending}
        // A tab opened after the answer arrives counts as a popup and is blocked.
        onClick={() => {
          const tab = window.open('', '_blank');
          if (tab) tab.opener = null;
          open.mutate(tab);
        }}
      >
        {t('open')}
      </Button>
      <Failure error={open.error} />
    </div>
  );
}

interface SheetProps {
  readonly childId: string;
  readonly onClose: () => void;
}

function AddDocument({ childId, onClose }: SheetProps) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(childId);
  const [uploading, setUploading] = useState(false);
  const form = useForm({
    schema: childDocumentCreateRequestSchema,
    send: (body: RequestBodyOf<'/children/{id}/documents', 'post'>) =>
      api.request('post', '/children/{id}/documents', { params: { id: childId }, body }),
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('documents.add')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <FileField
          name="/media_id"
          label={t('documents.file')}
          helper={t('documents.fileHelp')}
          ownerType="child_document"
          ownerId={childId}
          error={form.messageFor('/media_id')}
          onUploading={setUploading}
        />
        <Select
          label={t('documents.type')}
          name="/type"
          requiredText={t('common.required')}
          error={form.messageFor('/type')}
        >
          <EnumOptions of="ChildDocumentType" />
        </Select>
        <Input
          label={t('documents.title')}
          name="/title"
          dir="auto"
          maxLength={200}
          requiredText={t('common.required')}
          error={form.messageFor('/title')}
        />
        <Input
          label={t('documents.expiresOn')}
          name="/expires_on"
          type="date"
          error={form.messageFor('/expires_on')}
        />
        <Button type="submit" loading={form.pending} disabled={uploading} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

function RemoveDocument({ childId, document, onClose }: SheetProps & { document: ChildDocument }) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(childId);
  const remove = useMutation({
    mutationFn: () =>
      api.request('delete', '/children/{id}/documents/{docId}', {
        params: { id: childId, docId: document.id },
      }),
    onSuccess: () => {
      void refresh();
      onClose();
    },
  });
  return (
    <Confirm
      title={t('documents.removeTitle', { title: document.title })}
      body={t('documents.removeBody')}
      action={t('common.remove')}
      pending={remove.isPending}
      failure={<Failure error={remove.error} />}
      onConfirm={() => remove.mutate()}
      onClose={onClose}
    />
  );
}
