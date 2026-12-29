/** The activities of children's days, as reports are made of them. Doses are not among them. */
import { Injectable } from '@nestjs/common';

import type { DailyReport } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { hashOf, snapshotOf, type DaySnapshot } from '../domain/snapshot.ts';
import { WITH_CHILD, type EntryRow } from './entries.ts';

type Day = Pick<DailyReport, 'childId' | 'date'>;
const keyOf = ({ childId, date }: Day): string => `${childId} ${date.getTime()}`;

@Injectable()
export class DayReader {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work. Oldest first. */
  async entries(days: readonly Day[]): Promise<(day: Day) => readonly EntryRow[]> {
    if (days.length === 0) return () => [];
    const rows = await this.prisma.client.activityEntry.findMany({
      where: {
        childId: { in: [...new Set(days.map(({ childId }) => childId))] },
        date: { in: [...new Map(days.map(({ date }) => [date.getTime(), date])).values()] },
        type: { not: 'MEDICATION_ADMIN' },
        deletedAt: null,
      },
      include: WITH_CHILD,
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
    const byDay = new Map<string, EntryRow[]>();
    for (const row of rows) byDay.set(keyOf(row), [...(byDay.get(keyOf(row)) ?? []), row]);
    return (day) => byDay.get(keyOf(day)) ?? [];
  }

  async snapshot(day: Day & Pick<DailyReport, 'branchId'>): Promise<{
    readonly snapshot: DaySnapshot;
    readonly hash: string;
    /** Oldest first. */
    readonly activityIds: readonly string[];
  }> {
    const child = await this.prisma.client.child.findFirstOrThrow({ where: { id: day.childId } });
    const { timezone } = await this.prisma.client.branch.findFirstOrThrow({
      where: { id: day.branchId },
      select: { timezone: true },
    });
    const activities = (await this.entries([day]))(day);
    const snapshot = snapshotOf(child, day.date, timezone, activities);
    return { snapshot, hash: hashOf(snapshot), activityIds: activities.map(({ id }) => id) };
  }
}
