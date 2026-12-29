/** Request bodies of the daily reports (§2.7), held to `@kf/contracts` by dto-parity. */
import { REPORT_STATUS, type ReportStatus } from '@kf/contracts';
import { IsIn, IsString, IsUUID, Length, ValidateBy } from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsDay, IsNested } from '../../../shared-kernel/http/validators.ts';

/** Null says that it is not written in this language. Leaving it out says nothing, so it is refused. */
const IsWritten = (): PropertyDecorator =>
  ValidateBy({
    name: 'written',
    validator: {
      validate: (value, args) => {
        const { ar, en } = args!.object as { ar?: unknown; en?: unknown };
        return value !== undefined && (ar !== null || en !== null);
      },
      defaultMessage: () => 'must be given, and not be null in both languages',
    },
  });

class ContentDto {
  @IsWritten()
  @IsText()
  readonly ar!: string | null;

  @IsWritten()
  @IsText()
  readonly en!: string | null;
}

function IsText(): PropertyDecorator {
  return ValidateBy({
    name: 'text',
    validator: {
      validate: (value) =>
        value === null || (typeof value === 'string' && value.length >= 1 && value.length <= 4000),
      defaultMessage: () => 'must be null or a text of 1 to 4000 characters',
    },
  });
}

export class ReportUpdateDto {
  @IsNested(() => ContentDto)
  readonly content!: ContentDto;
}

export class ReportRejectDto {
  @IsString()
  @Length(1, 500)
  readonly note!: string;
}

export class ReportListQueryDto extends PageQueryDto {
  @IsDay()
  readonly 'filter[date]'!: string;

  @IfPresent()
  @IsUUID()
  readonly 'filter[classroom_id]'?: string;

  @IfPresent()
  @IsIn(REPORT_STATUS)
  readonly 'filter[status]'?: ReportStatus;
}
