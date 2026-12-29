#!/usr/bin/env node
/**
 * Opens the full export of a nursery and checks it against its manifest (KF-S7-PLAT-005).
 * Needs Node and nothing else, so it can go to whoever gets the file.
 *
 *   KF_ARCHIVE_KEY=... node open.mjs export.kfx [folder]
 *
 * Without a folder it only checks. The key comes from the environment, because arguments
 * show in the list of processes.
 */
import { Buffer } from 'node:buffer';
import { createDecipheriv, createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { crc32, inflateRawSync } from 'node:zlib';

const MAGIC = 'KFX1';

/** The files of a ZIP, found through its directory. */
export function unzip(zip) {
  const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  if (end < 0) throw new Error('not a ZIP file');
  const files = new Map();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const [size, nameLength] = [zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28)];
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const bytes = inflateRawSync(zip.subarray(start, start + size));
    if (crc32(bytes) !== zip.readUInt32LE(at + 16)) throw new Error(`${name} is damaged`);
    files.set(name, bytes);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return files;
}

/** The files and the manifest, or an error when anything is missing, added or different. */
export function openArchive(sealed, key) {
  if (sealed.toString('latin1', 0, 4) !== MAGIC) throw new Error('not an export of KinderFlow');
  const iv = sealed.subarray(4, 16);
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), iv, {
    authTagLength: 16,
  });
  decipher.setAAD(Buffer.from(MAGIC));
  decipher.setAuthTag(sealed.subarray(-16));
  const zip = Buffer.concat([decipher.update(sealed.subarray(16, -16)), decipher.final()]);
  const files = unzip(zip);
  const manifest = JSON.parse(files.get('manifest.json').toString());
  const listed = new Set(['manifest.json', ...manifest.files.map(({ name }) => name)]);
  for (const name of files.keys())
    if (!listed.has(name)) throw new Error(`${name} is not in the manifest`);
  for (const { name, rows, bytes, sha256 } of manifest.files) {
    const file = files.get(name);
    if (!file) throw new Error(`${name} is missing`);
    const lines = file.reduce((count, byte) => count + (byte === 10 ? 1 : 0), 0);
    const sum = createHash('sha256').update(file).digest('hex');
    if (file.length !== bytes || lines !== rows || sum !== sha256)
      throw new Error(`${name} is not what the manifest says`);
  }
  return { files, manifest };
}

function main([from, folder]) {
  const key = process.env.KF_ARCHIVE_KEY;
  if (!from || !key) {
    process.stderr.write('usage: KF_ARCHIVE_KEY=... node open.mjs export.kfx [folder]\n');
    return 2;
  }
  const { files, manifest } = openArchive(readFileSync(from), key);
  for (const { name, rows } of manifest.files) process.stdout.write(`ok  ${name}  ${rows}\n`);
  if (folder) {
    const root = resolve(folder);
    for (const [name, bytes] of files) {
      const to = resolve(root, name);
      if (!to.startsWith(root + sep)) throw new Error(`${name} points out of the folder`);
      mkdirSync(dirname(to), { recursive: true });
      // Everything a nursery knows about its families: for its owner alone.
      writeFileSync(to, bytes, { mode: 0o600, flag: 'wx' });
    }
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
