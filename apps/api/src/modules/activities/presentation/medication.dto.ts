/** Request bodies of §2.8, held to `@kf/contracts` by dto-parity. */
import { MEDICATION_AUTHORIZATION_STATUS, type MedicationAuthorizationStatus } from '@kf/contracts';
import { IsIn, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsDay, IsNested, IsTimeOfDay } from '../../../shared-kernel/http/validators.ts';

class SignatureDto {
  @IsString()
  @Length(1, 200)
  readonly signed_name!: string;

  @IfPresent()
  @IsUUID()
  readonly guardian_id?: string;
}

export class AuthorizationCreateDto {
  @IsString()
  @Length(1, 200)
  readonly medication_name!: string;

  @IsString()
  @Length(1, 200)
  readonly dose!: string;

  @IsString()
  @Length(1, 100)
  readonly route!: string;

  @IsTimeOfDay()
  readonly window_start!: string;

  @IsTimeOfDay()
  readonly window_end!: string;

  @IsDay()
  readonly valid_from!: string;

  @IsDay()
  readonly valid_until!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  readonly instructions?: string | null;

  @IsNested(() => SignatureDto)
  readonly signature!: SignatureDto;
}

export class AuthorizationRevokeDto {
  @IsString()
  @Length(1, 500)
  readonly reason!: string;
}

export class DoseCreateDto {
  @IsUUID()
  readonly client_event_id!: string;

  @IsUUID()
  readonly authorization_id!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  readonly note?: string | null;
}

export class AuthorizationListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsIn(MEDICATION_AUTHORIZATION_STATUS)
  readonly 'filter[status]'?: MedicationAuthorizationStatus;

  @IfPresent()
  @IsUUID()
  readonly 'filter[branch_id]'?: string;
}
