/**
 * `ObjectStore`: the media bucket (SAD §5.3). Nothing in it is public: people get links that expire, and
 * a link opens one object.
 *
 * Do not call it inside a unit of work without need: it would hold a database connection
 * while it waits for the network.
 */
import { Global, Inject, Injectable, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { AppError } from '../errors/app-error.ts';
import { presign, type LinkOptions, type S3Target } from './presign.ts';

export interface Link {
  readonly url: string;
  readonly expiresAt: Date;
}
export interface UploadLink extends Link {
  /** The browser has to send these. It adds the length by itself. */
  readonly headers: Readonly<Record<string, string>>;
}

const MINUTE_MS = 60_000;
/** SAD §5.3 and `KF-S2-MEDIA-004`: a link lives five minutes at most. */
const READ_SECONDS = 300;
const UPLOAD_SECONDS = 600;
/** For the API's own requests. */
const OWN_SECONDS = 60;
const TIMEOUT_MS = 30_000;

/** One bucket. */
export class Bucket {
  constructor(private readonly target: S3Target) {}

  /** Storage refuses a file of another type or length. */
  uploadLink(key: string, file: { readonly mime: string; readonly bytes: number }): UploadLink {
    const headers = { 'content-type': file.mime };
    return {
      ...this.link('PUT', key, UPLOAD_SECONDS, {
        headers: { ...headers, 'content-length': String(file.bytes) },
      }),
      headers,
    };
  }

  /** `downloadAs`: saved under this name, never opened inside the page's origin. */
  readLink(key: string, mime: string, downloadAs?: string): Link {
    return this.link('GET', key, READ_SECONDS, {
      query: {
        'response-content-type': mime,
        ...(downloadAs === undefined
          ? {}
          : {
              'response-content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(downloadAs)}`,
            }),
      },
    });
  }

  /** In bytes, or null when there is no such object. */
  async size(key: string): Promise<number | null> {
    const res = await this.send('HEAD', key);
    return res && Number(res.headers.get('content-length'));
  }

  async read(key: string): Promise<Buffer | null> {
    const res = await this.send('GET', key);
    return res && Buffer.from(await res.arrayBuffer());
  }

  async write(key: string, body: Buffer, mime: string): Promise<void> {
    await this.send('PUT', key, { body, headers: { 'content-type': mime } });
  }

  /** Also succeeds when the object is gone already. */
  async remove(key: string): Promise<void> {
    await this.send('DELETE', key);
  }

  /**
   * Signed as of the last full minute, so that a list which is read twice gives the same
   * links and the browser can use its cache.
   */
  private link(
    method: string,
    key: string,
    expiresSeconds: number,
    options: Pick<LinkOptions, 'headers' | 'query'>,
  ): Link {
    const now = new Date(Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS);
    return {
      url: this.sign(method, key, { now, expiresSeconds, ...options }),
      expiresAt: new Date(now.getTime() + expiresSeconds * 1000),
    };
  }

  private sign(method: string, key: string, options: LinkOptions): string {
    return presign(this.target, method, key, options);
  }

  /** Null for 404. */
  private async send(
    method: string,
    key: string,
    init: { body?: Buffer; headers?: Record<string, string> } = {},
  ): Promise<Response | null> {
    const url = this.sign(method, key, { now: new Date(), expiresSeconds: OWN_SECONDS });
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        ...(init.headers && { headers: init.headers }),
        ...(init.body && { body: new Uint8Array(init.body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (cause) {
      throw new AppError('STORAGE_UNAVAILABLE', { status: 503, cause });
    }
    if (res.ok) return res;
    await res.arrayBuffer().catch(() => undefined);
    if (res.status === 404) return null;
    // Without the URL, which would let its reader in.
    throw new AppError('STORAGE_UNAVAILABLE', {
      status: 503,
      cause: new Error(`storage answered ${method} with ${res.status}`),
    });
  }
}

@Injectable()
export class ObjectStore extends Bucket {
  constructor(@Inject(APP_CONFIG) { s3 }: AppConfig) {
    const { bucketMedia: bucket, ...target } = s3;
    super({ ...target, bucket });
  }
}

@Global()
@Module({ providers: [ObjectStore], exports: [ObjectStore] })
export class StorageModule {}
