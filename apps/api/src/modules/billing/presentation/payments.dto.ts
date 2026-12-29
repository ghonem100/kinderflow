/** Requests of §2.11 about payments and credit, held to `@kf/contracts` by dto-parity. */
import {
  CREDIT_NOTE_STATUS,
  PAYMENT_METHOD,
  type CreditNoteStatus,
  type PaymentMethod,
} from '@kf/contracts';
import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsString,
  IsUUID,
  Length,
  ValidateNested,
} from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsDay, IsInstant, IsText } from '../../../shared-kernel/http/validators.ts';
import { IsAmount } from './plans.dto.ts';

class AllocationDto {
  @IsUUID()
  readonly invoice_id!: string;

  @IsAmount()
  readonly amount_minor!: number;
}
const AreAllocations = (): PropertyDecorator =>
  applyDecorators(
    IfPresent(),
    IsArray(),
    ArrayMinSize(1),
    ArrayMaxSize(50),
    ArrayUnique((it: AllocationDto | null) => it?.invoice_id),
    ValidateNested({ each: true }),
    Type(() => AllocationDto),
  );

export class PaymentCreateDto {
  @IsUUID()
  readonly guardian_id!: string;

  @IsAmount()
  readonly amount_minor!: number;

  @IsString()
  @Length(3, 3)
  readonly currency!: string;

  @IsIn(PAYMENT_METHOD)
  readonly method!: PaymentMethod;

  @IsInstant()
  readonly received_at!: string;

  @IfPresent()
  @IsText(100)
  readonly reference?: string;

  @AreAllocations()
  readonly allocations?: AllocationDto[];
}

export class PaymentReverseDto {
  @IsText(500)
  readonly reason!: string;
}

export class CreditApplyDto {
  @AreAllocations()
  readonly allocations?: AllocationDto[];
}

export class CreditNoteCreateDto {
  @IsUUID()
  readonly invoice_id!: string;

  @IsAmount()
  readonly amount_minor!: number;

  @IsText(500)
  readonly reason!: string;
}

export class CreditNoteRejectDto {
  @IsText(500)
  readonly note!: string;
}

export class PaymentListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsUUID()
  readonly 'filter[guardian_id]'?: string;

  @IfPresent()
  @IsIn(PAYMENT_METHOD)
  readonly 'filter[method]'?: PaymentMethod;

  @IfPresent()
  @IsDay()
  readonly 'filter[from]'?: string;

  @IfPresent()
  @IsDay()
  readonly 'filter[to]'?: string;
}

export class CreditNoteListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsIn(CREDIT_NOTE_STATUS)
  readonly 'filter[status]'?: CreditNoteStatus;

  @IfPresent()
  @IsUUID()
  readonly 'filter[invoice_id]'?: string;
}
