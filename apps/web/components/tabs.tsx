'use client';

import { cn } from '@kf/ui';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

interface TabsProps<T extends string> {
  readonly label: string;
  readonly tabs: readonly { readonly id: T; readonly label: string }[];
  readonly children: (id: T) => ReactNode;
}

/** Tabs whose choice is in the address, so a reload and a shared link keep it. */
export function Tabs<T extends string>({ label, tabs, children }: TabsProps<T>) {
  const baseId = useId();
  const pathname = usePathname();
  const asked = useSearchParams().get('tab');
  const list = useRef<HTMLDivElement>(null);
  const current = tabs.find(({ id }) => id === asked) ?? tabs[0];
  const currentId = current?.id;

  // On a phone the row of tabs is wider than the screen.
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [currentId]);

  if (!current) return null;

  const select = (index: number) => {
    const tab = tabs[index];
    if (!tab) return;
    window.history.replaceState(null, '', index === 0 ? pathname : `${pathname}?tab=${tab.id}`);
    list.current?.querySelectorAll('button')[index]?.focus();
  };

  const move = (event: KeyboardEvent) => {
    const index = tabs.indexOf(current);
    const forward = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
    const target = {
      ArrowRight: index + forward,
      ArrowLeft: index - forward,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select((target + tabs.length) % tabs.length);
  };

  return (
    <>
      <div
        ref={list}
        role="tablist"
        aria-label={label}
        onKeyDown={move}
        className="flex overflow-x-auto border-b border-default"
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${baseId}-${tab.id}`}
            aria-selected={tab === current}
            aria-controls={`${baseId}-panel`}
            tabIndex={tab === current ? 0 : -1}
            onClick={() => select(index)}
            className={cn(
              'focus-ring min-h-touch shrink-0 border-b-2 px-4 font-medium -outline-offset-2',
              tab === current
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-secondary hover:text-primary',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-${current.id}`}
        tabIndex={0}
        className="focus-ring rounded-sm py-6"
      >
        {children(current.id)}
      </div>
    </>
  );
}
