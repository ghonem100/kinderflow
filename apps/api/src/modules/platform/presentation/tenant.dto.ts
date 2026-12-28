/** Bodies and queries of §2.17; `test/dto-parity.test.mjs` holds them to `@kf/contracts`. */
import { LIFECYCLE_STATUS, PLAN_CODE } from '@kf/contracts';
import type { LifecycleStatus, PlanCode } from '@kf/contracts';
import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsNested, IsPhone, NameDto } from '../../../shared-kernel/http/validators.ts';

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
