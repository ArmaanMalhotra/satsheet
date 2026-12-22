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

/** Parse CSV text into rows of strings. Numeric-looking cells become numbers (decimal comma allowed with ';'). */
export function parseCsv(input: string): CsvCell[][] {
  const text = input.replace(/^\uFEFF/, '');
  const d = detectDelimiter(text);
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
  return rows
    .filter((r) => r.some((c) => c.trim() !== ''))
    .map((r) =>
      r.map((c): CsvCell => {
        const t = c.trim();
        if (t === '') return null;
        const n = decimalComma ? t.replace(',', '.') : t;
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
