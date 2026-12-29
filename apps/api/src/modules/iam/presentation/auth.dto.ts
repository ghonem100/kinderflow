/**
 * Request bodies of `/auth`. Each mirrors its zod schema in `@kf/contracts`;
 * `test/dto-parity.test.mjs` holds the two together.
 */
import { IsEmail, IsOptional, IsString, Length, MaxLength, MinLength } from 'class-validator';

import { IfPresent } from '../../../shared-kernel/http/validators.ts';

export class PasswordForgotDto {
  @IsEmail()
  @MaxLength(320)
  readonly email!: string;
}

export class PasswordResetDto {
  @IsString()
  @MinLength(1)
  readonly token!: string;

  @IsString()
  @Length(10, 256)
  readonly password!: string;
}

export class InvitationAcceptDto extends PasswordResetDto {
  @IfPresent()
  @IsString()
  @Length(1, 120)
  readonly display_name?: string;
}

export class MfaEnrollDto {
  @IsString()
  @MinLength(1)
  readonly mfa_token!: string;
}

export class MfaVerifyDto extends MfaEnrollDto {
  @IsString()
  @Length(6, 32)
  readonly code!: string;
}

export class LoginDto {
  @IsEmail()
  @MaxLength(320)
  readonly email!: string;

  @IsString()
  @Length(1, 256)
  readonly password!: string;

  @IsOptional()
  @IsString()
  @Length(1, 63)
  readonly tenant?: string;
}
