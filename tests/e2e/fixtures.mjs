// Shared Playwright fixtures: a fresh seeded server per test, a frozen browser clock, and a check that fails any
// test whose pages log a console error or throw an uncaught exception.
import fs from 'node:fs';
import { test as base, expect } from '@playwright/test';
import { createApp } from '../../src/server/index.js';
import { seedDataDir } from '../../scripts/seed-demo.mjs';
import { makeTempDir } from '../helpers/server.mjs';

/** "Now" in the browser: the evening of the demo data's reference date (the browser runs in UTC). */
export const NOW = '2026-06-30T20:00:00Z';
export const TODAY = '2026-06-30';
export const YESTERDAY = '2026-06-29';

/**
 * Starts the app on a random port with a temporary data folder holding the demo data.
 * The demo data is stamped at noon on 2026-06-29, so edits made in the frozen browser (2026-06-30) win over it.
 */
async function startSeededServer() {
  const dir = makeTempDir('lifestyle-e2e-');
  await seedDataDir(dir);
  const app = createApp({ dataDir: dir, env: {}, heartbeatMs: 60_000 });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('Server has no TCP address');
  const baseURL = `http://127.0.0.1:${address.port}`;
  return {
    baseURL,
    app,
    /** Reads an entry straight from the server, or null when it does not exist. */
    async entry(dateKey) {
      const res = await fetch(`${baseURL}/api/v1/entries/${dateKey}`);
      return res.status === 200 ? (await res.json()).data : null;
    },
    async stop() {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * Records console errors and uncaught exceptions of a page into `errors`.
 * @param {import('@playwright/test').Page} page
 * @param {string[]} errors
 */
function watchErrors(page, errors) {
  page.on('pageerror', (err) => errors.push(`Uncaught exception: ${err.stack || err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`Console error: ${msg.text()}`);
  });
}

export const test = base.extend({
  /** Console errors that a test expects (for example failed requests while offline). */
  allowedErrors: [[], { option: true }],

  // Playwright requires the object pattern even when a fixture uses no other fixture.
  // eslint-disable-next-line no-empty-pattern
  server: async ({}, use) => {
    const server = await startSeededServer();
    await use(server);
    await server.stop();
  },

  baseURL: async ({ server }, use) => {
    await use(server.baseURL);
  },

  /** Every page error of the test, from every page opened through `page` or `openDevice`. */
  pageErrors: async ({ allowedErrors }, use) => {
    /** @type {string[]} */
    const errors = [];
    await use(errors);
    const unexpected = errors.filter((e) => !allowedErrors.some((re) => re.test(e)));
    expect(unexpected, 'the pages logged errors').toEqual([]);
  },

  page: async ({ page, pageErrors }, use) => {
    await page.clock.setFixedTime(NOW);
    watchErrors(page, pageErrors);
    await use(page);
  },

  /** Opens the app in a separate browser context: another device with its own storage. */
  openDevice: async ({ browser, server, pageErrors, contextOptions }, use) => {
    /** @type {import('@playwright/test').BrowserContext[]} */
    const contexts = [];
    await use(async () => {
      const context = await browser.newContext({
        ...contextOptions,
        baseURL: server.baseURL,
        timezoneId: 'UTC',
        locale: 'en-US',
        serviceWorkers: 'block',
      });
      contexts.push(context);
      const page = await context.newPage();
      await page.clock.setFixedTime(NOW);
      watchErrors(page, pageErrors);
      return page;
    });
    for (const context of contexts) await context.close();
  },
});

export { expect };

/**
 * Opens a route and waits until the app has loaded and finished its first sync.
 * @param {import('@playwright/test').Page} page
 * @param {string} route Hash route without '#/', e.g. 'log' or 'settings/sleep'.
 */
export async function openRoute(page, route) {
  await page.goto(`/#/${route}`);
  await expect(page.locator('#sync-pill .sync-label')).toHaveText('Synced');
}
