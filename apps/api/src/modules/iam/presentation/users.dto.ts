/** Request bodies of §2.4; `test/dto-parity.test.mjs` holds them to their zod schemas. */
import { STAFF_ROLES, USER_STATUS, type StaffRole, type UserStatus } from '@kf/contracts';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

import { PageQueryDto } from '../../../shared-kernel/http/pagination.ts';
import { IfPresent, IsPhone } from '../../../shared-kernel/http/validators.ts';

const LOCALE = /^(ar|en)(-[A-Z]{2})?$/;

export class RoleGrantDto {
  @IsIn(STAFF_ROLES)
  readonly role!: StaffRole;

  @IfPresent()
  @IsUUID()
  readonly branch_id?: string;

  @IfPresent()
  @IsUUID()
  readonly classroom_id?: string;
}

export class UserInviteDto extends RoleGrantDto {
  @IsEmail()
  @MaxLength(320)
  readonly email!: string;

  @IsString()
  @Length(1, 120)
  readonly display_name!: string;

  @IfPresent()
  @IsString()
  @Matches(LOCALE)
  readonly locale?: string;
}

export class UserUpdateDto {
  @IfPresent()
  @IsString()
  @Length(1, 120)
  readonly display_name?: string;

  @IsOptional()
  @IsPhone()
  readonly phone?: string | null;

  @IsOptional()
  @IsString()
  @Matches(LOCALE)
  readonly locale?: string | null;
}

export class UserListQueryDto extends PageQueryDto {
  @IfPresent()
  @IsIn(USER_STATUS)
  readonly 'filter[status]'?: UserStatus;
}
