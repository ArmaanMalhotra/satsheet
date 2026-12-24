import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('export page hands the design to the simulator and to bench procedures', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-export').click();
  const scenario = page.getByTestId('export-basilisk');
  await expect(scenario).toBeEnabled();
  const [d] = await Promise.all([page.waitForEvent('download'), scenario.click()]);
  expect(JSON.parse(readFileSync(await d.path(), 'utf8')).spacecraft.loads.length).toBeGreaterThan(0);
  await expect(page.getByTestId('export-notes')).toContainText('Not simulated');
  const [w] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-weigh').click()]);
  expect(readFileSync(await w.path(), 'utf8')).toContain('- Measure:');
  await page.getByTestId('export-procedure').click();
  await expect(page.getByText('No requirement is marked for verification by test')).toBeVisible();
});
