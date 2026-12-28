/**
 * Request bodies and queries of §2.5. Each body mirrors its zod schema in
 * `@kf/contracts`; `test/dto-parity.test.mjs` holds the two together.
 */
import {
  CHILD_DOCUMENT_TYPE,
  CHILD_STATUS,
  CONSENT_TYPE,
  GUARDIAN_RELATIONSHIP,
  MEDICAL_RECORD_CATEGORY,
  type ChildDocumentType,
  type ChildStatus,
  type ConsentType,
  type GuardianRelationship,
  type MedicalRecordCategory,
} from '@kf/contracts';
import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import {
  IfPresent,
  IsDay,
  IsMobilePhone,
  IsNationalId,
  IsNested,
  NameDto,
} from '../../../shared-kernel/http/validators.ts';
import { PICKUP_STATUS, type PickupStatus } from '../domain/pickups.ts';

const IsListOf = (type: () => new () => object, max: number): PropertyDecorator =>
  applyDecorators(IsArray(), ArrayMaxSize(max), ValidateNested({ each: true }), Type(type));

export class PlacementOverrideDto {
  @IsString()
  @Length(1, 500)
  readonly reason!: string;
}

class GuardianOptionalDto {
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  readonly email?: string | null;

  @IsOptional()
  @IsNationalId()
  readonly national_id?: string | null;
}

export class GuardianProfileDto extends GuardianOptionalDto {
  @IsString()
  @Length(1, 200)
  readonly full_name!: string;

  @IsMobilePhone()
  readonly phone!: string;
}

export class GuardianUpdateDto extends GuardianOptionalDto {
  @IfPresent()
  @IsString()
  @Length(1, 200)
  readonly full_name?: string;

  @IfPresent()
  @IsMobilePhone()
  readonly phone?: string;
}

export class GuardianLinkDto {
  @IfPresent()
  @IsUUID()
  readonly guardian_id?: string;

  @IfPresent()
  @IsNested(() => GuardianProfileDto)
  readonly profile?: GuardianProfileDto;

  @IsIn(GUARDIAN_RELATIONSHIP)
  readonly relationship!: GuardianRelationship;

  @IsBoolean()
  readonly is_primary!: boolean;
}

export class GuardianLinkUpdateDto {
  @IfPresent()
  @IsIn(GUARDIAN_RELATIONSHIP)
  readonly relationship?: GuardianRelationship;

  @IfPresent()
  @IsBoolean()
  readonly is_primary?: boolean;
}

class MedicalOptionalDto {
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  readonly notes?: string | null;

  @IfPresent()
  @IsBoolean()
  readonly is_alert?: boolean;
}

export class MedicalRecordCreateDto extends MedicalOptionalDto {
  @IsIn(MEDICAL_RECORD_CATEGORY)
  readonly category!: MedicalRecordCategory;

  @IsString()
  @Length(1, 200)
  readonly summary!: string;
}

export class MedicalRecordUpdateDto extends MedicalOptionalDto {
  @IfPresent()
  @IsIn(MEDICAL_RECORD_CATEGORY)
  readonly category?: MedicalRecordCategory;

  @IfPresent()
  @IsString()
  @Length(1, 200)
  readonly summary?: string;
}

export class ConsentAnswerDto {
  @IsIn(CONSENT_TYPE)
  readonly type!: ConsentType;

  @IsBoolean()
  readonly granted!: boolean;
}

export class ConsentUpdateDto {
  @IfPresent()
  @IsUUID()
  readonly guardian_id?: string;

  @IsListOf(() => ConsentAnswerDto, 3)
  @ArrayMinSize(1)
  readonly consents!: ConsentAnswerDto[];
}

export class ChildCreateDto {
  @IsNested(() => NameDto)
  readonly name!: NameDto;

  @IsDay()
  readonly date_of_birth!: string;

  @IsUUID()
  readonly branch_id!: string;

  @IsOptional()
  @IsUUID()
  readonly classroom_id?: string | null;

  @IsListOf(() => GuardianLinkDto, 10)
  readonly guardians!: GuardianLinkDto[];

  @IfPresent()
  @IsListOf(() => MedicalRecordCreateDto, 30)
  readonly medical_records?: MedicalRecordCreateDto[];

  @IfPresent()
  @IsListOf(() => ConsentAnswerDto, 3)
  readonly consents?: ConsentAnswerDto[];

  @IfPresent()
  @IsNested(() => PlacementOverrideDto)
  readonly placement_override?: PlacementOverrideDto;
}

export class ChildUpdateDto {
  @IfPresent()
  @IsNested(() => NameDto)
  readonly name?: NameDto;

  @IfPresent()
  @IsDay()
  readonly date_of_birth?: string;

  @IfPresent()
  @IsUUID()
  readonly branch_id?: string;

  @IsOptional()
  @IsUUID()
  readonly classroom_id?: string | null;

  @IsOptional()
  @IsUUID()
  readonly photo_media_id?: string | null;

  @IfPresent()
  @IsNested(() => PlacementOverrideDto)
  readonly placement_override?: PlacementOverrideDto;
}

export class ChildWithdrawDto {
  @IsString()
  @Length(1, 500)
  readonly reason!: string;

  @IfPresent()
  @IsDay()
  readonly withdrawn_on?: string;
}

class PickupOptionalDto {
  @IsOptional()
  @IsNationalId()
  readonly national_id?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  readonly identity_descriptor?: string | null;

  @IsOptional()
  @IsUUID()
  readonly photo_media_id?: string | null;

  @IsOptional()
  @IsDay()
  readonly valid_until?: string | null;
}

export class PickupCreateDto extends PickupOptionalDto {
  @IsString()
  @Length(1, 200)
  readonly full_name!: string;

  @IsString()
  @Length(1, 100)
  readonly relationship!: string;

  @IsMobilePhone()
  readonly phone!: string;
}

export class PickupUpdateDto extends PickupOptionalDto {
  @IfPresent()
  @IsString()
  @Length(1, 200)
  readonly full_name?: string;

  @IfPresent()
  @IsString()
  @Length(1, 100)
  readonly relationship?: string;

  @IfPresent()
  @IsMobilePhone()
  readonly phone?: string;

  @IfPresent()
  @IsBoolean()
  readonly is_active?: boolean;
}

export class PickupIncludeQueryDto {
  @IfPresent()
  @IsIn(['national_id'])
  readonly include?: 'national_id';
}

export class PickupListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsIn(PICKUP_STATUS)
  readonly 'filter[status]'?: PickupStatus;
}

export class ChildDocumentCreateDto {
  @IsIn(CHILD_DOCUMENT_TYPE)
  readonly type!: ChildDocumentType;

  @IsString()
  @Length(1, 200)
  readonly title!: string;

  @IsOptional()
  @IsDay()
  readonly expires_on?: string | null;

  @IsUUID()
  readonly media_id!: string;
}

class SearchQueryDto extends PageQueryDto {
  @IfPresent()
  @IsString()
  @Length(2, 100)
  readonly q?: string;
}

export class GuardianListQueryDto extends SearchQueryDto {}

export class ChildListQueryDto extends SearchQueryDto {
  @IfPresent()
  @IsUUID()
  readonly 'filter[branch_id]'?: string;

  @IfPresent()
  @IsUUID()
  readonly 'filter[classroom_id]'?: string;

  @IfPresent()
  @IsIn(CHILD_STATUS)
  readonly 'filter[status]'?: ChildStatus;
}
