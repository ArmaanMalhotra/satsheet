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
  // Requirements respond to the sweep: an undersized battery fails more checks than a large one.
  const failAt = async (i: number) => Number(await page.getByTestId('trade-row').nth(i).evaluate((tr) => tr.children[tr.children.length - 2].textContent?.trim()));
  const rows = await page.getByTestId('trade-row').count();
  expect(await failAt(0)).toBeGreaterThan(await failAt(rows - 1));
  // The green band appears whenever some point passes every requirement.
  if ((await failAt(rows - 1)) === 0) await expect(page.getByTestId('feasible-region').first()).toBeAttached();
  await page.getByTestId('optimise').click();
  await expect(page.getByTestId('optimise-result')).toBeVisible();
});

test('catalogue swap shows an impact preview', async ({ page }) => {
  await freshStart(page, 'tree');
  await page.getByTestId('row-battery').locator('td').first().click();
  await page.getByTestId('tree-catalog-swap').click();
  const card = page.getByTestId('catalog-item').first();
  await expect(card).toBeVisible();
  await card.click();
  await page.getByTestId('catalog-swap').first().click();
  await expect(page.getByTestId('impact-preview')).toBeVisible();
  await page.getByTestId('impact-confirm').click();
  await expect(page.getByTestId('impact-preview')).toHaveCount(0);
});

test('CSV/Excel import wizard builds a product tree', async ({ page }) => {
  await freshStart(page, 'import');
  await page.getByTestId('import-example').click();
  await expect(page.getByTestId('import-mapping')).toBeVisible();
  await page.getByTestId('import-next-preview').click();
  await expect(page.getByTestId('import-preview')).toBeVisible();
  await page.getByTestId('import-next-dest').click();
  await page.locator('label:has-text("New project")').click();
  await page.getByTestId('import-new-project').click();
  await expect(page).toHaveURL(/#\/tree/);
  await expect(page.getByTestId('project-name')).toHaveValue(/example-budget/);
  expect(await page.locator('[data-testid^="row-"]').count()).toBeGreaterThan(10);
});

test('example review packs are linked from the Export page', async ({ page }) => {
  await freshStart(page, 'export');
  const link = page.getByTestId('example-report-link').first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute('href');
  expect(href).toMatch(/^\.\/examples\/.+\.pdf$/);
  const res = await page.request.get(href!.replace(/^\./, ''));
  expect(res.ok()).toBe(true);
  expect(res.headers()['content-type']).not.toContain('text/html');
});
