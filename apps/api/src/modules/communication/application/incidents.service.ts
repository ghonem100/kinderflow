/**
 * Incidents (KF-S5-COMM-006, -007; BR-14). Staff file one, a branch manager reads and
 * approves it, and only then the family sees it.
 *
 * One record is about one child. Two children in the same event have two records, and
 * neither text may name the other child.
 */
import { Injectable } from '@nestjs/common';
import type {
  IncidentContactOutcome,
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
} from '@kf/contracts';

import type { Incident, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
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
import { ChildAccess, type ChildRow } from '../../children/index.ts';
import {
  checkCall,
  checkTime,
  isWaiting,
  namesAnother,
  needsCall,
  WAITING,
  type Named,
} from '../domain/incident.ts';
import { IncidentPhotos, type PhotoRef } from './incident-photos.ts';

const PERSON = { select: { id: true, fullName: true } } as const;
const WITH_ALL = {
  child: { select: { id: true, nameAr: true, nameEn: true, branchId: true, classroomId: true } },
  author: PERSON,
  approver: PERSON,
  contacts: { include: { guardian: PERSON, recorder: PERSON }, orderBy: { id: 'asc' } },
  acknowledgments: {
    include: { guardian: { select: { fullName: true, userId: true } } },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.IncidentInclude;
type Row = Prisma.IncidentGetPayload<{ include: typeof WITH_ALL }>;

/** An incident as one caller sees it. */
export interface SeenIncident {
  readonly id: string;
  readonly row: Row;
  readonly photos: readonly PhotoRef[];
  readonly isStaff: boolean;
  readonly acknowledgedByMe: boolean;
}

export interface IncidentFacts {
  readonly type: IncidentType;
  readonly severity: IncidentSeverity;
  readonly occurred_at: string;
}
export interface IncidentFiling extends IncidentFacts {
  readonly children: readonly {
    readonly child_id: string;
    readonly description: string;
    readonly actions_taken?: string | null;
  }[];
}
export type IncidentChanges = Partial<
  IncidentFacts & { readonly description: string; readonly actions_taken: string | null }
>;
export interface IncidentCall {
  readonly guardian_id: string;
  readonly outcome: IncidentContactOutcome;
  readonly contacted_at: string;
  readonly note?: string | null;
}
export interface IncidentFilter {
  readonly status?: IncidentStatus | undefined;
  readonly severity?: IncidentSeverity | undefined;
  readonly branchId?: string | undefined;
  readonly childId?: string | undefined;
  readonly waiting?: boolean;
  readonly unacknowledged?: boolean;
}

@Injectable()
export class IncidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly photos: IncidentPhotos,
    private readonly outbox: Outbox,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /** `filingId` names the request: the same one again answers with the same incidents. */
  file(
    tenantId: string,
    access: Access,
    filingId: string,
    filing: IncidentFiling,
  ): Promise<SeenIncident[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const occurredAt = new Date(filing.occurred_at);
      const children = new Map<string, ChildRow>();
      // In one order, so that two reports at a time do not wait for each other.
      for (const id of filing.children.map((it) => it.child_id).sort()) {
        const child = await this.children.hold(access, id);
        this.children.requireStaff(access, child);
        children.set(id, child);
      }
      const known = await this.prisma.client.incident.findMany({
        where: { filingId },
        select: { id: true, childId: true },
      });
      const ids = new Map(known.map(({ id, childId }) => [childId, id]));
      if (known.length === 0) {
        requireValid(checkTime(occurredAt, new Date()));
        for (const [i, { child_id: id, ...text }] of filing.children.entries()) {
          const others = [...children.values()].filter((child) => child.id !== id);
          requireNoOther(text, children.get(id)!, others, `/children/${i}`);
        }
        for (const it of filing.children) {
          const child = children.get(it.child_id)!;
          const row = await this.prisma.client.incident.create({
            data: {
              tenantId,
              childId: child.id,
              branchId: child.branchId,
              classroomId: child.classroomId,
              filingId,
              type: filing.type,
              severity: filing.severity,
              occurredAt,
              description: it.description,
              actionsTaken: it.actions_taken ?? null,
              filedBy: access.userId,
            },
          });
          ids.set(child.id, row.id);
          await this.audited('SEC-SAFE-002', null, row);
          await this.outbox.publish('IncidentFiled', about(row));
        }
      }
      const rows = await this.rows({ filingId });
      const seen = await this.seen(access, rows);
      return filing.children.map((it) => seen.find(({ id }) => id === ids.get(it.child_id))!);
    });
  }

  /** Newest first, and the review queue oldest first. */
  list(
    tenantId: string,
    access: Access,
    filter: IncidentFilter,
    { after, take }: Keyset,
  ): Promise<SeenIncident[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { status, severity, branchId, childId, waiting = false } = filter;
      const rows = await this.rows(
        {
          AND: [
            this.visibleTo(access),
            present({ status, severity, branchId, childId }),
            ...(waiting ? [{ status: { in: [...WAITING] } }] : []),
            // Whom the family was told of. One that was closed needs nothing more.
            ...(filter.unacknowledged ? [{ status: 'NOTIFIED' as const }] : []),
            ...(after === null ? [] : [{ id: waiting ? { gt: after } : { lt: after } }]),
          ],
        },
        { orderBy: { id: waiting ? 'asc' : 'desc' }, take },
      );
      return this.seen(access, rows);
    });
  }

  get(tenantId: string, access: Access, id: string): Promise<SeenIncident> {
    return this.prisma.unitOfWork(tenantId, () => this.one(access, id));
  }

  update(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    changes: IncidentChanges,
  ): Promise<SeenIncident> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.hold(access, id);
      if (!isWaiting(before.status)) throw new AppError('STATE_TRANSITION_INVALID');
      requireVersion(before, version);
      const { occurred_at: at, actions_taken: actionsTaken, ...rest } = changes;
      const data = present({ ...rest, actionsTaken, occurredAt: at && new Date(at) });
      if (Object.keys(data).length === 0) return this.one(access, id);
      if (data.occurredAt) requireValid(checkTime(data.occurredAt, before.createdAt));
      const others = await this.rows({ filingId: before.filingId, id: { not: id } });
      requireNoOther(
        changes,
        before.child,
        others.map(({ child }) => child),
      );
      const after = await this.write(before, { ...data, status: 'UNDER_REVIEW' });
      await this.audited('INCIDENT-UPDATED', before, after);
      return this.one(access, id);
    });
  }

  /** With the version, so that nobody approves something other than what they read. */
  approve(tenantId: string, access: Access, id: string, version: number): Promise<SeenIncident> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.hold(access, id);
      if (before.approvedAt !== null) return this.one(access, id);
      if (!isWaiting(before.status)) throw new AppError('STATE_TRANSITION_INVALID');
      requireVersion(before, version);
      const after = await this.write(before, {
        status: 'APPROVED',
        approvedAt: new Date(),
        approvedBy: access.userId,
      });
      await this.audited('SEC-SAFE-002', before, after);
      await this.outbox.publish('IncidentApproved', about(after));
      return this.one(access, id);
    });
  }

  /** By a guardian of the child, in the app. It changes nothing that a manager is editing. */
  acknowledge(tenantId: string, access: Access, id: string): Promise<SeenIncident> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.hold(access, id);
      const child = await this.children.find(access, before.childId);
      const guardianId = child.guardians[0]?.guardianId;
      if (guardianId === undefined) throw new AppError('SCOPE_DENIED');
      if (before.approvedAt === null) throw await this.tripwire.outOfScope('incidents', id);
      const { count } = await this.prisma.client.incidentAcknowledgment.createMany({
        data: [{ tenantId, incidentId: id, guardianId }],
        skipDuplicates: true,
      });
      if (count === 0) return this.one(access, id);
      if (before.status === 'APPROVED' || before.status === 'NOTIFIED')
        await this.prisma.client.incident.updateMany({
          where: { id },
          data: { status: 'ACKNOWLEDGED' },
        });
      const after = await this.row(id);
      await this.audited('SEC-SAFE-002', before, after);
      await this.outbox.publish('IncidentAcknowledged', {
        ...about(after),
        guardian_id: guardianId,
      });
      return this.one(access, id);
    });
  }

  recordCall(
    tenantId: string,
    access: Access,
    id: string,
    call: IncidentCall,
  ): Promise<SeenIncident> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const incident = await this.hold(access, id);
      if (incident.status === 'CLOSED') throw new AppError('STATE_TRANSITION_INVALID');
      const contactedAt = new Date(call.contacted_at);
      requireValid(checkCall(contactedAt, incident.occurredAt, new Date()));
      const link = await this.prisma.client.childGuardian.findFirst({
        where: {
          childId: incident.childId,
          guardianId: call.guardian_id,
          guardian: { deletedAt: null },
        },
      });
      if (!link)
        requireValid({
          pointer: '/guardian_id',
          code: 'unknown',
          message: 'must be a guardian of this child',
        });
      const contact = await this.prisma.client.incidentContact.create({
        data: {
          tenantId,
          incidentId: id,
          guardianId: call.guardian_id,
          outcome: call.outcome,
          contactedAt,
          note: call.note ?? null,
          recordedBy: access.userId,
        },
      });
      await this.audit.write({
        action: 'INCIDENT-CONTACT-RECORDED',
        entityType: 'incidents',
        entityId: id,
        branchId: incident.branchId,
        after: { contact_id: contact.id, outcome: contact.outcome },
        recordValues: ['contact_id', 'outcome'],
      });
      return this.one(access, id);
    });
  }

  close(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    note: string,
  ): Promise<SeenIncident> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.hold(access, id);
      if (before.status === 'CLOSED') throw new AppError('STATE_TRANSITION_INVALID');
      requireVersion(before, version);
      if (
        needsCall(before.severity) &&
        !before.contacts.some(({ outcome }) => outcome === 'REACHED')
      )
        requireValid({
          pointer: '',
          code: 'contact_required',
          message: 'first record a phone call that reached a guardian',
        });
      const after = await this.write(before, {
        status: 'CLOSED',
        closedAt: new Date(),
        closedBy: access.userId,
        closeNote: note,
      });
      await this.audited('INCIDENT-CLOSED', before, after);
      return this.one(access, id);
    });
  }

  /** Staff see those of the children they reach, and a family those that were approved. */
  private visibleTo(access: Access): Prisma.IncidentWhereInput {
    return {
      OR: [
        { child: this.children.staffScope(access) },
        { approvedAt: { not: null }, child: this.children.scope(access) },
      ],
    };
  }

  /** With the child locked, so that nothing about the incident changes meanwhile. */
  private async hold(access: Access, id: string): Promise<Row> {
    const { childId } = await this.find(access, id);
    await this.children.lock(access, childId);
    return this.find(access, id);
  }

  private async find(access: Access, id: string): Promise<Row> {
    const [row] = await this.rows({ AND: [{ id }, this.visibleTo(access)] });
    if (row) return row;
    const exists = await this.prisma.client.incident.count({ where: { id } });
    throw exists > 0
      ? await this.tripwire.outOfScope('incidents', id)
      : await this.tripwire.notFound('incidents', id);
  }

  private async one(access: Access, id: string): Promise<SeenIncident> {
    const [seen] = await this.seen(access, [await this.find(access, id)]);
    return seen!;
  }

  private async seen(access: Access, rows: readonly Row[]): Promise<SeenIncident[]> {
    const photosOf = await this.photos.of(rows);
    return rows.map((row) => ({
      id: row.id,
      row,
      photos: photosOf(row.id),
      isStaff: access.rolesAt(row.child).size > 0,
      acknowledgedByMe: row.acknowledgments.some(
        ({ guardian }) => guardian.userId !== null && guardian.userId === access.parentUserId,
      ),
    }));
  }

  private rows(
    where: Prisma.IncidentWhereInput,
    page: Pick<Prisma.IncidentFindManyArgs, 'orderBy' | 'take'> = {},
  ): Promise<Row[]> {
    return this.prisma.client.incident.findMany({ where, include: WITH_ALL, ...page });
  }

  private row(id: string): Promise<Incident> {
    return this.prisma.client.incident.findFirstOrThrow({ where: { id } });
  }

  private async write(
    { id, version }: Row,
    data: Prisma.IncidentUncheckedUpdateManyInput,
  ): Promise<Incident> {
    const { count } = await this.prisma.client.incident.updateMany({
      where: { id, version },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
    return this.row(id);
  }

  /** What happened to a child stays out of the log. */
  private audited(action: string, before: Incident | null, after: Incident): Promise<void> {
    return this.audit.write({
      action,
      entityType: 'incidents',
      entityId: after.id,
      branchId: after.branchId,
      ...(before && { before: trace(before) }),
      after: trace(after),
      recordValues: ['status', 'severity', 'type', 'version'],
    });
  }
}

const trace = ({ status, severity, type, version }: Incident) => ({
  status,
  severity,
  type,
  version,
});
const about = (row: Incident) => ({
  child_id: row.childId,
  branch_id: row.branchId,
  incident_id: row.id,
  severity: row.severity,
});

function requireNoOther(
  text: { readonly description?: string; readonly actions_taken?: string | null },
  own: Named,
  others: readonly Named[],
  at = '',
): void {
  for (const field of ['description', 'actions_taken'] as const)
    if (namesAnother(text[field] ?? '', own, others))
      requireValid({
        pointer: `${at}/${field}`,
        code: 'names_other_child',
        message: 'must not name another child: the family of this one reads it',
      });
}
