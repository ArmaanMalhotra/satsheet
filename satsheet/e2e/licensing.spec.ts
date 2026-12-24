import { test, expect, type Page } from '@playwright/test';

async function open(page: Page, sample?: string) {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('satsheet.bannerDismissed', '1');
  });
  await page.goto('/#/licensing');
  await page.reload();
  await expect(page.getByTestId('project-name')).toHaveValue(/Demo 3U CubeSat/);
  if (sample) {
    await page.getByTestId('file-menu').click();
    await page.getByTestId(`menu-sample-${sample}`).click();
    await page.getByTestId('nav-licensing').click();
  }
  await expect(page.getByTestId('licensing-page')).toBeVisible();
}

test('6U: PFD limit is broken on S-band, and a wider emission fixes it', async ({ page }) => {
  await open(page, 'demo-6u-eo');
  await expect(page.getByTestId('legal-note')).toContainText('not legal advice');
  await expect(page.getByTestId('pfd-state-xband_downlink')).toHaveAttribute('data-state', 'pass');
  await expect(page.getByTestId('pfd-state-sband_downlink')).toHaveAttribute('data-state', 'fail');
  await page.getByTestId('pfd-row-sband_downlink').click();
  await expect(page.getByTestId('pfd-remedy')).toContainText('Over the limit by 9.');
  await expect(page.getByTestId('pfd-chart')).toBeVisible();
  const bw = page.getByTestId('pfd-bandwidth');
  await bw.fill('2000');
  await bw.press('Enter');
  await expect(page.getByTestId('pfd-state-sband_downlink')).toHaveAttribute('data-state', 'pass');
  await bw.fill('');
  await bw.press('Enter');
  await expect(page.getByTestId('pfd-state-sband_downlink')).toHaveAttribute('data-state', 'needs-input');
});

test('disposal, casualty and DAS inputs drive the results', async ({ page }) => {
  await open(page, 'demo-6u-eo');
  await expect(page.getByTestId('disposal-state')).toHaveAttribute('data-state', 'pass');
  await page.getByTestId('lic-perigee').fill('');
  await page.getByTestId('lic-perigee').press('Enter');
  await expect(page.getByTestId('disposal-state')).toHaveAttribute('data-state', 'fail'); // drag alone takes over 5 years
  await expect(page.getByTestId('large-state')).toHaveAttribute('data-state', 'needs-input');
  await page.getByTestId('das-large').fill('0.0002');
  await page.getByTestId('das-large').press('Enter');
  await expect(page.getByTestId('large-state')).toHaveAttribute('data-state', 'pass');
  await page.getByTestId('das-casualty').fill('0.0003');
  await page.getByTestId('das-casualty').press('Enter');
  await expect(page.getByTestId('casualty-state')).toHaveAttribute('data-state', 'fail');
});

test('FCC checklists appear only when the FCC has a say; both versions are labelled', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('filing-fcc-97')).toContainText('Probably applies');
  await expect(page.getByTestId('checklist-state')).toHaveAttribute('data-state', 'needs-input');
  await page.getByTestId('item-marker').getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByTestId('item-marker').locator('[data-state]')).toHaveAttribute('data-state', 'pass');
  await page.getByTestId('tab-fcc-100.111').click();
  await expect(page.getByTestId('part100-note')).toContainText('not in effect');
  await page.getByTestId('lic-admin').selectOption('uk');
  await expect(page.getByTestId('checklist')).toHaveCount(0);
  await expect(page.getByTestId('filing-uk-ofcom')).toContainText('Check with the regulator');
  await expect(page.getByTestId('disposal-table').locator('tr.sel')).toContainText('UK CAA');
  await page.getByTestId('lic-admin').selectOption('');
  await expect(page.getByTestId('disposal-state')).not.toHaveAttribute('data-state', 'pass');
});

test('annex downloads as PDF and Excel', async ({ page }) => {
  await open(page, 'demo-6u-eo');
  for (const kind of ['pdf', 'xlsx']) {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId(`annex-${kind}`).click()]);
    expect(dl.suggestedFilename()).toMatch(new RegExp(`licensing-annex.*\\.${kind}$`));
  }
});
