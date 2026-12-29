/**
 * Reads chosen files out of a ZIP that a person sent (KF-S8-PLAT-001). Nothing in it is
 * believed: every offset is checked, and a file that unpacks to more than it may is refused
 * before it fills the memory.
 */
import { inflateRawSync } from 'node:zlib';

export class BadZipError extends Error {}

const END = 'PK\x05\x06';
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRIES = 1_000;
const STORED = 0;
const DEFLATED = 8;

interface Packed {
  readonly method: number;
  readonly start: number;
  readonly size: number;
}

export class ZipReader {
  private readonly entries = new Map<string, Packed>();
  private left: number;

  /** `maxBytes`: of everything that is read out of it, together. */
  constructor(
    private readonly zip: Buffer,
    maxBytes: number,
  ) {
    this.left = maxBytes;
    try {
      this.index();
    } catch (cause) {
      throw cause instanceof BadZipError ? cause : new BadZipError('damaged', { cause });
    }
  }

  /** Null when there is no such file. */
  read(name: string): Buffer | null {
    const found = this.entries.get(name);
    if (!found) return null;
    const packed = this.zip.subarray(found.start, found.start + found.size);
    try {
      const bytes =
        found.method === STORED
          ? packed
          : inflateRawSync(packed, { maxOutputLength: Math.max(1, this.left) });
      this.left -= bytes.length;
      if (this.left < 0) throw new BadZipError('too large');
      return bytes;
    } catch (cause) {
      throw cause instanceof BadZipError ? cause : new BadZipError('cannot unpack', { cause });
    }
  }

  private index(): void {
    const { zip } = this;
    const end = zip.lastIndexOf(END, undefined, 'latin1');
    if (end < 0) throw new BadZipError('not a ZIP file');
    const count = zip.readUInt16LE(end + 10);
    if (count > MAX_ENTRIES) throw new BadZipError('too many files');
    let at = zip.readUInt32LE(end + 16);
    for (let i = 0; i < count; i += 1) {
      if (zip.readUInt32LE(at) !== ENTRY) throw new BadZipError('damaged');
      const nameLength = zip.readUInt16LE(at + 28);
      const local = zip.readUInt32LE(at + 42);
      const method = zip.readUInt16LE(at + 10);
      const encrypted = (zip.readUInt16LE(at + 8) & 1) === 1;
      if (zip.readUInt32LE(local) !== LOCAL || encrypted || ![STORED, DEFLATED].includes(method))
        throw new BadZipError('damaged');
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const size = zip.readUInt32LE(at + 20);
      if (start + size > zip.length) throw new BadZipError('damaged');
      this.entries.set(zip.toString('utf8', at + 46, at + 46 + nameLength), {
        method,
        start,
        size,
      });
      at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    }
  }
}
