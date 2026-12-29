'use client';

import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

/** The child a parent of several looks at. It stays the same from page to page. */
const chosen = createStore<{ readonly id: string | null }>(() => ({ id: null }));

export const chooseChild = (id: string): void => chosen.setState({ id });

/** The chosen child, or the first one. A child may leave the family's list while a page is open. */
export function useChosenChild<T extends { readonly id: string }>(
  children: readonly T[],
): T | undefined {
  const id = useStore(chosen, (state) => state.id);
  return children.find((child) => child.id === id) ?? children[0];
}
