import { LATE_FEE_TYPE, MAX_AMOUNT_MINOR, type LateFeeType } from '@kf/contracts';
import { applyDecorators } from '@nestjs/common';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
} from 'class-validator';

import { IfPresent, IsNested, IsText } from '../../../shared-kernel/http/validators.ts';

const OrNull = (): PropertyDecorator =>
  ValidateIf((_, value) => value !== null && value !== undefined);
const Between = (min: number, max: number, each = false): PropertyDecorator =>
  applyDecorators(IsInt({ each }), Min(min, { each }), Max(max, { each }));
/** A number for this type of fee, and null for the other. */
const TermOf = (type: LateFeeType, max: number): PropertyDecorator =>
  ValidateBy({
    name: 'termOf',
    validator: {
      validate: (value, args) =>
        (args!.object as LateFeeDto).type === type
          ? Number.isInteger(value) && value >= 1 && value <= max
          : value === null,
      defaultMessage: () => `belongs to ${type}: from 1 to ${max} there, and null otherwise`,
    },
  });

class LateFeeDto {
  @IsIn(LATE_FEE_TYPE)
  readonly type!: LateFeeType;

  @TermOf('FLAT', MAX_AMOUNT_MINOR)
  readonly amount_minor!: number | null;

  @TermOf('PERCENTAGE', 10_000)
  readonly rate_bp!: number | null;

  @Between(0, 90)
  readonly grace_days!: number;
}

class PaymentInstructionsDto {
  @IsText(1000)
  readonly ar!: string;

  @IsText(1000)
  readonly en!: string;
}

export class BillingSettingsDto {
  @IfPresent()
  @Between(0, 90)
  readonly due_days?: number;

  @IfPresent()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @Between(1, 180, true)
  readonly reminder_days?: number[];

  @OrNull()
  @IsNested(() => LateFeeDto)
  readonly late_fee?: LateFeeDto | null;

  @OrNull()
  @IsNested(() => PaymentInstructionsDto)
  readonly payment_instructions?: PaymentInstructionsDto | null;
}
