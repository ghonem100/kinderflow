/** Bodies and queries of §2.17; `test/dto-parity.test.mjs` holds them to `@kf/contracts`. */
import { LIFECYCLE_STATUS, PLAN_CODE } from '@kf/contracts';
import type { LifecycleStatus, PlanCode } from '@kf/contracts';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { applyDecorators } from '@nestjs/common';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsNested, IsPhone, NameDto } from '../../../shared-kernel/http/validators.ts';
import type { GrantStatus } from '../domain/grant.ts';

export class TenantOwnerDto {
  @IsEmail()
  @MaxLength(320)
  readonly email!: string;

  @IsString()
  @Length(1, 120)
  readonly display_name!: string;
}

export class TenantCreateDto {
  @IsString()
  @Length(2, 63)
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  readonly slug!: string;

  @IsNested(() => NameDto)
  readonly name!: NameDto;

  @IsIn(PLAN_CODE)
  readonly plan!: PlanCode;

  @IsNested(() => TenantOwnerDto)
  readonly owner!: TenantOwnerDto;

  @IfPresent()
  @IsPhone()
  readonly contact_phone?: string;
}

export class TenantListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(LIFECYCLE_STATUS)
  readonly 'filter[status]'?: LifecycleStatus;
}

const IsReason = () => applyDecorators(IsString(), Length(10, 500), Matches(/\S/));

export class TenantSuspendDto {
  @IsReason()
  readonly reason!: string;

  @IfPresent()
  @IsInt()
  @Min(0)
  @Max(90)
  readonly parent_read_only_days?: number;
}

/** The same as the owner of a new nursery. */
export class OwnerInviteDto extends TenantOwnerDto {}

export class OwnerSecondFactorResetDto {
  @IsReason()
  readonly reason!: string;
}

export class TenantReactivateDto {
  @IfPresent()
  @IsReason()
  readonly reason?: string;
}

export class TenantDeletionDto {
  @IsReason()
  readonly reason!: string;

  @IsString()
  @Length(1, 63)
  readonly confirm_slug!: string;
}

export class FlagUpdateDto {
  @IsBoolean()
  readonly enabled!: boolean;

  @IsReason()
  readonly reason!: string;
}

export class TenantExportDto {
  @IsReason()
  readonly reason!: string;
}

export class BreakGlassRequestDto {
  @IsUUID()
  readonly tenant_id!: string;

  @IsReason()
  readonly reason!: string;

  @IsInt()
  @Min(15)
  @Max(240)
  readonly duration_minutes!: number;
}

export class BreakGlassListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsUUID()
  readonly 'filter[tenant_id]'?: string;

  @IsOptional()
  @IsIn(['active', 'expired', 'closed'])
  readonly 'filter[status]'?: GrantStatus;
}
