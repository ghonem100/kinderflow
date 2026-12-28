/**
 * Request bodies of §2.6. Each mirrors its zod schema in `@kf/contracts`;
 * `test/dto-parity.test.mjs` holds the two together.
 */
import {
  ATTENDANCE_AMENDMENT_STATUS,
  ATTENDANCE_DIRECTION,
  type AttendanceAmendmentStatus,
  type AttendanceDirection,
} from '@kf/contracts';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsDay, IsInstant } from '../../../shared-kernel/http/validators.ts';

const AMENDMENT_KIND = ['ADD', 'CORRECT', 'VOID'] as const;

export class AttendanceEventCreateDto {
  @IsUUID()
  readonly client_event_id!: string;

  @IsUUID()
  readonly child_id!: string;

  @IsIn(ATTENDANCE_DIRECTION)
  readonly direction!: AttendanceDirection;

  @IsInstant()
  readonly device_recorded_at!: string;

  @IsOptional()
  @IsUUID()
  readonly pickup_person_id?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  readonly presented_person?: string | null;

  @IfPresent()
  @IsBoolean()
  readonly blocked_at_gate?: boolean;

  @IfPresent()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID(undefined, { each: true })
  readonly acknowledged_alert_ids?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  readonly note?: string | null;

  @IsOptional()
  @IsUUID()
  readonly device_id?: string | null;
}

class ValuesDto {
  @IfPresent()
  @IsIn(ATTENDANCE_DIRECTION)
  readonly direction?: AttendanceDirection;

  @IfPresent()
  @IsInstant()
  readonly occurred_at?: string;

  @IsOptional()
  @IsUUID()
  readonly pickup_person_id?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  readonly presented_person?: string | null;

  @IsString()
  @Length(1, 500)
  readonly reason!: string;
}

export class AttendanceAmendmentCreateDto extends ValuesDto {
  @IsIn(AMENDMENT_KIND)
  readonly kind!: (typeof AMENDMENT_KIND)[number];

  @IfPresent()
  @IsUUID()
  readonly entry_id?: string;
}

export class AttendanceRejectDto {
  @IsString()
  @Length(1, 500)
  readonly reason!: string;
}

export class DayListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsDay()
  readonly 'filter[date]'?: string;

  @IfPresent()
  @IsUUID()
  readonly 'filter[branch_id]'?: string;

  @IfPresent()
  @IsUUID()
  readonly 'filter[classroom_id]'?: string;

  @IfPresent()
  @IsIn(['true', 'false'])
  readonly 'filter[needs_review]'?: 'true' | 'false';
}

export class DayHistoryQueryDto extends PageQueryDto {
  @IfPresent()
  @IsDay()
  readonly 'filter[from]'?: string;

  @IfPresent()
  @IsDay()
  readonly 'filter[to]'?: string;
}

export class AmendmentListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsIn(ATTENDANCE_AMENDMENT_STATUS)
  readonly 'filter[status]'?: AttendanceAmendmentStatus;

  @IfPresent()
  @IsUUID()
  readonly 'filter[branch_id]'?: string;
}
