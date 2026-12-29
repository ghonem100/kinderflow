'use client';

import type { components } from '@kf/contracts';
import { cn } from '@kf/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ImagePlus, LoaderCircle, UserRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react';
import { ApiError, errorMessageKey } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { useViewer } from '@/components/roles';

/** Links work for five minutes. Ask again while the old one still works. */
const LINK_FRESH_MS = 4 * 60 * 1_000;
const CHECK_EVERY_MS = 3_000;
/** After a minute of checking, stop asking. The next visit asks again. */
const MAX_CHECKS = 20;

const waiting = (status: string | undefined) => status === 'UPLOADING' || status === 'PROCESSING';

/** A file and its links. While the server still checks it, asks again until it is done. */
export function useMedia(id: string | null) {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, 'media', { id }),
    queryFn: ({ signal }) =>
      api.request('get', '/media/{id}', { params: { id: id ?? '' }, signal }),
    select: ({ data }) => data,
    enabled: id !== null,
    staleTime: LINK_FRESH_MS,
    refetchInterval: ({ state }) =>
      waiting(state.data?.data.status) && state.dataUpdateCount < MAX_CHECKS
        ? CHECK_EVERY_MS
        : false,
  });
}

const SIZES = {
  md: 'size-10 text-body-sm',
  lg: 'size-16 text-h3',
  xl: 'size-illustration text-h1',
} as const;

export const initialsOf = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? '')
    // The joiner keeps two Arabic letters from connecting into one shape.
    .join('\u200C');

interface AvatarProps {
  readonly name: string;
  readonly size?: keyof typeof SIZES;
  /** A link that came with the record. It saves a request for each photo in a list. */
  readonly thumb?: string | null;
  /** Asks for the link, and waits for a photo that is still being checked. */
  readonly mediaId?: string | null;
}

/**
 * A person's photo, or their initials while it loads, when there is none, and
 * when consent does not allow it (Design §05). The name always stands beside it.
 */
export function Avatar({ name, size = 'md', thumb = null, mediaId = null }: AvatarProps) {
  const { data } = useMedia(thumb ? null : mediaId);
  const url = thumb ?? data?.links?.thumb_url ?? data?.links?.url;
  const [broken, setBroken] = useState<string | null>(null);
  const shape = cn('shrink-0 rounded-full', SIZES[size]);
  if (url && url !== broken) {
    return (
      // The link is signed and lives five minutes, so the image optimizer cannot keep it.
      <img src={url} alt="" onError={() => setBroken(url)} className={cn(shape, 'object-cover')} />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        shape,
        'inline-flex items-center justify-center bg-primary-100 font-semibold text-primary',
      )}
    >
      {name ? initialsOf(name) : <UserRound className="size-5" />}
    </span>
  );
}

/** Why a photo that was added does not show yet. */
export function PhotoStatus({ mediaId }: { mediaId: string | null }) {
  const t = useTranslations('children');
  const { data } = useMedia(mediaId);
  const message = { PROCESSING: 'photoWaiting', QUARANTINED: 'photoRejected' } as const;
  if (data?.status !== 'PROCESSING' && data?.status !== 'QUARANTINED') return null;
  return (
    <p role="status" className="text-body-sm text-secondary">
      {t(message[data.status])}
    </p>
  );
}

/** `incident` joins the contract with the API of incidents (KF-S5-COMM-006). */
type OwnerType = components['schemas']['MediaOwnerType'] | 'incident';
const MB = 1024 * 1024;
export const IMAGES = ['image/jpeg', 'image/png', 'image/webp'];
const PDF = 'application/pdf';

/** Refused here to save the upload. The API checks again. */
export function refuse(
  file: File,
  documents: boolean,
): 'media_type_unsupported' | 'media_too_large' | null {
  const image = IMAGES.includes(file.type);
  if (!image && !(documents && file.type === PDF)) return 'media_type_unsupported';
  return file.size > (image ? 10 : 20) * MB ? 'media_too_large' : null;
}

/** Sends a file straight to storage and confirms it. Resolves to the file's id. */
export function useUpload(ownerType: OwnerType, ownerId: string) {
  const api = useApi();
  return useMutation({
    mutationFn: async (file: File): Promise<string> => {
      const { data } = await api.request('post', '/media/uploads', {
        idempotencyKey: crypto.randomUUID(),
        body: {
          filename: file.name.slice(-255),
          mime: file.type,
          size: file.size,
          owner_type: ownerType as components['schemas']['MediaOwnerType'],
          owner_id: ownerId,
        },
      });
      const { url, method, headers } = data.upload;
      const sent = await fetch(url, { method, headers, body: file }).catch((cause: unknown) => {
        throw new ApiError({ status: null, problem: null, requestId: data.id }, { cause });
      });
      if (!sent.ok) {
        throw new ApiError({ status: sent.status, problem: null, requestId: data.id });
      }
      await api.request('post', '/media/uploads/{id}/complete', { params: { id: data.id } });
      return data.id;
    },
  });
}

