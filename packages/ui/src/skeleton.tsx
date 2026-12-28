import type { ComponentProps } from 'react';
import { cn } from './lib/cn.js';

/**
 * A placeholder block. Size it to match the content it stands in for. Hidden
 * from assistive technology: the region that is loading announces itself.
 */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      {...props}
      aria-hidden
      className={cn('animate-skeleton rounded-md bg-neutral-500/20', className)}
    />
  );
}
