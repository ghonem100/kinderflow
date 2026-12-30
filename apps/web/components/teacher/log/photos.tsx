'use client';

import { Button } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRefreshActivities, type ActivityEntry } from '@/components/activity/data';
import { AddPhoto } from '@/components/children/media';
import { Failure } from '@/components/forms/parts';
import { Gallery } from '@/components/reports/gallery';
import { Confirm } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';

/**
 * The photos of an entry. Its author adds and deletes them until the report is approved
 * (KF-S4-ACT-008, DISC-053). The server refuses one of a child without the consent (BR-19).
 */
export function EntryPhotos({ entry, what }: { entry: ActivityEntry; what: string }) {
  const t = useTranslations('log');
  const locale = useLocale();
  const refresh = useRefreshActivities();
  const [removing, setRemoving] = useState<string | null>(null);
  const { id, media, can_edit: own } = entry;
  const name = entry.child.name[locale];
  return (
    <>
      {media.length > 0 ? (
        <div className="mt-2">
          <Gallery
            photos={media}
            label={t('photosOf', { what, name })}
            action={(photo, number) =>
              own ? (
                <Button
                  variant="ghost"
                  className="w-full px-1"
                  aria-label={t('photoRemove', { number, what, name })}
                  onClick={() => setRemoving(photo.id)}
                >
                  {t('photoRemoveShort')}
                </Button>
              ) : null
            }
          />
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
      {removing ? (
        <RemovePhoto id={removing} name={name} onClose={() => setRemoving(null)} />
      ) : null}
    </>
  );
}

function RemovePhoto({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const t = useTranslations('log');
  const api = useApi();
  const refresh = useRefreshActivities();
  const remove = useMutation({
    mutationFn: () => api.request('delete', '/media/{id}', { params: { id } }),
    onSuccess: onClose,
    onSettled: () => refresh(),
  });
  return (
    <Confirm
      title={t('photoRemoveTitle')}
      body={t('photoRemoveBody', { name })}
      action={t('remove')}
      pending={remove.isPending}
      failure={<Failure error={remove.error} />}
      onConfirm={() => remove.mutate()}
      onClose={onClose}
    />
  );
}
