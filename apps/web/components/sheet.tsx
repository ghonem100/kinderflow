'use client';

import { Button, cn } from '@kf/ui';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface SheetProps {
  readonly title: ReactNode;
  readonly onClose: () => void;
  /** Off while nothing in the sheet is being typed, so that closing asks nothing. */
  readonly guarded?: boolean;
  readonly children: ReactNode;
}

/**
 * A side sheet for one form (Design §4.2): the inline end on a desktop, the whole
 * screen on a phone. Render it to open it. It asks before it drops typed text.
 */
export function Sheet({ title, onClose, guarded = true, children }: SheetProps) {
  const t = useTranslations('common');
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);
  const [asking, setAsking] = useState(false);

  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    // While the node is still in the page: closing returns focus to the button that opened the sheet.
    return () => node?.close();
  }, []);

  const requestClose = () => (guarded && dirty.current ? setAsking(true) : onClose());

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // A file picker's cancel event bubbles up to here too.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        requestClose();
      }}
      className="ms-auto me-0 my-0 h-dvh max-h-none w-full max-w-sheet flex-col bg-surface text-primary shadow-3 backdrop:bg-neutral-950/50 open:flex"
    >
      <div className="flex min-h-topbar shrink-0 items-center justify-between gap-3 border-b border-default ps-6 pe-3">
        <h2 id={titleId} className="py-3 text-h3 font-semibold">
          {title}
        </h2>
        <button
          type="button"
          aria-label={t('close')}
          onClick={requestClose}
          className="focus-ring flex size-touch shrink-0 items-center justify-center rounded-md"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>
      {asking ? (
        <div role="alert" className="shrink-0 border-b border-default bg-warning-100 px-6 py-4">
          <p className="font-medium">{t('discardTitle')}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setAsking(false)}>
              {t('keepEditing')}
            </Button>
            <Button variant="destructive" onClick={onClose}>
              {t('discard')}
            </Button>
          </div>
        </div>
      ) : null}
      <div
        className="flex-1 overflow-y-auto p-6"
        onInput={() => {
          dirty.current = true;
        }}
      >
        {children}
      </div>
    </dialog>
  );
}

interface ConfirmProps {
  readonly title: ReactNode;
  readonly body: ReactNode;
  readonly action: ReactNode;
  /** Off for a step that takes nothing away. */
  readonly destructive?: boolean;
  readonly pending: boolean;
  /** Why the last try failed. */
  readonly failure?: ReactNode;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}

/** Asks before a step that matters, such as taking something away (Design §01: at most two choices). */
export function Confirm({
  title,
  body,
  action,
  destructive = true,
  pending,
  failure,
  onConfirm,
  onClose,
}: ConfirmProps) {
  const t = useTranslations('common');
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className={cn(
        'm-auto w-full max-w-sheet flex-col gap-3 rounded-lg bg-surface p-6 text-primary shadow-3',
        'backdrop:bg-neutral-950/50 open:flex',
      )}
    >
      <h2 id={`${id}-title`} className="text-h3 font-semibold">
        {title}
      </h2>
      <p id={`${id}-body`} className="text-secondary">
        {body}
      </p>
      {failure}
      <div className="mt-3 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button
          variant={destructive ? 'destructive' : 'primary'}
          loading={pending}
          onClick={onConfirm}
        >
          {action}
        </Button>
      </div>
    </dialog>
  );
}
