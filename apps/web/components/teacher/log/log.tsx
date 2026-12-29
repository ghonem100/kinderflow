'use client';

import { formatNumber } from '@kf/i18n';
import { Button, Input, cn } from '@kf/ui';
import { CircleCheck, Plus, TriangleAlert, Undo2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useDescribe } from '@/components/activity/describe';
import { RosterReady, useClock, useNow } from '@/components/attendance/parts';
import { RoomPicker } from '@/components/teacher/room-picker';
import {
  emptyDraft,
  eventFor,
  mealAt,
  payloadOf,
  type Draft,
  type Payload,
  type QuickType,
} from '@/lib/activity/entry';
import { endNaps, isForgotten, naps, restoreNaps, startNaps, type Nap } from '@/lib/activity/naps';
import { clearPreselected, preselected } from '@/lib/activity/preselect';
import { usePresence, useTimeZone } from '@/lib/attendance/provider';
import { useRoom } from '@/lib/attendance/room';
import type { RosterChild } from '@/lib/attendance/types';
import { fromLocalInput, toLocalInput } from '@/lib/attendance/view';
import { useWriteQueue } from '@/lib/offline/provider';
import { ForgottenNaps } from './forgotten-naps';
import { ChildGrid } from './child-grid';
import { Presets, TypeRow, takesWords } from './presets';
import { Recent } from './recent';

/** Entries wait this long before they are sent, so that a slip can be taken back. */
const UNDO_MS = 6_000;

/** Design §08: type, children, preset, save. Everything to tap is in the lower part of the screen. */
export function Log() {
  const t = useTranslations('sections');
  return (
    <>
      <h1 className="sr-only">{t('log')}</h1>
      <RosterReady>
        <Board />
      </RosterReady>
    </>
  );
}

interface Saved {
  readonly text: string;
  readonly tone: 'done' | 'problem';
  readonly undo?: () => Promise<boolean>;
}

