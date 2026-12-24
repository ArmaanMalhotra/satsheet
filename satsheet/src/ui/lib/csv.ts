/**
 * Minimal RFC-4180-style CSV parser/writer (quotes, escaped quotes, CRLF, BOM).
 * Delimiter is auto-detected among , ; and tab from the first lines.
 */
export type CsvCell = string | number | null;

export function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 10).join('\n');
  const counts = [',', ';', '\t'].map((d) => {
    let n = 0;
    let inQ = false;
    for (const ch of sample) {
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch === d) n++;
    }
    return [d, n] as const;
  });
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

/**
 * Parse CSV text into rows of strings. Numeric-looking cells become numbers.
 * With ';' as delimiter (European Excel) a decimal comma is read too; if the file uses decimal
 * commas, dots are thousands separators there: "1.900" is 1900, not 1.9.
 * In tab-separated text (cells pasted from Excel), and in a comma-separated file with quoted cells such as "1,5", numbers with a comma or a dot stay text: "1.310" depends on the country,
 * and the importer decides from the columns that hold numbers.
 */
export function parseCsv(input: string, asText = false, delimiter?: string): CsvCell[][] {
  const text = input.replace(/^\uFEFF/, '');
  const d = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQ = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') inQ = true;
    else if (ch === d) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const decimalComma = d === ';';
  const keepText = d === '\t' || (d === ',' && rows.some((r) => r.some((c) => /^\s*[-+]?[\d.]*\d,\d/.test(c))));
  const dotThousands = decimalComma && rows.some((r) => r.some((c) => /^\s*[-+]?(\d+|\d{1,3}(\.\d{3})+),\d+\s*$/.test(c)));
  return rows
    .filter((r) => r.some((c) => c.trim() !== ''))
    .map((r) =>
      r.map((c): CsvCell => {
        const t = c.trim();
        if (t === '') return null;
        if (asText) return t;
        if (keepText && /[.,]/.test(t) && !/^[-+]?\d*\.?\d+e[-+]?\d+$/i.test(t)) return t;
        const grouped = dotThousands && /^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t);
        const n = decimalComma ? (grouped ? t.replace(/\./g, '') : t).replace(',', '.') : t;
        if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(n)) return Number(n);
        return t;
      }),
    );
}

export function toCsv(rows: (string | number | boolean | null | undefined | Date)[][]): string {
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = v instanceof Date ? v.toISOString() : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}
