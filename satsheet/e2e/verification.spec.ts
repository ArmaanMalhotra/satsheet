import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import writeXlsxFile from 'write-excel-file/node';

test('verification: a test result closes a requirement, a tighter limit reopens it, the matrix reads back', async ({ page }) => {
  await page.goto('/#/requirements');
  await page.getByTestId('req-import-file').setInputFiles({
    name: 'reqs.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Req ID,Description,Source,Clause,Verification method,Check\nCUS-1,The dry mass shall not exceed 5 kg.,Launch agreement,3.1,Test,1 kg <= 5 kg\nCUS-2,Paint it blue.,Customer,7,Inspection,\n'),
  });
  await expect(page.getByTestId('req-import-preview')).toContainText('2 new');
  await page.getByTestId('req-import-apply').click();
  await page.getByTestId('view-closeout').click();
  const row = page.getByTestId('closeout-CUS-1');
  await expect(row).toHaveAttribute('data-state', 'open');
  await row.click();
  await page.getByTestId('add-record').click();
  await page.getByTestId('record-measured').fill('4.8 kg');
  await expect(row).toHaveAttribute('data-state', 'open'); // no evidence yet
  await page.getByTestId('record-evidence').fill('TR-012');
  await expect(row).toHaveAttribute('data-state', 'verified');
  await page.getByTestId('check-right').fill('4.5 kg');
  await page.getByTestId('check-right').press('Tab');
  await expect(row).toHaveAttribute('data-state', 'recheck');
  await expect(page.getByTestId('closeout-detail')).toContainText('4.8 kg');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-drawer.png` });
  await page.getByRole('button', { name: 'Done' }).click();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-table.png` });
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('closeout-csv').click()]);
  const csv = readFileSync(await d.path());
  expect(csv.toString()).toContain('"TR-012"');
  await page.getByTestId('req-import-file').setInputFiles({ name: 'matrix.csv', mimeType: 'text/csv', buffer: csv });
  await expect(page.getByTestId('req-import-preview')).toContainText('Nothing in this file differs');
});

test('verification: the keyboard enters the drawer and returns; a waiver does not cover a tighter limit', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load 6U EO demo' }).click();
  await page.goto('/#/requirements');
  await page.getByTestId('view-closeout').click();
  const row = page.getByTestId('closeout-SYS-001');
  await row.focus();
  await page.keyboard.press('Enter');
  const inside = () => page.evaluate(() => !!document.activeElement?.closest('.drawer'));
  expect(await inside()).toBe(true);
  for (let i = 0; i < 60; i++) await page.keyboard.press('Tab');
  expect(await inside()).toBe(true);
  const limit = async (v: string) => {
    await page.getByTestId('check-right').fill(v);
    await page.getByTestId('check-right').press('Tab');
  };
  await limit('11 kg');
  await expect(row).toHaveAttribute('data-state', 'failed');
  await page.getByRole('button', { name: 'Add a waiver' }).click();
  await page.getByLabel('Waiver reference').fill('W-1');
  await page.getByLabel('Waiver approved by').fill('Lead');
  await expect(row).toHaveAttribute('data-state', 'waived');
  await limit('4 kg');
  await expect(row).toHaveAttribute('data-state', 'failed');
  await expect(page.getByTestId('closeout-detail')).toContainText("does not cover today's values");
  await page.getByLabel('Waiver approved by').fill('Lead engineer'); // correcting the name grants nothing new
  await expect(row).toHaveAttribute('data-state', 'failed');
  await page.getByTestId('waiver-renew').click();
  await expect(row).toHaveAttribute('data-state', 'waived');
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});

test('requirements: every sheet of a workbook is offered, and a revision history is left out', async ({ page }, info) => {
  const row = (...cells: string[]) => cells.map((value) => ({ value }));
  const file = info.outputPath('reqs.xlsx');
  await writeXlsxFile([
    { sheet: 'Revision history', data: [row('No.', 'Description', 'Date'), row('1', 'First issue', '2026-01-01')] },
    { sheet: 'System', data: [row('ID', 'Title'), row('ACM-001', 'Mass')] },
    { sheet: 'Payload', data: [row('ID', 'Title'), row('ACM-101', 'Resolution'), row('ACM-102', 'Swath')] },
  ]).toFile(file);
  await page.goto('/#/requirements');
  await page.getByTestId('req-import-file').setInputFiles(file);
  const preview = page.getByTestId('req-import-preview');
  await expect(preview).toContainText('3 new');
  await expect(page.getByTestId('req-sheet-Revision history')).not.toBeChecked();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.getByTestId('req-sheet-Payload').uncheck();
  await expect(preview).toContainText('1 new');
  await page.getByTestId('req-sheet-Payload').check();
  await page.getByTestId('req-import-apply').click();
  await expect(page.getByText('ACM-102').first()).toBeVisible();
});
