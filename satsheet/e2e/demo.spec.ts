import { expect, test } from '@playwright/test';

test('demo tour: "Swap the radio" replaces the radio instead of adding a part', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tour-swap').click();
  await expect(page.getByTestId('catalog-mode-swap')).toHaveClass(/\bon\b/);
  await expect(page.getByTestId('catalog-target').locator('option:checked')).toContainText('UHF transceiver');
  await page.getByTestId('catalog-item').filter({ hasText: 'UHF' }).first().click();
  await page.getByTestId('catalog-swap').first().click();
  await expect(page.getByTestId('impact-preview')).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the battery demo works and pages use the full width', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Fit a 2 kg battery' }).click();
    await expect(page.getByTestId('req-row-SYS-001').locator('[data-status]')).toHaveAttribute('data-status', 'fail');
    await page.getByRole('button', { name: 'Restore 310 g battery' }).click();
    await expect(page.getByTestId('req-row-SYS-001').locator('[data-status]')).toHaveAttribute('data-status', 'pass');
    await expect(page.getByTestId('nav-requirements')).toBeInViewport({ ratio: 1 }); // the strip follows the page
    for (const id of ['overview', 'power', 'orbit', 'trades', 'catalog', 'export']) {
      await page.getByTestId(`nav-${id}`).click();
      await expect(page.locator('.page h1')).toBeVisible();
      const main = await page.locator('.main').evaluate((m) => ({ width: m.clientWidth, extra: m.scrollWidth - m.clientWidth }));
      expect(main.width, id).toBeGreaterThan(370);
      expect(main.extra, id).toBeLessThanOrEqual(1);
    }
  });
});
