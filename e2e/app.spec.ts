import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/** A made-up clog 0.2.0 backup: 3 sessions (boulder, mixed boulder+kilter, route). Not real data. */
const BACKUP = fileURLToPath(new URL('./fixtures/backup.json', import.meta.url));

async function importBackup(page: Page) {
  page.on('dialog', (dialog) => dialog.accept());
  await page.locator('#openMenuBtn').click();
  await page.locator('#importFileInput').setInputFiles(BACKUP);
  await expect(page.locator('.session-row')).toHaveCount(3);
}

test('starts empty, starts a session, logs an attempt with a tag, and smart-launches back into it on reload', async ({
  page,
}) => {
  await page.goto('');
  await expect(page.locator('.empty-state')).toBeVisible();
  await expect(page.locator('#problemScreen')).toBeHidden();

  // Tap + (New session) -> opens Session screen in draft mode with details expanded
  await page.locator('#newSessionBtn').click();
  await expect(page.locator('#sessionScreen')).toBeVisible();
  await expect(page.locator('#newAttemptBtn')).toBeDisabled();

  await page.locator('#sessionLocationInput').fill('Demo Gym');
  await expect(page.locator('#newAttemptBtn')).toBeEnabled();

  // Tap + (New attempt) -> opens AttemptSheet from the top
  await page.locator('#newAttemptBtn').click();
  const sheet = page.locator('#attemptSheet .modal-sheet');
  await expect(sheet).toBeVisible();
  await page.locator('#field-grade').fill('6a');
  await page.locator('#tagsInput').fill('Crimp');
  await page.locator('#newTagChips .new-tag-chip').click();
  await page.locator('#outcomeChips .chip', { hasText: 'send' }).click();

  await expect(page.locator('#attemptSheet')).not.toHaveClass(/active/);
  await expect(page.locator('.attempt-card')).toHaveCount(1);
  await expect(page.locator('.attempt-card')).toContainText('6a');
  await expect(page.locator('.attempt-card')).toContainText('crimp');
  // Active session shows 2D Live Session Compass with active halo marker and 4-row block hints
  await expect(page.locator('#sessionCompassSvg')).toBeVisible();
  await expect(page.locator('.compass-now-halo')).toBeVisible();
  await expect(page.locator('#blockHints .block-hint-row')).toHaveCount(4);

  // Smart launch: reloading while the session is active reopens directly on Session screen
  await page.reload();
  await expect(page.locator('#sessionScreen')).toBeVisible();
  await expect(page.locator('.attempt-card')).toContainText('send');
});

test('two windows (the installed app and a tab) keep each other’s attempts', async ({
  context,
}) => {
  const app = await context.newPage();
  await app.goto('');
  await app.locator('#newSessionBtn').click();
  await app.locator('#sessionLocationInput').fill('Demo Gym');

  const tab = await context.newPage();
  await tab.goto(''); // smart-launches into the active Demo Gym session
  await expect(tab.locator('#sessionScreen')).toBeVisible();

  async function logAttempt(page: Page, grade: string) {
    await page.locator('#newAttemptBtn').click();
    await page.locator('#field-grade').fill(grade);
    await page.locator('#outcomeChips .chip', { hasText: /^flash$/ }).click();
    await expect(page.locator('#attemptSheet')).not.toHaveClass(/active/);
  }

  await logAttempt(app, '6a');
  await expect(tab.locator('.attempt-card')).toHaveCount(1);
  await logAttempt(tab, '6b');
  await expect(app.locator('.attempt-card')).toHaveCount(2);
  await app.reload();
  await expect(app.locator('.attempt-card')).toHaveCount(2);
});

