/** Read the filled sheets of an .xlsx file, or a CSV/TSV file as one sheet. Throws an Error with a message for the user. */
import type { Cell } from '../../engine';
import { parseCsv } from './csv';

export interface Sheet {
  name: string;
  rows: Cell[][];
}

/** `asText` keeps CSV cells as written: a requirement called 3.10 is not the number 3.1. */
export async function readSheets(f: File, asText = false): Promise<Sheet[]> {
  let sheets: Sheet[];
  if (/\.(xlsx|xlsm)$/i.test(f.name)) {
    const { default: readWorkbook } = await import('read-excel-file/browser');
    sheets = (await readWorkbook(f)).map((s) => ({ name: s.sheet, rows: s.data as Cell[][] }));
  } else if (/\.(csv|txt|tsv)$/i.test(f.name) || f.type.includes('csv') || f.type.startsWith('text/')) {
    sheets = [{ name: f.name, rows: parseCsv(await f.text(), asText) }];
  } else if (/\.xls$/i.test(f.name)) {
    throw new Error('Old .xls files are not supported — save the sheet as .xlsx or .csv first.');
  } else {
    throw new Error('Unsupported file type. Use .xlsx or .csv.');
  }
  sheets = sheets.filter((s) => s.rows.length > 0);
  if (!sheets.length) throw new Error('The file has no rows.');
  return sheets;
}
