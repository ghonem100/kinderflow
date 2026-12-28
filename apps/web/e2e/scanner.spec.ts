/** KF-S3-FE-GATE-002: the camera reads a child's card. A video file stands in for the camera. */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { encode } from 'uqr';
import { childCode } from '../lib/attendance/search';
import { LAYLA, fakeAttendance, inGateMode } from './attendance-api';
import { signIn } from './support';

const WIDTH = 640;
const HEIGHT = 480;

/** One frame of raw video with the code in the middle. */
function videoOf(text: string): string {
  const { data, size } = encode(text, { border: 4 });
  const scale = Math.floor(HEIGHT / size);
  const [left, top] = [(WIDTH - size * scale) >> 1, (HEIGHT - size * scale) >> 1];
  const luma = Buffer.alloc(WIDTH * HEIGHT, 235);
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (!dark) return;
      for (let line = 0; line < scale; line += 1) {
        const start = (top + y * scale + line) * WIDTH + left + x * scale;
        luma.fill(16, start, start + scale);
      }
    }),
  );
  const chroma = Buffer.alloc((WIDTH * HEIGHT) / 2, 128);
  const file = join(mkdtempSync(join(tmpdir(), 'kf-camera-')), 'card.y4m');
  writeFileSync(
    file,
    Buffer.concat([
      Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F10:1 Ip A1:1 C420jpeg\nFRAME\n`),
      luma,
      chroma,
    ]),
  );
  return file;
}

test.use({
  permissions: ['camera'],
  launchOptions: {
    ...(process.env.KF_CHROMIUM_PATH ? { executablePath: process.env.KF_CHROMIUM_PATH } : {}),
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-video-capture=${videoOf(childCode(LAYLA.id))}`,
    ],
  },
});

test('scanning a card opens its child, also offline', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  await inGateMode(context);
  await fakeAttendance(context);
  await page.goto('/gate');
  const scan = page.getByRole('button', { name: 'مسح QR' });
  await scan.click();
  await expect(page.getByRole('heading', { name: 'ليلى أحمد' })).toBeVisible();
  await page.getByRole('button', { name: 'رجوع' }).click();
  await context.setOffline(true);
  await scan.click();
  await expect(page.getByRole('heading', { name: 'ليلى أحمد' })).toBeVisible();
});
