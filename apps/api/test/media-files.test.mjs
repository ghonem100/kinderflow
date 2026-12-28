/** KF-S2-MEDIA-002, -003 — signed links, and what is kept of an uploaded file. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';

import sharp from 'sharp';

import { mayShowClassroom } from '../dist/modules/children/domain/photo-consent.js';
import { MediaOwners } from '../dist/modules/media/application/media-owners.js';
import { prepareFile, UnfitFile } from '../dist/modules/media/application/prepare-file.js';
import { cleanName, typeOf } from '../dist/modules/media/domain/files.js';
import { presign } from '../dist/shared-kernel/storage/presign.js';
import { bomb, HTML, imageWithTail, jpegWithGps, pdf, png } from './support/sample-files.mjs';

test('a signed link matches the example in the AWS documentation', () => {
  const url = presign(
    {
      endpoint: 'https://s3.amazonaws.com',
      region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      bucket: 'examplebucket',
      forcePathStyle: false,
    },
    'GET',
    'test.txt',
    { now: new Date('2013-05-24T00:00:00Z'), expiresSeconds: 86_400 },
  );
  assert.ok(url.startsWith('https://examplebucket.s3.amazonaws.com/test.txt?'));
  assert.equal(
    new URL(url).searchParams.get('X-Amz-Signature'),
    'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
  );
});

test('AC1 — a picture loses its EXIF, its place and whatever hides behind it', async () => {
  const original = await jpegWithGps(3000, 2000);
  const exif = (await sharp(original).metadata()).exif;
  assert.ok(exif.includes('SECRET-OWNER'), 'the sample has EXIF to lose');
  const { file, thumb } = await prepareFile(original, 'image/jpeg');
  for (const [bytes, format, width, height] of [
    [file, 'jpeg', 2048, 1365],
    [thumb, 'webp', 320, 320],
  ]) {
    const meta = await sharp(bytes).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], [format, width, height]);
    for (const block of ['exif', 'iptc', 'xmp', 'icc']) assert.equal(meta[block], undefined, block);
  }
  const cleaned = await prepareFile(await imageWithTail(), 'image/jpeg');
  assert.ok(!cleaned.file.includes('<script>'));
});

test('AC2 — a file that is not what it says, or that could do something, is refused', async () => {
  const cases = {
    'HTML named as a picture': [HTML, 'image/jpeg'],
    'a PNG announced as JPEG': [await png(), 'image/jpeg'],
    'a picture announced as PDF': [await png(), 'application/pdf'],
    'half a picture': [(await jpegWithGps()).subarray(0, 900), 'image/jpeg'],
    'only the first bytes of a picture': [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'],
    'a picture that unpacks to 100 megapixels': [await bomb(), 'image/png'],
    'a PDF with a script': [pdf('/OpenAction << /S /JavaScript /JS (x) >>'), 'application/pdf'],
    'a PDF with a disguised script': [pdf('/J#61vaScript (x)'), 'application/pdf'],
    'a PDF with a file inside': [pdf('/EmbeddedFiles 1 0 R'), 'application/pdf'],
    'a PDF with a second file behind it': [
      Buffer.concat([pdf(), Buffer.from('PK\x03\x04 archive')]),
      'application/pdf',
    ],
    'an empty file': [Buffer.alloc(0), 'image/png'],
  };
  for (const [name, [bytes, mime]] of Object.entries(cases))
    await assert.rejects(prepareFile(bytes, mime), UnfitFile, name);
  const kept = await prepareFile(pdf(), 'application/pdf');
  assert.deepEqual(kept, { file: pdf(), thumb: null });
  assert.equal(typeOf(HTML), null);
});

test('a file name cannot hold a path or turn its own text around', () => {
  assert.equal(cleanName('../../etc/passwd'), '.._.._etc_passwd');
  assert.equal(cleanName('photo\u202egpj.exe'), 'photo_gpj.exe');
  assert.equal(cleanName('شهادة الميلاد.pdf'), 'شهادة الميلاد.pdf');
  assert.equal(cleanName(' '), 'file');
});

test('MEDIA-001 AC2 — an owner type that nobody registered is refused', () => {
  const owners = new MediaOwners();
  assert.throws(() => owners.of('incident'), /not registered/);
  owners.register('incident', {});
  assert.throws(() => owners.register('incident', {}), /registered twice/);
});

test('BR-19 — one child without the group consent keeps the photo from every family', () => {
  const [both, internal, none] = [
    { internal: true, group: true },
    { internal: true, group: false },
    { internal: false, group: false },
  ];
  assert.equal(mayShowClassroom([both, both], true), true);
  assert.equal(mayShowClassroom([both, internal], true), false);
  assert.equal(mayShowClassroom([both, internal], false), true, 'staff');
  assert.equal(mayShowClassroom([both, none], false), false, 'staff');
  assert.equal(mayShowClassroom([internal], true), true, 'alone in the photo');
});
