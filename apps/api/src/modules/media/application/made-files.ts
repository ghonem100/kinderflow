/**
 * Files that the server makes itself, such as an export. The row is there while the file
 * is being made, so `GET /media/{id}` tells how far it is. Nothing points to such a file,
 * so the sweep takes it away after a day. All inside a unit of work, but `write`.
 */
import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import type { MediaAsset } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { ObjectStore } from '../../../shared-kernel/storage/object-store.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { storageKey } from '../domain/files.ts';
import { newMediaId } from './new-media-id.ts';

export interface FileToMake {
  readonly ownerType: string;
  readonly ownerId: string;
  readonly filename: string;
  readonly mime: string;
  /** Names the request that asked for it: the same one gets the same file. */
  readonly requestKey: string;
}

@Injectable()
export class MadeFiles {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: ObjectStore,
  ) {}

  async announce(file: FileToMake): Promise<{ readonly row: MediaAsset; readonly isNew: boolean }> {
    const { requestKey } = file;
    const known = await this.prisma.client.mediaAsset.findFirst({ where: { requestKey } });
    if (known) return { row: known, isNew: false };
    const tenantId = getTenantStore()!.tenantId!;
    const id = await newMediaId();
    const row = await this.prisma.client.mediaAsset.create({
      data: {
        ...file,
        id,
        tenantId,
        status: 'PROCESSING',
        storageKey: storageKey(tenantId, id),
        // Not known yet, and it must be more than nothing.
        sizeBytes: 1,
      },
    });
    return { row, isNew: true };
  }

  /** Null when there is nothing to do any more. */
  announced(id: string): Promise<MediaAsset | null> {
    return this.prisma.client.mediaAsset.findFirst({
      where: { id, status: 'PROCESSING', deletedAt: null },
    });
  }

  /** Outside a unit of work: the database is not held while the file travels. */
  write({ storageKey: at, mime }: MediaAsset, bytes: Buffer): Promise<void> {
    return this.store.write(`${at}/file`, bytes, mime);
  }

  /** False when another run was first. */
  async ready({ id }: MediaAsset, bytes: Buffer): Promise<boolean> {
    const { count } = await this.prisma.client.mediaAsset.updateMany({
      where: { id, status: 'PROCESSING' },
      data: {
        status: 'READY',
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        variants: { file: bytes.length },
      },
    });
    return count === 1;
  }
}
