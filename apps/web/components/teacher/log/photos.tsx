'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useRefreshActivities, type ActivityEntry } from '@/components/activity/data';
import { AddPhoto } from '@/components/children/media';
import { Gallery } from '@/components/reports/gallery';

/**
 * The photos of an entry. Its author adds them until the report is approved
 * (KF-S4-ACT-008). A teacher may not delete a file, only the whole entry with its photos. The server refuses one of a child without the consent (BR-19).
 */
export function EntryPhotos({ entry, what }: { entry: ActivityEntry; what: string }) {
  const t = useTranslations('log');
  const locale = useLocale();
  const refresh = useRefreshActivities();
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
      {own ? (
        <AddPhoto
          ownerType="activity_entry"
          ownerId={id}
          describedAs={t('photoAddTo', { what, name })}
          onChange={() => void refresh()}
        />
      ) : null}
    </>
  );
}
