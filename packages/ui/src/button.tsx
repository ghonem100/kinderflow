'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { cn } from './lib/cn.js';

/** Also usable on a link: `<Link className={buttonVariants({ variant: 'secondary' })}>`. */
export const buttonVariants = cva(
  'focus-ring relative inline-flex min-h-touch items-center justify-center rounded-md px-5 ' +
    'text-body font-medium transition-colors duration-fast ease-standard ' +
    'disabled:pointer-events-none disabled:opacity-disabled aria-busy:cursor-progress',
  {
    variants: {
      variant: {
        primary: 'bg-primary-600 text-inverse hover:bg-primary-700 active:bg-primary-700',
        secondary: 'border border-strong bg-surface text-primary hover:bg-sunken active:bg-sunken',
        ghost: 'text-primary-600 hover:bg-primary-100 active:bg-primary-100',
        destructive:
          'focus-ring-danger bg-danger-600 text-inverse hover:bg-danger-600/90 active:bg-danger-600/90',
        kiosk:
          'min-h-touch-lg rounded-xl bg-primary-600 px-8 text-h3 font-semibold text-inverse ' +
          'hover:bg-primary-700 active:bg-primary-700',
        ai: 'bg-ai-600 text-inverse hover:bg-ai-600/90 active:bg-ai-600/90',
      },
    },
    defaultVariants: { variant: 'primary' },
  },
);

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  /** Decorative. The label is always required: no icon-only actions (Design §01). */
  readonly icon?: ReactNode;
  readonly children: ReactNode;
  /**
   * Shows a spinner over the label. The label stays in the layout, so the width
   * does not move, and stays the accessible name. The button keeps focus and
   * ignores clicks.
   */
  readonly loading?: boolean;
}

export function Button({
  variant,
  icon,
  loading = false,
  type = 'button',
  className,
  onClick,
  children,
  ...props
}: ButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      // Also cancels the submit of the form this button belongs to.
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <button
      type={type}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={handleClick}
      className={cn(buttonVariants({ variant }), className)}
      {...props}
    >
      <span className={cn('inline-flex items-center gap-2', loading && 'opacity-0')}>
        {icon ? (
          <span aria-hidden className="shrink-0 [&_svg]:size-5">
            {icon}
          </span>
        ) : null}
        {children}
      </span>
      {loading ? (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center">
          <LoaderCircle className="size-5 animate-spin" />
        </span>
      ) : null}
    </button>
  );
}
