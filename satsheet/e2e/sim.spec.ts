import { test, expect, type Page } from '@playwright/test';

async function openSim(page: Page, sample?: string) {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('satsheet.bannerDismissed', '1');
  });
  await page.reload();
  await expect(page.getByTestId('project-name')).toHaveValue(/Demo 3U CubeSat/);
  if (sample) {
    await page.getByTestId('file-menu').click();
    await page.getByTestId(`menu-sample-${sample}`).click();
    const confirm = page.locator('.dialog .btn-primary');
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
  }
  await page.getByTestId('nav-sim').click();
  await expect(page.getByTestId('sim-chart')).toBeVisible();
}
const pct = async (page: Page, id: string) => Number((await page.getByTestId(id).locator('.kpi-value').textContent())!.replace(/[^\d.]/g, ''));

test('simulation page: chart, findings, and reconciliation with the budget', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openSim(page, 'demo-6u-eo');
  await expect(page.getByTestId('sim-window')).toContainText('7 days');
  expect(await page.getByTestId('sim-eclipse').count()).toBeGreaterThan(90);
  expect(await page.getByTestId('sim-pass').count()).toBeGreaterThan(50);
  await expect(page.getByTestId('sim-findings').locator('[data-finding=battery]')).toHaveAttribute('data-level', /ok|fail/);
  await expect(page.getByTestId('sim-days').locator('tbody tr')).toHaveCount(7);
  const cap = page.getByTestId('sim-reconcile').locator('tr[data-key=capacity] td');
  expect(await cap.nth(1).textContent()).toBe(await cap.nth(3).textContent());

  // Zoom shows the mode band; hovering shows a readout.
  await page.getByTestId('sim-zoom-soc').click();
  await expect(page.getByTestId('sim-mode-band')).toBeVisible();
  const box = (await page.getByTestId('sim-chart').locator('svg').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 80);
  await expect(page.locator('.sim-tip')).toContainText('Battery charge');
  expect(errors).toEqual([]);
});

test('what-ifs change the result and can be reset', async ({ page }) => {
  await openSim(page, 'demo-6u-eo');
  const before = await pct(page, 'sim-min-soc');
  await page.getByTestId('sim-array-loss').fill('40');
  await expect(page.getByTestId('sim-whatif-on')).toBeVisible();
  await expect(page.getByTestId('sim-recovers').locator('.kpi-value')).toHaveText('No');
  expect(await pct(page, 'sim-min-soc')).toBeLessThan(before);
  await page.getByTestId('sim-reset').click();
  expect(await pct(page, 'sim-min-soc')).toBe(before);

  await page.getByTestId('sim-every-n').fill('2');
  await expect(page.getByTestId('sim-findings').locator('[data-finding=failures]')).toBeVisible();
  expect(await page.getByTestId('sim-pass-missed').count()).toBeGreaterThan(10);
  await page.getByTestId('sim-reset').click();

  await page.getByTestId('sim-safe-mode').selectOption({ label: 'Safe' });
  await page.getByTestId('sim-safe-for').fill('48');
  await expect(page.getByTestId('sim-findings').locator('[data-finding=after-event]')).toBeVisible();
  await page.getByTestId('sim-reset').click();

  await page.getByTestId('sim-station').selectOption({ index: 1 });
  await page.getByTestId('sim-out-for').fill('72');
  await expect(page.getByTestId('sim-findings').locator('[data-finding=failures]')).toBeVisible();
});

test('starting positions: worst of twelve, cleared when inputs change', async ({ page }) => {
  await openSim(page, 'demo-6u-eo');
  await page.getByTestId('sim-phases-run').click();
  await expect(page.getByTestId('sim-phases-verdict')).toContainText('All 12', { timeout: 30_000 });
  await page.getByTestId('sim-array-loss').fill('40');
  await expect(page.getByTestId('sim-phases-verdict')).toHaveCount(0);
  await page.getByTestId('sim-phases-run').click();
  await expect(page.getByTestId('sim-phases-verdict')).toContainText('12 of 12', { timeout: 30_000 });
});

test('a sim.* requirement can be added and goes red when the battery shrinks', async ({ page }) => {
  await openSim(page);
  await page.getByTestId('sim-add-req-min_soc').click();
  await expect(page.getByTestId('sim-add-req-min_soc')).toHaveText('Added');
  await page.getByTestId('nav-requirements').click();
  const status = page.getByTestId('req-row-SIM-001').locator('[data-status]');
  await expect(status).toHaveAttribute('data-status', /pass|warn/);
  await page.getByTestId('nav-power').click();
  const cap = page.getByLabel('Battery capacity');
  await cap.fill('15 Wh');
  await cap.press('Enter');
  await page.getByTestId('nav-requirements').click();
  await expect(status).toHaveAttribute('data-status', 'fail');
});

test('imaging can follow real target access, and the worst eclipse week is one click away', async ({ page }) => {
  await openSim(page, 'demo-6u-eo');
  await page.getByTestId('sim-placement-imaging').selectOption('targets');
  await expect(page.getByTestId('sim-findings').locator('[data-finding=storage]')).toContainText(/0\.\d %/);

  await openSim(page, 'estcube-1');
  await page.getByTestId('sim-worst-week').click();
  await expect(page.getByTestId('sim-window')).not.toContainText('2027-01-15');
  await expect(page.getByTestId('sim-findings').locator('[data-finding=season]')).toHaveCount(0);
});

test('a broken input shows the reason instead of numbers', async ({ page }) => {
  await openSim(page);
  await page.getByTestId('nav-power').click();
  const cap = page.getByLabel('Battery capacity');
  await cap.fill('15 kg');
  await cap.press('Enter');
  await page.getByTestId('nav-sim').click();
  await expect(page.getByTestId('sim-error')).toContainText(/Battery capacity/);
});
