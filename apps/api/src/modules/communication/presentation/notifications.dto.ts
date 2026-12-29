/** Requests of §2.12, held to `@kf/contracts` by dto-parity. */
import { NOTIFICATION_CATEGORY, NOTIFICATION_CHANNEL } from '@kf/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent } from '../../../shared-kernel/http/validators.ts';

export class NotificationListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsIn(['true', 'false'])
  readonly 'filter[unread]'?: 'true' | 'false';

  @IfPresent()
  @IsIn(['true', 'false'])
  readonly 'filter[unacknowledged]'?: 'true' | 'false';
}

export class MarkReadDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID(undefined, { each: true })
  readonly ids!: string[];
}

class PreferenceDto {
  @IsIn(NOTIFICATION_CATEGORY)
  readonly category!: (typeof NOTIFICATION_CATEGORY)[number];

  @IsIn(NOTIFICATION_CHANNEL)
  readonly channel!: (typeof NOTIFICATION_CHANNEL)[number];

  @IsBoolean()
  readonly enabled!: boolean;
}

export class PreferencesUpdateDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PreferenceDto)
  readonly preferences!: PreferenceDto[];
}

class PushKeysDto {
  @Matches(/^[A-Za-z0-9_-]{87}$/)
  readonly p256dh!: string;

  @Matches(/^[A-Za-z0-9_-]{22}$/)
  readonly auth!: string;
}

/** What `PushSubscription.toJSON()` gives. */
export class PushSubscriptionDto {
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(1000)
  readonly endpoint!: string;

  @IsOptional()
  @IsNumber()
  readonly expirationTime?: number | null;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => PushKeysDto)
  readonly keys!: PushKeysDto;
}
