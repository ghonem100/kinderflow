/** Activity entries as they are read: with the child, the author and what may be done. */
import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { UserNames } from '../../iam/index.ts';
import { DayMedia, type PhotoRef } from './day-media.ts';
import { ReportDays } from './report-days.ts';

export const WITH_CHILD = {
  child: { select: { id: true, nameAr: true, nameEn: true } },
} satisfies Prisma.ActivityEntryInclude;

export type EntryRow = Prisma.ActivityEntryGetPayload<{ include: typeof WITH_CHILD }>;

export interface EntryRead {
  readonly id: string;
  readonly entry: EntryRow;
  readonly authorName: string;
  readonly canEdit: boolean;
  readonly photos: readonly PhotoRef[];
}

@Injectable()
export class EntryReader {
  constructor(
    private readonly users: UserNames,
    private readonly reports: ReportDays,
    private readonly media: DayMedia,
  ) {}

  /** Inside a unit of work, for entries that the caller was shown to reach. */
  async read(access: Access, entries: readonly EntryRow[]): Promise<EntryRead[]> {
    const names = await this.users.of(entries.map(({ recordedBy }) => recordedBy));
    const approved = await this.reports.approved(entries);
    const photosOf = await this.media.ofEntries(entries);
    return entries.map((entry) => ({
      id: entry.id,
      entry,
      authorName: names.get(entry.recordedBy) ?? '',
      canEdit:
        entry.recordedBy === access.userId && entry.type !== 'MEDICATION_ADMIN' && !approved(entry),
      photos: photosOf(entry.id),
    }));
  }
}
