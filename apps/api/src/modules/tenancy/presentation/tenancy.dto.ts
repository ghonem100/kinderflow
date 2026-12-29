/**
 * Request bodies and queries of §2.2 and §2.3. Each body mirrors its zod schema in
 * `@kf/contracts`; `test/dto-parity.test.mjs` holds the two together.
 */
import { BRANCH_STATUS, CLASSROOM_STATUS } from '@kf/contracts';
import type { BranchStatus, ClassroomStatus } from '@kf/contracts';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { AnalyticsSettingsDto } from './analytics-settings.dto.ts';
import { BillingSettingsDto } from './billing-settings.dto.ts';
import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import {
  IfPresent,
  IsNested,
  IsPhone,
  IsTimeOfDay,
  IsZone,
  NameDto,
} from '../../../shared-kernel/http/validators.ts';

export class OrganizationUpdateDto {
  @IfPresent()
  @IsNested(() => NameDto)
  readonly name?: NameDto;

  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  readonly contact_email?: string | null;

  @IsOptional()
  @IsPhone()
  readonly contact_phone?: string | null;
}

export class QuietHoursDto {
  @IsTimeOfDay()
  readonly start!: string;

  @IsTimeOfDay()
  readonly end!: string;
}

export class SettingsUpdateDto {
  @IfPresent()
  @IsString()
  @Matches(/^(ar|en)(-[A-Z]{2})?$/)
  readonly locale?: string;

  @IfPresent()
  @IsZone()
  readonly timezone?: string;

  @IfPresent()
  @IsNested(() => QuietHoursDto)
  readonly quiet_hours?: QuietHoursDto;

  @IfPresent()
  @IsInt()
  @Min(1)
  @Max(28)
  readonly billing_cycle_day?: number;

  @IfPresent()
  @IsBoolean()
  readonly require_report_open?: boolean;

  @IfPresent()
  @IsNested(() => BillingSettingsDto)
  readonly billing?: BillingSettingsDto;

  @IfPresent()
  @IsNested(() => AnalyticsSettingsDto)
  readonly analytics?: AnalyticsSettingsDto;
}

export class GeoPointDto {
  @IsNumber()
  @Min(-90)
  @Max(90)
  readonly latitude!: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  readonly longitude!: number;
}

class BranchOptionalDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  readonly address?: string | null;

  @IsOptional()
  @IsPhone()
  readonly phone?: string | null;

  @IsOptional()
  @IsNested(() => GeoPointDto)
  readonly location?: GeoPointDto | null;

  @IfPresent()
  @IsZone()
  readonly timezone?: string;

  @IfPresent()
  @IsInt()
  @Min(0)
  @Max(240)
  readonly late_pickup_grace_minutes?: number;
}

export class BranchCreateDto extends BranchOptionalDto {
  @IsNested(() => NameDto)
  readonly name!: NameDto;

  @IsTimeOfDay()
  readonly closing_time!: string;
}

export class BranchUpdateDto extends BranchOptionalDto {
  @IfPresent()
  @IsNested(() => NameDto)
  readonly name?: NameDto;

  @IfPresent()
  @IsTimeOfDay()
  readonly closing_time?: string;
}

export class AgeRangeDto {
  @IsInt()
  @Min(0)
  @Max(215)
  readonly min_months!: number;

  @IsInt()
  @Min(1)
  @Max(216)
  readonly max_months!: number;
}

export class ClassroomCreateDto {
  @IsUUID()
  readonly branch_id!: string;

  @IsNested(() => NameDto)
  readonly name!: NameDto;

  @IsInt()
  @Min(1)
  @Max(500)
  readonly capacity!: number;

  @IsNested(() => AgeRangeDto)
  readonly age_range!: AgeRangeDto;

  @IfPresent()
  @IsIn(['DRAFT', 'ACTIVE'])
  readonly status?: 'DRAFT' | 'ACTIVE';
}

export class ClassroomUpdateDto {
  @IfPresent()
  @IsNested(() => NameDto)
  readonly name?: NameDto;

  @IfPresent()
  @IsInt()
  @Min(1)
  @Max(500)
  readonly capacity?: number;

  @IfPresent()
  @IsNested(() => AgeRangeDto)
  readonly age_range?: AgeRangeDto;

  @IfPresent()
  @IsIn(['ACTIVE'])
  readonly status?: 'ACTIVE';
}

export class BranchListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsIn(BRANCH_STATUS)
  readonly 'filter[status]'?: BranchStatus;
}

export class ClassroomListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsUUID()
  readonly 'filter[branch_id]'?: string;

  @IfPresent()
  @IsIn(CLASSROOM_STATUS)
  readonly 'filter[status]'?: ClassroomStatus;
}
