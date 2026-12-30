/** Children: reading, admission, changes and withdrawal (KF-S2-CHILD-002, -003, -009, -011). */
import { Injectable } from '@nestjs/common';
import type { ChildStatus } from '@kf/contracts';

import type { Child, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  present,
  requireValid,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { Places } from '../../tenancy/index.ts';
import {
  checkBirth,
  checkConsents,
  checkGuardians,
  checkWithdrawal,
  dayOf,
  IN_CARE,
  todayIn,
  yearsAfter,
} from '../domain/rules.ts';
import { ChildAccess, type ChildRow } from './child-access.ts';
import { ChildMedia } from './child-media.ts';
import { ConsentService, type ConsentAnswer } from './consent.service.ts';
import { GuardianService, type GuardianLink } from './guardian.service.ts';
import { MedicalService, type MedicalFields } from './medical.service.ts';
import { isInBuilding } from './in-building.ts';
import { inOrder, pageOf, ranked, searchKey } from './name-search.ts';
import { Placement, type PlacementOverride } from './placement.ts';

interface ChildFields {
  readonly name: { readonly ar: string; readonly en: string };
  readonly date_of_birth: string;
  readonly branch_id: string;
  readonly classroom_id?: string | null;
  readonly photo_media_id?: string | null;
  readonly placement_override?: PlacementOverride;
}

export interface AdmissionForm extends ChildFields {
  readonly guardians: readonly GuardianLink[];
  readonly medical_records?: readonly MedicalFields[];
  readonly consents?: readonly ConsentAnswer[];
}

export interface ChildFilter {
  readonly q?: string | undefined;
  readonly branchId?: string | undefined;
  readonly classroomId?: string | undefined;
  readonly status?: ChildStatus | undefined;
}

const RECORDED = [
  'status',
  'branchId',
  'classroomId',
  'enrolledOn',
  'withdrawnOn',
  'retentionUntil',
  'guardians',
  'consents',
  'version',
];

@Injectable()
export class ChildService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly placement: Placement,
    private readonly places: Places,
    private readonly guardians: GuardianService,
    private readonly medical: MedicalService,
    private readonly consents: ConsentService,
    private readonly media: ChildMedia,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  list(
    tenantId: string,
    access: Access,
    { q, branchId, classroomId, status }: ChildFilter,
    { after, take }: Keyset,
  ): Promise<ChildRow[]> {
    const where = {
      ...present({ branchId, classroomId }),
      status: status ?? { in: [...IN_CARE] },
    };
    return this.prisma.unitOfWork(tenantId, async () => {
      if (q === undefined)
        return this.children.findMany(
          access,
          { AND: [where, after === null ? {} : { id: { gt: after } }] },
          { take },
        );
      const ids = await this.matches(access, where, q);
      const page = pageOf(ids, { after, take });
      return inOrder(page, await this.children.findMany(access, { id: { in: page } }));
    });
  }

  get(tenantId: string, access: Access, id: string): Promise<ChildRow> {
    return this.prisma.unitOfWork(tenantId, () => this.children.find(access, id));
  }

  /** One transaction. Whatever fails, nothing of the form is left behind. */
  admit(tenantId: string, access: Access, form: AdmissionForm): Promise<ChildRow> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.admitHere(access, form);
      return this.children.find(access, child.id);
    });
  }

  /** The same inside a unit of work. `id`: for a child who must not be admitted twice. */
  async admitHere(access: Access, form: AdmissionForm, id?: string): Promise<Child> {
    const errors = [...checkGuardians(form.guardians), ...checkConsents(form.consents ?? [])];
    if (errors.length > 0) throw new AppError('VALIDATION_FAILED', { errors });
    await this.placement.requireRoomInPlan();
    const branch = await this.placement.openBranch(access, form.branch_id);
    const today = todayIn(branch.timezone);
    requireValid(checkBirth(form.date_of_birth, today));
    const dateOfBirth = dayOf(form.date_of_birth);
    const classroomId = form.classroom_id ?? null;
    const overrideReason =
      classroomId === null
        ? null
        : await this.placement.take(access, {
            branch,
            classroomId,
            dateOfBirth,
            today,
            override: form.placement_override,
          });

    const child = await this.prisma.client.child.create({
      data: {
        ...present({ id }),
        tenantId: branch.tenantId,
        branchId: branch.id,
        classroomId,
        nameAr: form.name.ar,
        nameEn: form.name.en,
        dateOfBirth,
        status: classroomId === null ? 'ADMITTED' : 'ENROLLED',
        enrolledOn: classroomId === null ? null : today,
        placementOverrideReason: overrideReason,
      },
    });
    const links = [];
    for (const [i, link] of form.guardians.entries())
      links.push(await this.guardians.link(access, child, link, `/guardians/${i}`));
    for (const fields of form.medical_records ?? []) await this.medical.record(child, fields);
    const { guardianId } = links.find(({ isPrimary }) => isPrimary)!;
    await this.consents.record(child, guardianId, form.consents ?? []);
    await this.enrolled(null, child);
    await this.audited('SEC-DATA-003', null, child, {
      guardians: links.length,
      medical_records: form.medical_records?.length ?? 0,
      consents: form.consents?.length ?? 0,
    });
    return child;
  }

  update(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    changes: Partial<ChildFields>,
  ): Promise<ChildRow> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.children.hold(access, id);
      requireVersion(before, version);
      const data: Prisma.ChildUncheckedUpdateManyInput = {
        ...present({ nameAr: changes.name?.ar, nameEn: changes.name?.en }),
        ...(await this.movedTo(access, before, changes)),
      };
      if (changes.date_of_birth !== undefined) data.dateOfBirth = dayOf(changes.date_of_birth);
      const { photo_media_id: photo } = changes;
      if (photo !== undefined && photo !== before.photoMediaId) {
        await this.media.replacePhoto('child_photo', id, { from: before.photoMediaId, to: photo });
        data.photoMediaId = photo;
      }
      if (Object.keys(data).length === 0) return before;
      const after = await this.write(before, data);
      await this.enrolled(before, after);
      await this.audited('SEC-DATA-003', before, after);
      return this.children.find(access, id);
    });
  }

  /**
   * BR-20: starts the retention clock. Nothing is deleted. Not while the child is here: a
   * child who left the nursery is on no list of the gate, and nobody could hand them over.
   */
  withdraw(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    request: { readonly reason: string; readonly withdrawn_on?: string },
  ): Promise<ChildRow> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.children.hold(access, id);
      requireVersion(before, version);
      const today = await this.today(before.branchId);
      const withdrawnOn = request.withdrawn_on ? dayOf(request.withdrawn_on) : today;
      requireValid(checkWithdrawal(withdrawnOn, { today, enrolledOn: before.enrolledOn }));
      if (await isInBuilding(id, today))
        throw new AppError('STATE_TRANSITION_INVALID', {
          detail: 'The child is checked in. Record the check-out first.',
        });
      const { retentionYears } = await this.prisma.client.tenantSettings.findFirstOrThrow({
        select: { retentionYears: true },
      });
      const retentionUntil = yearsAfter(withdrawnOn, retentionYears);
      const after = await this.write(before, {
        status: 'WITHDRAWN',
        withdrawnOn,
        withdrawalReason: request.reason,
        retentionUntil,
      });
      await this.outbox.publish('ChildWithdrawn', {
        child_id: id,
        branch_id: after.branchId,
        withdrawn_on: withdrawnOn.toISOString().slice(0, 10),
        retention_until: retentionUntil.toISOString().slice(0, 10),
      });
      await this.audited('CHILD-WITHDRAWN', before, after);
      return this.children.find(access, id);
    });
  }

  private async matches(access: Access, where: Prisma.ChildWhereInput, q: string) {
    const key = await searchKey(q);
    const found = await this.prisma.client.child.findMany({
      where: {
        AND: [
          this.children.scope(access),
          where,
          { OR: [{ searchAr: { contains: key } }, { searchEn: { contains: key } }] },
        ],
      },
      select: { id: true, searchAr: true, searchEn: true },
    });
    return ranked(
      key,
      found.map(({ id, searchAr, searchEn }) => ({ id, names: [searchAr, searchEn] })),
    );
  }

  /** The columns of a new place, and of a birthday that is checked with it. */
  private async movedTo(
    access: Access,
    before: ChildRow,
    changes: Partial<ChildFields>,
  ): Promise<Prisma.ChildUncheckedUpdateManyInput> {
    const { branch_id: branchId = before.branchId, date_of_birth: born } = changes;
    if (born !== undefined) requireValid(checkBirth(born, await this.today(before.branchId)));
    const newBranch = branchId !== before.branchId;
    if (newBranch && before.classroomId !== null && changes.classroom_id === undefined)
      requireValid({
        pointer: '/classroom_id',
        code: 'required',
        message: 'a new branch needs a new classroom, or null',
      });
    const classroomId =
      changes.classroom_id === undefined ? before.classroomId : changes.classroom_id;
    if (!newBranch && classroomId === before.classroomId) return {};

    const branch = await this.placement.openBranch(access, branchId);
    // Without a classroom the child waits for a place again.
    if (classroomId === null)
      return {
        branchId,
        classroomId,
        status: 'ADMITTED',
        placementOverrideReason: null,
      };
    const today = todayIn(branch.timezone);
    const placementOverrideReason = await this.placement.take(access, {
      branch,
      classroomId,
      dateOfBirth: born === undefined ? before.dateOfBirth : dayOf(born),
      today,
      childId: before.id,
      override: changes.placement_override,
    });
    return {
      branchId,
      classroomId,
      placementOverrideReason,
      ...(before.status === 'ADMITTED'
        ? { status: 'ENROLLED', enrolledOn: before.enrolledOn ?? today }
        : {}),
    };
  }

  private async today(branchId: string): Promise<Date> {
    return todayIn((await this.places.holdBranch(branchId))!.timezone);
  }

  private async write(
    { id, version }: Child,
    data: Prisma.ChildUncheckedUpdateManyInput,
  ): Promise<Child> {
    const { count } = await this.prisma.client.child.updateMany({
      where: { id, version },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
    return this.prisma.client.child.findFirstOrThrow({ where: { id } });
  }

  private async enrolled(before: Child | null, after: Child): Promise<void> {
    if (after.status !== 'ENROLLED' || (before && before.status !== 'ADMITTED')) return;
    await this.outbox.publish('ChildEnrolled', {
      child_id: after.id,
      branch_id: after.branchId,
      classroom_id: after.classroomId!,
    });
  }

  private audited(
    action: string,
    before: Child | null,
    after: Child,
    more: Record<string, number> = {},
  ): Promise<void> {
    return this.audit.write({
      action,
      entityType: 'children',
      entityId: after.id,
      branchId: after.branchId,
      before: before && columnsOf(before),
      after: { ...columnsOf(after), ...more },
      recordValues: RECORDED,
    });
  }
}

const columnsOf = (row: Child) => ({
  status: row.status,
  branchId: row.branchId,
  classroomId: row.classroomId,
  nameAr: row.nameAr,
  nameEn: row.nameEn,
  dateOfBirth: row.dateOfBirth,
  enrolledOn: row.enrolledOn,
  placementOverrideReason: row.placementOverrideReason,
  withdrawnOn: row.withdrawnOn,
  withdrawalReason: row.withdrawalReason,
  retentionUntil: row.retentionUntil,
  photoMediaId: row.photoMediaId,
  version: row.version,
});
