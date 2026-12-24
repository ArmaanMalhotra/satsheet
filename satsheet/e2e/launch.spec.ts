import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('launch compliance: unknowns stay open, inputs flip rules, the table exports', async ({ page }) => {
  await page.goto('/#/launch');
  await page.getByTestId('launch-enable').click();
  await page.getByTestId('launch-guide-spacex-v11').check();
  const tx = page.getByTestId('launch-row-cds-14.1/tx');
  await expect(tx).toHaveAttribute('data-status', 'unchecked');
  await page.getByTestId('launch-transmitDelayMin').fill('30');
  await page.getByTestId('launch-transmitDelayMin').press('Enter');
  await expect(tx).toHaveAttribute('data-status', 'fail');
  await page.getByTestId('launch-transmitDelayMin').fill('45');
  await page.getByTestId('launch-transmitDelayMin').press('Enter');
  await expect(tx).toHaveAttribute('data-status', 'pass');
  await page.getByLabel('A remove-before-flight pin cuts all power').selectOption('yes');
  await expect(page.getByTestId('launch-row-cds-14.1/rbf')).toHaveAttribute('data-status', 'pass');
  await expect(page.getByTestId('launch-row-cds-14.1/mass')).toHaveAttribute('data-status', 'pass');
  await expect(page.getByTestId('launch-summary')).toContainText('unchecked');
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('launch-csv').click()]);
  expect(readFileSync(await d.path(), 'utf8')).toContain('"4.1.7.3"');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
});

test('launch compliance: the size comes from Mass & pointing, and a difference is shown', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load 6U EO demo' }).click();
  await page.goto('/#/launch');
  await expect(page.getByTestId('launch-start-form')).toHaveValue('6U');
  await page.getByTestId('launch-enable').click();
  await expect(page.getByTestId('launch-row-cds-14.1/mass')).toHaveAttribute('data-status', 'pass');
  await page.locator('#launch-form').selectOption('3U');
  await expect(page.getByTestId('launch-form-differs')).toContainText('6U');
});

test('launch compliance: a rejected entry does not keep the old pass', async ({ page }) => {
  await page.goto('/#/launch');
  await page.getByTestId('launch-enable').click();
  const tx = page.getByTestId('launch-row-cds-14.1/tx');
  const field = page.getByTestId('launch-transmitDelayMin');
  await field.fill('60');
  await field.press('Enter');
  await expect(tx).toHaveAttribute('data-status', 'pass');
  await field.fill('abc');
  await field.press('Enter');
  await expect(tx).toHaveAttribute('data-status', 'unchecked');
  await expect(field).toHaveValue('abc');
  await field.fill('45,5');
  await field.press('Enter');
  await expect(tx).toHaveAttribute('data-status', 'pass');
});
