/** Requests of §2.12 about announcements, held to `@kf/contracts` by dto-parity. */
import { IsIn, IsUUID, ValidateIf } from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsNested, IsText } from '../../../shared-kernel/http/validators.ts';
import type { AnnouncementStatus } from '../application/announcements.service.ts';

/** Has to be there, and may be null. */
const OrNull = (): PropertyDecorator => ValidateIf((_, value) => value !== null);

class AnnouncementTextDto {
  @IsText(200)
  readonly title!: string;

  @IsText(4000)
  readonly body!: string;
}

class AnnouncementContentDto {
  // Not null in both languages.
  @ValidateIf(({ en }: AnnouncementContentDto, ar) => ar !== null || en === null)
  @IsNested(() => AnnouncementTextDto)
  readonly ar!: AnnouncementTextDto | null;

  @OrNull()
  @IsNested(() => AnnouncementTextDto)
  readonly en!: AnnouncementTextDto | null;
}

class AnnouncementAudienceDto {
  // A classroom needs its branch too.
  @ValidateIf((it: AnnouncementAudienceDto, id) => id !== null || it.classroom_id !== null)
  @IsUUID()
  readonly branch_id!: string | null;

  @OrNull()
  @IsUUID()
  readonly classroom_id!: string | null;
}

export class AnnouncementCreateDto {
  @IsNested(() => AnnouncementContentDto)
  readonly content!: AnnouncementContentDto;

  @IsNested(() => AnnouncementAudienceDto)
  readonly audience!: AnnouncementAudienceDto;

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUUID()
  readonly follows_id?: string | null;
}

export class AnnouncementUpdateDto {
  @IfPresent()
  @IsNested(() => AnnouncementContentDto)
  readonly content?: AnnouncementContentDto;

  @IfPresent()
  @IsNested(() => AnnouncementAudienceDto)
  readonly audience?: AnnouncementAudienceDto;
}

const STATUS: readonly AnnouncementStatus[] = ['DRAFT', 'PUBLISHED'];

export class AnnouncementListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsIn(STATUS)
  readonly 'filter[status]'?: AnnouncementStatus;
}
