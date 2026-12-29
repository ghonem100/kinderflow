/** Just enough of the ZIP format to write one: deflate, UTF-8 names, below 4 GB. */
import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipEntry {
  readonly name: string;
  readonly bytes: Buffer;
}

const VERSION = 20;
const UTF8 = 0x0800;
const DEFLATE = 8;
/** 1 January 1980, midnight: the first day the format knows. Two equal files are equal bytes. */
const DATE = 0x0021;
const LIMIT = 0xffff_ffff;
const TOO_MUCH = 'too much for one ZIP file';

export class ZipWriter {
  private readonly parts: Buffer[] = [];
  private readonly directory: Buffer[] = [];
  private offset = 0;

  /** Packed at once, so the caller can let go of the bytes. */
  add({ name, bytes }: ZipEntry): void {
    const packed = deflateRawSync(bytes);
    const path = Buffer.from(name);
    // The fields that both headers have.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(VERSION, 0);
    shared.writeUInt16LE(UTF8, 2);
    shared.writeUInt16LE(DEFLATE, 4);
    shared.writeUInt16LE(0, 6);
    shared.writeUInt16LE(DATE, 8);
    shared.writeUInt32LE(crc32(bytes), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(bytes.length, 18);
    shared.writeUInt16LE(path.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), shared, path, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(this.offset, 10);
    this.directory.push(
      Buffer.concat([
        Buffer.from('PK\x01\x02', 'latin1'),
        Buffer.from([VERSION, 0]),
        shared,
        tail,
        path,
      ]),
    );
    this.parts.push(local);
    this.offset += local.length;
    if (this.offset > LIMIT) throw new Error(TOO_MUCH);
  }

  finish(): Buffer {
    const { directory, offset, parts } = this;
    const index = Buffer.concat(directory);
    if (offset + index.length > LIMIT || directory.length > 0xffff) throw new Error(TOO_MUCH);
    const end = Buffer.alloc(18);
    end.writeUInt16LE(directory.length, 4);
    end.writeUInt16LE(directory.length, 6);
    end.writeUInt32LE(index.length, 8);
    end.writeUInt32LE(offset, 12);
    return Buffer.concat([...parts, index, Buffer.from('PK\x05\x06', 'latin1'), end]);
  }
}

export function zipOf(entries: readonly ZipEntry[]): Buffer {
  const zip = new ZipWriter();
  for (const entry of entries) zip.add(entry);
  return zip.finish();
}
