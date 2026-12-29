'use client';

import {
  CREDIT_NOTE_STATUS,
  creditNoteRejectRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { formatDate } from '@kf/i18n';
import { Button, StatusBadge, Textarea, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Card } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { Money } from '@/components/money';
import { PagedList } from '@/components/paged-list';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { Tabs } from '@/components/tabs';
import { useApi } from '@/lib/api/provider';
import { isolate } from '@/lib/isolate';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import { useCreditNotes, useRefreshBilling, useRefusal, type CreditNote } from './data';

/** What was taken off issued invoices, and what is asked for (BR-08). */
export function CreditNotes() {
  const t = useTranslations();
  return (
    <>
      <h1 className="mb-4 text-h1 font-semibold">{t('sections.credit-notes')}</h1>
      <Tabs
        label={t('sections.credit-notes')}
        tabs={CREDIT_NOTE_STATUS.map((id) => ({ id, label: t(`billing.creditTabs.${id}`) }))}
      >
        {(status) => <CreditNoteList key={status} status={status} />}
      </Tabs>
    </>
  );
}

/** With a title it is a part of another page, and is not there when it is empty. */
export function CreditNoteList({
  status,
  title,
}: {
  status: CreditNote['status'];
  title?: string;
}) {
  const t = useTranslations('billing');
  const query = useCreditNotes(status);
  if (title && !query.data?.pages.some((page) => page.data.length > 0)) return null;
  const list = (
    <PagedList query={query} empty={t('noCreditNotes')}>
      {(note) => <CreditNoteCard key={note.id} note={note} />}
    </PagedList>
  );
  if (!title) return list;
  return (
    <section aria-labelledby="waiting-credits">
      <h2 id="waiting-credits" className="mb-3 text-h2 font-semibold">
        {title}
      </h2>
      {list}
    </section>
  );
}

function CreditNoteCard({ note }: { note: CreditNote }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const { can } = useViewer();
  const [open, setOpen] = useState<'approve' | 'reject' | null>(null);
  const close = () => setOpen(null);
  const { invoice, amount_minor, currency, status, reason, created_by, created_at } = note;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col items-start gap-1">
          <h3 className="text-h3 font-semibold">
            <bdi>{invoice.child.name[locale]}</bdi>
          </h3>
          <Link
            href={recordHref('console', 'invoices', invoice.id)}
            className="focus-ring rounded-sm text-primary-600 underline underline-offset-4"
          >
            <bdi>{invoice.number}</bdi>
          </Link>
          <StatusBadge of="CreditNoteStatus" value={status} locale={locale} />
        </div>
        <Money className="text-h3" value={{ amount_minor, currency }} />
      </div>
      <p dir="auto">{reason}</p>
      <p className="text-body-sm text-secondary">
        {[
          ...(note.number ? [isolate(note.number)] : []),
          ...(created_by ? [t('askedBy', { name: isolate(created_by.display_name) })] : []),
          formatDate(created_at, locale),
        ].join(' · ')}
      </p>
      {note.decision_note ? (
        <p className="text-body-sm">{t('rejectedBecause', { note: note.decision_note })}</p>
      ) : null}
      {status === 'PENDING' && can('fee-plan:approve') ? (
        <div className="mt-auto flex flex-wrap gap-3 border-t border-default pt-3">
          <Button onClick={() => setOpen('approve')}>{t('approve')}</Button>
          <Button variant="secondary" onClick={() => setOpen('reject')}>
            {t('reject')}
          </Button>
        </div>
      ) : null}
      {open === 'approve' ? <Approve note={note} onClose={close} /> : null}
      {open === 'reject' ? <Reject note={note} onClose={close} /> : null}
    </Card>
  );
}

interface DecisionProps {
  readonly note: CreditNote;
  readonly onClose: () => void;
}

function Approve({ note: { id, invoice, amount_minor, currency }, onClose }: DecisionProps) {
  const t = useTranslations('billing');
  const api = useApi();
  const refresh = useRefreshBilling();
  const refusal = useRefusal();
  const approve = useMutation({
    mutationFn: () => api.request('post', '/credit-notes/{id}/approve', { params: { id } }),
    onSuccess: () => {
      toast.success(t('creditApproved'));
      onClose();
      void refresh();
    },
  });
  return (
    <Confirm
      destructive={false}
      title={t('approveCreditTitle')}
      body={t.rich('approveCreditBody', {
        number: isolate(invoice.number),
        amount: () => <Money value={{ amount_minor, currency }} />,
      })}
      action={t('approve')}
      pending={approve.isPending}
      failure={<Failure error={approve.error} message={refusal(approve.error)} />}
      onConfirm={() => approve.mutate()}
      onClose={onClose}
    />
  );
}

function Reject({ note: { id }, onClose }: DecisionProps) {
  const t = useTranslations();
  const api = useApi();
  const refresh = useRefreshBilling();
  const form = useForm({
    schema: creditNoteRejectRequestSchema,
    send: (body: RequestBodyOf<'/credit-notes/{id}/reject', 'post'>) =>
      api.request('post', '/credit-notes/{id}/reject', { params: { id }, body }),
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={t('billing.rejectCredit')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <Textarea
          label={t('billing.reason')}
          helper={t('billing.rejectHelp')}
          name="/note"
          dir="auto"
          rows={3}
          maxLength={500}
          requiredText={t('common.required')}
          error={form.messageFor('/note')}
        />
        <Button type="submit" loading={form.pending} className="min-h-touch-lg">
          {t('billing.reject')}
        </Button>
      </form>
    </Sheet>
  );
}
