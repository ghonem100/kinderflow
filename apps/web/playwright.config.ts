import { defineConfig, devices } from '@playwright/test';

const PORT = 3101;
const executablePath = process.env.KF_CHROMIUM_PATH;

/** Runs against the production build: `pnpm build` first. */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  webServer: {
    command: `pnpm exec next start --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    env: { KF_WEB_STUB_AUTH: '1', NEXT_TELEMETRY_DISABLED: '1' },
  },
});
