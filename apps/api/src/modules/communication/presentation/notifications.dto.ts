/** Requests of §2.12, held to `@kf/contracts` by dto-parity. */
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsUUID } from 'class-validator';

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
