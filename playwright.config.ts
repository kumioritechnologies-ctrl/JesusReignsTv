import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end suite. See e2e/README.md.
 * The local Supabase stack (dev/up.sh) and the Vite dev server (npm run dev) must already be
 * running: this config deliberately does not start or stop them (they are shared).
 */
export default defineConfig({
  globalSetup: './e2e/global-setup.ts',
  testDir: 'e2e',
  outputDir: 'test-results',
  // One worker by default: every spec writes to the same shared database.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  reporter: 'list',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173',
    trace: 'off',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    locale: 'en-ZA',
    timezoneId: 'Africa/Johannesburg',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile',
      // Only tests tagged @mobile run here, so the suite stays fast.
      grep: /@mobile/,
      use: {
        browserName: 'chromium',
        viewport: { width: 375, height: 740 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
});
