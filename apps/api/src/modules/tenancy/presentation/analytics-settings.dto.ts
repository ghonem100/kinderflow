import { ALERT_RULES, OVERDUE_ALERT_DAYS, type AlertRule } from '@kf/contracts';
import { applyDecorators } from '@nestjs/common';
import { ArrayUnique, IsArray, IsIn, IsInt, Max, Min } from 'class-validator';

import { IfPresent } from '../../../shared-kernel/http/validators.ts';

const Optional = (max: number): PropertyDecorator =>
  applyDecorators(IfPresent(), IsInt(), Min(1), Max(max));

export class AnalyticsSettingsDto {
  @Optional(10_000)
  readonly occupancy_target_bp?: number;

  @Optional(10_000)
  readonly collection_target_bp?: number;

  @Optional(10_000)
  readonly engagement_target_bp?: number;

  @Optional(10_000)
  readonly occupancy_drop_bp?: number;

  @IfPresent()
  @IsIn(OVERDUE_ALERT_DAYS)
  readonly overdue_days?: (typeof OVERDUE_ALERT_DAYS)[number];

  @Optional(1000)
  readonly overdue_count?: number;

  @Optional(168)
  readonly incident_hours?: number;

  @IfPresent()
  @IsArray()
  @ArrayUnique()
  @IsIn(ALERT_RULES, { each: true })
  readonly alerts_off?: AlertRule[];
}
