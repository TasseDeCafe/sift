// Capture the actual release UI with synthetic settings and no browsing data.
import { chromium, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
const dir = resolve('build/chrome-mv3-release');
const target = resolve('build/store');
await mkdir(target, { recursive: true });
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
});
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent('serviceworker', { timeout: 10000 }));
  const page = await context.newPage();
  await page.goto('chrome-extension://' + worker.url().split('/')[2] + '/options.html');
  await expect(page.getByLabel('Topics to keep')).toHaveValue('');
  await expect(page.getByLabel('Muted phrases')).toHaveValue('');
  await expect(page.getByLabel('What is worth reading?')).toHaveValue('');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: target + '/01-limits.png' });
  await page
    .getByLabel('Topics to keep')
    .fill('astronomy, engineering, climbing, ecology, photography');
  await page.getByLabel('Muted phrases').fill('giveaway, limited time offer, follow for more');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page
    .getByRole('heading', { name: 'Content filters' })
    .evaluate((el) => scrollBy(0, el.getBoundingClientRect().top - 135));
  await page.screenshot({ path: target + '/02-filters.png' });
} finally {
  await context.close();
}
