/**
 * Presigned S3 links: AWS Signature Version 4 in the query string.
 *
 * Sixty lines instead of the AWS SDK, because this is all that the API asks of S3. The
 * test checks it against the example that AWS publishes.
 */
import { createHash, createHmac } from 'node:crypto';

export interface S3Target {
  readonly endpoint: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly bucket: string;
  /** The bucket in the path, not in the host name. */
  readonly forcePathStyle: boolean;
}

export interface LinkOptions {
  readonly now: Date;
  readonly expiresSeconds: number;
  /** The request must carry exactly these, or storage refuses it. Lower-case names. */
  readonly headers?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string>>;
}

/** RFC 3986: also what `encodeURIComponent` leaves alone. */
const encode = (text: string): string =>
  encodeURIComponent(text).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
const hmac = (key: string | Buffer, text: string): Buffer =>
  createHmac('sha256', key).update(text).digest();

export function presign(
  target: S3Target,
  method: string,
  key: string,
  { now, expiresSeconds, headers = {}, query = {} }: LinkOptions,
): string {
  const { protocol, host: endpointHost } = new URL(target.endpoint);
  const host = target.forcePathStyle ? endpointHost : `${target.bucket}.${endpointHost}`;
  const path = `${target.forcePathStyle ? `/${target.bucket}` : ''}/${key.split('/').map(encode).join('/')}`;

  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const day = stamp.slice(0, 8);
  const scope = `${day}/${target.region}/s3/aws4_request`;
  const signed: Record<string, string> = { ...headers, host };
  const names = Object.keys(signed).sort();
  const params: Record<string, string> = {
    ...query,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${target.accessKeyId}/${scope}`,
    'X-Amz-Date': stamp,
    'X-Amz-Expires': String(expiresSeconds),
    'X-Amz-SignedHeaders': names.join(';'),
  };
  const search = Object.keys(params)
    .sort()
    .map((name) => `${encode(name)}=${encode(params[name]!)}`)
    .join('&');
  const request = [
    method,
    path,
    search,
    ...names.map((name) => `${name}:${signed[name]}`),
    '',
    names.join(';'),
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const toSign = [
    'AWS4-HMAC-SHA256',
    stamp,
    scope,
    createHash('sha256').update(request).digest('hex'),
  ].join('\n');
  const signingKey = [day, target.region, 's3', 'aws4_request'].reduce<string | Buffer>(
    hmac,
    `AWS4${target.secretAccessKey}`,
  );
  const signature = hmac(signingKey, toSign).toString('hex');
  return `${protocol}//${host}${path}?${search}&X-Amz-Signature=${signature}`;
}
