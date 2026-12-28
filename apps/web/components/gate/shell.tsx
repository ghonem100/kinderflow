import type { ReactNode } from 'react';
import { QueueNotices } from '@/components/attendance/queue-notices';
import { OfflineBanner } from '@/components/offline-banner';
import { MAIN_ID } from '@/components/skip-link';
import { GateExit } from './lock';
import { StatusStrip } from './status-strip';

/**
 * Kiosk shell (Design §4.1, §11): no navigation, a status strip and one action
 * zone. `light` locks the light theme against outdoor glare.
 */
export function GateShell({ children }: { children: ReactNode }) {
  return (
    <div className="light flex min-h-dvh flex-col bg-app text-primary">
      <header className="flex min-h-touch-lg items-center gap-6 border-b border-default bg-surface px-8">
        <StatusStrip />
        <div className="ms-auto">
          <GateExit />
        </div>
      </header>
      <OfflineBanner />
      <QueueNotices />
      <main id={MAIN_ID} tabIndex={-1} className="flex flex-1 flex-col p-8">
        {children}
      </main>
    </div>
  );
}
