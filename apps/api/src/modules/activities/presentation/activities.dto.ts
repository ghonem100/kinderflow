/**
 * Request bodies of §2.7. Each mirrors its zod schema in `@kf/contracts`;
 * `test/dto-parity.test.mjs` holds the two together. What a payload holds is checked by
 * the schema of its type (`checkedPayload`).
 */
import { LOGGED_ACTIVITY_TYPES, type LoggedActivityType } from '@kf/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsIn,
  IsObject,
  IsUUID,
  ValidateNested,
} from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import {
  IfPresent,
  IsDay,
  IsEventList,
  IsInstant,
} from '../../../shared-kernel/http/validators.ts';

class ActivityDto {
  @IsIn(LOGGED_ACTIVITY_TYPES)
  readonly type!: LoggedActivityType;

  @IsObject()
  readonly payload!: Record<string, unknown>;

  @IfPresent()
  @Equals(1)
  readonly payload_version?: 1;

  @IsInstant()
  readonly device_recorded_at!: string;

  @IfPresent()
  @IsInstant()
  readonly occurred_at?: string;
}

export const activityOf = (body: ActivityDto) => ({
  type: body.type,
  payload: body.payload,
  deviceRecordedAt: new Date(body.device_recorded_at),
  occurredAt: body.occurred_at === undefined ? undefined : new Date(body.occurred_at),
});

export class ActivityEntryCreateDto extends ActivityDto {
  @IsUUID()
  readonly client_event_id!: string;

  @IsUUID()
  readonly child_id!: string;
}

class BatchItemDto {
  @IsUUID()
  readonly client_event_id!: string;

  @IsUUID()
  readonly child_id!: string;
}

export class ActivityBatchDto extends ActivityDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(60)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => BatchItemDto)
  readonly items!: BatchItemDto[];
}

export class ActivitySyncDto {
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

export class ActivityEntryUpdateDto {
  @IfPresent()
  @IsObject()
  readonly payload?: Record<string, unknown>;

  @IfPresent()
  @IsInstant()
  readonly occurred_at?: string;
}

export class ActivityListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsDay()
  readonly 'filter[date]'?: string;

  @IfPresent()
  @IsUUID()
  readonly 'filter[child_id]'?: string;
}
