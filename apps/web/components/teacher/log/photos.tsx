'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, type ChangeEvent } from 'react';
import { useRefreshActivities, type ActivityEntry } from '@/components/activity/data';
import {
  IMAGES,
  PhotoStatus,
  PickButton,
  refuse,
  useMedia,
  useUpload,
} from '@/components/children/media';
import { Gallery } from '@/components/reports/gallery';
import { errorMessageKey } from '@/lib/api/error';

/**
 * The photos of an entry. Its author adds them until the report is approved
 * (KF-S4-ACT-008). A teacher may not delete a file, only the whole entry with its photos. The server refuses one of a child without the consent (BR-19).
 */
export function EntryPhotos({ entry, what }: { entry: ActivityEntry; what: string }) {
  const t = useTranslations('log');
  const locale = useLocale();
  const { id, media, can_edit: own } = entry;
  const name = entry.child.name[locale];
  return (
    <>
      {media.length > 0 ? (
        <div className="mt-2">
          <Gallery photos={media} label={t('photosOf', { what, name })} />
          {own ? <p className="mt-1 text-body-sm text-secondary">{t('photoHint')}</p> : null}
        </div>
      ) : null}
      {own ? <AddPhoto entryId={id} what={what} name={name} /> : null}
    </>
  );
}

function AddPhoto({ entryId, what, name }: { entryId: string; what: string; name: string }) {
  const t = useTranslations();
  const refresh = useRefreshActivities();
  const upload = useUpload('activity_entry', entryId);
  const [refused, setRefused] = useState<ReturnType<typeof refuse>>(null);
  const added = upload.data ?? null;
  const status = useMedia(added).data?.status;
  // Once when it is there, and once more when its check has ended.
  useEffect(() => {
    if (added && status) void refresh();
    // `refresh` is new on every render and always does the same.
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
        label={t('log.photoAdd')}
        describedAs={t('log.photoAddTo', { what, name })}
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
