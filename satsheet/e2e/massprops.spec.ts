import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';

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
const pasteInto = (page: Page, testId: string, text: string) =>
  page.getByTestId(testId).evaluate((el, t) => {
    const d = new DataTransfer();
    d.setData('text', t);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  }, text);
const pill = (page: Page, id: string) => page.getByTestId(`mp-finding-${id}`).locator('[data-status]');

test('demo: labelled illustrative, results shown, both layouts drawn', async ({ page }) => {
  await freshStart(page, 'massprops');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mass properties & pointing');
  await expect(page.getByTestId('mp-layout-note')).toContainText('Illustrative');
  await expect(page.getByTestId('mp-kpi-cg')).toContainText('0.9, −0.3, −4.9');
  await expect(pill(page, 'cg_cds')).toHaveAttribute('data-status', 'pass');
  await expect(page.getByTestId('mp-detumble')).toContainText(/\d/);
  await expect(page.getByTestId('mp-pointing-result')).toContainText('3.59 deg');
  expect(await page.getByTestId('mp-body').count()).toBeGreaterThan(40);
  await page.getByTestId('mp-deployed').click();
  await expect(page.getByTestId('mp-solar_deploy-1-x')).toHaveValue('93');
  await expect(page.getByTestId('mp-battery-1-z')).toHaveAttribute('placeholder', '-78');
});

test('removing a position makes the CG provisional and the requirement stops passing', async ({ page }) => {
  await freshStart(page, 'massprops');
  for (const a of ['x', 'y', 'z']) {
    await page.getByTestId(`mp-battery-1-${a}`).fill('');
    await page.getByTestId(`mp-battery-1-${a}`).press('Enter');
  }
  await expect(page.getByTestId('mp-kpi-cg')).toContainText('Provisional: 11.6 % of the mass has no position');
  await expect(pill(page, 'coverage')).toHaveAttribute('data-status', 'unchecked');
  await expect(pill(page, 'cg_cds')).toHaveAttribute('data-status', 'unchecked');
  await expect(page.getByTestId('mp-provisional')).toBeVisible();
  await page.getByTestId('nav-requirements').click();
  const row = page.locator('tr, [data-testid^=req-]').filter({ hasText: 'MEC-001' }).first();
  await expect(row.locator('[data-status]').first()).toHaveAttribute('data-status', 'error');
});

test('a mass change moves the CG; out of limits fails; undo restores', async ({ page }) => {
  await freshStart(page, 'massprops');
  await expect(page.getByTestId('mp-kpi-cg')).toContainText('−4.9');
  await page.getByTestId('nav-tree').click();
  await page.getByTestId('cell-battery-mass.own').click();
  await page.keyboard.type('800 g');
  await page.keyboard.press('Enter');
  await page.getByTestId('nav-massprops').click();
  await expect(page.getByTestId('mp-kpi-cg')).not.toContainText('−4.9');
  // Out of limits in Z: 5 m away.
  await page.getByTestId('mp-battery-1-z').fill('5 m');
  await page.getByTestId('mp-battery-1-z').press('Enter');
  await expect(pill(page, 'cg_cds')).toHaveAttribute('data-status', 'fail');
  await page.getByRole('button', { name: /undo/i }).first().click();
  await expect(page.getByTestId('mp-battery-1-z')).toHaveValue('-78');
  await expect(pill(page, 'cg_cds')).toHaveAttribute('data-status', 'pass');
});

test('paste: named table with a header and an unknown row, then a block of cells', async ({ page }) => {
  await freshStart(page, 'massprops');
  await page.getByTestId('mp-paste-open').click();
  await page.getByLabel('Pasted layout table').fill('Component\tX (cm)\tY (cm)\tZ (cm)\nBattery pack 38.5 Wh (2s2p Li-ion)\t1\t2\t-3\nFlux capacitor\t0\t0\t0');
  await expect(page.getByTestId('mp-paste-problems')).toContainText('no component with this name');
  await page.getByTestId('mp-paste-apply').click();
  await expect(page.getByTestId('mp-battery-1-x')).toHaveValue('1 cm');
  await pasteInto(page, 'mp-battery-1-x', '5\t6\t7\n8\t9\t10\n');
  await expect(page.getByTestId('mp-battery-1-z')).toHaveValue('7');
  await expect(page.getByTestId('mp-pcdu-1-x')).toHaveValue('8');
  // Enter moves down the column.
  await page.getByTestId('mp-battery-1-x').click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('mp-pcdu-1-x')).toBeFocused();
});

test('own deployer limit and pointing source without a value stay unchecked', async ({ page }) => {
  await freshStart(page, 'massprops');
  await page.getByTestId('mp-add-limit').click();
  await expect(page.getByTestId('mp-limits')).toContainText('no limits entered');
  const max = page.getByLabel('Deployer From Z axis, max');
  await max.fill('0.1');
  await max.press('Enter');
  await expect(page.getByTestId('mp-findings')).toContainText('From Z axis 0.9 mm (allowed up to 0.1 mm)');
  await page.getByTestId('mp-add-source').click();
  await expect(pill(page, 'pointing')).toHaveAttribute('data-status', 'unchecked');
});

test('blank project: start a layout from nothing, nothing passes until parts are placed', async ({ page }) => {
  await freshStart(page, 'tree');
  await page.getByTestId('file-menu').click();
  await page.getByTestId('menu-new-blank').click();
  const confirm = page.getByRole('dialog').getByRole('button').last();
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(page.getByTestId('project-name')).toHaveValue('Untitled spacecraft');
  await page.getByTestId('nav-massprops').click();
  await page.getByTestId('massprops-enable').click();
  await expect(page.getByTestId('mp-grid')).toContainText('No component has a mass yet');
  await expect(page.locator('.mp [data-status=pass]')).toHaveCount(0);
  await page.getByTestId('nav-tree').click();
  await page.getByTestId('cell-spacecraft-mass.own').click();
  await page.keyboard.type('2 kg');
  await page.keyboard.press('Enter');
  await page.getByTestId('nav-massprops').click();
  await expect(page.getByTestId('mp-finding-coverage')).toContainText('100.0 % of the mass has no position');
  await page.getByTestId('mp-form-factor').selectOption('1U');
  await expect(pill(page, 'cg_cds')).toHaveAttribute('data-status', 'unchecked');
  for (const [a, v] of [['x', '3'], ['y', '0'], ['z', '1 cm']]) {
    await page.getByTestId(`mp-spacecraft-1-${a}`).fill(v);
    await page.getByTestId(`mp-spacecraft-1-${a}`).press('Enter');
  }
  await expect(page.getByTestId('mp-kpi-cg')).toContainText('3.0, 0.0, 10.0');
  await expect(pill(page, 'cg_cds')).toHaveAttribute('data-status', 'pass');
  await page.getByTestId('mp-rest-points').click();
  await expect(page.getByTestId('mp-provisional')).toHaveCount(0);
});

test('exports still download with the new sections', async ({ page }) => {
  await freshStart(page, 'export');
  const dl = page.waitForEvent('download', { timeout: 30_000 });
  await page.getByTestId('export-pdf').click();
  expect(fs.statSync((await (await dl).path())!).size).toBeGreaterThan(20_000);
});