/** A file picker that looks like a button. */
export function PickButton({
  label,
  describedAs,
  accept,
  pending,
  onChange,
}: {
  label: string;
  describedAs: string;
  accept: readonly string[];
  pending: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <label className="relative inline-flex min-h-touch cursor-pointer items-center gap-2 rounded-md border border-strong bg-surface px-5 font-medium outline-offset-(--kf-focus-offset) hover:bg-sunken has-focus-visible:outline-(length:--kf-focus-width) has-focus-visible:outline-primary-600">
      {pending ? (
        <LoaderCircle aria-hidden className="size-5 animate-spin" />
      ) : (
        <ImagePlus aria-hidden className="size-5" />
      )}
      {label}
      <input
        type="file"
        accept={accept.join(',')}
        disabled={pending}
        aria-label={describedAs}
        onChange={onChange}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </label>
  );
}

interface FileFieldProps {
  readonly name: string;
  readonly label: string;
  readonly helper?: string;
  readonly ownerType: OwnerType;
  readonly ownerId: string;
  readonly error?: string | undefined;
  /** Shown before the button: the current photo, or an icon. */
  readonly preview?: (mediaId: string | null) => ReactNode;
  readonly current?: string | null;
  readonly onUploading?: (uploading: boolean) => void;
}

/** Uploads as soon as a file is chosen. The form then holds the id of the file. */
export function FileField({
  name,
  label,
  helper,
  ownerType,
  ownerId,
  error,
  preview,
  current = null,
  onUploading,
}: FileFieldProps) {
  const t = useTranslations();
  const upload = useUpload(ownerType, ownerId);
  const [chosen, setChosen] = useState<{ id: string; name: string } | null>(null);
  const [refused, setRefused] = useState<ReturnType<typeof refuse>>(null);
  const documents = ownerType === 'child_document';
  const { data: check } = useMedia(chosen?.id ?? null);
  const rejected = check?.status === 'QUARANTINED';
  const mediaId = (rejected ? null : chosen?.id) ?? current;
  const problem = refused
    ? t(`errors.${refused}`)
    : upload.error
      ? t(errorMessageKey(upload.error))
      : rejected
        ? t('fields.fileRejected')
        : error;

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // The same file can be chosen again after a failure.
    event.target.value = '';
    if (!file) return;
    const reason = refuse(file, documents);
    setRefused(reason);
    upload.reset();
    if (reason) return;
    onUploading?.(true);
    upload.mutate(file, {
      onSuccess: (id) => setChosen({ id, name: file.name }),
      onSettled: () => onUploading?.(false),
    });
  };

  const button = t(
    documents ? 'documents.choose' : mediaId ? 'fields.photoChange' : 'fields.photoAdd',
  );
  return (
    <div className="flex flex-col gap-1">
      <span className="text-body-sm font-medium text-secondary">{label}</span>
      <div className="flex flex-wrap items-center gap-4">
        {preview?.(mediaId)}
        <PickButton
          label={button}
          describedAs={`${label}: ${button}`}
          accept={[...IMAGES, ...(documents ? [PDF] : [])]}
          pending={upload.isPending}
          onChange={choose}
        />
        <span role="status" className="text-body-sm text-secondary">
          {upload.isPending ? t('fields.uploading') : chosen ? <bdi>{chosen.name}</bdi> : null}
        </span>
      </div>
      {problem ? (
        <p role="alert" className="text-body-sm text-danger-600">
          {problem}
        </p>
      ) : null}
      {helper ? <p className="text-body-sm text-secondary">{helper}</p> : null}
      <input type="hidden" name={name} value={mediaId ?? ''} />
    </div>
  );
}

/** Adds one photo at a time to a record, and tells how its check goes. */
export function AddPhoto({
  ownerType,
  ownerId,
  describedAs,
  onChange,
}: {
  ownerType: OwnerType;
  ownerId: string;
  describedAs: string;
  /** The record has one photo more, or its check has ended. */
  onChange: () => void;
}) {
  const t = useTranslations();
  const upload = useUpload(ownerType, ownerId);
  const [refused, setRefused] = useState<ReturnType<typeof refuse>>(null);
  const added = upload.data ?? null;
  const status = useMedia(added).data?.status;
  // Once when it is there, and once more when its check has ended.
  useEffect(() => {
    if (added && status) onChange();
    // `onChange` is new on every render and always does the same.
  }, [added, status]);

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // The same file can be chosen again after a failure.
    event.target.value = '';
    if (!file) return;
    const reason = refuse(file, false);
    setRefused(reason);
    upload.reset();
    if (!reason) upload.mutate(file);
  };
  const problem = refused
    ? t(`errors.${refused}`)
    : upload.error
      ? t(errorMessageKey(upload.error))
      : null;
  return (
    <div className="mt-2 flex flex-col items-start gap-1">
      <PickButton
        label={t('fields.photoAddOne')}
        describedAs={describedAs}
        accept={IMAGES}
        pending={upload.isPending}
        onChange={choose}
      />
      {upload.isPending ? (
        <p role="status" className="text-body-sm text-secondary">
          {t('fields.uploading')}
        </p>
      ) : null}
      <PhotoStatus mediaId={added} />
      {problem ? (
        <p role="alert" className="text-body-sm text-danger-600">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
