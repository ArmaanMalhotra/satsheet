import { test, expect, type Page } from '@playwright/test';

async function freshStart(page: Page, hash = '') {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('satsheet.bannerDismissed', '1');
  });
  await page.goto('/' + (hash ? `#/${hash}` : ''));
  await page.reload();
  await expect(page.getByTestId('project-name')).toHaveValue(/Demo 3U CubeSat/);
}

test('keyboard shortcut overlay and page help', async ({ page }) => {
  await freshStart(page, 'tree');
  await page.locator('body').press('?');
  await expect(page.getByTestId('shortcuts-overlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('shortcuts-overlay')).toHaveCount(0);
  await page.getByTestId('page-help').click();
  await expect(page.getByTestId('page-help-panel')).toContainText('Product tree');
});

test('inspector shows what a component impacts', async ({ page }) => {
  await freshStart(page, 'tree');
  await page.getByTestId('row-battery').locator('td').first().click();
  await expect(page.getByTestId('insp-used-by')).toContainText('SYS-001');
});

test('thermal page renders hot and cold cases', async ({ page }) => {
  await freshStart(page, 'thermal');
  const enable = page.getByTestId('thermal-enable');
  if (await enable.count()) await enable.click();
  await expect(page.getByTestId('thermal-hot')).toContainText(/\d/);
  await expect(page.getByTestId('thermal-cold')).toContainText(/\d/);
  await expect(page.getByTestId('thermal-chart')).toBeVisible();
});

test('freeze baseline, change battery, compare shows the delta', async ({ page }) => {
  await freshStart(page, 'baselines');
  await page.getByTestId('baseline-name').fill('PDR');
  await page.getByTestId('freeze-baseline').click();
  await expect(page.getByTestId('baseline-row')).toHaveCount(1);

  await page.getByTestId('nav-tree').click();
  await page.getByTestId('cell-battery-mass.own').click();
  await page.keyboard.type('2 kg');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('cell-battery-mass.own')).toContainText('2.000');

  await page.getByTestId('nav-baselines').click();
  const massRow = page.locator('[data-testid=metric-delta-row][data-ref*="system.mass"]').first();
  await expect(massRow).toBeVisible();
  await expect(page.getByTestId('req-change-row').first()).toContainText('SYS-001');
});

test('trade study runs, shades the feasible region and optimises', async ({ page }) => {
  await freshStart(page, 'trades');
  await page.getByTestId('example-study').click();
  await expect(page.getByTestId('trade-chart')).toBeVisible();
  await expect(page.getByTestId('trade-row').first()).toBeVisible();
  expect(await page.getByTestId('feasible-region').count()).toBeGreaterThan(0);
  await page.getByTestId('optimise').click();
  await expect(page.getByTestId('optimise-result')).toBeVisible();
});

test('catalogue swap shows an impact preview', async ({ page }) => {
  await freshStart(page, 'tree');
  await page.getByTestId('row-battery').locator('td').first().click();
  await page.getByTestId('tree-catalog-swap').click();
  const card = page.getByTestId('catalog-item').first();
  await expect(card).toBeVisible();
  await page.getByTestId('catalog-swap').first().click();
  await expect(page.getByTestId('impact-preview')).toBeVisible();
  await page.getByTestId('impact-confirm').click();
  await expect(page.getByTestId('impact-preview')).toHaveCount(0);
});
