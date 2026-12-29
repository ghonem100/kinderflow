/**
 * Bringing the families of a nursery in from a workbook (KF-S8-PLAT-001, DISC-052).
 *
 * The file is read, checked and forgotten in every call; nothing of it is stored or logged.
 * Nothing is written while it has an error. After that each child is one transaction, with the
 * guardians, the health notes and the fee plan, so a family is there whole or not at all.
 *
 * Sending it again is always safe. The id of a child comes from the name and the birthday in
 * the file, and that of a guardian from the phone, so the same row finds the same record, even
 * when somebody has corrected it in the application since. That is also how one import goes on
 * over several calls.
 */
import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import type { components } from '@kf/contracts';

import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { requestUuid } from '../../../shared-kernel/http/idempotency.ts';
import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import { FeeAssignmentsService, FeePlansService } from '../../billing/index.ts';
import {
  ChildService,
  FamilyRecords,
  isInCare,
  type AdmissionForm,
  type KnownGuardian,
} from '../../children/index.ts';
import { PlanService } from '../../tenancy/index.ts';
import { wordKey } from '../domain/cells.ts';
import { checkPlans, place, planKey, report, type Placed } from '../domain/check.ts';
import {
  childKey,
  type Family,
  type Problem,
  type ReadGuardian,
  type ReadPlan,
  type ReadWorkbook,
} from '../domain/read.ts';
import { contentsOf } from './file.ts';
import { NurseryPlaces } from './nursery-places.ts';

type Report = components['schemas']['ChildImport'];
/** Kept apart from what the counts say, because writing needs the rows. */
interface Outlook {
  readonly newPlans: readonly ReadPlan[];
  readonly newChildren: readonly Placed[];
  /** Children who are there, have no fee plan yet, and have one in the file. */
  readonly toAssign: readonly { readonly childId: string; readonly family: Family }[];
  readonly counts: Pick<Report, 'children' | 'guardians' | 'fee_plans' | 'assignments'>;
  readonly problems: readonly Problem[];
}
interface Written {
  children: number;
  fee_plans: number;
  assignments: number;
}

/** One call writes for this long, and no more than this. A proxy waits for a minute. */
const BUDGET_MS = 8_000;
const MAX_WRITES = 200;

const REFUSALS: Partial<Record<AppError['code'], Pick<Problem, 'code' | 'column'>>> = {
  CLASSROOM_CAPACITY_EXCEEDED: { code: 'classroom_full', column: 'classroom' },
  AGE_RANGE_VIOLATION: { code: 'age_outside', column: 'classroom' },
  SUBSCRIPTION_LIMIT_REACHED: { code: 'over_plan_limit', column: null },
};

