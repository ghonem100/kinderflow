/** Queries of §2.13. */
import { Type } from 'class-transformer';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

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
