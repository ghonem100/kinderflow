/** Requests of §2.11 about invoices, held to `@kf/contracts` by dto-parity. */
import {
  INVOICE_FLAG,
  INVOICE_STATUS,
  MAX_AMOUNT_MINOR,
  MAX_ISSUE_BATCH,
  OVERDUE_BUCKET,
  type InvoiceFlag,
  type InvoiceStatus,
  type OverdueBucket,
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
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  NotEquals,
  ValidateNested,
} from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsNested, IsText } from '../../../shared-kernel/http/validators.ts';
import { BilledNameDto, IsFlag } from './plans.dto.ts';

const CYCLE = /^20[0-9]{2}-(0[1-9]|1[0-2])$/;
const IsCycle = (): PropertyDecorator => applyDecorators(IsString(), Matches(CYCLE));

export class CycleParamDto {
  @IsCycle()
  readonly cycle!: string;
}

export class BranchQueryDto {
  @IfPresent()
  @IsUUID()
  readonly 'filter[branch_id]'?: string;
}

export class InvoiceGenerateDto {
  @IsCycle()
  readonly cycle_month!: string;

  @IfPresent()
  @IsUUID()
  readonly branch_id?: string;

  @IfPresent()
  @IsBoolean()
  readonly refresh_drafts?: boolean;
}

class AdjustmentDto {
  @IsNested(() => BilledNameDto)
  readonly description!: BilledNameDto;

  @IsInt()
  @Min(-MAX_AMOUNT_MINOR)
  @Max(MAX_AMOUNT_MINOR)
  @NotEquals(0)
  readonly amount_minor!: number;

  @IsText(500)
  readonly reason!: string;
}

export class InvoiceUpdateDto {
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AdjustmentDto)
  readonly adjustments!: AdjustmentDto[];
}

class IssuedInvoiceDto {
  @IsUUID()
  readonly id!: string;

  @IsInt()
  @Min(1)
  readonly version!: number;
}

export class InvoiceIssueBatchDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ISSUE_BATCH)
  @ArrayUnique((it: IssuedInvoiceDto | null) => it?.id)
  @ValidateNested({ each: true })
  @Type(() => IssuedInvoiceDto)
  readonly invoices!: IssuedInvoiceDto[];
}

export class InvoiceListQueryDto extends PageQueryDto {
  @IfPresent()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',') : value,
  )
  @IsIn(INVOICE_STATUS, { each: true })
  readonly 'filter[status]'?: InvoiceStatus[];

  @IsFlag()
  readonly 'filter[open]'?: boolean;

  @IfPresent()
  @IsCycle()
  readonly 'filter[cycle]'?: string;

  @IfPresent()
  @IsUUID()
  readonly 'filter[branch_id]'?: string;

  @IfPresent()
  @IsUUID()
  readonly 'filter[child_id]'?: string;

  @IfPresent()
  @IsUUID()
  readonly 'filter[guardian_id]'?: string;

  @IfPresent()
  @IsIn(OVERDUE_BUCKET)
  readonly 'filter[overdue_bucket]'?: OverdueBucket;

  @IfPresent()
  @IsIn(INVOICE_FLAG)
  readonly 'filter[flag]'?: InvoiceFlag;

  @IsFlag()
  readonly 'filter[needs_discount_approval]'?: boolean;

  @IfPresent()
  @IsString()
  @Length(2, 100)
  readonly q?: string;
}
