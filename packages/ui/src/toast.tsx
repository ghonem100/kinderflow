'use client';

import { CircleCheck, CircleX, CloudUpload, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { Toaster as Sonner, toast as sonner, type ExternalToast } from 'sonner';

/** Design §01: a toast is a transient outcome, on screen for 4 s. */
const DURATION_MS = 4_000;
/** Design §19: at most three at once. */
const MAX_VISIBLE = 3;

export interface ToasterProps {
  /** Localized name of the notifications region. */
  readonly label: string;
  /** Localized name of each toast's close button. */
  readonly closeLabel: string;
  readonly dir: 'rtl' | 'ltr';
}

/** Mount once per page. Announces politely; safety alerts must not use toasts. */
export function Toaster({ label, closeLabel, dir }: ToasterProps) {
  return (
    <Sonner
      dir={dir}
      position="bottom-center"
      containerAriaLabel={label}
      visibleToasts={MAX_VISIBLE}
      duration={DURATION_MS}
      // Sonner defaults to the top of the stack. The safety takeover must win.
      // Clicks go through to the page. Otherwise a toast that opens under a resting pointer
      // never expires, and the button below it stays out of reach.
      style={{ zIndex: 'var(--kf-z-toast)', pointerEvents: 'none' }}
      toastOptions={{
        unstyled: true,
        actionButtonStyle: { pointerEvents: 'auto' },
        closeButtonAriaLabel: closeLabel,
        classNames: {
          toast:
            'flex w-full items-center gap-3 rounded-md border border-default bg-raised p-4 text-body text-primary shadow-2',
          title: 'font-medium',
          description: 'text-body-sm text-secondary',
          content: 'flex-1',
          actionButton: 'focus-ring min-h-touch rounded-md px-3 font-medium text-primary-600',
        },
      }}
    />
  );
}

export interface ToastOptions {
  readonly description?: ReactNode;
  readonly action?: { readonly label: string; readonly onClick: () => void };
}

const show =
  (icon: ReactNode) =>
  (title: string, { description, action }: ToastOptions = {}) => {
    const options: ExternalToast = { icon };
    if (description !== undefined) options.description = description;
    if (action) options.action = action;
    return sonner(title, options);
  };

export const toast = {
  success: show(<CircleCheck aria-hidden className="size-5 text-success-600" />),
  error: show(<CircleX aria-hidden className="size-5 text-danger-600" />),
  info: show(<Info aria-hidden className="size-5 text-primary-600" />),
  /** Saved on the device and waiting to sync (Design §16: never a failure). */
  queued: show(<CloudUpload aria-hidden className="size-5 text-warning-600" />),
};
