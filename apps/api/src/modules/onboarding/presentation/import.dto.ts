/** Bodies of the data import, held to `@kf/contracts` by dto-parity. */
import { IsBoolean, IsString, Length, Matches } from 'class-validator';

import { IfPresent } from '../../../shared-kernel/http/validators.ts';

/** 2 MB in base64, and some room. */
const MAX_BASE64 = 2_800_000;

export class ImportCheckDto {
  @IsString()
  @Length(1, MAX_BASE64)
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/)
  readonly file!: string;
}

export class ChildImportDto extends ImportCheckDto {
  @IfPresent()
  @IsBoolean()
  readonly confirm?: boolean;
}
