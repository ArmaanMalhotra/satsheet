/** A real team workbook: the parts list is not on the first sheet and ends with contingency and footnote rows. */
import { test, expect } from '@playwright/test';
import writeXlsxFile from 'write-excel-file/node';

const row = (...cells: (string | number | null)[]) => cells.map((value) => (value === null ? null : { value }));

test('a workbook with a cover sheet opens on the parts list, and other sheets can be chosen', async ({ page }, info) => {
  const file = info.outputPath('budget.xlsx');
  await writeXlsxFile([
    { sheet: 'Cover', data: [row('Mass budget rev B'), row('See the next tab')] },
    {
      sheet: 'Mass',
      data: [
        row('Component', 'Qty', 'Mass [g]'),
        row('Battery', 1, 310),
        row('Radio', 2, 94),
        row('Contingency (10%)', null, 50),
        row('* masses from datasheets unless noted', null, null),
      ],
    },
  ]).toFile(file);
  await page.goto('/#/import');
  await page.getByTestId('import-file-input').setInputFiles(file);
  await expect(page.getByTestId('import-sheet')).toHaveValue('1');
  await page.getByTestId('import-next-preview').click();
  await expect(page.locator('.imp-prev tbody tr')).toHaveCount(3); // spacecraft root + 2 parts
  await page.getByRole('button', { name: 'Mapping' }).click();
  await page.getByTestId('import-sheet').selectOption('0');
  await expect(page.getByTestId('import-next-preview')).toBeDisabled();
});

test('cells copied from Excel can be pasted straight into the import page', async ({ page }) => {
  await page.goto('/#/import');
  await expect(page.getByText('Drop an .xlsx or .csv file here')).toBeVisible();
  const paste = (text: string) =>
    page.evaluate((t) => {
      const d = new DataTransfer();
      d.setData('text/plain', t);
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    }, text);
  await paste('just one cell');
  await expect(page.getByRole('alert')).toContainText('at least two rows');
  await paste('Name\tQty\tMass [g]\tNotes\r\nRadio\t2\t94\tUHF, half duplex, 9600 baud, spare\r\nBattery\t1\t310\tLi-ion, 2s2p, protected, 38 Wh, heated\r\n');
  await expect(page.getByText('Pasted cells')).toBeVisible();
  await page.getByRole('button', { name: /next|preview/i }).last().click();
  await expect(page.getByText('Battery').first()).toBeVisible();
  await expect(page.locator('tr', { hasText: 'Radio' }).last()).toContainText('0.188'); // 2 × 94 g, in kg
});
