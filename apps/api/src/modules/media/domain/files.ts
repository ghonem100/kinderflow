/** Which files are taken, and what they really are (KF-S2-MEDIA-002, -003). */

const MB = 1024 * 1024;

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];
export const PDF = 'application/pdf';

const LIMITS: Readonly<Record<string, number>> = {
  ...Object.fromEntries(IMAGE_TYPES.map((mime) => [mime, 10 * MB])),
  [PDF]: 20 * MB,
};

export const isImage = (mime: string): mime is ImageType =>
  (IMAGE_TYPES as readonly string[]).includes(mime);

/** Null for a type that is not taken at all. */
export const sizeLimit = (mime: string): number | null => LIMITS[mime] ?? null;

/** From the first bytes. The announced type and the file name prove nothing. */
export function typeOf(bytes: Buffer): string | null {
  const text = (from: number, to: number) => bytes.toString('latin1', from, to);
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (text(0, 5) === '%PDF-') return PDF;
  return null;
}

/** Names in a PDF that make a viewer run, start or unpack something. */
const ACTIVE = /\/(?:JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA)\b/;
const HEX_NAME = /#([0-9a-fA-F]{2})/g;

/**
 * A PDF is stored as it is, because nothing here can write it anew. So it must end where
 * a PDF ends, with no second file behind it, and must not carry active content.
 * Compressed parts are not unpacked; the link always downloads the file, so it never
 * runs in the app's origin.
 */
export function isPlainPdf(bytes: Buffer): boolean {
  const text = bytes.toString('latin1');
  const end = text.lastIndexOf('%%EOF');
  if (end < 0 || text.slice(end + 5).trim() !== '') return false;
  // `/J#61vaScript` is the same name.
  const names = text.replace(HEX_NAME, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return !ACTIVE.test(names);
}

/** A name to show and to save under: no folders, no control characters. */
export const cleanName = (name: string): string =>
  // eslint-disable-next-line no-control-regex
  name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069/\\]/g, '_').trim() || 'file';

/** The objects of a file, below its storage key. Only `file` and `thumb` are ever linked. */
export const OBJECTS = ['upload', 'file', 'thumb'] as const;
export const storageKey = (tenantId: string, id: string): string =>
  `tenants/${tenantId}/media/${id}`;
