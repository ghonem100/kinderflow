import type { ReactNode } from 'react';
import { GateClock } from './gate-clock';
import { OfflineBanner } from './offline-banner';
import { OnlineStatus } from './online-status';
import { MAIN_ID } from './skip-link';

/**
 * Kiosk shell (Design §4.1, §11): no navigation, a status strip and one action
 * zone. `light` locks the light theme against outdoor glare. There is no exit
 * control yet because leaving gate mode requires a PIN check the API does not
 * offer until Sprint 3.
 */
export function GateShell({ children }: { children: ReactNode }) {
  return (
    <div className="light flex min-h-dvh flex-col bg-app text-primary">
      <header className="flex min-h-touch-lg items-center gap-6 border-b border-default bg-surface px-8">
        <GateClock />
        <OnlineStatus />
      </header>
      <OfflineBanner />
      <main id={MAIN_ID} tabIndex={-1} className="flex flex-1 flex-col p-8">
        {children}
      </main>
    </div>
  );
}
