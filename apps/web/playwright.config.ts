import { defineConfig, devices } from '@playwright/test';

const PORT = 3101;
const executablePath = process.env.KF_CHROMIUM_PATH;

/** Runs against the production build: `pnpm build` first. */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  // One set of reference images: fonts are self-hosted, so only antialiasing
  // differs between machines, and the tolerance below absorbs that.
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.03 } },
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    // `KF_COLOR_SCHEME=dark` puts every page through axe in the dark theme.
    colorScheme: process.env.KF_COLOR_SCHEME === 'dark' ? 'dark' : 'light',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  webServer: {
    command: `pnpm exec next start --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    env: {
      KF_WEB_STUB_AUTH: '1',
      KF_MEDIA_ORIGIN: 'https://media.kinderflow.test',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
