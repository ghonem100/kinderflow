/**
 * Checking a workbook for a nursery that is being set up (KF-S8-PLAT-001). For platform staff,
 * who have no grant: it looks at the names of branches, classrooms and fee plans, and at no
 * family (BR-17). So it cannot tell who is registered already, or whether a classroom is full.
 */
import { Injectable } from '@nestjs/common';
import type { components } from '@kf/contracts';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { FeePlansService } from '../../billing/index.ts';
import { TenantRegistry } from '../../tenancy/index.ts';
import { checkPlans, place, planKey, report } from '../domain/check.ts';
import { contentsOf } from './file.ts';
import { NurseryPlaces } from './nursery-places.ts';

@Injectable()
export class ImportCheckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: TenantRegistry,
    private readonly places: NurseryPlaces,
    private readonly plans: FeePlansService,
  ) {}

  async check(tenantId: string, file: Buffer): Promise<components['schemas']['ImportCheck']> {
    const tenant = await this.prisma.unitOfWork(null, () => this.registry.find(tenantId));
    if (!tenant || tenant.status === 'DELETED') throw new AppError('RESOURCE_NOT_FOUND');
    const { families, plans, problems: inFile } = contentsOf(file);
    const problems = [...inFile];
    await this.prisma.unitOfWork(tenantId, async () => {
      place(families, await this.places.all(new Map()), problems);
      const open = await this.plans.open();
      const known = new Set(
        open.flatMap(({ nameAr, nameEn }) => [planKey(nameAr), planKey(nameEn)]),
      );
      checkPlans(families, plans, known, problems);
    });
    return {
      children: families.length,
      guardians: new Set(families.flatMap((it) => it.guardians.map(({ phone }) => phone))).size,
      fee_plans: plans.length,
      ...report(problems),
    };
  }
}
