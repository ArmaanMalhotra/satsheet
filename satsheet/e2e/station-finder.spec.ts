import { expect, test } from '@playwright/test';

test('ground-station finder: fills in the need, compares providers, adds a set to the project', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load 6U EO demo' }).click();
  await page.goto('/#/orbit');
  await page.getByTestId('finder-open').click();
  const need = await page.getByTestId('finder-min').inputValue();
  expect(Number(need)).toBeGreaterThan(0);
  await page.getByTestId('finder-gap').fill('3');
  await page.getByTestId('finder-run').click();
  const plans = page.getByTestId('finder-plans');
  await expect(plans).toBeVisible({ timeout: 30000 });
  await expect(plans.locator('tbody tr')).toHaveCount(6); // one row per provider; no mix row, because one site is enough
  if (process.env.SHOT) await page.getByTestId('station-finder').screenshot({ path: `${process.env.SHOT}.png` });
  await expect(plans.locator('tbody tr').first()).toHaveAttribute('data-meets', 'true');
  await page.getByTestId('finder-add-KSAT').click();
  await expect(page.getByText(/stations? added/)).toBeVisible();
  // Adding stations changes the inputs, so the old table is dropped; the stations now meet the need on their own.
  await page.getByTestId('finder-run').click();
  await expect(page.getByTestId('finder-verdict')).toContainText('enough', { timeout: 30000 });
});

test('ground-station finder: the elevation follows the link, another band is not counted, own stations can be replaced', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load 6U EO demo' }).click();
  await page.goto('/#/orbit');
  await page.getByTestId('finder-open').click();
  await expect(page.getByTestId('finder-el')).toHaveValue('10');
  await page.getByTestId('finder-el').fill('5');
  await expect(page.getByTestId('finder-el-note')).toContainText('worked out at 10°');
  await page.getByTestId('finder-el').fill('10');
  const used = page.getByLabel('Use for data budget');
  await page.getByTestId('finder-own').uncheck();
  await page.getByTestId('finder-band').selectOption('Ka');
  await expect(page.getByTestId('finder-band-differs')).toBeVisible();
  await page.getByTestId('finder-run').click();
  await page.getByTestId('finder-add-KSAT').click({ timeout: 30000 });
  await expect(page.getByText(/not counted in the data budget/).first()).toBeVisible();
  expect(await used.evaluateAll((x) => x.map((i) => (i as HTMLInputElement).checked)).then((x) => x.filter(Boolean).length)).toBe(3);
  await page.getByTestId('finder-band').selectOption('X');
  await page.getByTestId('finder-run').click();
  await page.getByTestId('finder-add-SSC').click({ timeout: 30000 });
  await expect(page.getByText(/counts only these stations/)).toBeVisible();
  await expect(used.first()).not.toBeChecked();
  await expect(used.last()).toBeChecked();
});