function Board() {
  const t = useTranslations('log');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const presence = usePresence();
  const queue = useWriteQueue();
  const clock = useClock();
  const describe = useDescribe(clock);
  const now = useNow();
  const { room, children } = useRoom();
  const localTime = () => toLocalInput(new Date().toISOString(), timeZone);
  const mealNow = () => mealAt(localTime().slice(11));

  const [draft, setDraft] = useState<Draft>(() => emptyDraft('MEAL', mealNow()));
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => {
    const id = preselected();
    return new Set(id ? [id] : []);
  });
  useEffect(clearPreselected, []);
  /** `HH:MM`, for a nap that is recorded late. */
  const [napTime, setNapTime] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  /** The optional line of text is open. */
  const [words, setWords] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = useRef<HTMLDivElement>(null);

  const running = useStore(naps).filter((nap) => !isForgotten(nap, timeZone, now));
  const napOf = (child: RosterChild) => running.find(({ childId }) => childId === child.id);

  const present = children.filter((child) => presence(child).state === 'present');
  const selected = children.filter(({ id }) => chosen.has(id));

  useEffect(() => {
    if (!saved?.undo) return;
    const timer = setTimeout(
      () =>
        setSaved((current) => (current === saved ? { text: saved.text, tone: 'done' } : current)),
      UNDO_MS - 500,
    );
    return () => clearTimeout(timer);
  }, [saved]);

  const finish = (next: Saved) => {
    setSaved(next);
    if (next.tone === 'problem') return;
    setChosen(new Set());
    setNapTime('');
    setWords(false);
    setDraft((current) => emptyDraft(current.type, current.meal));
    // The button that was pressed is disabled now, and would drop the focus.
    status.current?.focus();
  };

  const names = (list: readonly RosterChild[]) =>
    list.length === 1
      ? list[0]!.name[locale]
      : t('children', { count: list.length, number: formatNumber(list.length, locale) });

  async function record(
    entries: readonly {
      child: RosterChild;
      type: QuickType;
      payload: Payload;
    }[],
    text: string,
    onUndo?: () => void,
  ) {
    setBusy(true);
    try {
      const events = await queue.enqueueAll(
        'activity-entries',
        entries.map(({ child, type, payload }) => ({
          payload: eventFor(child.id, type, payload),
          subject: { id: child.id, name: child.name },
        })),
        { holdMs: UNDO_MS },
      );
      const ids = events.map(({ clientEventId }) => clientEventId);
      finish({
        text,
        tone: 'done',
        undo: async () => {
          if ((await queue.withdraw(ids)) < ids.length) return false;
          onUndo?.();
          return true;
        },
      });
      return true;
    } catch {
      setSaved({ text: t('notSaved'), tone: 'problem' });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const save = (list: readonly RosterChild[]) => {
    const payload = payloadOf(draft);
    if (!payload || list.length === 0) return;
    const { type } = draft;
    void record(
      list.map((child) => ({ child, type, payload })),
      t('saved', { what: describe(type, payload).title, who: names(list) }),
    );
  };

  /** The moment that was typed, or now. Null when it has not come yet. */
  const napMoment = (): string | null => {
    const current = new Date().toISOString();
    if (!napTime) return current;
    const moment = fromLocalInput(`${localTime().slice(0, 11)}${napTime}`, timeZone);
    return moment <= current ? moment : null;
  };

  const fallAsleep = (list: readonly RosterChild[]) => {
    const at = napMoment();
    if (!at) return setSaved({ text: t('timeAhead'), tone: 'problem' });
    const ids = list.map(({ id }) => id);
    startNaps(ids, at);
    finish({
      text: t('asleep', { who: names(list), time: clock(at) }),
      tone: 'done',
      undo: () => {
        endNaps(ids);
        return Promise.resolve(true);
      },
    });
  };

  const wakeUp = (list: readonly RosterChild[]) => {
    const at = napMoment();
    if (!at) return setSaved({ text: t('timeAhead'), tone: 'problem' });
    const ending = list.flatMap((child) => {
      const nap = napOf(child);
      return nap ? [{ child, nap }] : [];
    });
    if (ending.some(({ nap }) => nap.startedAt >= at)) {
      return setSaved({ text: t('timeBeforeSleep'), tone: 'problem' });
    }
    const ended: readonly Nap[] = ending.map(({ nap }) => nap);
    void record(
      ending.map(({ child, nap }) => ({
        child,
        type: 'NAP' as const,
        payload: { started_at: nap.startedAt, ended_at: at },
      })),
      t('awake', { who: names(list), time: clock(at) }),
      () => restoreNaps(ended),
    ).then((done) => {
      if (done) endNaps(ended.map(({ childId }) => childId));
    });
  };

  const undo = async () => {
    const taken = await saved?.undo?.();
    setSaved(taken ? { text: t('undone'), tone: 'done' } : { text: t('tooLate'), tone: 'problem' });
    status.current?.focus();
  };

  const ready = payloadOf(draft) !== null;
  const hint =
    draft.type === 'NAP'
      ? t('hintNap')
      : !ready
        ? t(draft.type === 'NOTE' ? 'hintNote' : 'hintPreset')
        : selected.length === 0
          ? t('hintChildren')
          : '';

  const buttons = (() => {
    if (draft.type !== 'NAP') {
      return [
        {
          key: 'save',
          label: selected.length > 0 ? t('saveFor', { who: names(selected) }) : t('save'),
          off: !ready || selected.length === 0,
          act: () => save(selected),
        },
        {
          key: 'all',
          label: t('wholeClass', { count: formatNumber(present.length, locale) }),
          off: !ready || present.length === 0 || selected.length > 0,
          act: () => save(present),
        },
      ];
    }
    const from = selected.length > 0 ? selected : present;
    const asleep = from.filter(napOf);
    const awake = from.filter((child) => !napOf(child));
    const all = selected.length === 0;
    const count = (list: readonly RosterChild[]) => formatNumber(list.length, locale);
    return [
      {
        key: 'sleep',
        label: t(all ? 'sleepAll' : 'sleep', { count: count(awake) }),
        off: awake.length === 0,
        act: () => fallAsleep(awake),
      },
      {
        key: 'wake',
        label: t(all ? 'wakeAll' : 'wake', { count: count(asleep) }),
        off: asleep.length === 0,
        act: () => wakeUp(asleep),
      },
    ];
  })();

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-4 md:flex-row md:items-start md:gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {/* Fills the part of a phone that a thumb does not reach, so that the children start below it. */}
        <div className="flex min-h-[calc(40dvh-4.5rem)] flex-col gap-3 md:min-h-0">
          <RoomPicker onChange={() => setChosen(new Set())} />
          <ForgottenNaps roster={children} />
          {room ? <Recent key={room.id} roomId={room.id} roster={children} /> : null}
        </div>
        <ChildGrid
          roster={children}
          chosen={chosen}
          napOf={napOf}
          showAllergies={draft.type === 'MEAL'}
          onToggle={(id) => {
            setSaved(null);
            setChosen((current) => {
              const next = new Set(current);
              if (!next.delete(id)) next.add(id);
              return next;
            });
          }}
        />
      </div>
      <section
        aria-label={t('entry')}
        data-testid="log-dock"
        className={cn(
          'sticky bottom-[calc(4.0625rem+env(safe-area-inset-bottom))] z-base -mx-4 -mb-4 flex flex-col gap-2 border-t border-default bg-surface p-3 pb-6 shadow-3',
          'md:top-20 md:bottom-auto md:mx-0 md:mb-0 md:w-1/2 md:max-w-sheet md:gap-4 md:rounded-xl md:border md:p-6 md:shadow-1',
        )}
      >
        <div className="flex min-h-touch-lg items-center gap-2 text-body-sm">
          <div
            ref={status}
            role="status"
            tabIndex={-1}
            className="flex min-w-0 flex-1 items-center gap-2 outline-none"
          >
            {saved ? (
              <>
                {saved.tone === 'done' ? (
                  <CircleCheck aria-hidden className="size-5 shrink-0 text-success-600" />
                ) : (
                  <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning-600" />
                )}
                <span className="line-clamp-2 font-medium">{saved.text}</span>
              </>
            ) : (
              <span className="text-secondary">{hint}</span>
            )}
          </div>
          {saved?.undo ? (
            <Button
              variant="ghost"
              icon={<Undo2 />}
              className="min-h-touch-lg shrink-0 px-3"
              onClick={() => void undo()}
            >
              {t('undo')}
            </Button>
          ) : takesWords(draft.type) && !words ? (
            <Button
              variant="ghost"
              icon={<Plus />}
              className="min-h-touch-lg shrink-0 px-3"
              onClick={() => setWords(true)}
            >
              {t('details')}
            </Button>
          ) : null}
        </div>
        <TypeRow
          value={draft.type}
          onChange={(type) => {
            setSaved(null);
            setNapTime('');
            setWords(false);
            setDraft(emptyDraft(type, mealNow()));
          }}
        />
        {draft.type === 'NAP' ? (
          <Input
            type="time"
            label={t('napTime')}
            value={napTime}
            onChange={({ target }) => setNapTime(target.value)}
          />
        ) : (
          <Presets
            key={draft.type}
            draft={draft}
            words={words}
            onChange={(next) => {
              setSaved(null);
              setDraft(next);
            }}
          />
        )}
        <div className="grid grid-cols-2 gap-2">
          {buttons.map(({ key, label, off, act }, index) => (
            <Button
              key={key}
              variant={index === 0 ? 'primary' : 'secondary'}
              disabled={off || busy}
              onClick={act}
              className="min-h-touch-lg min-w-0 px-2 [&>span]:line-clamp-2"
            >
              {label}
            </Button>
          ))}
        </div>
      </section>
    </div>
  );
}
