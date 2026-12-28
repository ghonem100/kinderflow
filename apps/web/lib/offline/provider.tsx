'use client';

import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { QueueState, WriteQueue } from './queue';

/** Filled by `AttendanceProvider`, on the surfaces that record events. */
export const QueueContext = createContext<WriteQueue | null>(null);

export function useWriteQueue(): WriteQueue {
  const queue = useContext(QueueContext);
  if (!queue) throw new Error('useWriteQueue must be used inside AttendanceProvider');
  return queue;
}

export const useQueueState = <T,>(select: (state: QueueState) => T): T =>
  useStore(useWriteQueue().store, select);
