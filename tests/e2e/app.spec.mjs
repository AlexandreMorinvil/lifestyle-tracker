import fs from 'node:fs';
import { test, expect, openRoute, TODAY, YESTERDAY } from './fixtures.mjs';
import { generateDemoDocument } from '../../scripts/seed-demo.mjs';

const demo = generateDemoDocument();

test('the Data page exports a JSON backup that imports back (merge)', async ({ page, server }, testInfo) => {
  await openRoute(page, 'data');
  const days = Object.keys(demo.entries).length;
  await expect(page.locator('main')).toContainText(`${days} days logged`);

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exp-json').click()]);
  expect(download.suggestedFilename()).toBe(`lifestyle-backup-${TODAY}.json`);
  const file = testInfo.outputPath('backup.json');
  await download.saveAs(file);
  const exported = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(exported.entries).toEqual(demo.entries);
  expect(exported.settings.profile).toEqual({ name: 'Alex' });

  // Re-import with one day changed: "Import N days?" then "Also import objectives and profile?".
  exported.entries[YESTERDAY] = { ...exported.entries[YESTERDAY], sleepNote: 'Imported note' };
  fs.writeFileSync(file, JSON.stringify(exported));
  const dialogs = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    dialog.accept();
  });
  await page.locator('#imp').setInputFiles(file);
  await expect(page.locator('#toasts')).toContainText(`Imported ${days} days`);
  expect(dialogs).toEqual([
    `Import ${days} days from backup.json? Matching dates will be updated.`,
    'Also import objectives and profile from this file?',
  ]);
  await expect.poll(() => server.entry(YESTERDAY)).toMatchObject({ sleepNote: 'Imported note' });
  // A merge import keeps the current data, so it makes no pre-import backup.
  expect(fs.existsSync(server.app.config.backupDir) && fs.readdirSync(server.app.config.backupDir)).not.toContainEqual(
    expect.stringMatching(/^pre-import-/),
  );
});

test('a replace import (API only) saves a pre-import backup first', async ({ page, server }) => {
  // The Data page always merges; replace mode is only reachable through the API, and must back up first.
  const res = await fetch(`${server.baseURL}/api/v1/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'replace', document: { entries: { [TODAY]: { steps: 1234 } } } }),
  });
  expect(res.status).toBe(200);
  const { backup } = await res.json();
  expect(backup).toMatch(/^pre-import-.+\.json$/);
  const saved = JSON.parse(fs.readFileSync(`${server.app.config.backupDir}/${backup}`, 'utf8'));
  expect(saved.entries).toEqual(demo.entries);

  await openRoute(page, 'data');
  await expect(page.locator('main')).toContainText('1 days logged');
});

test('the dark-mode toggle persists across reloads', async ({ page }) => {
  await openRoute(page, 'home');
  const html = page.locator('html');
  const initial = (await html.getAttribute('data-theme')) ?? 'light';
  const flipped = initial === 'dark' ? 'light' : 'dark';

  await page.locator('#theme').click();
  await expect(html).toHaveAttribute('data-theme', flipped);
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', flipped);

  await page.locator('#theme').click();
  await expect(html).toHaveAttribute('data-theme', initial);
});

test('steps logged for today show in the weekly overview', async ({ page, server }) => {
  await openRoute(page, 'move/overview');
  // 2026-06-30 is a Tuesday: this week is Monday 29 June (demo data) and today.
  const monday = demo.entries[YESTERDAY].steps;
  const total = page.getByTestId('move-week-total').locator('strong');
  await expect(total).toHaveText(monday.toLocaleString('en-US'));

  await page.locator('#act-today-btn').click();
  await page.locator('#steps-quick-input').fill('4321');
  await page.locator('#steps-quick-form button[type=submit]').click();
  await expect(page.locator('#toasts')).toContainText('Saved 4,321 steps');

  await expect(total).toHaveText((monday + 4321).toLocaleString('en-US'));
  await expect.poll(() => server.entry(TODAY)).toEqual({ steps: 4321 });
});
