import { MEDIA_OWNER_TYPES, type MediaOwnerType } from '@kf/contracts';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Min,
} from 'class-validator';

import { IfPresent } from '../../../shared-kernel/http/validators.ts';

export class MediaUploadRequestDto {
  @IsString()
  @Length(1, 255)
  readonly filename!: string;

  @IsString()
  @Length(1, 100)
  readonly mime!: string;

  @IsInt()
  @Min(1)
  readonly size!: number;

  @IsIn(MEDIA_OWNER_TYPES)
  readonly owner_type!: MediaOwnerType;

  @IsUUID()
  readonly owner_id!: string;

  @IfPresent()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(60)
  @IsUUID(undefined, { each: true })
  readonly child_ids?: string[];
}
