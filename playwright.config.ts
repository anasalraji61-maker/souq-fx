import { defineConfig, devices } from '@playwright/test';

/**
 * S5 — Playwright smoke for the built web served by the backend with NO market-data keys.
 * The backend is started outside Playwright (CI: the docker job's keyless container on 127.0.0.1:8110;
 * locally: any keyless run of the API serving dist/). Override the target with E2E_BASE_URL.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.ts/,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:8110',
    locale: 'ar-IQ',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], locale: 'ar-IQ' },
    },
  ],
});
