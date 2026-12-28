/** Medical records (KF-S2-CHILD-006; BR-05, FL-05). The notes are stored encrypted. */
import { Injectable } from '@nestjs/common';
import type { MedicalRecordCategory } from '@kf/contracts';

import type { Child, MedicalRecord } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { FieldCipher } from '../../../shared-kernel/crypto/field-cipher.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  present,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { medicalViewFor } from '../domain/views.ts';
import { ChildAccess, ownGuardianId } from './child-access.ts';

export interface MedicalFields {
  readonly category: MedicalRecordCategory;
  readonly summary: string;
  readonly notes?: string | null;
  readonly is_alert?: boolean;
}

/** With the notes in clear, for a caller who may read them. */
export type FullRecord = Omit<MedicalRecord, 'notesCiphertext'> & { readonly notes: string | null };
export type MedicalList =
  | { readonly view: 'full'; readonly rows: FullRecord[] }
  | { readonly view: 'alert'; readonly rows: MedicalRecord[] };

const FIELD = 'medical_records.notes';

@Injectable()
export class MedicalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly cipher: FieldCipher,
    private readonly outbox: Outbox,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /** Staff who read the notes leave a trace (RBAC §6). */
  list(tenantId: string, access: Access, childId: string): Promise<MedicalList> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.find(access, childId);
      const own = ownGuardianId(child) !== null;
      const view = medicalViewFor(access.rolesAt(child), own);
      const rows = await this.prisma.client.medicalRecord.findMany({
        where: { childId, deletedAt: null, ...(view === 'full' ? {} : { isAlert: true }) },
        orderBy: [{ isAlert: 'desc' }, { id: 'asc' }],
      });
      if (view === 'alert') return { view, rows };
      if (!own)
        await this.audit.write({
          action: 'MEDICAL-RECORDS-READ',
          entityType: 'children',
          entityId: childId,
          branchId: child.branchId,
        });
      return { view, rows: rows.map((row) => this.open(row)) };
    });
  }

  create(
    tenantId: string,
    access: Access,
    childId: string,
    fields: MedicalFields,
  ): Promise<FullRecord> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.hold(access, childId);
      const row = await this.record(child, fields);
      await this.audited(child, null, row);
      return this.open(row);
    });
  }

  /** Inside a unit of work, for a child that the caller may change. Writes no audit entry. */
  async record(child: Child, fields: MedicalFields): Promise<MedicalRecord> {
    const row = await this.prisma.client.medicalRecord.create({
      data: {
        tenantId: child.tenantId,
        childId: child.id,
        category: fields.category,
        summary: fields.summary,
        notesCiphertext: this.seal(fields.notes) ?? null,
        isAlert: fields.is_alert ?? false,
      },
    });
    await this.announce(row);
    return row;
  }

  update(
    tenantId: string,
    access: Access,
    childId: string,
    id: string,
    version: number,
    changes: Partial<MedicalFields>,
  ): Promise<FullRecord> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.hold(access, childId);
      const before = await this.prisma.client.medicalRecord.findFirst({
        where: { id, childId, deletedAt: null },
      });
      if (!before) throw await this.tripwire.notFound('medical_records', id);
      requireVersion(before, version);
      const data = present({
        category: changes.category,
        summary: changes.summary,
        notesCiphertext: this.seal(changes.notes),
        isAlert: changes.is_alert,
      });
      if (Object.keys(data).length === 0) return this.open(before);
      const { count } = await this.prisma.client.medicalRecord.updateMany({
        where: { id, version },
        data: { ...data, version: { increment: 1 } },
      });
      requireWritten(count);
      const row = await this.prisma.client.medicalRecord.findFirstOrThrow({ where: { id } });
      await this.announce(row);
      await this.audited(child, before, row);
      return this.open(row);
    });
  }

  private seal(notes: string | null | undefined): string | null | undefined {
    return typeof notes === 'string' ? this.cipher.encrypt(FIELD, notes) : notes;
  }

  private open({ notesCiphertext, ...row }: MedicalRecord): FullRecord {
    return {
      ...row,
      notes: notesCiphertext === null ? null : this.cipher.decrypt(FIELD, notesCiphertext),
    };
  }

  private announce(row: MedicalRecord): Promise<void> {
    return this.outbox.publish('MedicalRecordUpdated', {
      child_id: row.childId,
      medical_record_id: row.id,
      is_alert: row.isAlert,
    });
  }

  /** The names of the changed fields, and no values: the entity is on the sensitive list. */
  private audited(child: Child, before: MedicalRecord | null, after: MedicalRecord): Promise<void> {
    return this.audit.write({
      action: 'SEC-DATA-003',
      entityType: 'medical_records',
      entityId: after.id,
      branchId: child.branchId,
      before: before && { ...before, updatedAt: null },
      after: { ...after, updatedAt: null },
    });
  }
}
