import { Injectable, type PipeTransform } from '@nestjs/common';
import { isISO8601 } from 'class-validator';

import { AppError } from '../errors/app-error.ts';

/** A calendar day in the path. One that does not exist has nothing, so it is a 404. */
@Injectable()
export class DayParamPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || !isISO8601(value, { strict: true }))
      throw new AppError('RESOURCE_NOT_FOUND');
    return value;
  }
}
