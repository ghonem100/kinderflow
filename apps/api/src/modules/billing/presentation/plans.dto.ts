/** Requests of §2.11 about plans, rules and assignments, held to `@kf/contracts` by dto-parity. */
import {
  DISCOUNT_RULE_TYPE,
  FEE_COMPONENT_TYPE,
  FEE_PERIOD,
  MAX_AMOUNT_MINOR,
  type DiscountRuleType,
  type FeeComponentType,
  type FeePeriod,
} from '@kf/contracts';
import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsUUID,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsDay, IsNested, IsText } from '../../../shared-kernel/http/validators.ts';

import { checkTerms } from '../domain/terms.ts';

export const IsAmount = (): PropertyDecorator =>
  applyDecorators(IsInt(), Min(1), Max(MAX_AMOUNT_MINOR));
const IsRate = (): PropertyDecorator => applyDecorators(IsInt(), Min(1), Max(10_000));
/** May be left out, or null. */
export const OrNull = (): PropertyDecorator =>
  ValidateIf((_, value) => value !== null && value !== undefined);

export class BilledNameDto {
  @IsText(200)
  readonly ar!: string;

  @IsText(200)
  readonly en!: string;
}

export class FeeComponentDto {
  @IfPresent()
  @IsUUID()
  readonly id?: string;

  @IsNested(() => BilledNameDto)
  readonly name!: BilledNameDto;

  @IsIn(FEE_COMPONENT_TYPE)
  readonly type!: FeeComponentType;

  @IsAmount()
  readonly amount_minor!: number;

  @IsIn(FEE_PERIOD)
  readonly period!: FeePeriod;

  @IfPresent()
  @IsBoolean()
  readonly discountable?: boolean;
}

const AreComponents = (): PropertyDecorator =>
  applyDecorators(
    IsArray(),
    ArrayMinSize(1),
    ArrayMaxSize(20),
    ValidateNested({ each: true }),
    Type(() => FeeComponentDto),
  );

export class FeePlanCreateDto {
  @IsNested(() => BilledNameDto)
  readonly name!: BilledNameDto;

  @AreComponents()
  readonly components!: FeeComponentDto[];
}

export class FeePlanUpdateDto {
  @IfPresent()
  @IsNested(() => BilledNameDto)
  readonly name?: BilledNameDto;

  @IfPresent()
  @AreComponents()
  readonly components?: FeeComponentDto[];
}

export const IsFlag = (): PropertyDecorator =>
  applyDecorators(
    IfPresent(),
    Transform(({ value }: { value: unknown }) =>
      value === 'true' ? true : value === 'false' ? false : value,
    ),
    IsBoolean(),
  );

export class FeePlanListQueryDto extends PageQueryDto {
  @IsFlag()
  readonly 'filter[archived]'?: boolean;
}

class SiblingTierDto {
  @IsInt()
  @Min(1)
  @Max(20)
  readonly from_child!: number;

  @IsRate()
  readonly rate_bp!: number;
}

class RuleTermsDto {
  @OrNull()
  @IsUUID()
  readonly fee_plan_id?: string | null;

  @IfPresent()
  @IsAmount()
  readonly amount_minor?: number;

  @IfPresent()
  @IsRate()
  readonly rate_bp?: number;

  @IfPresent()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ArrayUnique((tier: SiblingTierDto | null) => tier?.from_child)
  @ValidateNested({ each: true })
  @Type(() => SiblingTierDto)
  readonly tiers?: SiblingTierDto[];
}

/** A change is checked by the use case, which knows the type. */
const WithItsTerms = (): PropertyDecorator =>
  ValidateBy({
    name: 'terms',
    validator: {
      validate: (type, args) =>
        checkTerms(type as DiscountRuleType, args!.object, { complete: true }) === null,
      defaultMessage: () => 'must come with exactly the terms of its type',
    },
  });

export class DiscountRuleCreateDto extends RuleTermsDto {
  @IsNested(() => BilledNameDto)
  readonly name!: BilledNameDto;

  @IsIn(DISCOUNT_RULE_TYPE)
  @WithItsTerms()
  readonly type!: DiscountRuleType;

  @IsInt()
  @Min(1)
  @Max(1000)
  readonly position!: number;
}

export class DiscountRuleUpdateDto extends RuleTermsDto {
  @IfPresent()
  @IsNested(() => BilledNameDto)
  readonly name?: BilledNameDto;

  @IfPresent()
  @IsInt()
  @Min(1)
  @Max(1000)
  readonly position?: number;
}

export class FeeAssignmentCreateDto {
  @IsUUID()
  readonly fee_plan_id!: string;

  @IsDay()
  readonly starts_on!: string;

  @OrNull()
  @IsDay()
  readonly ends_on?: string | null;
}

export class FeeAssignmentUpdateDto {
  @IfPresent()
  @IsDay()
  readonly starts_on?: string;

  @OrNull()
  @IsDay()
  readonly ends_on?: string | null;
}
