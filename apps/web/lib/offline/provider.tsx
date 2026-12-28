'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { browserSession } from '../session';
import type { Surface } from '../surfaces';
import { mockSync } from './mock-sync';
import { createWriteQueue, type QueueState, type WriteQueue } from './queue';

const QueueContext = createContext<WriteQueue | null>(null);

export function useWriteQueue(): WriteQueue {
  const queue = useContext(QueueContext);
  if (!queue) throw new Error('useWriteQueue must be used inside WriteQueueProvider');
  return queue;
}

export const useQueueState = <T,>(select: (state: QueueState) => T): T =>
  useStore(useWriteQueue().store, select);

/** For the surfaces that record events: teacher and gate. */
export function WriteQueueProvider({
  surface,
  children,
}: {
  surface: Extract<Surface, 'teacher' | 'gate'>;
  children: ReactNode;
}) {
  const [queue] = useState(() =>
    createWriteQueue({
      name: surface,
      send: mockSync,
      currentUser: () => browserSession()?.userId ?? null,
    }),
  );
  useEffect(() => queue.start(), [queue]);
  return <QueueContext value={queue}>{children}</QueueContext>;
}
