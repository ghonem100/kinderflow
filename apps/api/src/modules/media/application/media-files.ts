/** Files, for the modules whose records point to them. All inside a unit of work. */
import { Injectable } from '@nestjs/common';

import type { MediaAsset, Prisma } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { ObjectStore, type Link } from '../../../shared-kernel/storage/object-store.ts';
import { isImage } from '../domain/files.ts';

export interface FileLinks {
  readonly file: Link;
  /** Null for a file that is not an image. */
  readonly thumb: Link | null;
}

/**
 * `unknown`: no such file for this owner. `waiting`: nobody confirmed the upload.
 * `taken`: another record uses it. `rejected`: the check found something wrong.
 */
export type Attachment = 'attached' | 'unknown' | 'waiting' | 'taken' | 'rejected';

const THUMB_TYPE = 'image/webp';
const IN_USE = {
  attachedAt: { not: null },
  deletedAt: null,
  status: { in: ['PROCESSING', 'READY'] },
} satisfies Prisma.MediaAssetWhereInput;

@Injectable()
export class MediaFiles {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: ObjectStore,
  ) {}

  /** Before a record points to the file. */
  async attach(id: string, owner: { type: string; id: string }): Promise<Attachment> {
    const row = await this.prisma.client.mediaAsset.findFirst({
      where: { id, ownerType: owner.type, ownerId: owner.id, deletedAt: null },
    });
    if (!row) return 'unknown';
    if (row.status === 'UPLOADING') return 'waiting';
    if (row.status === 'QUARANTINED') return 'rejected';
    const { count } = await this.prisma.client.mediaAsset.updateMany({
      where: { id, attachedAt: null, deletedAt: null },
      data: { attachedAt: new Date() },
    });
    return count === 1 ? 'attached' : 'taken';
  }

  /** Photos that belong to these, in the order they came. The caller decides who sees them. */
  photosOf(type: string, ownerIds: readonly string[]): Promise<MediaAsset[]> {
    if (ownerIds.length === 0) return Promise.resolve([]);
    return this.prisma.client.mediaAsset.findMany({
      where: { ...IN_USE, ownerType: type, ownerId: { in: [...ownerIds] } },
      orderBy: { id: 'asc' },
    });
  }

  /** Those with any of the children in them, uploaded from `since` until before `until`. */
  async photosWith(
    type: string,
    childIds: readonly string[],
    { since, until }: { readonly since: Date; readonly until: Date },
  ): Promise<{ readonly photo: MediaAsset; readonly childIds: readonly string[] }[]> {
    const rows = await this.prisma.client.mediaAsset.findMany({
      where: {
        ...IN_USE,
        ownerType: type,
        createdAt: { gte: since, lt: until },
        children: { some: { childId: { in: [...childIds] } } },
      },
      include: { children: { select: { childId: true } } },
      orderBy: { id: 'asc' },
    });
    return rows.map(({ children, ...photo }) => ({
      photo,
      childIds: children.map(({ childId }) => childId),
    }));
  }

  async discardOf(type: string, ownerId: string): Promise<void> {
    await this.prisma.client.mediaAsset.updateMany({
      where: { ownerType: type, ownerId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  }

  /** Gone for everyone now. The sweep frees the storage later. */
  async discard(id: string): Promise<void> {
    await this.prisma.client.mediaAsset.updateMany({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  }

  async byId(ids: readonly string[]): Promise<ReadonlyMap<string, MediaAsset>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.client.mediaAsset.findMany({ where: { id: { in: [...ids] } } });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Links to small pictures. The caller has checked that they may be seen. */
  async thumbs(ids: readonly (string | null)[]): Promise<ReadonlyMap<string, string>> {
    const rows = await this.byId(ids.filter((id) => id !== null));
    return new Map(
      [...rows].flatMap(([id, row]) => {
        const thumb = this.linksTo(row)?.thumb;
        return thumb ? [[id, thumb.url] as const] : [];
      }),
    );
  }

  /** Null until the file is READY. The caller has checked that it may be seen. */
  linksTo(row: MediaAsset): FileLinks | null {
    if (row.status !== 'READY' || row.deletedAt !== null) return null;
    const image = isImage(row.mime);
    return {
      file: this.store.readLink(
        `${row.storageKey}/file`,
        row.mime,
        image ? undefined : row.filename,
      ),
      thumb: image ? this.store.readLink(`${row.storageKey}/thumb`, THUMB_TYPE) : null,
    };
  }
}
