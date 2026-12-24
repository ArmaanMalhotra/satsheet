import { expect, test } from '@playwright/test';

test('battery capacity can come from the parts tree', async ({ page }) => {
  await page.goto('/#/power');
  await page.getByTestId('battery-link').click();
  await expect(page.getByTestId('battery-source')).toContainText('From the parts tree: Battery pack');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-power.png`, fullPage: true });
  await page.goto('/#/tree');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-tree.png` });
});
