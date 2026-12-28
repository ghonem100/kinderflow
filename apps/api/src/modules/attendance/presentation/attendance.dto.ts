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
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  isUUID,
  Length,
  MaxLength,
  ValidateBy,
} from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsDay, IsInstant } from '../../../shared-kernel/http/validators.ts';

const AMENDMENT_KIND = ['ADD', 'CORRECT', 'VOID'] as const;
const DECISION = ['accept', 'amend', 'reject'] as const;

const isEvent = (it: unknown): boolean =>
  typeof it === 'object' && it !== null && 'client_event_id' in it && isUUID(it.client_event_id);
const IsEventList = (): PropertyDecorator =>
  ValidateBy({
    name: 'eventList',
    validator: {
      validate: (value) => Array.isArray(value) && value.every(isEvent),
      defaultMessage: () => 'each event needs a client_event_id',
    },
  });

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

export const valuesOf = (body: ValuesDto) => ({
  direction: body.direction,
  occurredAt: body.occurred_at === undefined ? undefined : new Date(body.occurred_at),
  pickupPersonId: body.pickup_person_id,
  presentedPerson: body.presented_person,
});

export class AttendanceAmendmentCreateDto extends ValuesDto {
  @IsIn(AMENDMENT_KIND)
  readonly kind!: (typeof AMENDMENT_KIND)[number];

  @IfPresent()
  @IsUUID()
  readonly entry_id?: string;
}

export class AttendanceSyncDto {
  @IsUUID()
  readonly device_id!: string;

  @IsInstant()
  readonly device_time!: string;

  /** The rest of each is checked on its own, so that one does not hold up the others. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsEventList()
  readonly events!: { readonly client_event_id: string }[];
}

export class SyncStateQueryDto {
  @IfPresent()
  @IsUUID()
  readonly branch_id?: string;

  @IfPresent()
  @IsString()
  @MaxLength(1000)
  readonly since?: string;
}

export class AttendanceReviewDto extends ValuesDto {
  @IsIn(DECISION)
  readonly decision!: (typeof DECISION)[number];
}

export class ReviewListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsUUID()
  readonly 'filter[branch_id]'?: string;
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
