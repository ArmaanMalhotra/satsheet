/** Work must survive: second tabs, reloads, replaced projects, full storage and damaged data. */
import { test, expect, type Page } from '@playwright/test';

const KEY = 'satsheet.project.v1';

async function freshStart(page: Page, hash = '') {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('satsheet.bannerDismissed', '1');
  });
  await page.goto('about:blank');
  await page.goto('/' + (hash ? `#/${hash}` : ''));
  await expect(page.getByTestId('project-name')).toHaveValue(/Demo 3U CubeSat/);
}

async function rename(page: Page, name: string) {
  await page.getByTestId('project-name').fill(name);
  await page.getByTestId('project-name').press('Enter');
}

test('an edit made just before a reload is kept, even while still typing', async ({ page }) => {
  await freshStart(page, 'tree');
  await rename(page, 'Quick edit');
  await page.getByTestId('cell-battery-mass.own').click();
  await page.keyboard.type('321 g'); // no Enter
  await page.reload();
  await expect(page.getByTestId('project-name')).toHaveValue('Quick edit');
  await expect(page.getByTestId('cell-battery-mass.own')).toContainText('0.321');
});

test('two tabs on one project follow each other instead of overwriting', async ({ page, context }) => {
  await freshStart(page, 'parameters');
  await rename(page, 'Shared');
  await expect(page.getByTestId('save-state')).toContainText('Saved');
  const b = await context.newPage();
  await b.goto('/#/parameters');
  await rename(page, 'Renamed in A');
  await expect(b.getByTestId('project-name')).toHaveValue('Renamed in A');
  await b.getByTestId('add-parameter').click();
  await expect(page.locator('input[value="New parameter"]')).toHaveCount(1);
  await expect(page.getByTestId('project-name')).toHaveValue('Renamed in A');
});

test('two tabs on different projects each get their own back', async ({ page, context }) => {
  await freshStart(page);
  await rename(page, 'Project A');
  await expect(page.getByTestId('save-state')).toContainText('Saved');
  const b = await context.newPage();
  await b.goto('/');
  await b.getByTestId('file-menu').click();
  await b.getByTestId('menu-new-blank').click();
  await rename(b, 'Project B');
  await expect(b.getByTestId('save-state')).toContainText('Saved');
  await expect(page.getByTestId('project-name')).toHaveValue('Project A');
  await page.reload();
  await expect(page.getByTestId('project-name')).toHaveValue('Project A');
  await rename(page, 'Project A2');
  // The save must keep B itself, not rely on tab B writing it again when it closes.
  await expect.poll(() => page.evaluate(() => `${JSON.parse(localStorage.getItem('satsheet.project.v1')!).name} / ${localStorage.getItem('satsheet.recent.v1')?.includes('Project B')}`)).toBe('Project A2 / true');
  await b.reload();
  await expect(b.getByTestId('project-name')).toHaveValue('Project B');
});

test('starting a new project keeps the old one under Recent projects', async ({ page }) => {
  await freshStart(page, 'tree');
  await rename(page, 'Months of work');
  await page.getByTestId('file-menu').click();
  await page.getByTestId('menu-new-blank').click();
  await expect(page.getByTestId('project-name')).toHaveValue('Untitled spacecraft');
  await page.reload();
  await page.getByTestId('file-menu').click();
  await page.getByTestId('menu-recent').filter({ hasText: 'Months of work' }).click();
  await expect(page.getByTestId('project-name')).toHaveValue('Months of work');
});

test('says so when browser storage is full', async ({ page }) => {
  await freshStart(page, 'parameters');
  await page.evaluate(() => {
    for (let size = 1 << 18; size > 64; size >>= 1) {
      try {
        for (let i = 0; ; i++) localStorage.setItem(`fill-${size}-${i}`, 'x'.repeat(size));
      } catch {
        /* full at this size */
      }
    }
  });
  await page.getByTestId('add-parameter').click();
  await expect(page.getByTestId('storage-notice')).toContainText('not being saved');
  await expect(page.getByTestId('save-state')).toContainText('Not saved');
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('fill-')).forEach((k) => localStorage.removeItem(k)));
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('storage-notice')).toHaveCount(0);
});

test('damaged storage is set aside, not overwritten; an older project is repaired', async ({ page }) => {
  await freshStart(page);
  await rename(page, 'Damaged');
  await expect(page.getByTestId('save-state')).toContainText('Saved');
  await page.evaluate((k) => localStorage.setItem(k, localStorage.getItem(k)!.slice(0, 4000)), KEY);
  await page.reload();
  await expect(page.getByTestId('storage-notice')).toContainText('could not be opened');
  await rename(page, 'Something else');
  await page.reload();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download the original data' }).click();
  expect((await dl).suggestedFilename()).toMatch(/recovered/);

  await page.evaluate((k) => {
    const p = JSON.parse(localStorage.getItem(k)!);
    delete p.links;
    delete p.power;
    localStorage.setItem(k, JSON.stringify(p));
  }, KEY);
  await page.reload();
  await expect(page.getByTestId('project-name')).toHaveValue('Something else');
  await expect(page.getByTestId('kpi-mass-value')).toContainText(/\d/);
});

test('Enter on Cancel in a delete dialog cancels', async ({ page }) => {
  await freshStart(page, 'requirements');
  const rows = page.locator('.req-row');
  await expect(rows.first()).toBeVisible();
  const n = await rows.count();
  await rows.first().click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Cancel' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  await expect(rows).toHaveCount(n);
});

test('Enter keeps a rate exactly as typed instead of the highlighted suggestion', async ({ page }) => {
  await freshStart(page, 'tree');
  await page.getByRole('button', { name: 'Data rate' }).click();
  await page.getByTestId('cell-obc-data_rate.safe').click();
  for (const [typed, shown] of [
    ['9600 bit/s', '9.6'],
    ['90 Mbit/s', '90000'],
  ]) {
    await page.keyboard.type(typed);
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowUp');
    await expect(page.getByTestId('cell-obc-data_rate.safe')).toContainText(shown);
  }
});

test('a typo in a value is reported as an incomplete budget, not a pass', async ({ page }) => {
  await freshStart(page, 'tree');
  await page.getByTestId('cell-battery-mass.own').click();
  await page.keyboard.type('310 kgs');
  await page.keyboard.press('Enter');
  await page.getByTestId('nav-overview').click();
  await expect(page.getByTestId('kpi-mass')).toContainText('Incomplete');
});
