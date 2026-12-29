/**
 * The photos of a day, for whom they may be shown to (KF-S4-ACT-008, KF-S4-RPT-004; BR-19).
 * One that may not be shown is left out here, so its id reaches nobody. `GET /media/{id}`
 * asks again for every link.
 */
import { Injectable } from '@nestjs/common';

import type { DailyReport, MediaAsset } from '../../../generated/prisma/client.ts';
import { DAY_MS, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { mayShowChild, mayShowClassroom, PhotoConsent } from '../../children/index.ts';
import { MediaFiles } from '../../media/index.ts';
import type { EntryRow } from './entries.ts';

export const ACTIVITY_PHOTO = 'activity_entry';

export interface PhotoRef {
  readonly id: string;
  /** Null until the photo is READY. */
  readonly thumbUrl: string | null;
}
export type PhotosOf = (entryId: string) => readonly PhotoRef[];
export interface ReportPhotos {
  readonly ofEntry: PhotosOf;
  /** Classroom photos with the child in them. */
  readonly ofDay: readonly PhotoRef[];
}
type Report = Pick<DailyReport, 'childId' | 'date' | 'approvedAt'> & {
  readonly branch: { readonly timezone: string };
};

/** A photo that came after the approval was not part of what was approved (BR-13). */
export const wasApproved = (
  { attachedAt }: Pick<MediaAsset, 'attachedAt'>,
  { approvedAt }: Pick<DailyReport, 'approvedAt'>,
): boolean => attachedAt !== null && (approvedAt === null || attachedAt <= approvedAt);

@Injectable()
export class DayMedia {
  constructor(
    private readonly files: MediaFiles,
    private readonly consent: PhotoConsent,
  ) {}

  /** All inside a unit of work. For staff, those that are still being prepared too. */
  async ofEntries(entries: readonly Pick<EntryRow, 'id' | 'childId'>[]): Promise<PhotosOf> {
    const photos = await this.byEntry(entries);
    return (id) => photos(id).map((photo) => this.ref(photo));
  }

  /** For the family, and in the preview: never less strict because a teacher is looking. */
  async ofReports(
    reports: readonly { readonly report: Report; readonly entries: readonly EntryRow[] }[],
  ): Promise<ReportPhotos[]> {
    const photos = await this.byEntry(reports.flatMap(({ entries }) => entries));
    const ofClassroom = await this.ofClassroom(reports.map(({ report }) => report));
    return reports.map(({ report }) => ({
      ofEntry: (id) => this.shown(photos(id), report),
      ofDay: this.shown(ofClassroom(report), report),
    }));
  }

  private shown(photos: readonly MediaAsset[], report: Report): PhotoRef[] {
    return photos
      .filter((photo) => photo.status === 'READY' && wasApproved(photo, report))
      .map((photo) => this.ref(photo));
  }

  private async byEntry(
    entries: readonly Pick<EntryRow, 'id' | 'childId'>[],
  ): Promise<(entryId: string) => readonly MediaAsset[]> {
    const photos = await this.files.photosOf(
      ACTIVITY_PHOTO,
      entries.map(({ id }) => id),
    );
    if (photos.length === 0) return () => [];
    const answersOf = await this.consent.of(entries.map(({ childId }) => childId));
    const shown = new Set(
      entries.filter(({ childId }) => mayShowChild(answersOf(childId))).map(({ id }) => id),
    );
    return (entryId) =>
      shown.has(entryId) ? photos.filter(({ ownerId }) => ownerId === entryId) : [];
  }

  /** Asked for all the days at once. The day of a photo is the one at the nursery. */
  private async ofClassroom(
    reports: readonly Report[],
  ): Promise<(report: Report) => readonly MediaAsset[]> {
    if (reports.length === 0) return () => [];
    const times = reports.map(({ date }) => date.getTime());
    // A day begins and ends within 14 hours of the one in UTC.
    const photos = await this.files.photosWith(
      'classroom_photo',
      reports.map(({ childId }) => childId),
      {
        since: new Date(Math.min(...times) - DAY_MS),
        until: new Date(Math.max(...times) + 2 * DAY_MS),
      },
    );
    if (photos.length === 0) return () => [];
    const answersOf = await this.consent.of(photos.flatMap(({ childIds }) => childIds));
    const shown = photos.filter(({ childIds }) => mayShowClassroom(childIds.map(answersOf), true));
    return ({ childId, date, branch }) =>
      shown
        .filter(
          ({ photo, childIds }) =>
            childIds.includes(childId) &&
            todayIn(branch.timezone, photo.createdAt).getTime() === date.getTime(),
        )
        .map(({ photo }) => photo);
  }

  private ref(photo: MediaAsset): PhotoRef {
    return { id: photo.id, thumbUrl: this.files.linksTo(photo)?.thumb?.url ?? null };
  }
}
