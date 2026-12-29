/** Queries of §2.13, and the bodies of the exports. */
import { EXPORT_FORMATS, EXPORT_KINDS, type ExportFormat, type ExportKind } from '@kf/contracts';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsUUID, Matches, Max, Min } from 'class-validator';

import { IfPresent, IsDay } from '../../../shared-kernel/http/validators.ts';

export class FigureBranchDto {
  @IfPresent()
  @IsUUID()
  readonly 'filter[branch_id]'?: string;
}

export class FigureRangeDto extends FigureBranchDto {
  @IfPresent()
  @IsDay()
  readonly 'filter[from]'?: string;

  @IfPresent()
  @IsDay()
  readonly 'filter[to]'?: string;
}

export class FigureMonthsDto extends FigureBranchDto {
  @IfPresent()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  readonly 'filter[months]'?: number;
}

class ExportPeriodDto {
  @IfPresent()
  @IsIn(EXPORT_FORMATS)
  readonly format?: ExportFormat;

  @IsDay()
  readonly from!: string;

  @IsDay()
  readonly to!: string;
}

export class ExportRequestDto extends ExportPeriodDto {
  @IsIn(EXPORT_KINDS)
  readonly kind!: ExportKind;

  @IfPresent()
  @IsUUID()
  readonly branch_id?: string;
}

export class AuditExportRequestDto extends ExportPeriodDto {
  @IfPresent()
  @Matches(/^[a-z][a-z_]{0,62}$/)
  readonly entity_type?: string;

  @IfPresent()
  @IsUUID()
  readonly actor_id?: string;
}