@Injectable()
export class ImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: NurseryPlaces,
    private readonly planLimits: PlanService,
    private readonly records: FamilyRecords,
    private readonly children: ChildService,
    private readonly feePlans: FeePlansService,
    private readonly assignments: FeeAssignmentsService,
    private readonly audit: AuditWriter,
  ) {}

  async run(tenantId: string, access: Access, file: Buffer, confirm: boolean): Promise<Report> {
    const contents = contentsOf(file);
    const outlook = await this.prisma.unitOfWork(tenantId, () => this.look(tenantId, contents));
    const written: Written = { children: 0, fee_plans: 0, assignments: 0 };
    const problems = [...outlook.problems];
    if (confirm && !problems.some(({ level }) => level === 'error'))
      await this.write(tenantId, access, outlook, written, problems);
    const done = written.children + written.fee_plans + written.assignments;
    if (done > 0) await this.record(tenantId, file, written);
    const { newPlans, newChildren, toAssign, counts } = outlook;
    const all = newPlans.length + newChildren.length + toAssign.length + feesOf(newChildren).length;
    return { ...counts, ...report(problems), written, remaining: all - done };
  }

  /** What the file would change. Inside a unit of work. */
  private async look(
    tenantId: string,
    { families, plans, problems: inFile }: ReadWorkbook,
  ): Promise<Outlook> {
    const problems = [...inFile];
    const registered = await this.records.children();
    const byId = new Map(registered.map((child) => [child.id, child]));
    const byKey = new Map(
      registered.map((child) => [
        childKey({
          name: { ar: child.nameAr, en: '' },
          dateOfBirth: isoDay(child.dateOfBirth),
        }),
        child,
      ]),
    );
    const existing: { childId: string; family: Family; inCare: boolean }[] = [];
    const fresh: Family[] = [];
    for (const family of families) {
      const child = byId.get(childId(tenantId, family)) ?? byKey.get(childKey(family));
      if (child) existing.push({ childId: child.id, family, inCare: isInCare(child.status) });
      else fresh.push(family);
    }

    const newChildren = place(fresh, await this.places.all(await this.records.seated()), problems);
    const { known, fresh: newGuardians } = await this.guardiansOf(tenantId, fresh, problems);

    const open = await this.feePlans.open();
    const openKeys = new Set(
      open.flatMap(({ nameAr, nameEn }) => [planKey(nameAr), planKey(nameEn)]),
    );
    checkPlans(families, plans, openKeys, problems);
    const newPlans = plans.filter(({ row, name }) => {
      if (!openKeys.has(planKey(name.ar))) return true;
      problems.push({
        level: 'warning',
        sheet: 'fee_plans',
        row,
        column: 'plan_name_ar',
        code: 'plan_exists',
      });
      return false;
    });

    const active = await this.planLimits.active();
    const limit = active?.limits.max_children;
    if (
      fresh.length > 0 &&
      (!active || (limit != null && (await this.planLimits.childrenInUse()) + fresh.length > limit))
    )
      problems.push({
        level: 'error',
        sheet: 'children',
        row: null,
        column: null,
        code: 'over_plan_limit',
      });

    const assigned = await this.assignments.assigned();
    const toAssign = existing.filter(
      ({ childId: id, family, inCare }) => inCare && family.fee !== null && !assigned.has(id),
    );
    return {
      newPlans,
      newChildren,
      toAssign,
      problems,
      counts: {
        children: { new: fresh.length, existing: existing.length },
        guardians: { new: newGuardians, existing: known },
        fee_plans: { new: newPlans.length, existing: plans.length - newPlans.length },
        assignments: feesOf(newChildren).length + toAssign.length,
      },
    };
  }

  private async guardiansOf(tenantId: string, families: readonly Family[], problems: Problem[]) {
    const all = families.flatMap(({ guardians }) => guardians);
    const registered = await this.registered(tenantId, all);
    for (const { row, guardians } of families)
      for (const [i, guardian] of guardians.entries())
        if (match(tenantId, guardian, registered) === 'another')
          problems.push({
            level: 'error',
            sheet: 'children',
            row,
            column: `guardian${i + 1}_phone`,
            code: 'phone_of_another',
          });
    const phones = new Map(all.map((guardian) => [guardian.phone, guardian]));
    const fresh = [...phones.values()].filter(
      (guardian) => match(tenantId, guardian, registered) === null,
    ).length;
    return { fresh, known: phones.size - fresh };
  }

  private registered(
    tenantId: string,
    guardians: readonly ReadGuardian[],
  ): Promise<KnownGuardian[]> {
    return this.records.guardians(
      guardians.map(({ phone }) => phone),
      guardians.map((guardian) => guardianId(tenantId, guardian)),
    );
  }

  /** Until all of it is there, the time is up, or something is refused. */
  private async write(
    tenantId: string,
    access: Access,
    { newPlans, newChildren, toAssign }: Outlook,
    written: Written,
    problems: Problem[],
  ): Promise<void> {
    const until = Date.now() + BUDGET_MS;
    if (newPlans.length > 0)
      written.fee_plans += await this.prisma.unitOfWork(tenantId, async () => {
        await this.takeTurn(tenantId);
        return this.addPlans(newPlans);
      });
    const steps = [
      ...newChildren.map((placed) => ({
        family: placed.family,
        run: () => this.addFamily(tenantId, access, placed),
      })),
      ...toAssign.map(({ childId: id, family }) => ({
        family,
        run: async () => ({ children: 0, assignments: await this.assign(access, id, family) }),
      })),
    ];
    for (const { family, run } of steps.slice(0, MAX_WRITES)) {
      if (Date.now() > until) return;
      try {
        const { children, assignments } = await this.prisma.unitOfWork(tenantId, async () => {
          await this.takeTurn(tenantId);
          return run();
        });
        written.children += children;
        written.assignments += assignments;
      } catch (error) {
        // Something changed since the look, such as a seat that is taken now.
        if (!(error instanceof AppError) || error.status >= 500) throw error;
        const { code, column } = REFUSALS[error.code] ?? { code: 'not_written', column: null };
        problems.push({ level: 'error', sheet: 'children', row: family.row, column, code });
        return;
      }
    }
  }

  /** Two imports of one nursery write in turn, so neither adds what the other just did. */
  private async takeTurn(tenantId: string): Promise<void> {
    await rawSql().$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended(${`import:${tenantId}`}, 0))`;
  }

  private async addPlans(plans: readonly ReadPlan[]): Promise<number> {
    const there = new Set((await this.feePlans.open()).map(({ nameAr }) => planKey(nameAr)));
    const missing = plans.filter(({ name }) => !there.has(planKey(name.ar)));
    for (const { name, components } of missing)
      await this.feePlans.createHere({ name, components });
    return missing.length;
  }

  private async addFamily(tenantId: string, access: Access, { family, ...at }: Placed) {
    const id = childId(tenantId, family);
    const nothing = { children: 0, assignments: 0 };
    if (await this.records.hasChild(id)) return nothing;
    const registered = await this.registered(tenantId, family.guardians);
    const form: AdmissionForm = {
      name: family.name,
      date_of_birth: family.dateOfBirth,
      branch_id: at.branchId,
      classroom_id: at.classroomId,
      guardians: family.guardians.map((guardian, i) => {
        const found = match(tenantId, guardian, registered);
        if (found === 'another') throw new AppError('DUPLICATE_RESOURCE');
        const { full_name, phone, email, relationship } = guardian;
        return {
          relationship,
          is_primary: i === 0,
          ...(found
            ? { guardian_id: found.id }
            : { profile: { full_name, phone, email }, new_id: guardianId(tenantId, guardian) }),
        };
      }),
      medical_records: [
        ...(family.allergies === ''
          ? []
          : [{ category: 'ALLERGY' as const, summary: family.allergies, is_alert: true }]),
        ...(family.condition === ''
          ? []
          : [{ category: 'CONDITION' as const, summary: family.condition, is_alert: true }]),
      ],
    };
    await this.children.admitHere(access, form, id);
    return { children: 1, assignments: await this.assign(access, id, family) };
  }

  /** 1 when the child has a plan now that had none. */
  private async assign(access: Access, id: string, { fee }: Family): Promise<number> {
    if (fee === null || (await this.assignments.assigned(id)).has(id)) return 0;
    const plan = (await this.feePlans.open()).find(({ nameAr, nameEn }) =>
      [nameAr, nameEn].some((name) => planKey(name) === planKey(fee.plan)),
    );
    if (!plan) throw new AppError('RESOURCE_NOT_FOUND');
    await this.assignments.createHere(access, id, {
      fee_plan_id: plan.id,
      starts_on: fee.startsOn,
    });
    return 1;
  }

  /** Which file it was, and how much came of it. Each record has its own entry too. */
  private record(tenantId: string, file: Buffer, written: Written): Promise<void> {
    const after = { file_sha256: createHash('sha256').update(file).digest('hex'), ...written };
    return this.prisma.unitOfWork(tenantId, () =>
      this.audit.write({
        action: 'DATA-IMPORTED',
        entityType: 'organizations',
        entityId: tenantId,
        after,
        recordValues: Object.keys(after),
      }),
    );
  }
}

const childId = (tenantId: string, family: Family): string =>
  requestUuid('imported-child', `${tenantId}|${childKey(family)}`);
const guardianId = (tenantId: string, { phone }: ReadGuardian): string =>
  requestUuid('imported-guardian', `${tenantId}|${phone}`);

const feesOf = (placed: readonly Placed[]): readonly Placed[] =>
  placed.filter(({ family }) => family.fee !== null);

/** The registered guardian that a row means. `another`: somebody else has this phone. */
function match(
  tenantId: string,
  guardian: ReadGuardian,
  registered: readonly KnownGuardian[],
): KnownGuardian | 'another' | null {
  const own = registered.find(({ id }) => id === guardianId(tenantId, guardian));
  const withPhone = registered.filter(({ phone }) => phone === guardian.phone);
  return (
    withPhone.find(({ fullName }) => wordKey(fullName) === wordKey(guardian.full_name)) ??
    own ??
    (withPhone.length > 0 ? 'another' : null)
  );
}
