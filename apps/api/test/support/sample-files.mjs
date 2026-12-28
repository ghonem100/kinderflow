/** Files to upload: good ones, and the ones an attacker would send. */
import { Buffer } from 'node:buffer';

import sharp from 'sharp';

const picture = (width, height) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } });

/** Taken with a phone that knows where it is: Cairo. */
export const jpegWithGps = (width = 800, height = 600) =>
  picture(width, height)
    .withExif({
      IFD0: { Copyright: 'SECRET-OWNER' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '30/1 2/1 39/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '31/1 14/1 8/1',
      },
    })
    .jpeg()
    .toBuffer();
export const png = () => picture(400, 300).png().toBuffer();

export const HTML = Buffer.from('<html><script>alert(1)</script></html>');
export const pdf = (inside = '') =>
  Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog ${inside} >>\nendobj\ntrailer <<>>\n%%EOF\n`);
/** A valid picture with a program behind the pixels. */
export const imageWithTail = async () => Buffer.concat([await jpegWithGps(), HTML]);
/** 100 megapixels in a few kilobytes. */
export const bomb = () => picture(10_000, 10_000).png({ compressionLevel: 9 }).toBuffer();
