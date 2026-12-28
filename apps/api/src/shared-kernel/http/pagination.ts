/**
 * Cursor pagination (API Contract §1): keyset over the UUIDv7 id, oldest first.
 *
 * The cursor is signed and names its list, so a client can neither craft one nor
 * use one on another list. Signing is not what protects the data: the next page
 * goes through the same tenant and scope filters as the first.
 */
import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { AppError } from '../errors/app-error.ts';

export class PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(512)
  readonly cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  readonly limit: number = 25;
}

/** What a repository gets: ids above `after`, and one row more than asked for. */
export interface Keyset {
  readonly after: string | null;
  readonly take: number;
}

export interface Page<T> {
  readonly data: T[];
  readonly meta: { readonly limit: number; readonly next_cursor: string | null };
}

@Injectable()
export class Paginator {
  private readonly key: Buffer;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    // Derived, so that it needs no setting of its own. Rotating the signing key
    // makes open lists start again from their first page.
    const secret = config.jwt.privateKeyPem ?? randomBytes(32);
    this.key = Buffer.from(hkdfSync('sha256', secret, '', 'kf-cursor', 32));
  }

  async page<Row extends { readonly id: string }, View>(
    list: string,
    query: PageQueryDto,
    read: (keyset: Keyset) => Promise<Row[]>,
    view: (row: Row) => View,
  ): Promise<Page<View>> {
    const { limit } = query;
    const after = query.cursor === undefined ? null : this.open(list, query.cursor);
    const rows = await read({ after, take: limit + 1 });
    const shown = rows.slice(0, limit);
    return {
      data: shown.map(view),
      meta: {
        limit,
        next_cursor: rows.length > limit ? this.seal(list, shown.at(-1)!.id) : null,
      },
    };
  }

  private mac(list: string, id: string): Buffer {
    return createHmac('sha256', this.key).update(`${list}|${id}`).digest().subarray(0, 16);
  }

  private seal(list: string, id: string): string {
    const raw = Buffer.from(id.replaceAll('-', ''), 'hex');
    return Buffer.concat([raw, this.mac(list, id)]).toString('base64url');
  }

  private open(list: string, cursor: string): string {
    const bytes = Buffer.from(cursor, 'base64url');
    const id = bytes
      .subarray(0, 16)
      .toString('hex')
      .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
    if (bytes.length !== 32 || !timingSafeEqual(bytes.subarray(16), this.mac(list, id)))
      throw new AppError('REQUEST_MALFORMED', { detail: 'The cursor is not valid for this list.' });
    return id;
  }
}
