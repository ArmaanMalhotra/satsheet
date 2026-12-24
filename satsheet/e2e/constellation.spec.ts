import { expect, test } from '@playwright/test';

const shot = async (page: import('@playwright/test').Page, n: string) => {
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${n}.png`, fullPage: true });
};

test('constellation: revisit, sizing, use the answer, undo', async ({ page }) => {
  await page.goto('/#/constellation');
  await shot(page, 'empty');
  await page.getByTestId('con-start').click();
  await expect(page.getByTestId('con-results')).toHaveAttribute('data-busy', 'false', { timeout: 30000 });

  // Radio coverage from latitudes, day and night.
  await page.getByTestId('con-points').selectOption('latitudes');
  await page.getByTestId('con-view').selectOption('elevation');
  await page.getByTestId('con-need').fill('6');
  await page.getByTestId('con-days').fill('3');
  await page.getByTestId('con-size').click();
  await expect(page.getByTestId('con-size-verdict')).toContainText('keep the longest gap to', { timeout: 60000 });
  await shot(page, 'sized');
  const use = page.locator('.con-meets button');
  await use.click();
  await expect(page.getByTestId('con-verdict')).toContainText('Meets', { timeout: 30000 });
  const total = await page.getByTestId('con-total').inputValue();

  // Winter nights: no number of satellites gives a daylight image every 6 h.
  await page.getByTestId('con-daylight').check();
  await page.getByTestId('con-size').click();
  await expect(page.getByTestId('con-size-verdict')).toContainText('No number of satellites', { timeout: 30000 });
  await expect(page.getByTestId('con-results')).toHaveAttribute('data-busy', 'false', { timeout: 30000 });
  await shot(page, 'night');

  // An impossible split is explained, and Undo brings the pattern back.
  await page.getByTestId('con-total').fill('7');
  await page.getByTestId('con-planes').fill('2');
  await expect(page.getByTestId('con-error')).toContainText('7 satellites cannot be shared equally between 2 planes');
  await page.getByTestId('con-planes').blur();
  await page.getByRole('button', { name: /undo/i }).first().click();
  await page.getByRole('button', { name: /undo/i }).first().click();
  await expect(page.getByTestId('con-total')).toHaveValue(total);
});
