import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';

async function freshStart(page: Page, hash = '') {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('satsheet.bannerDismissed', '1');
  });
  await page.goto('/' + (hash ? `#/${hash}` : ''));
  await page.reload();
  await expect(page.getByTestId('project-name')).toHaveValue(/Demo 3U CubeSat/);
}

function num(s: string | null): number {
  return Number((s ?? '').replace(/[^0-9.\-−]/g, '').replace('−', '-'));
}

test('app loads the 3U demo with the first-run banner', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId('project-name')).toHaveValue(/Demo 3U CubeSat/);
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await expect(page.getByTestId('kpi-mass-value')).toContainText(/\d/);
  await expect(page.getByTestId('recompute-time')).toContainText('Recomputed in');
  await page.getByTestId('dismiss-banner').click();
  await expect(page.getByTestId('demo-banner')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('editing battery mass updates the spacecraft total and flips a requirement', async ({ page }) => {
  await freshStart(page, 'tree');
  const before = num(await page.locator('.tg-total-2 strong').first().textContent());
  expect(before).toBeGreaterThan(1);

  await page.getByTestId('nav-requirements').click();
  await expect(page.getByTestId('req-row-SYS-001').locator('[data-status]')).toHaveAttribute('data-status', /pass|warn/);

  await page.getByTestId('nav-tree').click();
  await page.getByTestId('cell-battery-mass.own').click();
  await page.keyboard.type('2 kg');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('cell-battery-mass.own')).toContainText('2.000');
  const after = num(await page.locator('.tg-total-2 strong').first().textContent());
  expect(after).toBeGreaterThan(before + 1.5);

  await page.getByTestId('nav-requirements').click();
  await expect(page.getByTestId('req-row-SYS-001').locator('[data-status]')).toHaveAttribute('data-status', 'fail');

  // undo restores
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('req-row-SYS-001').locator('[data-status]')).toHaveAttribute('data-status', /pass|warn/);
});

test('formula cell shows an inline error for incompatible units', async ({ page }) => {
  await freshStart(page, 'tree');
  await page.getByTestId('cell-pcdu-mass.own').click();
  await page.keyboard.press('Enter');
  const editor = page.getByTestId('cell-editor');
  await editor.fill('1 kg + 1 W');
  await expect(page.locator('.fi-result.err')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('cell-pcdu-mass.own')).not.toHaveClass(/err/);
});

test('add a component via the toolbar', async ({ page }) => {
  await freshStart(page, 'tree');
  const rows = page.locator('[data-testid^=row-]');
  const n = await rows.count();
  await page.getByTestId('row-eps').locator('td').first().click();
  await page.getByTestId('add-child').click();
  await page.keyboard.type('Star tracker');
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(n + 1);
  await expect(page.getByTestId('row-star_tracker')).toBeVisible();
  await page.getByTestId('cell-star_tracker-mass.own').click();
  await page.keyboard.type('90 g');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('cell-star_tracker-mass.own')).toContainText('0.090');
});

test('changing orbit altitude updates period and eclipse', async ({ page }) => {
  await freshStart(page, 'orbit');
  const period = page.getByTestId('orbit-period');
  await expect(period).toContainText(/\d/, { timeout: 20_000 });
  const p0 = num(await period.textContent());
  const e0 = (await page.getByTestId('orbit-eclipse-max').textContent()) ?? '';
  const alt = page.getByTestId('orbit-altitude');
  await alt.fill('800');
  await alt.press('Enter');
  await expect.poll(async () => num(await period.textContent()), { timeout: 20_000 }).toBeGreaterThan(p0 + 4);
  await expect.poll(async () => (await page.getByTestId('orbit-eclipse-max').textContent()) ?? '', { timeout: 20_000 }).not.toBe(e0);
});

test('link margin is displayed', async ({ page }) => {
  await freshStart(page, 'links');
  await expect(page.getByTestId('link-margin')).toContainText(/[+−-]?\d+\.\d/);
  await expect(page.getByTestId('link-line-items')).toBeVisible();
});

test('validation page: all golden checks pass', async ({ page }) => {
  await freshStart(page, 'validation');
  const summary = page.getByTestId('validation-summary');
  await expect(summary).toContainText(/(\d+)\s*\/\s*\1/, { timeout: 45_000 });
  await expect(page.locator('[data-testid=golden-row][data-pass=false]')).toHaveCount(0);
  expect(await page.locator('[data-testid=golden-row]').count()).toBeGreaterThan(10);
});

test('export buttons produce downloads', async ({ page }) => {
  await freshStart(page, 'export');
  for (const [id, ext] of [
    ['export-xlsx', '.xlsx'],
    ['export-pdf', '.pdf'],
    ['export-json', '.json'],
  ] as const) {
    const dl = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByTestId(id).click();
    const d = await dl;
    expect(d.suggestedFilename().endsWith(ext)).toBeTruthy();
    const path = await d.path();
    expect(fs.statSync(path!).size).toBeGreaterThan(500);
  }
});

test('save / open round-trip', async ({ page }) => {
  await freshStart(page, 'tree');
  // change something distinctive
  await page.getByTestId('project-name').fill('Roundtrip Sat');
  await page.getByTestId('project-name').press('Enter');
  await page.getByTestId('cell-battery-mass.own').click();
  await page.keyboard.type('444 g');
  await page.keyboard.press('Enter');

  await page.getByTestId('file-menu').click();
  const dl = page.waitForEvent('download');
  await page.getByTestId('menu-save').click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/Roundtrip-Sat.*\.json$/);
  const saved = fs.readFileSync((await d.path())!, 'utf8');
  expect(JSON.parse(saved).name).toBe('Roundtrip Sat');

  // load another project, then open the saved file
  await page.getByTestId('file-menu').click();
  await page.getByTestId('menu-new-blank').click();
  await expect(page.getByTestId('project-name')).not.toHaveValue('Roundtrip Sat');

  await page.getByTestId('file-menu').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('menu-open').click();
  const fc = await chooser;
  await fc.setFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(saved) });
  await expect(page.getByTestId('project-name')).toHaveValue('Roundtrip Sat');
  await page.getByTestId('nav-tree').click();
  await expect(page.getByTestId('cell-battery-mass.own')).toContainText('0.444');
});

test('autosave restores the project after reload', async ({ page }) => {
  await freshStart(page, 'tree');
  await page.getByTestId('cell-battery-mass.own').click();
  await page.keyboard.type('333 g');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('save-state')).toContainText('Saved', { timeout: 15000 });
  await page.reload();
  await expect(page.getByTestId('cell-battery-mass.own')).toContainText('0.333');
});

test('a station added by hand counts only once it has a position', async ({ page }) => {
  await page.goto('/#/orbit');
  await page.getByTestId('add-station').click();
  const row = page.locator('tr', { has: page.locator('input[aria-label="Station name"]') }).last();
  await expect(row).toContainText('Enter its position');
  await expect(row.getByLabel('Use for data budget')).not.toBeChecked();
  await row.getByLabel('Latitude').fill('51.5');
  await row.getByLabel('Latitude').press('Enter');
  await expect(row).toContainText('Enter its position'); // half a position is not a position
  await row.getByLabel('Longitude').fill('0');
  await row.getByLabel('Longitude').press('Enter');
  await expect(row.getByLabel('Use for data budget')).toBeChecked();
  await expect(row).not.toContainText('Enter its position');
});
