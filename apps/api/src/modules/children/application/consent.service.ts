/** What a family agreed to (KF-S2-CHILD-007; BR-19). No answer counts as no. */
import { Injectable } from '@nestjs/common';
import { CONSENT_TYPE, type ConsentType } from '@kf/contracts';

import type { Child, Consent } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { CONSENT_NOTICE_VERSION } from '../domain/consent-notice.ts';
import { checkConsents } from '../domain/rules.ts';
import { ChildAccess, ownGuardianId } from './child-access.ts';

export interface ConsentAnswer {
  readonly type: ConsentType;
  readonly granted: boolean;
}

export interface ConsentSet {
  /** One for each question, in the order of the contract. */
  readonly answers: readonly { readonly type: ConsentType; readonly row: Consent | null }[];
  /** Goes up with every answer, and is 0 before the first. */
  readonly version: number;
}

const wrongGuardian = (message: string): AppError =>
  new AppError('VALIDATION_FAILED', {
    errors: [{ pointer: '/guardian_id', code: 'guardian', message }],
  });

@Injectable()
export class ConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
  ) {}

  get(tenantId: string, access: Access, childId: string): Promise<ConsentSet> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.children.find(access, childId);
      return this.read(childId);
    });
  }

  /** Also after the child left: a family can always take a consent back. */
  update(
    tenantId: string,
    access: Access,
    childId: string,
    version: number,
    request: { readonly guardian_id?: string; readonly consents: readonly ConsentAnswer[] },
  ): Promise<ConsentSet> {
    const errors = checkConsents(request.consents);
    if (errors.length > 0) throw new AppError('VALIDATION_FAILED', { errors });
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.lock(access, childId);
      if ((await this.read(childId)).version !== version) throw new AppError('VERSION_CONFLICT');
      // Staff write down what a guardian told them; a parent answers for themself.
      const staff = access.rolesAt(child).size > 0;
      const own = ownGuardianId(child);
      const guardianId = request.guardian_id ?? own;
      if (!guardianId) throw wrongGuardian('say which guardian answered');
      if (!staff && guardianId !== own) throw wrongGuardian('a parent answers for themself');
      const linked = await this.prisma.client.childGuardian.count({
        where: { childId, guardianId },
      });
      if (linked === 0) throw wrongGuardian('not a guardian of this child');

      const changes = await this.record(child, guardianId, request.consents);
      await this.audit.write({
        action: 'SEC-DATA-003',
        entityType: 'consents',
        entityId: childId,
        branchId: child.branchId,
        before: changes.before,
        after: { ...changes.after, granted_by: guardianId, notice: CONSENT_NOTICE_VERSION },
        recordValues: [...CONSENT_TYPE, 'granted_by', 'notice'],
      });
      return this.read(childId);
    });
  }

  /** Inside a unit of work, for a child that the caller may change. Writes no audit entry. */
  async record(
    child: Child,
    guardianId: string,
    answers: readonly ConsentAnswer[],
  ): Promise<Record<'before' | 'after', Partial<Record<ConsentType, boolean>>>> {
    const { answers: current } = await this.read(child.id);
    const before: Partial<Record<ConsentType, boolean>> = {};
    const after: Partial<Record<ConsentType, boolean>> = {};
    for (const { type, granted } of answers) {
      const answer = {
        granted,
        grantedBy: guardianId,
        noticeVersion: CONSENT_NOTICE_VERSION,
        decidedAt: new Date(),
      };
      const row = current.find((entry) => entry.type === type)?.row;
      if (row)
        await this.prisma.client.consent.update({
          where: { id: row.id },
          data: { ...answer, version: { increment: 1 } },
        });
      else
        await this.prisma.client.consent.create({
          data: { ...answer, tenantId: child.tenantId, childId: child.id, consentType: type },
        });
      if (row) before[type] = row.granted;
      after[type] = granted;
      if (row?.granted !== granted)
        await this.outbox.publish('ConsentChanged', {
          child_id: child.id,
          consent_type: type,
          granted,
        });
    }
    return { before, after };
  }

  private async read(childId: string): Promise<ConsentSet> {
    const rows = await this.prisma.client.consent.findMany({ where: { childId } });
    return {
      answers: CONSENT_TYPE.map((type) => ({
        type,
        row: rows.find(({ consentType }) => consentType === type) ?? null,
      })),
      version: rows.reduce((sum, row) => sum + row.version, 0),
    };
  }
}
