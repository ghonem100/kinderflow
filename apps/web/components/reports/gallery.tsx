'use client';

import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react';
import { Skeleton } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useMedia } from '@/components/children/media';
import type { MediaRef } from './data';

/**
 * The photos of a day (Design §05). The API lists only what this person may see,
 * and the page asks for nothing that is not on that list (BR-19).
 */
export function Gallery({
  photos,
  label,
  action,
}: {
  photos: readonly MediaRef[];
  label: string;
  /** Stands under each photo. */
  action?: (photo: MediaRef, number: number) => ReactNode;
}) {
  const t = useTranslations('reports');
  const [open, setOpen] = useState<number | null>(null);
  if (photos.length === 0) return null;
  return (
    <>
      <ul aria-label={label} className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {photos.map((photo, index) => (
          <li key={photo.id}>
            <button
              type="button"
              onClick={() => setOpen(index)}
              aria-label={t('openPhoto', { number: index + 1, count: photos.length })}
              className="focus-ring block aspect-square w-full overflow-hidden rounded-md bg-sunken"
            >
              <Thumb photo={photo} />
            </button>
            {action?.(photo, index + 1)}
          </li>
        ))}
      </ul>
      {open === null ? null : (
        <Lightbox photos={photos} start={open} label={label} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

/** The link in the list lives five minutes. An older one asks for a new link once. */
function Thumb({ photo }: { photo: MediaRef }) {
  const [broken, setBroken] = useState(false);
  const { data } = useMedia(broken || !photo.thumb_url ? photo.id : null);
  const url = broken || !photo.thumb_url ? (data?.links?.thumb_url ?? null) : photo.thumb_url;
  return url ? (
    <img src={url} alt="" onError={() => setBroken(true)} className="size-full object-cover" />
  ) : (
    <span className="flex size-full items-center justify-center text-secondary">
      <ImageOff aria-hidden className="size-6" />
    </span>
  );
}

function Lightbox({
  photos,
  start,
  label,
  onClose,
}: {
  photos: readonly MediaRef[];
  start: number;
  label: string;
  onClose: () => void;
}) {
  const t = useTranslations();
  const rtl = useLocale() === 'ar';
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(start);
  const photo = photos[index] ?? photos[0];
  const { data, error } = useMedia(photo?.id ?? null);

  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  const step = (by: number) =>
    setIndex((current) => Math.min(Math.max(current + by, 0), photos.length - 1));
  const onKeyDown = ({ key }: KeyboardEvent) => {
    const forward = rtl ? -1 : 1;
    if (key === 'ArrowRight') step(forward);
    if (key === 'ArrowLeft') step(-forward);
  };
  const number = t('reports.photoOf', { number: index + 1, count: photos.length });
  const control =
    'focus-ring flex size-touch-lg items-center justify-center rounded-full bg-surface text-primary disabled:opacity-disabled';

  return (
    <dialog
      ref={dialog}
      aria-label={label}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none flex-col gap-3 bg-neutral-950 p-4 text-neutral-0 open:flex"
    >
      <div className="flex items-center justify-between">
        <p aria-live="polite">{number}</p>
        <button type="button" aria-label={t('common.close')} onClick={onClose} className={control}>
          <X aria-hidden className="size-6" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        {data?.links ? (
          <img
            src={data.links.url}
            alt={number}
            className="max-h-full max-w-full rounded-md object-contain"
          />
        ) : error || data ? (
          <p role="alert">{t('reports.photoFailed')}</p>
        ) : (
          <Skeleton className="size-full max-w-form" />
        )}
      </div>
      {photos.length > 1 ? (
        <div className="flex justify-center gap-4">
          <button
            type="button"
            aria-label={t('reports.previousPhoto')}
            disabled={index === 0}
            onClick={() => step(-1)}
            className={control}
          >
            <ChevronLeft aria-hidden className="size-6 rtl:rotate-180" />
          </button>
          <button
            type="button"
            aria-label={t('reports.nextPhoto')}
            disabled={index === photos.length - 1}
            onClick={() => step(1)}
            className={control}
          >
            <ChevronRight aria-hidden className="size-6 rtl:rotate-180" />
          </button>
        </div>
      ) : null}
    </dialog>
  );
}
