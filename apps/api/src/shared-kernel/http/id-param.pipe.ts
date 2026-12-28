import { Injectable, type PipeTransform } from '@nestjs/common';

import { AppError } from '../errors/app-error.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** An id in the path that is not a UUID names nothing, so it is a 404. */
@Injectable()
export class IdParamPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!UUID.test(value)) throw new AppError('RESOURCE_NOT_FOUND');
    return value.toLowerCase();
  }
}
