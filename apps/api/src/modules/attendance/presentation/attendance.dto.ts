/**
 * Request bodies of §2.6. Each mirrors its zod schema in `@kf/contracts`;
 * `test/dto-parity.test.mjs` holds the two together.
 */
import { ATTENDANCE_DIRECTION, type AttendanceDirection } from '@kf/contracts';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

import { IfPresent, IsInstant } from '../../../shared-kernel/http/validators.ts';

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
