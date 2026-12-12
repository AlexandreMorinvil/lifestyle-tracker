// Browser tests (npm run test:e2e). Each test starts its own server on a random port, with a temporary data folder
// seeded with the demo data (see tests/e2e/fixtures.mjs), so tests never share state and can run in parallel.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.mjs',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    // Fixed so dates, times and number formats render the same on every machine.
    timezoneId: 'UTC',
    locale: 'en-US',
    // The service worker caches the app shell; tests always talk to the server directly.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    // PLAYWRIGHT_CHANNEL=chrome (or msedge) uses the browser installed on this machine instead of Playwright's own
    // Chromium, for when `npx playwright install chromium` is not possible. CI always uses Playwright's Chromium.
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // On a phone-sized screen, only the route smoke test runs: the other flows are the same code.
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@smoke/ },
  ],
});
