import { FONT_SIZE_NAMES, SHADOW_NAMES, SPACING_NAMES } from './scales.js';
import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge only knows Tailwind's default scales. Without this it reads
 * `text-body` as a color and drops it when a real text color follows.
 */
const merge = extendTailwindMerge({
  extend: {
    theme: { text: FONT_SIZE_NAMES, shadow: SHADOW_NAMES, spacing: SPACING_NAMES },
  },
});

/** Joins class names; a later class wins over an earlier conflicting one. */
export const cn = (...inputs: ClassValue[]): string => merge(clsx(inputs));
