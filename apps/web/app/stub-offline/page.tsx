import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import { OfflineBanner } from '@/components/offline-banner';
import { ServiceWorkerSetup } from '@/components/service-worker';
import { WriteQueueProvider } from '@/lib/offline/provider';
import { isStubAuthEnabled } from '@/lib/session';
import { QueuePanel } from './queue-panel';

/**
 * Adds test events to the teacher queue. No surface records anything before
 * Sprint 3, so the offline tests use this page. It answers 404 unless the
 * development flag is on.
 */
export default async function StubOfflinePage() {
  await connection();
  if (!isStubAuthEnabled()) notFound();
  return (
    <WriteQueueProvider surface="teacher">
      <ServiceWorkerSetup pages={['/stub-offline']} />
      <OfflineBanner />
      <QueuePanel />
    </WriteQueueProvider>
  );
}
