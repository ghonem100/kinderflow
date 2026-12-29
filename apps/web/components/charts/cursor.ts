'use client';

import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { TIME_AXIS } from './scale';

/**
 * The entry of a chart that somebody points at, by pointer or by arrow keys.
 * `at` finds it under the pointer.
 */
export function useCursor(count: number, at: (event: PointerEvent<HTMLElement>) => number | null) {
  const [index, setIndex] = useState<number | null>(null);
  const move = (event: KeyboardEvent) => {
    const current = index ?? count - 1;
    const forward = TIME_AXIS === 'ltr' ? 1 : -1;
    const target = {
      ArrowRight: current + forward,
      ArrowLeft: current - forward,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (event.key === 'Escape') setIndex(null);
    if (target === undefined) return;
    event.preventDefault();
    setIndex(Math.min(count - 1, Math.max(0, target)));
  };
  return {
    index: index !== null && index < count ? index : null,
    handlers: {
      onPointerMove: (event: PointerEvent<HTMLElement>) => setIndex(at(event)),
      onPointerDown: (event: PointerEvent<HTMLElement>) => setIndex(at(event)),
      onPointerLeave: ({ pointerType }: PointerEvent<HTMLElement>) => {
        // A finger that lifts leaves the figure readable.
        if (pointerType === 'mouse') setIndex(null);
      },
      onKeyDown: move,
      onFocus: ({ currentTarget }: { currentTarget: HTMLElement }) => {
        if (currentTarget.matches(':focus-visible')) setIndex((now) => now ?? count - 1);
      },
      onBlur: () => setIndex(null),
    },
  };
}

/** The entry of a time axis nearest to the pointer. */
export function nearest(event: PointerEvent<HTMLElement>, count: number): number {
  const { left, width } = event.currentTarget.getBoundingClientRect();
  const share = (event.clientX - left) / width;
  const place = TIME_AXIS === 'ltr' ? share : 1 - share;
  return Math.min(count - 1, Math.max(0, Math.round(place * (count - 1))));
}
