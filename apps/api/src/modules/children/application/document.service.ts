/** Documents of a child (KF-S2-CHILD-008). The file itself is the Media module's. */
import { Injectable } from '@nestjs/common';
import type { ChildDocumentType } from '@kf/contracts';

import type { ChildDocument, MediaAsset } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { MediaFiles } from '../../media/index.ts';
import { dayOf } from '../domain/rules.ts';
import { ChildAccess } from './child-access.ts';

export interface DocumentFields {
  readonly type: ChildDocumentType;
  readonly title: string;
  readonly expires_on?: string | null;
  readonly media_id: string;
}

export interface FiledDocument {
  readonly row: ChildDocument;
  readonly file: MediaAsset;
}

@Injectable()
export class DocumentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly files: MediaFiles,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /** Newest first. */
  list(tenantId: string, access: Access, childId: string): Promise<FiledDocument[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.children.find(access, childId);
      return this.withFiles(
        await this.prisma.client.childDocument.findMany({
          where: { childId, deletedAt: null },
          orderBy: { id: 'desc' },
        }),
      );
    });
  }

  create(
    tenantId: string,
    access: Access,
    childId: string,
    fields: DocumentFields,
  ): Promise<FiledDocument> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.hold(access, childId);
      const result = await this.files.attach(fields.media_id, {
        type: 'child_document',
        id: childId,
      });
      if (result === 'taken') throw new AppError('DUPLICATE_RESOURCE');
      if (result === 'waiting')
        throw new AppError('STATE_TRANSITION_INVALID', { detail: 'Confirm the upload first.' });
      if (result !== 'attached')
        requireValid({
          pointer: '/media_id',
          code: result,
          message:
            result === 'rejected'
              ? 'the file did not pass the check'
              : 'there is no such uploaded document of this child',
        });
      const row = await this.prisma.client.childDocument.create({
        data: {
          tenantId,
          childId,
          docType: fields.type,
          title: fields.title,
          mediaAssetId: fields.media_id,
          expiresOn: fields.expires_on ? dayOf(fields.expires_on) : null,
          uploadedBy: access.userId,
        },
      });
      await this.audited('CHILD-DOCUMENT-ADDED', child.branchId, row);
      const [filed] = await this.withFiles([row]);
      return filed!;
    });
  }

  /** The sweep of the Media module frees the storage later. */
  remove(tenantId: string, access: Access, childId: string, id: string): Promise<void> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.lock(access, childId);
      const row = await this.prisma.client.childDocument.findFirst({
        where: { id, childId, deletedAt: null },
      });
      if (!row) throw await this.tripwire.notFound('child_documents', id);
      await this.prisma.client.childDocument.updateMany({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.files.discard(row.mediaAssetId);
      await this.audited('CHILD-DOCUMENT-REMOVED', child.branchId, row);
    });
  }

  private async withFiles(rows: readonly ChildDocument[]): Promise<FiledDocument[]> {
    const files = await this.files.byId(rows.map(({ mediaAssetId }) => mediaAssetId));
    return rows.map((row) => ({ row, file: files.get(row.mediaAssetId)! }));
  }

  private audited(action: string, branchId: string, row: ChildDocument): Promise<void> {
    return this.audit.write({
      action,
      entityType: 'child_documents',
      entityId: row.id,
      branchId,
      after: { child_id: row.childId, type: row.docType },
      recordValues: ['child_id', 'type'],
    });
  }
}
