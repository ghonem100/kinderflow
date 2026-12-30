/**
 * Upload, confirm, open and delete a file (KF-S2-MEDIA-002, -004).
 *
 * The bytes go from the browser to storage and back. This service decides who may, and
 * hands out links.
 */
import { Injectable } from '@nestjs/common';

import type { MediaAsset, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { ObjectStore, type UploadLink } from '../../../shared-kernel/storage/object-store.ts';
import { FeatureFlags, StorageQuota } from '../../tenancy/index.ts';
import { cleanName, isImage, sizeLimit, storageKey } from '../domain/files.ts';
import { MediaFiles, type FileLinks } from './media-files.ts';
import { newMediaId } from './new-media-id.ts';
import { MediaOwners, type MediaOwnerPolicy, type OwnedFile, type Sight } from './media-owners.ts';

export interface UploadRequest {
  readonly filename: string;
  readonly mime: string;
  readonly size: number;
  readonly owner_type: string;
  readonly owner_id: string;
  readonly child_ids?: readonly string[];
}

export interface Upload {
  readonly id: string;
  readonly link: UploadLink;
}

/** A file as one caller sees it. */
export interface SeenFile {
  readonly row: MediaAsset;
  readonly childIds: readonly string[];
  readonly links: FileLinks | null;
}

const WITH_CHILDREN = {
  children: { select: { childId: true }, orderBy: { childId: 'asc' } },
} satisfies Prisma.MediaAssetInclude;
type AssetRow = Prisma.MediaAssetGetPayload<{ include: typeof WITH_CHILDREN }>;

const owned = (row: AssetRow): OwnedFile => ({
  id: row.id,
  ownerId: row.ownerId,
  childIds: row.children.map(({ childId }) => childId),
});

/** Whether the caller manages the place of the file, and so may delete any that they see. */
const coversPlace = (access: Access, { branchId }: Pick<Sight, 'branchId'>): boolean =>
  branchId === null ? access.tenant || access.branchIds.length > 0 : access.coversBranch(branchId);

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly owners: MediaOwners,
    private readonly files: MediaFiles,
    private readonly store: ObjectStore,
    private readonly quota: StorageQuota,
    private readonly flags: FeatureFlags,
    private readonly outbox: Outbox,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /** `requestKey` names the request: the same one gets the same file, with a fresh link. */
  request(
    tenantId: string,
    access: Access,
    request: UploadRequest,
    requestKey: string,
  ): Promise<Upload> {
    const policy = this.owners.of(request.owner_type);
    requireFile(policy, request);
    const childIds = [...new Set(request.child_ids ?? [])];
    return this.prisma.unitOfWork(tenantId, async () => {
      const known = await this.prisma.client.mediaAsset.findFirst({ where: { requestKey } });
      if (known) return this.target(known);
      if (!(await this.flags.isOn('media_upload')))
        throw new AppError('SERVICE_UNAVAILABLE', {
          status: 503,
          detail: 'Uploading is switched off for the moment.',
        });
      const { branchId } = await policy.mayAdd(access, request.owner_id, childIds);
      await this.quota.requireRoom(request.size);
      const id = await newMediaId();
      const row = await this.prisma.client.mediaAsset.create({
        data: {
          id,
          tenantId,
          ownerType: request.owner_type,
          ownerId: request.owner_id,
          storageKey: storageKey(tenantId, id),
          filename: cleanName(request.filename),
          mime: request.mime,
          sizeBytes: request.size,
          uploadedBy: access.userId,
          requestKey,
        },
      });
      if (childIds.length > 0)
        await this.prisma.client.mediaAssetChild.createMany({
          data: childIds.map((childId) => ({ tenantId, mediaAssetId: id, childId })),
        });
      await this.audit.write({
        action: 'MEDIA-UPLOAD-REQUESTED',
        entityType: 'media_assets',
        entityId: id,
        branchId,
        after: { owner_type: row.ownerType, owner_id: row.ownerId, mime: row.mime },
        recordValues: ['owner_type', 'owner_id', 'mime'],
      });
      return this.target(row);
    });
  }

  /** The worker takes it from here. */
  async complete(tenantId: string, userId: string, id: string): Promise<SeenFile> {
    const before = await this.prisma.unitOfWork(tenantId, () => this.uploadOf(userId, id));
    if (before.status !== 'UPLOADING') return this.withoutLinks(before);
    const bytes = await this.store.size(`${before.storageKey}/upload`);
    if (bytes === null)
      throw new AppError('STATE_TRANSITION_INVALID', { detail: 'Upload the file first.' });
    // Storage already refuses another length. This does not rely on it.
    if (bytes > before.sizeBytes) throw new AppError('MEDIA_TOO_LARGE', { status: 422 });
    return this.prisma.unitOfWork(tenantId, async () => {
      const { count } = await this.prisma.client.mediaAsset.updateMany({
        where: { id, status: 'UPLOADING', deletedAt: null },
        data: {
          status: 'PROCESSING',
          ...(this.owners.of(before.ownerType).standalone && { attachedAt: new Date() }),
        },
      });
      if (count === 1) {
        await this.outbox.publish('MediaUploaded', { media_id: id });
        await this.audit.write({
          action: 'MEDIA-UPLOADED',
          entityType: 'media_assets',
          entityId: id,
        });
      }
      return this.withoutLinks(await this.uploadOf(userId, id));
    });
  }

  /** What the file belongs to, to know which permission opens it. */
  ownerTypeOf(tenantId: string, id: string): Promise<string> {
    return this.prisma.unitOfWork(tenantId, async () => (await this.find(id)).ownerType);
  }

  /** BR-19: checked for every link, so a consent taken back counts from the next request. */
  open(tenantId: string, access: Access, id: string): Promise<SeenFile> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const row = await this.find(id);
      const sight = await this.owners.of(row.ownerType).sight(access, owned(row));
      if (!sight) throw await this.tripwire.outOfScope('media_assets', id);
      if (!sight.consented) throw new AppError('CONSENT_REQUIRED');
      return { row, childIds: sight.childIds, links: this.files.linksTo(row) };
    });
  }

  remove(tenantId: string, access: Access, id: string): Promise<void> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const row = await this.find(id);
      const policy = this.owners.of(row.ownerType);
      const sight = await policy.sight(access, owned(row));
      if (!sight) throw await this.tripwire.outOfScope('media_assets', id);
      if (!coversPlace(access, sight)) {
        if (!policy.mayRemoveOwn || row.uploadedBy !== access.userId)
          throw new AppError('SCOPE_DENIED');
        await policy.mayRemoveOwn(access, row.ownerId);
      }
      await policy.removed(id);
      await this.files.discard(id);
      await this.audit.write({
        action: 'MEDIA-REMOVED',
        entityType: 'media_assets',
        entityId: id,
        branchId: sight.branchId,
      });
    });
  }

  private async find(id: string): Promise<AssetRow> {
    const row = await this.prisma.client.mediaAsset.findFirst({
      where: { id, deletedAt: null },
      include: WITH_CHILDREN,
    });
    if (!row) throw await this.tripwire.notFound('media_assets', id);
    return row;
  }

  /** Another person's upload is a 404, like one that is missing. */
  private async uploadOf(userId: string, id: string): Promise<AssetRow> {
    const row = await this.find(id);
    if (row.uploadedBy !== userId) throw await this.tripwire.outOfScope('media_assets', id);
    return row;
  }

  private withoutLinks(row: AssetRow): SeenFile {
    return { row, childIds: owned(row).childIds, links: null };
  }

  private target(row: MediaAsset): Upload {
    if (row.status !== 'UPLOADING' || row.deletedAt !== null)
      throw new AppError('STATE_TRANSITION_INVALID', { detail: 'This upload is finished.' });
    const file = { mime: row.mime, bytes: row.sizeBytes };
    return { id: row.id, link: this.store.uploadLink(`${row.storageKey}/upload`, file) };
  }
}

function requireFile(
  policy: MediaOwnerPolicy,
  { mime, size, child_ids: childIds }: UploadRequest,
): void {
  const limit = isImage(mime) || policy.pdf ? sizeLimit(mime) : null;
  if (limit === null) throw new AppError('MEDIA_TYPE_UNSUPPORTED', { status: 422 });
  if (size > limit)
    throw new AppError('MEDIA_TOO_LARGE', {
      status: 422,
      detail: `At most ${limit / 1024 / 1024} MB.`,
    });
  if ((childIds !== undefined) !== (policy.depictsChildren ?? false))
    requireValid({
      pointer: '/child_ids',
      code: 'childIds',
      message: policy.depictsChildren
        ? 'name every child in the photo'
        : 'only a classroom photo names children',
    });
}
