'use client';

import {
  medicalRecordCreateRequestSchema,
  medicalRecordUpdateRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { Badge, Button, Input, Select, StatusBadge, Textarea, toast } from '@kf/ui';
import { useQuery } from '@tanstack/react-query';
import { BellRing } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Checkbox, EnumOptions, Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { useChildKeys, versionTag, type MedicalRecord } from './data';
import { Action } from './guardians';
import { Card, Loaded } from './section';

type FullRecord = Extract<MedicalRecord, { view: 'full' }>;

/** Full records for some roles, alerts without notes for the others (FL-05). */
export function Medical({ childId }: { childId: string }) {
  const t = useTranslations('medical');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const api = useApi();
  const { can } = useViewer();
  const { key } = useChildKeys(childId);
  const [open, setOpen] = useState<FullRecord | 'new' | null>(null);
  const records = useQuery({
    queryKey: key('medical'),
    queryFn: ({ signal }) =>
      api.request('get', '/children/{id}/medical-records', { params: { id: childId }, signal }),
    select: ({ data }) => data,
  });
  // Teachers and receptionists get alerts only, so an empty list does not mean "nothing recorded".
  const alertsOnly = !can('medical:create') && records.data?.every(({ view }) => view === 'alert');
  return (
    <>
      {can('medical:create') ? (
        <Button variant="secondary" className="mb-4" onClick={() => setOpen('new')}>
          {t('add')}
        </Button>
      ) : null}
      <Loaded query={records}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">{t(alertsOnly ? 'emptyAlerts' : 'empty')}</p>
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {rows.map((record) => (
                <Card key={record.id}>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      of="MedicalRecordCategory"
                      value={record.category}
                      locale={locale}
                    />
                    {record.view === 'alert' || record.is_alert ? (
                      <Badge tone="danger" icon={BellRing}>
                        {t('alertBadge')}
                      </Badge>
                    ) : null}
                  </div>
                  <h3 className="font-semibold" dir="auto">
                    {record.summary}
                  </h3>
                  {record.view === 'full' && record.notes ? (
                    <p dir="auto" className="whitespace-pre-line text-secondary">
                      {record.notes}
                    </p>
                  ) : null}
                  {record.view === 'full' && can('medical:update') ? (
                    <div className="-mx-3 -mb-2 border-t border-default pt-2">
                      <Action onClick={() => setOpen(record)}>{tCommon('edit')}</Action>
                    </div>
                  ) : null}
                </Card>
              ))}
            </ul>
          )
        }
      </Loaded>
      {open ? (
        <RecordSheet
          childId={childId}
          record={open === 'new' ? null : open}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}

interface RecordSheetProps {
  readonly childId: string;
  readonly record: FullRecord | null;
  readonly onClose: () => void;
}

function RecordSheet({ childId, record, onClose }: RecordSheetProps) {
  const t = useTranslations();
  const api = useApi();
  const { refresh } = useChildKeys(childId);
  const form = useForm({
    schema: record ? medicalRecordUpdateRequestSchema : medicalRecordCreateRequestSchema,
    changesOnly: record !== null,
    send: (body: RequestBodyOf<'/children/{id}/medical-records', 'post'>) =>
      record
        ? api.request('patch', '/children/{id}/medical-records/{recId}', {
            params: { id: childId, recId: record.id },
            ifMatch: versionTag(record.version),
            body,
          })
        : api.request('post', '/children/{id}/medical-records', {
            params: { id: childId },
            body,
          }),
    onDone: (saved) => {
      void refresh();
      if (saved) toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t(record ? 'medical.edit' : 'medical.add')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <MedicalFields at="" record={record} messageFor={form.messageFor} />
        <Button type="submit" loading={form.pending} className="mt-2">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

interface MedicalFieldsProps {
  readonly at: string;
  readonly record?: FullRecord | null;
  readonly messageFor: (name: string) => string | undefined;
}

export function MedicalFields({ at, record, messageFor }: MedicalFieldsProps) {
  const t = useTranslations();
  return (
    <>
      <Select
        label={t('medical.category')}
        name={`${at}/category`}
        requiredText={t('common.required')}
        defaultValue={record?.category}
        error={messageFor(`${at}/category`)}
      >
        <EnumOptions of="MedicalRecordCategory" />
      </Select>
      <Input
        label={t('medical.summary')}
        helper={t('medical.summaryHelp')}
        name={`${at}/summary`}
        dir="auto"
        maxLength={200}
        requiredText={t('common.required')}
        defaultValue={record?.summary}
        error={messageFor(`${at}/summary`)}
      />
      <Checkbox
        label={t('medical.isAlert')}
        helper={t('medical.isAlertHelp')}
        name={`${at}/is_alert`}
        // An allergy that nobody sees is the worse mistake, so a new record starts as an alert.
        defaultChecked={record ? record.is_alert : true}
      />
      <Textarea
        label={t('fields.notes')}
        helper={t('medical.notesHelp')}
        name={`${at}/notes`}
        dir="auto"
        maxLength={4000}
        data-nullable={record ? '' : undefined}
        defaultValue={record?.notes ?? ''}
        error={messageFor(`${at}/notes`)}
      />
    </>
  );
}
