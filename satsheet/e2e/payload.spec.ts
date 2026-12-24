import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

async function start(page: Page, sample?: RegExp) {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('satsheet.bannerDismissed', '1');
  });
  await page.goto('/#/payload');
  await page.reload();
  if (sample) {
    await page.getByTestId('file-menu').click();
    await page.getByRole('menuitem', { name: sample }).or(page.getByText(sample)).first().click();
    const ok = page.getByTestId('confirm-ok');
    if (await ok.count()) await ok.click();
    await page.getByTestId('nav-payload').click();
  }
}

test('new imaging payload: example, geometry, NOAA workings and privacy note', async ({ page }) => {
  await start(page);
  await expect(page.getByTestId('payload-privacy')).toContainText('sends none of this anywhere');
  await page.getByTestId('payload-example').click();
  await expect(page.getByTestId('payload-gsd')).toContainText(/\d.* m/);
  await expect(page.getByTestId('payload-net-required')).toContainText('are required for each band');
  await page.getByTestId('noaa-net:band_green').locator('summary').click();
  await expect(page.getByTestId('noaa-net:band_green')).toContainText('not independently validated');
  // Clearing one input removes the result and says why.
  await page.getByTestId('payload-in-focalLength').fill('');
  await page.getByTestId('payload-in-focalLength').press('Enter');
  await expect(page.getByTestId('payload-gsd')).toHaveText('—');
  await expect(page.getByTestId('noaa-gsd')).toContainText('Focal length is not set');
});

test('6U demo: GSD drives PL-001, and the data budget changes only on click and undoes', async ({ page }) => {
  await start(page, /6U Earth-observation/);
  await expect(page.getByTestId('payload-gsd')).toContainText('5.0');
  const state = page.getByTestId('payload-budget-state');
  await expect(state).toContainText('60 Mbit/s');
  await page.getByTestId('payload-in-compression').fill('3');
  await page.getByTestId('payload-in-compression').press('Enter');
  await expect(page.getByTestId('payload-rate')).toContainText('90');
  await expect(state).toContainText('60 Mbit/s');
  await page.getByTestId('payload-use-in-budget').click();
  await expect(state).toContainText('the same as this page');
  await page.getByTestId('undo').click();
  await expect(state).toContainText('60 Mbit/s');

  await page.getByTestId('payload-in-focalLength').fill('300 mm');
  await page.getByTestId('payload-in-focalLength').press('Enter');
  await expect(page.getByTestId('payload-gsd')).toContainText('10.');
  await page.getByTestId('nav-requirements').click();
  await expect(page.getByText('PL-001').first()).toBeVisible();
  await expect(page.locator('tr', { hasText: 'PL-001' }).locator('[data-status=fail]').first()).toBeVisible();
});

test('PDF export of a project with an imaging payload downloads', async ({ page }) => {
  await start(page, /6U Earth-observation/);
  await page.getByTestId('export-menu').click();
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByText('PDF design-review pack').click()]);
  expect(readFileSync(await d.path()).length).toBeGreaterThan(20_000);
});
