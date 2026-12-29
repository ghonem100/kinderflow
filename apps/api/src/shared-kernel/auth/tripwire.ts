/**
 * The 404 for a record the caller may not see, and the alarm behind it
 * (KF-S1-IAM-002; API Contract §4; RBAC §7 SEC-PERM-003).
 *
 *   throw await this.tripwire.notFound('branches', id);
 *
 * The client gets RESOURCE_NOT_FOUND whether the record does not exist, belongs to
 * another tenant, or is outside the caller's scope. Only the second is an attack
 * signal, and only it is recorded.
 */
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { AuditWriter } from '../audit/audit-writer.ts';
import { PrismaService } from '../database/prisma.service.ts';
import { AppError } from '../errors/app-error.ts';
import { getTenantStore } from '../tenancy/tenant-context.ts';

/** The tables `belongs_to_another_tenant` knows (migrations M-003b, M-004, M-004d, M-005a, M-005d, M-005g, M-005h and M-006). */
export type TripwireTable =
  | 'users'
  | 'branches'
  | 'classrooms'
  | 'user_roles'
  | 'refresh_token_families'
  | 'children'
  | 'guardians'
  | 'authorized_pickups'
  | 'medical_records'
  | 'child_documents'
  | 'media_assets'
  | 'attendance_days'
  | 'attendance_events'
  | 'attendance_amendments'
  | 'activity_entries'
  | 'daily_reports'
  | 'medication_authorizations'
  | 'incidents'
  | 'conversations'
  | 'messages'
  | 'announcements'
  | 'notifications'
  | 'push_subscriptions'
  | 'fee_plans'
  | 'discount_rules'
  | 'invoice_runs'
  | 'invoices'
  | 'payments'
  | 'credit_notes';

@Injectable()
export class CrossTenantTripwire {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(CrossTenantTripwire.name);
  }

  /**
   * Call it inside the unit of work that missed the record. The entry is written in a
   * transaction of its own, because the error rolls the caller's back.
   */
  async notFound(table: TripwireTable, id: string): Promise<AppError> {
    const tenantId = getTenantStore()?.tenantId;
    if (tenantId) await this.prisma.unitOfWork(tenantId, () => this.check(table, id));
    return new AppError('RESOURCE_NOT_FOUND');
  }

  /**
   * The record exists in this tenant, outside what the caller may see. The same answer
   * as for a missing one, and a refusal in the audit log (RBAC §7 SEC-PERM-002).
   */
  async outOfScope(table: TripwireTable, id: string): Promise<AppError> {
    await this.prisma.unitOfWork(getTenantStore()!.tenantId, () =>
      this.audit.write({
        action: 'SEC-PERM-002',
        entityType: table,
        entityId: id,
        after: { reason: 'SCOPE_DENIED' },
        recordValues: ['reason'],
      }),
    );
    return new AppError('RESOURCE_NOT_FOUND');
  }

  private async check(table: TripwireTable, id: string): Promise<void> {
    const tx = getTenantStore()!.tx as unknown as Pick<PrismaService['base'], '$queryRaw'>;
    const [row] = await tx.$queryRaw<{ elsewhere: boolean }[]>`
      SELECT belongs_to_another_tenant(${table}, ${id}::uuid) AS elsewhere`;
    if (!row?.elsewhere) return;
    // Should never fire in normal use: on-call is alerted from this line.
    this.logger.error(
      { security_event: 'SEC-PERM-003', severity: 'critical', entity_type: table },
      'cross-tenant access attempt blocked',
    );
    await this.audit.write({ action: 'SEC-PERM-003', entityType: table, entityId: id });
  }
}
