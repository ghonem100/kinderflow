/** Validators that match zod's `optional()` and the shapes several modules share. */
import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsISO8601,
  IsObject,
  IsString,
  IsTimeZone,
  Length,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** May be left out, and may NOT be null. (`IsOptional` lets null through.) */
export const IfPresent = (): PropertyDecorator =>
  ValidateIf((_object: unknown, value: unknown) => value !== undefined);

/** A nested object. `ValidateNested` alone also accepts an array of them. */
export const IsNested = (type: () => new () => object): PropertyDecorator =>
  applyDecorators(IsObject(), ValidateNested(), Type(type));

export const IsPhone = (): PropertyDecorator =>
  applyDecorators(IsString(), Matches(/^\+?[0-9][0-9 ()-]{3,18}$/));

/** E.164, as in the contract, whose schema explains the lengths. */
export const IsMobilePhone = (): PropertyDecorator =>
  applyDecorators(
    IsString(),
    Matches(
      /^\+(20(1[0125][0-9]{8}|[2-9][0-9]{7,8})|(966|971)[0-9]{8,9}|(965|968|973|974)[0-9]{8}|(?!20|96[568]|97[134])[1-9][0-9]{6,14})$/,
    ),
  );

export const IsNationalId = (): PropertyDecorator =>
  applyDecorators(IsString(), Matches(/^[0-9A-Za-z-]{5,20}$/));

/** A calendar day that exists. */
export const IsDay = (): PropertyDecorator =>
  applyDecorators(Matches(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/), IsISO8601({ strict: true }));

/** An instant: a date, a time and an offset, as zod's `iso.datetime` reads them. */
export const IsInstant = (): PropertyDecorator =>
  applyDecorators(
    IsString(),
    Matches(
      /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$/,
    ),
    IsISO8601({ strict: true }),
  );

export const IsTimeOfDay = (): PropertyDecorator =>
  applyDecorators(IsString(), Matches(/^([01][0-9]|2[0-3]):[0-5][0-9]$/));

export const IsZone = (): PropertyDecorator =>
  applyDecorators(IsString(), Length(1, 64), IsTimeZone());

export class NameDto {
  @IsString()
  @Length(1, 200)
  readonly ar!: string;

  @IsString()
  @Length(1, 200)
  readonly en!: string;
}
