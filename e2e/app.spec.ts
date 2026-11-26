import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/** A made-up backup: 3 sessions (boulder, kilter, route), 8 outcomes. Not real data. */
const BACKUP = fileURLToPath(new URL('./fixtures/backup.json', import.meta.url));

async function importBackup(page: Page) {
  page.on('dialog', (dialog) => dialog.accept()); // the menu still confirms with alert/confirm
  await page.locator('#openMenuBtn').click();
  await page.locator('#importFileInput').setInputFiles(BACKUP);
  await expect(page.locator('.group-container')).toHaveCount(3);
}

test('starts empty, logs a first attempt, and keeps it after a reload', async ({ page }) => {
  await page.goto('');
  await expect(page.locator('.empty-state')).toBeVisible();
  await expect(page.locator('#problemScreen')).toBeHidden();

  await page.locator('#newAttemptBtn').click();
  const sheet = page.locator('#attemptSheet .modal-sheet');
  await expect(sheet).toBeVisible();
  await page.locator('#locationInput').fill('Demo Gym');
  await page.locator('#field-grade').fill('6a');
  await page.locator('#outcomeInput').fill('Flash');
  await page.locator('#newOutcomeChips .chip', { hasText: 'flash' }).first().click();

  // closed (a closed sheet slides off screen and turns transparent; it stays in the page)
  await expect(page.locator('#attemptSheet')).not.toHaveClass(/active/);
  await expect(page.locator('.attempt-card')).toHaveCount(1);
  await expect(page.locator('.attempt-card')).toContainText('6a');
  await page.reload();
  await expect(page.locator('.attempt-card')).toContainText('flash');
});

test('two windows (the installed app and a tab) keep each other’s attempts', async ({
  context,
}) => {
  async function logAttempt(page: Page, grade: string) {
    await page.locator('#newAttemptBtn').click();
    // the location is prefilled (and its section collapsed) after the first attempt
    if (await page.locator('#locationInput').isVisible()) {
      await page.locator('#locationInput').fill('Demo Gym');
    }
    await page.locator('#field-grade').fill(grade);
    await page.locator('#outcomeInput').fill('flash');
    // a new-outcome chip the first time, then the outcome the other window created
    const chips = '#outcomeChips .chip, #newOutcomeChips .chip';
    await page
      .locator(chips, { hasText: /^flash$/ })
      .first()
      .click();
    await expect(page.locator('#attemptSheet')).not.toHaveClass(/active/);
  }
  const app = await context.newPage();
  await app.goto('');
  const tab = await context.newPage();
  await tab.goto('');
  await logAttempt(app, '6a');
  await expect(tab.locator('.attempt-card')).toHaveCount(1); // shown without a reload
  await logAttempt(tab, '6b');
  await expect(app.locator('.attempt-card')).toHaveCount(2);
  await app.reload();
  await expect(app.locator('.attempt-card')).toHaveCount(2);
});

test('imports a backup: sessions newest first, only the newest expanded', async ({ page }) => {
  await page.goto('');
  await importBackup(page);
  const headers = page.locator('.group-header');
  await expect(headers.first()).toHaveText(/^\w{3} \d+ • route • Crag Hall$/);
  await expect(page.locator('.group-container').first().locator('.attempt-card')).toHaveCount(3);
  // collapsed groups build no cards
  await expect(page.locator('.attempt-card')).toHaveCount(3);
  await headers.nth(1).click();
  await expect(page.locator('.attempt-card')).toHaveCount(7);
});

