'use client';

import { clsx } from 'clsx';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { hrefFor, pageAt, type SectionId, type SurfaceAccess } from '@/lib/surfaces';
import { CountBadge } from './notifications/bell';
import { useUnreadCount } from './notifications/data';
import { SectionIcon } from './section-icon';

interface BottomNavProps {
  readonly access: SurfaceAccess;
  readonly sections: readonly SectionId[];
  /** The raised center action (teacher Log, Design §4.1). */
  readonly raised?: SectionId;
  readonly className?: string;
  /** An extra item after the links, such as the console's "more" button. */
  readonly children?: ReactNode;
}

export const bottomNavItem =
  'focus-ring flex min-h-touch-lg flex-1 flex-col items-center justify-center gap-1 px-1 text-center text-caption font-medium';

export function BottomNav({ access, sections, raised, className, children }: BottomNavProps) {
  const t = useTranslations();
  const current = pageAt(access, usePathname())?.section;
  return (
    <nav
      aria-label={t('shell.mainNavigation')}
      className={clsx(
        'sticky bottom-0 z-sticky border-t border-default bg-surface pb-[env(safe-area-inset-bottom)]',
        className,
      )}
    >
      <ul className="flex items-end px-2 py-1">
        {sections.map((section) => {
          const href = hrefFor(access, section);
          const active = section === current;
          return (
            <li key={section} className="flex flex-1 justify-center">
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={clsx(
                  bottomNavItem,
                  section === raised
                    ? '-mt-5 h-fab w-fab flex-none rounded-full bg-primary-600 text-inverse shadow-2'
                    : active
                      ? 'rounded-md text-primary-600'
                      : 'rounded-md text-secondary',
                )}
              >
                {section === 'inbox' ? (
                  <InboxItem access={access} />
                ) : (
                  <>
                    <SectionIcon section={section} />
                    {t(`sections.${section}`)}
                  </>
                )}
              </Link>
            </li>
          );
        })}
        {children ? <li className="flex flex-1 justify-center">{children}</li> : null}
      </ul>
    </nav>
  );
}

/** Where the inbox is a tab, the tab counts what the bell counts elsewhere. */
function InboxItem({ access: { surface } }: { access: SurfaceAccess }) {
  const t = useTranslations();
  const count = useUnreadCount(surface);
  return (
    <>
      <span className="relative px-4">
        <SectionIcon section="inbox" />
        <CountBadge count={count} />
      </span>
      {t('sections.inbox')}
      {count > 0 ? <span className="sr-only">{t('notifications.unread', { count })}</span> : null}
    </>
  );
}
