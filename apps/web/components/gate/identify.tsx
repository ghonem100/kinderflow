'use client';

import { Button } from '@kf/ui';
import { ScanLine, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { PresenceBadge, useClassroomName } from '@/components/attendance/parts';
import { RosterPhoto } from '@/components/attendance/photo';
import { usePresence, useRoster } from '@/lib/attendance/provider';
import { MIN_QUERY, childIdFrom, searchChildren } from '@/lib/attendance/search';
import type { RosterChild } from '@/lib/attendance/types';
import { Scanner } from './scanner';

/** What fits on a tablet on its side without scrolling. */
const SHOWN = 8;

export function Identify({ onFound }: { onFound: (childId: string) => void }) {
  const t = useTranslations('gate');
  const locale = useLocale();
  const children = useRoster((state) => state.children);
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [unknown, setUnknown] = useState(false);
  const [scanning, setScanning] = useState(false);
  const matches = searchChildren(children.values(), query, locale);

  // `autoFocus` is ignored when a browser restores a page; this also covers coming back here.
  useEffect(() => field.current?.focus(), []);

  /** True when the text was a code, whoever it belongs to. */
  const open = (text: string): boolean => {
    const id = childIdFrom(text);
    if (!id) return false;
    setScanning(false);
    setQuery('');
    if (children.has(id)) onFound(id);
    else setUnknown(true);
    return true;
  };

  return (
    <section className="flex flex-1 flex-col gap-6">
      <h1 className="sr-only">{t('startTitle')}</h1>
      <form
        className="flex items-stretch gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!open(query) && matches.length === 1 && matches[0]) onFound(matches[0].id);
        }}
      >
        <label className="flex min-h-kiosk-action flex-1 items-center gap-4 rounded-xl border border-strong bg-surface px-6 outline-offset-(--kf-focus-offset) has-focus-visible:outline-(length:--kf-focus-width) has-focus-visible:outline-primary-600">
          <Search aria-hidden className="size-8 shrink-0 text-secondary" />
          <span className="sr-only">{t('search')}</span>
          <input
            ref={field}
            type="text"
            inputMode="search"
            autoComplete="off"
            spellCheck={false}
            dir="auto"
            placeholder={t('search')}
            value={query}
            onChange={({ target }) => {
              setUnknown(false);
              // A handheld scanner types the code into the field.
              if (!open(target.value)) setQuery(target.value);
            }}
            className="min-w-0 flex-1 bg-transparent text-h1 outline-none placeholder:text-muted"
          />
        </label>
        <Button
          variant="secondary"
          icon={<ScanLine />}
          className="min-h-kiosk-action rounded-xl px-8 text-h3 font-semibold"
          onClick={() => setScanning(true)}
        >
          {t('scan')}
        </Button>
      </form>

      <p role="status" className="text-h3 text-secondary">
        {unknown
          ? t('unknownCode')
          : query.trim().length < MIN_QUERY
            ? t('searchHint')
            : matches.length === 0
              ? t('noMatch', { query })
              : matches.length > SHOWN
                ? t('moreMatches', { count: matches.length - SHOWN })
                : null}
      </p>

      <ul className="grid gap-3 md:grid-cols-2">
        {matches.slice(0, SHOWN).map((child) => (
          <li key={child.id}>
            <Match child={child} onOpen={() => onFound(child.id)} />
          </li>
        ))}
      </ul>
      {scanning ? <Scanner onCode={open} onClose={() => setScanning(false)} /> : null}
    </section>
  );
}

function Match({ child, onOpen }: { child: RosterChild; onOpen: () => void }) {
  const locale = useLocale();
  const classroom = useClassroomName();
  const presence = usePresence();
  return (
    <button
      type="button"
      onClick={onOpen}
      className="focus-ring flex min-h-kiosk-action w-full items-center gap-4 rounded-lg border border-default bg-surface p-2 pe-4 text-start shadow-1 active:bg-sunken"
    >
      <RosterPhoto mediaId={child.photo_media_id} name={child.name[locale]} />
      <span className="min-w-0 flex-1">
        <bdi className="block truncate text-h3 font-semibold">{child.name[locale]}</bdi>
        <span className="block truncate text-secondary">{classroom(child.classroom_id)}</span>
      </span>
      <PresenceBadge now={presence(child)} />
    </button>
  );
}
