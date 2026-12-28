'use client';

import { clsx } from 'clsx';
import { Bell, CircleUser, Menu, PanelRightClose, PanelRightOpen, Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { hrefFor, type SectionId, type SurfaceAccess } from '@/lib/surfaces';
import { BottomNav, bottomNavItem } from './bottom-nav';
import { LocaleSwitch } from './locale-switch';
import { SectionIcon } from './section-icon';
import { MAIN_ID, SkipLink } from './skip-link';

/** Design §4.1: four items on a phone, the rest behind the drawer. */
const BOTTOM_NAV_ITEMS = 4;

interface NavListProps {
  readonly access: SurfaceAccess;
  readonly collapsed?: boolean;
}

function NavList({ access, collapsed = false }: NavListProps) {
  const t = useTranslations();
  const pathname = usePathname();
  const item = (section: SectionId) => {
    const href = hrefFor(access, section);
    const active = pathname === href;
    return (
      <li key={section}>
        <Link
          href={href}
          aria-current={active ? 'page' : undefined}
          title={collapsed ? t(`sections.${section}`) : undefined}
          className={clsx(
            'focus-ring flex min-h-touch items-center gap-3 rounded-md px-3 font-medium',
            collapsed && 'justify-center',
            active
              ? 'bg-primary-100 text-primary'
              : 'text-secondary hover:bg-sunken hover:text-primary',
          )}
        >
          <SectionIcon section={section} />
          <span className={clsx(collapsed && 'sr-only')}>{t(`sections.${section}`)}</span>
        </Link>
      </li>
    );
  };

  return (
    <nav aria-label={t('shell.mainNavigation')} className="flex-1 overflow-y-auto p-3">
      <ul className="flex flex-col gap-1">{access.primary.map(item)}</ul>
      {access.secondary.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-1 border-t border-default pt-4">
          {access.secondary.map(item)}
        </ul>
      ) : null}
    </nav>
  );
}

const iconButton =
  'focus-ring flex size-touch shrink-0 items-center justify-center rounded-md disabled:opacity-disabled';

interface ConsoleShellProps {
  readonly access: SurfaceAccess;
  readonly children: ReactNode;
}

/**
 * Owner, manager, accountant and platform shell. The platform plane gets a
 * neutral-900 topbar so it cannot be mistaken for a tenant (Design §4.1).
 */
export function ConsoleShell({ access, children }: ConsoleShellProps) {
  const t = useTranslations();
  const pathname = usePathname();
  const drawer = useRef<HTMLDialogElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const platform = access.surface === 'platform';
  const current = [...access.primary, ...access.secondary].find(
    (section) => hrefFor(access, section) === pathname,
  );

  // A followed link closes the drawer.
  useEffect(() => drawer.current?.close(), [pathname]);

  const openDrawer = () => drawer.current?.showModal();
  const CollapseIcon = collapsed ? PanelRightOpen : PanelRightClose;

  return (
    <div className="flex min-h-dvh">
      <SkipLink />

      <aside
        className={clsx(
          'sticky top-0 hidden h-dvh shrink-0 flex-col border-e border-default bg-surface lg:flex',
          collapsed ? 'w-sidebar-rail' : 'w-sidebar',
        )}
      >
        <div className="flex min-h-topbar items-center px-4 text-h3 font-semibold text-primary-600">
          {collapsed ? 'KF' : 'KinderFlow'}
        </div>
        <NavList access={access} collapsed={collapsed} />
        <button
          type="button"
          aria-pressed={collapsed}
          onClick={() => setCollapsed((value) => !value)}
          className="focus-ring m-3 flex min-h-touch items-center justify-center gap-3 rounded-md text-secondary hover:bg-sunken"
        >
          <CollapseIcon aria-hidden className="size-5 ltr:-scale-x-100" />
          <span className={clsx(collapsed && 'sr-only')}>{t('shell.collapseMenu')}</span>
        </button>
      </aside>

      <dialog
        ref={drawer}
        aria-label={t('shell.menu')}
        className="ms-0 me-auto my-0 h-dvh max-h-none w-sidebar flex-col bg-surface text-primary shadow-3 backdrop:bg-neutral-950/50 open:flex"
      >
        <div className="flex min-h-topbar items-center justify-between px-4">
          <span className="text-h3 font-semibold text-primary-600">KinderFlow</span>
          <button
            type="button"
            aria-label={t('shell.closeMenu')}
            onClick={() => drawer.current?.close()}
            className={iconButton}
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <NavList access={access} />
      </dialog>

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className={clsx(
            'sticky top-0 z-sticky flex min-h-topbar items-center gap-2 px-4',
            platform ? 'dark bg-neutral-900 text-primary' : 'border-b border-default bg-surface',
          )}
        >
          <button
            type="button"
            aria-label={t('shell.openMenu')}
            onClick={openDrawer}
            className={clsx(iconButton, 'hidden md:flex lg:hidden')}
          >
            <Menu aria-hidden className="size-5" />
          </button>
          <nav aria-label={t('shell.breadcrumb')} className="min-w-0 flex-1">
            <ol className="flex items-center gap-2 text-body-sm">
              <li className="hidden text-secondary sm:block">
                {t(`surfaces.${platform ? 'platform' : 'console'}`)}
              </li>
              {current ? (
                <li aria-current="page" className="truncate font-medium">
                  <span aria-hidden className="hidden pe-2 text-secondary sm:inline">
                    /
                  </span>
                  {t(`sections.${current}`)}
                </li>
              ) : null}
            </ol>
          </nav>
          <LocaleSwitch />
          {/* Slots from Design §4.1. Each is enabled by the task that owns it. */}
          <button type="button" aria-label={t('shell.search')} disabled className={iconButton}>
            <Search aria-hidden className="size-5" />
          </button>
          <button
            type="button"
            aria-label={t('shell.notifications')}
            disabled
            className={iconButton}
          >
            <Bell aria-hidden className="size-5" />
          </button>
          <button type="button" aria-label={t('shell.account')} disabled className={iconButton}>
            <CircleUser aria-hidden className="size-5" />
          </button>
        </header>

        <main id={MAIN_ID} tabIndex={-1} className="mx-auto w-full max-w-content flex-1 p-4 lg:p-6">
          {children}
        </main>

        <BottomNav
          access={access}
          sections={access.primary.slice(0, BOTTOM_NAV_ITEMS)}
          className="md:hidden"
        >
          <button
            type="button"
            onClick={openDrawer}
            className={clsx(bottomNavItem, 'rounded-md text-secondary')}
          >
            <Menu aria-hidden className="size-5" />
            {t('shell.more')}
          </button>
        </BottomNav>
      </div>
    </div>
  );
}
