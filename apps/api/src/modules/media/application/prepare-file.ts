/**
 * From what somebody uploaded to what the nursery stores (KF-S2-MEDIA-003). An image is
 * decoded and written anew, which leaves behind its EXIF data, the place it was taken,
 * and anything hidden behind the pixels.
 */
import sharp from 'sharp';

import { isImage, isPlainPdf, typeOf } from '../domain/files.ts';

/** The file is not what it says, or not something to keep. Trying again will not help. */
export class UnfitFile extends Error {}

export interface PreparedFile {
  readonly file: Buffer;
  readonly thumb: Buffer | null;
}

/** A small file can unpack to an enormous picture. */
const MAX_PIXELS = 60_000_000;
const WEB_EDGE = 2048;
const THUMB_EDGE = 320;

export async function prepareFile(bytes: Buffer, mime: string): Promise<PreparedFile> {
  if (typeOf(bytes) !== mime) throw new UnfitFile('the content is of another type');
  if (!isImage(mime)) {
    if (!isPlainPdf(bytes)) throw new UnfitFile('the PDF has active or foreign content');
    return { file: bytes, thumb: null };
  }
  try {
    const image = sharp(bytes, { limitInputPixels: MAX_PIXELS }).autoOrient();
    const fitted = image
      .clone()
      .resize({ width: WEB_EDGE, height: WEB_EDGE, fit: 'inside', withoutEnlargement: true });
    const format = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' } as const;
    return {
      file: await fitted.toFormat(format[mime]).toBuffer(),
      thumb: await image
        .clone()
        .resize({ width: THUMB_EDGE, height: THUMB_EDGE, fit: 'cover' })
        .webp()
        .toBuffer(),
    };
  } catch (cause) {
    throw new UnfitFile('the picture cannot be read', { cause });
  }
}
