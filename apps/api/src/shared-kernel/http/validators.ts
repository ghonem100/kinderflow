/** Validators that match zod's `optional()` and the shapes several modules share. */
import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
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
