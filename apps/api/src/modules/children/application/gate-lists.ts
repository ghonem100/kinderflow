/**
 * What a gate needs to know about the children while it is offline (KF-S3-SYNC-006). The
 * only copy of the pickup lists that leaves the server; the gate asks again when it syncs.
 */
import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { MediaFiles } from '../../media/index.ts';
import { pickupStatus } from '../domain/pickups.ts';
import { IN_CARE } from '../domain/rules.ts';
import { ChildAccess, type ChildRow } from './child-access.ts';
import { masked } from './national-id.ts';

export interface GatePickup {
  readonly id: string;
  readonly fullName: string;
  readonly relationship: string;
  readonly nationalIdMasked: string | null;
  readonly identityDescriptor: string | null;
  readonly photoMediaId: string | null;
  readonly photoThumbUrl: string | null;
  readonly status: 'pending_approval' | 'active';
  readonly validUntil: Date | null;
}
export interface GateChild {
  readonly child: ChildRow;
  readonly pickups: readonly GatePickup[];
}

@Injectable()
export class GateLists {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly files: MediaFiles,
  ) {}

  /** The children in care of a branch that the caller works with. */
  private inBranch(access: Access, branchId: string): Prisma.ChildWhereInput {
    return {
      AND: [this.children.staffScope(access), { branchId, status: { in: [...IN_CARE] } }],
    };
  }

  /** Inside a unit of work. `ids`: only these. */
  async of(access: Access, branchId: string, ids?: readonly string[]): Promise<GateChild[]> {
    const children = await this.children.findMany(access, {
      ...this.inBranch(access, branchId),
      ...(ids && { id: { in: [...ids] } }),
    });
    const pickups = await this.prisma.client.authorizedPickup.findMany({
      where: {
        childId: { in: children.map(({ id }) => id) },
        deletedAt: null,
        OR: [{ approvedAt: null }, { isActive: true }],
      },
      orderBy: { id: 'asc' },
    });
    const thumbs = await this.files.thumbs(pickups.map(({ photoMediaId }) => photoMediaId));
    const lists = new Map<string, GatePickup[]>();
    // A teacher has no use for papers (FL-06).
    const atTheDesk = new Set(
      children.filter((child) => access.coversBranch(child.branchId)).map(({ id }) => id),
    );
    for (const row of pickups) {
      const status = pickupStatus(row);
      if (status === 'inactive') continue;
      const list = lists.get(row.childId) ?? [];
      lists.set(row.childId, list);
      list.push({
        id: row.id,
        fullName: row.fullName,
        relationship: row.relationship,
        nationalIdMasked: atTheDesk.has(row.childId) ? masked(row) : null,
        identityDescriptor: row.identityDescriptor,
        photoMediaId: row.photoMediaId,
        photoThumbUrl: (row.photoMediaId && thumbs.get(row.photoMediaId)) || null,
        status,
        validUntil: row.validUntil,
      });
    }
    return children.map((child) => ({ child, pickups: lists.get(child.id) ?? [] }));
  }

  /**
   * Inside a unit of work: whose record, list, alerts or consents changed. `gone` are
   * those the caller does not have now, whether or not they ever did; that says nothing
   * about them but an id.
   */
  async changedSince(
    access: Access,
    branchId: string,
    since: Date,
  ): Promise<{ readonly changed: readonly string[]; readonly gone: readonly string[] }> {
    const updatedAt = { gte: since };
    const rows = await this.prisma.client.child.findMany({
      where: {
        OR: [
          { updatedAt },
          { authorizedPickups: { some: { updatedAt } } },
          { medicalRecords: { some: { updatedAt } } },
          { consents: { some: { updatedAt } } },
        ],
      },
      select: { id: true, updatedAt: true },
    });
    const here = new Set(
      (
        await this.prisma.client.child.findMany({
          where: { ...this.inBranch(access, branchId), id: { in: rows.map(({ id }) => id) } },
          select: { id: true },
        })
      ).map(({ id }) => id),
    );
    return {
      changed: [...here],
      gone: rows.filter((row) => row.updatedAt >= since && !here.has(row.id)).map(({ id }) => id),
    };
  }
}
