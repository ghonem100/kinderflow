/** What a device needs to work while offline (API Contract §5; KF-S3-SYNC-006). */
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import type { Branch, Classroom } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { SignedTokens } from '../../../shared-kernel/http/signed-tokens.ts';
import { DAY_MS, dayOf, isoDay, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { GateLists, type GateChild } from '../../children/index.ts';
import { BranchChoice } from './branch-choice.ts';
import { PresenceService, type Today } from './presence.service.ts';

const LIVES_MS = 7 * DAY_MS;
/** A change that was still being saved when the last answer was made. */
const OVERLAP_MS = 5 * 60_000;
const KIND = 'sync-state';

interface Watermark {
  /** Whose view of which branch. Another one starts from nothing. */
  readonly of: string;
  readonly at: number;
  /** The day at the branch. */
  readonly day: string;
}

export interface SyncState {
  readonly token: string;
  readonly isFull: boolean;
  readonly at: Date;
  readonly staleAfterMinutes: number;
  readonly branch: Branch;
  readonly classrooms: readonly Classroom[];
  readonly children: readonly (GateChild & { readonly today: Today })[];
  readonly gone: readonly string[];
}

@Injectable()
export class SyncStateService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly tokens: SignedTokens,
    private readonly branches: BranchChoice,
    private readonly lists: GateLists,
    private readonly presence: PresenceService,
  ) {}

  read(
    tenantId: string,
    access: Access,
    {
      branchId,
      since,
    }: { readonly branchId?: string | undefined; readonly since?: string | undefined },
  ): Promise<SyncState> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const branch = await this.branches.of(access, branchId, '/branch_id');
      if (!branch) throw new AppError('SCOPE_DENIED');
      // Before anything is read, so that a change in between comes again next time.
      const at = new Date();
      const of = viewOf(access, branch.id);
      const mark = since === undefined ? null : this.tokens.open<Watermark>(KIND, since);
      const from =
        mark?.of === of && at.getTime() - mark.at < LIVES_MS
          ? { at: new Date(mark.at - OVERLAP_MS), day: dayOf(mark.day) }
          : null;

      const day = isoDay(todayIn(branch.timezone, at));
      const delta = from && (await this.lists.changedSince(access, branch.id, from.at));
      const ids = from &&
        delta && [...delta.changed, ...(await this.attended(branch.id, from, mark!.day !== day))];
      const children = await this.lists.of(access, branch.id, ids ?? undefined);
      const todayOf = await this.presence.today(branch, at);
      const classrooms = await this.prisma.client.classroom.findMany({
        where: { branchId: branch.id, status: { not: 'ARCHIVED' } },
        orderBy: { id: 'asc' },
      });
      return {
        token: this.tokens.seal(KIND, { of, at: at.getTime(), day } satisfies Watermark),
        isFull: from === null,
        at,
        staleAfterMinutes: this.config.attendance.pickupStaleMinutes,
        branch,
        classrooms: classrooms.filter((room) => access.coversClassroom(room)),
        children: children.map((it) => ({ ...it, today: todayOf(it.child.id) })),
        gone: delta?.gone ?? [],
      };
    });
  }

  /**
   * Who came, left or was corrected since. On a new day also everyone who was here
   * before it: they are not here any more, and no row says so.
   */
  private async attended(
    branchId: string,
    from: { readonly at: Date; readonly day: Date },
    isNewDay: boolean,
  ): Promise<string[]> {
    const gte = from.at;
    const days = await this.prisma.client.attendanceDay.findMany({
      where: {
        childId: { in: await this.presence.childrenOf(branchId) },
        OR: [
          { updatedAt: { gte } },
          { events: { some: { createdAt: { gte } } } },
          ...(isNewDay ? [{ date: { gte: new Date(from.day.getTime() - DAY_MS) } }] : []),
        ],
      },
      select: { childId: true },
      distinct: ['childId'],
    });
    return days.map(({ childId }) => childId);
  }
}

/** Changes with the person, the branch and what they reach in it. */
const viewOf = (access: Access, branchId: string): string =>
  createHash('sha256')
    .update(
      JSON.stringify([
        access.userId,
        branchId,
        access.coversBranch(branchId),
        [...access.classroomIds].sort(),
      ]),
    )
    .digest('base64url');
