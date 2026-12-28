import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { SectionId, SurfaceAccess } from '@/lib/surfaces';
import { AccountMenu } from './auth/account-menu';
import { BottomNav } from './bottom-nav';
import { LocaleSwitch } from './locale-switch';
import { MAIN_ID, SkipLink } from './skip-link';

interface AppShellProps {
  readonly access: SurfaceAccess;
  readonly raised?: SectionId;
  /** Sync status (teacher) or notifications (parent). */
  readonly status?: ReactNode;
  /** Persistent state below the top bar, such as the offline strip. */
  readonly banner?: ReactNode;
  readonly children: ReactNode;
}

/** Teacher and parent shell: top bar, content, bottom nav (Design §4.1). */
export function AppShell({ access, raised, status, banner, children }: AppShellProps) {
  const t = useTranslations('surfaces');
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="sticky top-0 z-sticky border-b border-default bg-surface pt-[env(safe-area-inset-top)]">
        <div className="flex min-h-topbar items-center justify-between gap-3 px-4">
          <span className="font-semibold">
            {t(access.surface === 'teacher' ? 'teacher' : 'parent')}
          </span>
          <div className="flex items-center gap-2">
            {status}
            <LocaleSwitch />
            <AccountMenu surface={access.surface} />
          </div>
        </div>
        {banner}
      </header>
      <main id={MAIN_ID} tabIndex={-1} className="flex-1 p-4">
        {children}
      </main>
      <BottomNav
        access={access}
        sections={access.primary}
        {...(raised === undefined ? {} : { raised })}
      />
    </div>
  );
}