test('imports a backup: Home shows period graph & newest-first sessions, mixed session shows activity badges', async ({
  page,
}) => {
  await page.goto('');
  await importBackup(page);

  // Periodization graph (uncoupled Intensity & Zone-Stacked Volume + Window Volume Split) and newest-first sessions on Home
  await expect(page.locator('#periodGraphSvg')).toBeVisible();
  await expect(page.locator('.svg-zone-band')).toHaveCount(4);
  await expect(page.locator('.svg-intensity-dot')).toHaveCount(3);
  await expect(page.locator('.svg-volume-bar')).toHaveCount(3);
  await expect(page.locator('#windowVolumeSplit')).toBeVisible();
  const rows = page.locator('.session-row');
  await expect(rows.nth(0)).toContainText('Crag Hall');
  await expect(rows.nth(0)).toContainText('easy');
  await expect(rows.nth(1)).toContainText('Home Wall');
  await expect(rows.nth(2)).toContainText('Demo Gym');

  // Open mixed boulder+kilter session (Home Wall): completed session shows compass with inline grades, no live hints
  await rows.nth(1).click();
  await expect(page.locator('#sessionScreen')).toBeVisible();
  await expect(page.locator('#sessionCompassSvg')).toBeVisible();
  await expect(page.locator('.compass-box-grade')).toHaveCount(4);
  await expect(page.locator('#blockHints')).toHaveCount(0);
  await expect(page.locator('.attempt-card')).toHaveCount(4);
  await expect(page.locator('.activity-badge')).toHaveCount(4);

  // Back to Home and open single-activity session (Demo Gym): starts at top of page even if Home was scrolled
  await page.locator('#backToHomeBtn').click();
  await page.setViewportSize({ width: 393, height: 500 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await rows.nth(2).click();
  await expect(page.locator('#sessionScreen')).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator('.attempt-card')).toHaveCount(6);
  await expect(page.locator('.activity-badge')).toHaveCount(0);
});

test('browser back (swipe back) returns from Session to Home instead of leaving the app', async ({
  page,
}) => {
  await page.goto('');
  await importBackup(page);
  const homeUrl = page.url();

  // Home -> existing session -> open AttemptSheet -> swipe back closes sheet, next swipe back returns Home
  await page.locator('.session-row').first().click();
  await expect(page.locator('#sessionScreen')).toBeVisible();
  await page.locator('#newAttemptBtn').click();
  await expect(page.locator('#attemptSheet')).toHaveClass(/active/);
  await page.goBack();
  await expect(page.locator('#attemptSheet')).not.toHaveClass(/active/);
  await expect(page.locator('#sessionScreen')).toBeVisible();
  await page.goBack();
  expect(page.url()).toBe(homeUrl);
  await expect(page.locator('#homeScreen')).toBeVisible();
  await expect(page.locator('#sessionScreen')).toBeHidden();

  // Home -> new session -> browser back returns to Home
  await page.locator('#newSessionBtn').click();
  await expect(page.locator('#sessionScreen')).toBeVisible();
  await page.goBack();
  expect(page.url()).toBe(homeUrl);
  await expect(page.locator('#homeScreen')).toBeVisible();

  // Home -> session -> in-app Back pops the session entry from history
  await page.locator('.session-row').first().click();
  await expect(page.locator('#sessionScreen')).toBeVisible();
  await page.locator('#backToHomeBtn').click();
  await expect(page.locator('#homeScreen')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.history.state))
    .toEqual({
      clogScreen: 'home',
    });
});

test('layout on a phone: sheet at the top, one-line chip rows that scroll', async ({ page }) => {
  await page.goto('');
  await importBackup(page);
  // Open Demo Gym (has 8 distinct tags across its attempts)
  await page.locator('.session-row').nth(2).click();
  await page.locator('#newAttemptBtn').click();

  for (const input of await page.locator('#attemptSheet input[type="text"]').all()) {
    await expect(input).toHaveJSProperty('enterKeyHint', 'done');
  }
  const box = await page.locator('#attemptSheet .modal-sheet').boundingBox();
  expect(box!.y).toBeLessThan(10); // opens from the top

  const row = page.locator('#tagChips');
  await expect(row.locator('.chip-small')).toHaveCount(8);
  const tops = await row
    .locator('.chip-small')
    .evaluateAll((chips) => chips.map((c) => (c as HTMLElement).offsetTop));
  expect(new Set(tops).size).toBe(1);
  const widths = await row.evaluate((r) => ({ scroll: r.scrollWidth, client: r.clientWidth }));
  expect(widths.scroll).toBeGreaterThan(widths.client);
  await expect(row).toHaveClass(/scroll-fade-right/);

  const chip = await page.locator('#outcomeChips .chip').first().boundingBox();
  expect(chip!.height).toBeGreaterThanOrEqual(48);
  expect(chip!.width).toBeGreaterThanOrEqual(64);
});

test('same layout on every phone width (iPhone SE to Pro Max, Pixel 8a/9a)', async ({ page }) => {
  await page.goto('');
  await importBackup(page);
  for (const width of [375, 393, 412, 440]) {
    await page.setViewportSize({ width, height: 860 });
    // Home screen: full width, nothing sticks out sideways
    const app = await page.locator('.app-container').boundingBox();
    expect(app!.width, `${width}px`).toBe(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const homeFab = await page.locator('#newSessionBtn').boundingBox();
    expect(width - (homeFab!.x + homeFab!.width), `${width}px`).toBeCloseTo(20, 0);

    // Session screen + Attempt sheet
    await page.locator('.session-row').first().click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.locator('#newAttemptBtn').click();
    const sheet = await page.locator('#attemptSheet .modal-sheet').boundingBox();
    expect(sheet!.width, `${width}px`).toBe(width);
    for (const input of await page.locator('#attemptSheet input[type="text"]').all()) {
      const size = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(size).toBeGreaterThanOrEqual(16);
    }
    await page.locator('#closeAttemptSheetBtn').click();
    await page.locator('#backToHomeBtn').click();
  }
});

test('every app icon in the manifest and the page head loads', async ({ page, request }) => {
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
  await expect(page.locator('#newSessionBtn')).toBeHidden();

  const startFresh = page.locator('#startFreshBtn');
  await startFresh.click();
  await expect(startFresh).toHaveText('Tap again to delete saved data');
  await startFresh.click();
  await expect(page.locator('#problemScreen')).toBeHidden();
  await expect(page.locator('.empty-state')).toBeVisible();
});
