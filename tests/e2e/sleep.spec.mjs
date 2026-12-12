import { test, expect, openRoute, TODAY, YESTERDAY } from './fixtures.mjs';

test('log last night on the Log page, save with Ctrl+S, and find it in History and on the server', async ({
  page,
  server,
}) => {
  await openRoute(page, 'log');
  await expect(page.locator('main h1')).toHaveText('Today');

  const form = page.locator('form#log');
  await form.locator('[name=prevBedtime]').fill('23:05');
  await form.locator('.quick[data-target=prevScreenInBedMin] button[data-v="15"]').click();
  await form.locator('[name=wake]').fill('06:55');
  await form.locator('[name=outOfBed]').fill('07:05');
  await form.locator('.seg-opt', { hasText: 'No' }).click();
  await form.locator('[name=sleepNote]').fill('Slept well');
  await page.keyboard.press('Control+s');

  await expect(page.locator('#toasts')).toContainText('Saved!');
  await expect(page.locator('main')).toContainText('saved');
  await expect(page.locator('#sync-pill .sync-label')).toHaveText('Synced');

  await expect.poll(() => server.entry(YESTERDAY)).toMatchObject({ bedtime: '23:05', screenInBedMin: 15 });
  expect(await server.entry(TODAY)).toEqual({
    wake: '06:55',
    outOfBed: '07:05',
    disrupted: false,
    sleepNote: 'Slept well',
    napMin: 0,
  });

  await page.goto('/#/history');
  const row = page.locator(`#hist tr[data-k="${TODAY}"]`);
  await expect(row).toContainText('23:05');
  await expect(row).toContainText('06:55');
  await expect(row).toContainText('Slept well');
});

test('the guided fill completes a check-in for last night and this morning', async ({ page, server }) => {
  await openRoute(page, 'assist');
  await expect(page.locator('.assist-wrap .pill').first()).toContainText('Evening check-in');

  // Answer every step with its first suggestion until the review step.
  for (let i = 0; i < 20 && !(await page.locator('#a-save').isVisible()); i += 1) {
    const step = await page.locator('.assist-progress-head span').first().textContent();
    const quick = page.locator('[data-quick-advance], [data-bool="false"]').first();
    const chip = page.locator('.assist-chip').first();
    if (await page.locator('#a-edit-block').isVisible()) {
      await page.locator('#a-next').click(); // "Looks good" on an already logged block
    } else if (await quick.isVisible()) {
      await quick.click();
    } else {
      if (await chip.isVisible()) await chip.click();
      await page.locator('#a-next').click();
    }
    await expect(page.locator('.assist-progress-head span').first()).not.toHaveText(step ?? '');
  }

  await expect(page.locator('.assist-q')).toHaveText('Ready to save your check-in');
  await page.locator('#a-save').click();
  await expect(page.locator('#toasts')).toContainText('Saved!');
  await expect(page).toHaveURL(/#\/dashboard$/);

  await expect.poll(() => server.entry(YESTERDAY)).toHaveProperty('bedtime');
  const morning = await server.entry(TODAY);
  expect(morning).toMatchObject({ disrupted: false, napMin: 0 });
  expect(morning.wake).toMatch(/^\d{2}:\d{2}$/);
  expect(morning.outOfBed).toMatch(/^\d{2}:\d{2}$/);
});

test.describe('offline', () => {
  // The app checks navigator.onLine before each request, but cutting the network can still interrupt the open
  // event stream, which Chromium logs as a failed request.
  test.use({ allowedErrors: [/ERR_INTERNET_DISCONNECTED|Failed to load resource/] });

  test('an edit made offline shows as pending and reaches the server once back online', async ({
    page,
    context,
    server,
  }) => {
    await openRoute(page, 'log');
    await context.setOffline(true);
    await expect(page.locator('#sync-pill .sync-label')).toHaveText('Offline');

    await page.locator('form#log [name=wake]').fill('06:40');
    await page.locator('#save').click();
    await expect(page.locator('#sync-pill .sync-label')).toHaveText('Offline (1)');
    await expect(page.locator('#sync-pill')).toHaveClass(/sync-offline/);
    expect(await server.entry(TODAY)).toBeNull();

    await context.setOffline(false);
    await expect(page.locator('#sync-pill .sync-label')).toHaveText('Synced');
    await expect.poll(() => server.entry(TODAY)).toMatchObject({ wake: '06:40' });
  });
});

test('an edit on one device appears on another through the live-update stream', async ({ openDevice, server }) => {
  const phone = await openDevice();
  const laptop = await openDevice();
  await openRoute(laptop, 'history');
  await openRoute(phone, 'log');
  await expect.poll(() => server.app.events.clientCount).toBe(2);
  await expect(laptop.locator(`#hist tr[data-k="${TODAY}"]`)).toHaveCount(0);

  await phone.locator('form#log [name=wake]').fill('06:20');
  await phone.locator('#save').click();
  await expect(phone.locator('#toasts')).toContainText('Saved!');

  // The laptop never reloads: the server's sync event makes it pull and re-render.
  await expect(laptop.locator(`#hist tr[data-k="${TODAY}"]`)).toContainText('06:20');
});