test('layout on a phone: sheet at the top, one-line chip rows that scroll', async ({ page }) => {
  await page.goto('');
  await importBackup(page);
  await page.locator('#newAttemptBtn').click();
  // the keyboard's action key is "Done" in every input
  for (const input of await page.locator('#attemptSheet input[type="text"]').all()) {
    await expect(input).toHaveJSProperty('enterKeyHint', 'done');
  }
  const box = await page.locator('#attemptSheet .modal-sheet').boundingBox();
  expect(box!.y).toBeLessThan(10); // opens from the top

  const row = page.locator('#outcomeChips');
  await expect(row.locator('.chip')).toHaveCount(8);
  // all chips on one line, and more than fit: the row scrolls and fades on the right
  const tops = await row
    .locator('.chip')
    .evaluateAll((chips) => chips.map((c) => (c as HTMLElement).offsetTop));
  expect(new Set(tops).size).toBe(1);
  const widths = await row.evaluate((r) => ({ scroll: r.scrollWidth, client: r.clientWidth }));
  expect(widths.scroll).toBeGreaterThan(widths.client);
  await expect(row).toHaveClass(/scroll-fade-right/);

  // chips are big enough to tap
  const chip = await row.locator('.chip').first().boundingBox();
  expect(chip!.height).toBeGreaterThanOrEqual(48);
  expect(chip!.width).toBeGreaterThanOrEqual(64);
});

test('same layout on every phone width (iPhone SE to Pro Max, Pixel 8a/9a)', async ({ page }) => {
  await page.goto('');
  await importBackup(page);
  for (const width of [375, 393, 412, 440]) {
    await page.setViewportSize({ width, height: 860 });
    // full width, nothing sticks out sideways
    const app = await page.locator('.app-container').boundingBox();
    expect(app!.width, `${width}px`).toBe(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    // the + button keeps the same 20px corner gap
    const fab = await page.locator('#newAttemptBtn').boundingBox();
    expect(width - (fab!.x + fab!.width), `${width}px`).toBeCloseTo(20, 0);

    await page.locator('#newAttemptBtn').click();
    const sheet = await page.locator('#attemptSheet .modal-sheet').boundingBox();
    expect(sheet!.width, `${width}px`).toBe(width);
    // 16px text or more: iPhone zooms into inputs with smaller text
    for (const input of await page.locator('#attemptSheet input[type="text"]').all()) {
      const size = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(size).toBeGreaterThanOrEqual(16);
    }
    await page.locator('#closeAttemptSheetBtn').click();
  }
});

test('every app icon in the manifest and the page head loads', async ({ page, request }) => {
  // The icons are generated from public/icon.svg during the build (vite.config.ts).
  await page.goto('');
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifestUrl = new URL(manifestHref!, page.url());
  const manifest = await (await request.get(manifestUrl.href)).json();
  const icons: { src: string; sizes: string; purpose?: string }[] = manifest.icons;
  expect(icons.map((i) => `${i.sizes} ${i.purpose ?? 'any'}`)).toEqual(
    expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']),
  );
  const urls = icons.map((i) => new URL(i.src, manifestUrl).href);
  for (const link of await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]').all()) {
    urls.push(new URL((await link.getAttribute('href'))!, page.url()).href);
  }
  expect(urls.length).toBeGreaterThanOrEqual(7);
  for (const url of urls) {
    const response = await request.get(url);
    expect(response.ok(), url).toBe(true);
    expect(response.headers()['content-type'], url).toMatch(/^image\//);
    expect((await response.body()).length, url).toBeGreaterThan(300);
  }
});

test('works offline after the first visit', async ({ page, context }) => {
  await page.goto('');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('header h1')).toHaveText('Climbing Log');
  await expect(page.locator('.empty-state')).toBeVisible();
});

test('unusable saved data shows only the problem screen; Start fresh needs two taps', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('clog-e2e-seeded')) {
      localStorage.setItem('clog', '{oops');
      sessionStorage.setItem('clog-e2e-seeded', '1');
    }
  });
  await page.goto('');
  await expect(page.locator('#problemScreen')).toBeVisible();
  await expect(page.locator('#problemList')).toContainText('not valid JSON');
  await expect(page.locator('#mainContent')).toBeHidden();
  await expect(page.locator('#newAttemptBtn')).toBeHidden();

  const startFresh = page.locator('#startFreshBtn');
  await startFresh.click();
  await expect(startFresh).toHaveText('Tap again to delete saved data');
  await startFresh.click();
  await expect(page.locator('#problemScreen')).toBeHidden();
  await expect(page.locator('.empty-state')).toBeVisible();
});
