/**
 * Request bodies of `/auth`. Each mirrors its zod schema in `@kf/contracts`;
 * `test/dto-parity.test.mjs` holds the two together.
 */
import { IsEmail, IsOptional, IsString, Length, MaxLength } from 'class-validator';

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
