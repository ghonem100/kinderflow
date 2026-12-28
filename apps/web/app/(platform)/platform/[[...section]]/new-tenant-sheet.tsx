'use client';

import type { ResponseBodyOf } from '@kf/contracts';
import { formatDateTime } from '@kf/i18n';
import { Button } from '@kf/ui';
import { CircleCheck, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import { NewTenantForm } from './new-tenant-form';

type Provisioned = ResponseBodyOf<'/platform/tenants', 'post'>['data'];

/**
 * Side sheet for a new nursery (Design §4.2). Closing it only hides it, so a
 * half-filled form is still there when it opens again.
 */
export function NewTenantSheet({ ref }: { ref: Ref<HTMLDialogElement> }) {
  const t = useTranslations('tenants');
  const locale = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  useImperativeHandle(ref, () => dialog.current as HTMLDialogElement);
  const [created, setCreated] = useState<Provisioned | null>(null);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="new-tenant-title"
      onClose={() => setCreated(null)}
      className="ms-auto me-0 my-0 h-dvh max-h-none w-full max-w-sheet flex-col bg-surface text-primary shadow-3 backdrop:bg-neutral-950/50 open:flex"
    >
      <div className="flex min-h-topbar shrink-0 items-center justify-between border-b border-default ps-6 pe-3">
        <h2 id="new-tenant-title" className="text-h3 font-semibold">
          {t('add')}
        </h2>
        <button
          type="button"
          aria-label={t('close')}
          onClick={() => dialog.current?.close()}
          className="focus-ring flex size-touch items-center justify-center rounded-md"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-6">
        {/* Always present, so that a screen reader hears the result arrive. */}
        <div role="status">
          {created ? (
            <>
              <CircleCheck aria-hidden className="size-8 text-success-600" />
              <p className="mt-3 text-h3 font-semibold">
                {t('done', { name: created.tenant.name[locale] })}
              </p>
              <p className="mt-2 text-secondary">
                {t.rich('invited', {
                  email: created.owner.email,
                  bdi: (text) => <bdi className="font-medium">{text}</bdi>,
                  date: formatDateTime(created.owner.invitation_expires_at, locale),
                })}
              </p>
            </>
          ) : null}
        </div>
        {created ? (
          <div className="mt-6 flex flex-wrap gap-3">
            <Button onClick={() => dialog.current?.close()}>{t('close')}</Button>
            <Button variant="secondary" onClick={() => setCreated(null)}>
              {t('another')}
            </Button>
          </div>
        ) : (
          <NewTenantForm onCreated={setCreated} />
        )}
      </div>
    </dialog>
  );
}
