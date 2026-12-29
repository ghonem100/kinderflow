'use client';

import { tenantExportRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { formatDateTime } from '@kf/i18n';
import { Button, buttonVariants, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { Download, PackageOpen } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useAddressFilters } from '@/components/billing/data';
import { TextLink } from '@/components/billing/parts';
import { Card, Facts } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { PagedList } from '@/components/paged-list';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useBytes } from '@/components/subscription/usage';
import { useApi } from '@/lib/api/provider';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import { useRequestKey } from '@/lib/use-request-key';
import { useMyGrant, useRefresh, useTenantExports, type TenantExport } from './data';
import { ExportBadge, ReasonField, TenantField } from './parts';

/** Full exports, one nursery at a time. The choice is in the address. */
export function PlatformExports() {
  const t = useTranslations();
  const { values, change } = useAddressFilters(['tenant']);
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-h1 font-semibold">{t('sections.exports')}</h1>
      <div className="max-w-form">
        <TenantField value={values.tenant} onChange={(tenant) => change({ tenant })} />
      </div>
      {values.tenant ? <TenantExports key={values.tenant} tenantId={values.tenant} /> : null}
    </div>
  );
}

/** Everything that a nursery has, in one encrypted archive (KF-S7-PLAT-006). */
export function TenantExports({ tenantId }: { tenantId: string }) {
  const t = useTranslations('platform');
  const { can } = useViewer();
  const query = useTenantExports(tenantId);
  const [asking, setAsking] = useState(false);
  if (!can('platform:export')) return null;
  return (
    <section aria-labelledby="tenant-exports">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-4">
        <h2 id="tenant-exports" className="text-h2 font-semibold">
          {t('fullExports')}
        </h2>
        <Button variant="secondary" icon={<PackageOpen />} onClick={() => setAsking(true)}>
          {t('newExport')}
        </Button>
      </div>
      <PagedList query={query} empty={t('noExports')}>
        {(entry) => <ExportCard key={entry.id} entry={entry} />}
      </PagedList>
      {asking ? <NewExport tenantId={tenantId} onClose={() => setAsking(false)} /> : null}
    </section>
  );
}

function NewExport({ tenantId, onClose }: { tenantId: string; onClose: () => void }) {
  const t = useTranslations('platform');
  const api = useApi();
  const refresh = useRefresh();
  const { key, onInput } = useRequestKey();
  const form = useForm({
    schema: tenantExportRequestSchema,
    send: (body: RequestBodyOf<'/platform/tenants/{id}/exports', 'post'>) =>
      api.request('post', '/platform/tenants/{id}/exports', {
        params: { id: tenantId },
        idempotencyKey: key.current,
        body,
      }),
    onDone: () => {
      toast.success(t('exportStarted'));
      void refresh('tenant-exports');
      onClose();
    },
  });
  return (
    <Sheet title={t('newExport')} onClose={onClose}>
      <form {...form.handlers} onInput={onInput} noValidate className="flex flex-col gap-4">
        <p className="text-secondary">{t('exportBody')}</p>
        <Failure error={form.failure} />
        <ReasonField error={form.messageFor('/reason')} />
        <Button type="submit" loading={form.pending}>
          {t('startExport')}
        </Button>
      </form>
    </Sheet>
  );
}

function ExportCard({ entry }: { entry: TenantExport }) {
  const t = useTranslations('platform');
  const locale = useLocale();
  const bytes = useBytes();
  const { status, reason, requested_at, expires_at, size_bytes, checksum } = entry;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{formatDateTime(requested_at, locale)}</p>
        <ExportBadge status={status} />
      </div>
      <p dir="auto">{reason}</p>
      {status === 'ready' ? (
        <>
          <Facts
            rows={[
              [t('size'), size_bytes === null ? '—' : bytes(size_bytes)],
              [t('goes'), expires_at ? formatDateTime(expires_at, locale) : '—'],
            ]}
          />
          {checksum ? (
            <p className="text-body-sm text-secondary">
              SHA-256:{' '}
              <code dir="ltr" className="break-all">
                {checksum}
              </code>
            </p>
          ) : null}
          <GetArchive entry={entry} />
        </>
      ) : null}
    </Card>
  );
}

/** The archive holds all data of the nursery, so the link needs a grant that runs. */
function GetArchive({ entry: { id, tenant_id } }: { entry: TenantExport }) {
  const t = useTranslations('platform');
  const api = useApi();
  const grant = useMyGrant(tenant_id);
  const link = useMutation({
    // Neither the link nor the key stays in memory longer than the page needs it.
    gcTime: 0,
    mutationFn: () =>
      api.request('post', '/platform/tenant-exports/{id}/download', { params: { id } }),
  });
  if (!grant.data) return null;
  if (!grant.data.grant) {
    return (
      <p className="text-body-sm text-secondary">
        {t('needsGrant')}{' '}
        <TextLink href={recordHref('platform', 'tenants', tenant_id)}>{t('openAccess')}</TextLink>
      </p>
    );
  }
  return link.data ? (
    <div className="flex flex-col items-start gap-3">
      <a href={link.data.data.url} download className={buttonVariants({ className: 'gap-2' })}>
        <Download aria-hidden className="size-5" />
        {t('downloadArchive')}
      </a>
      <div className="w-full">
        <p className="text-body-sm text-secondary">{t('keyHelp')}</p>
        <code dir="ltr" className="mt-1 block rounded-sm bg-sunken p-2 break-all select-all">
          {link.data.data.key}
        </code>
      </div>
    </div>
  ) : (
    <div className="flex flex-col items-start gap-3">
      <Button variant="secondary" loading={link.isPending} onClick={() => link.mutate()}>
        {t('getLink')}
      </Button>
      <Failure error={link.error} />
    </div>
  );
}
