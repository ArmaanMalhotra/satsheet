import { expect, test } from '@playwright/test';

test('a new link starts from the chosen band', async ({ page }) => {
  await page.goto('/#/links');
  await page.getByTestId('add-link').click();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-links.png` });
  await page.getByTestId('add-link-x-down').click();
  await expect(page.getByText('X-band downlink').first()).toBeVisible();
  await expect(page.locator('input').filter({ visible: true }).and(page.locator('[value="xband_downlink"], [value="8200"]')).first()).toBeVisible();
});
