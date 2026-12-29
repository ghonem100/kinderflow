/** The nursery's discount rules (KF-S6-BILL-003; BR-07). The engine that applies them is pure. */
import { Injectable } from '@nestjs/common';
import type { DiscountRuleType } from '@kf/contracts';
import { Money, type Currency } from '@kf/shared';

import type { DiscountRule, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  present,
  requireValid,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { inOrder, type Rule, type SiblingTier } from '../domain/discounts.ts';
import { checkTerms, MAX_RULES, type RuleTerms } from '../domain/terms.ts';

export interface RuleChanges extends RuleTerms {
  readonly name?: { readonly ar: string; readonly en: string };
  readonly position?: number;
  readonly fee_plan_id?: string | null;
}
/** With exactly the terms of its type. */
export interface RuleInput extends RuleChanges {
  readonly name: { readonly ar: string; readonly en: string };
  readonly type: DiscountRuleType;
  readonly position: number;
}

export const tiersOf = (rule: Pick<DiscountRule, 'tiers'>): SiblingTier[] =>
  rule.tiers as unknown as SiblingTier[];

/** For the engine. The database keeps the terms of each type whole. */
export function engineRule(row: DiscountRule, currency: Currency): Rule {
  const { id, position, feePlanId } = row;
  const base = { id, position, feePlanId };
  if (row.type === 'SIBLING') return { ...base, type: 'SIBLING', tiers: tiersOf(row) };
  if (row.type === 'PERCENTAGE') return { ...base, type: 'PERCENTAGE', rateBp: row.rateBp! };
  return { ...base, type: 'FIXED', amount: Money.of(row.amountMinor!, currency) };
}

const dataOf = (input: RuleChanges): Prisma.DiscountRuleUncheckedUpdateManyInput =>
  present({
    nameAr: input.name?.ar,
    nameEn: input.name?.en,
    position: input.position,
    feePlanId: input.fee_plan_id,
    amountMinor: input.amount_minor,
    rateBp: input.rate_bp,
    tiers:
      input.tiers &&
      [...input.tiers]
        .sort((a, b) => a.from_child - b.from_child)
        .map((tier) => ({ from_child: tier.from_child, rate_bp: tier.rate_bp })),
  });

/**
 * Inside a unit of work: the rules that count, in the order in which they apply. A function,
 * because the worker needs it, and the service lives in the API process only.
 */
export async function currentRules(prisma: PrismaService): Promise<DiscountRule[]> {
  return inOrder(await prisma.client.discountRule.findMany({ where: { archivedAt: null } }));
}

@Injectable()
export class DiscountRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  list(tenantId: string): Promise<DiscountRule[]> {
    return this.prisma.unitOfWork(tenantId, () => currentRules(this.prisma));
  }

  create(tenantId: string, input: RuleInput): Promise<DiscountRule> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.requirePlan(input.fee_plan_id);
      const db = this.prisma.client.discountRule;
      if ((await db.count({ where: { archivedAt: null } })) >= MAX_RULES)
        requireValid({ pointer: '', code: 'too_many', message: `at most ${MAX_RULES} rules` });
      const rule = await db.create({
        data: {
          ...(dataOf(input) as Prisma.DiscountRuleUncheckedCreateInput),
          tenantId,
          type: input.type,
        },
      });
      await this.audited('DISCOUNT-RULE-CREATED', null, rule);
      return rule;
    });
  }

  update(
    tenantId: string,
    id: string,
    version: number,
    changes: RuleChanges,
  ): Promise<DiscountRule> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.find(id);
      requireValid(checkTerms(before.type, changes, { complete: false }));
      await this.requirePlan(changes.fee_plan_id);
      return this.write('DISCOUNT-RULE-UPDATED', before, version, dataOf(changes));
    });
  }

  archive(tenantId: string, id: string, version: number): Promise<DiscountRule> {
    return this.prisma.unitOfWork(tenantId, async () =>
      this.write('DISCOUNT-RULE-ARCHIVED', await this.find(id), version, {
        archivedAt: new Date(),
      }),
    );
  }

  private async find(id: string): Promise<DiscountRule> {
    const rule = await this.prisma.client.discountRule.findFirst({ where: { id } });
    return rule ?? Promise.reject(await this.tripwire.notFound('discount_rules', id));
  }

  private async requirePlan(id: string | null | undefined): Promise<void> {
    if (id && (await this.prisma.client.feePlan.count({ where: { id } })) === 0)
      throw await this.tripwire.notFound('fee_plans', id);
  }

  private async write(
    action: string,
    before: DiscountRule,
    version: number,
    data: Prisma.DiscountRuleUncheckedUpdateManyInput,
  ): Promise<DiscountRule> {
    requireVersion(before, version);
    if (before.archivedAt !== null) throw new AppError('STATE_TRANSITION_INVALID');
    if (Object.keys(data).length === 0) return before;
    const db = this.prisma.client.discountRule;
    const { count } = await db.updateMany({
      where: { id: before.id, version },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
    const after = await db.findFirstOrThrow({ where: { id: before.id } });
    await this.audited(action, before, after);
    return after;
  }

  private audited(action: string, before: DiscountRule | null, after: DiscountRule): Promise<void> {
    const is = trace(after);
    return this.audit.write({
      action,
      entityType: 'discount_rules',
      entityId: after.id,
      ...(before && { before: trace(before) }),
      after: is,
      recordValues: Object.keys(is),
    });
  }
}

const trace = (rule: DiscountRule) => ({
  name_ar: rule.nameAr,
  name_en: rule.nameEn,
  type: rule.type,
  position: rule.position,
  fee_plan_id: rule.feePlanId,
  amount_minor: rule.amountMinor,
  rate_bp: rule.rateBp,
  tiers: tiersOf(rule).map((tier) => ({ ...tier })),
  archived: rule.archivedAt !== null,
  version: rule.version,
});
