/**
 * Reads positions and sizes copied from a spreadsheet or CAD mass-properties table. Pure text handling: rows it cannot
 * use are reported with a reason, never dropped silently or guessed.
 */
import type { LayoutShape, XyzExpr } from './types';

export interface PasteTarget { id: string; name: string; slug: string; units: number }
export interface PasteRow { componentId: string; name: string; /** 0-based */ unit: number; position?: XyzExpr; size?: XyzExpr; shape?: LayoutShape }
export interface PasteProblem { line: number; text: string; reason: string }
export interface PasteResult { rows: PasteRow[]; problems: PasteProblem[]; ignoredColumns: string[]; unit: string; hadHeader: boolean }

type Col = 'name' | 'unit' | 'shape' | 'x' | 'y' | 'z' | 'sx' | 'sy' | 'sz' | 'ignore';
/** Written unit → unit the formulas know, with its factor for plain numbers. */
const UNIT_NAMES: [RegExp, string, number][] = [
  [/^(mm|millimet(er|re)s?)$/i, 'mm', 1], [/^(cm|centimet(er|re)s?)$/i, 'cm', 1], [/^(m|met(er|re)s?)$/i, 'm', 1],
  [/^(in|inch|inches|")$/i, 'mm', 25.4], [/^(ft|foot|feet)$/i, 'mm', 304.8],
];
const GROUPS = /[([]([^()[\]]*)[)\]]/g;
const BARE_UNIT = /(?:^|[\s_])(mm|cm|in|inch|inches)$/i;
/** Words that describe the point or the frame, not a unit. */
const NOT_A_UNIT = /^(body|cg|cog|com|centre|center|frame|axis|axes|coordinates?|coords?|position|pos|stowed|deployed|launch|geometric|relative|measured|respect|with|of|the|from|to|x|y|z)$/i;
const knownUnit = (w: string) => UNIT_NAMES.find(([re]) => re.test(w));

/** The unit in a header such as "X (body) [mm]". `unknown`: something in brackets that is neither a unit nor a known word. */
export function headerUnit(cell: string): { written?: string; unit?: [string, number]; unknown?: string; rest: string } {
  const rest = cell.replace(GROUPS, ' ').trim().replace(BARE_UNIT, '');
  let unknown: string | undefined;
  for (const g of [...cell.matchAll(GROUPS)].map((m) => m[1].trim())) {
    if (!g) continue;
    const whole = knownUnit(g);
    if (whole) return { written: g, unit: [whole[1], whole[2]], rest };
    if (/[\d^*/]|\b(or|and)\b/i.test(g)) { // "0.1 mm", "10^-3 m", "mm/s", "mm or in"
      unknown ??= g;
      continue;
    }
    // "in" is inches alone between separators or as the last word ("in, body", "CG in"); in "CG in body frame" it is a word.
    const inches = /(^|[,;])\s*in\s*([,;]|$)|\sin$/i.test(g);
    const words = g.split(/[\s,;:]+/).filter((w) => w && !/^in$/i.test(w));
    const found = [...words.filter(knownUnit), ...(inches ? ['in'] : [])];
    if (found.length === 1) {
      const k = knownUnit(found[0])!;
      return { written: found[0], unit: [k[1], k[2]], rest };
    }
    if (found.length > 1 || words.some((w) => !NOT_A_UNIT.test(w))) unknown ??= g;
  }
  const bare = BARE_UNIT.exec(cell.replace(GROUPS, ' ').trim())?.[1];
  const k = bare ? knownUnit(bare) : undefined;
  if (k) return { written: bare, unit: [k[1], k[2]], rest };
  return unknown ? { unknown, rest } : { rest };
}
const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

export function splitCells(text: string): string[][] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  const sep = text.includes('\t') ? '\t' : text.includes(';') ? ';' : ',';
  return lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"').replace(/\u2212/g, '-').trim()));
}

/** A bare number gets the unit; an expression with its own unit is kept. null = blank. Throws when it could mean two things. */
export function cellToExpr(raw: string, unit: string, factor = 1): string | null {
  let s = raw.trim();
  if (s === '' || /^([-–—]|n\/?a)$/i.test(s)) return null;
  if (/^[-+]?[1-9]\d{0,2}(,\d{3})+$/.test(s)) throw new Error(`"${s}" could be thousands or a decimal comma`);
  if (/^[-+]?\d+,\d+(\s*[a-z]+)?$/i.test(s)) s = s.replace(',', '.');
  return NUMBER.test(s) ? `${factor === 1 ? Number(s) : Number((Number(s) * factor).toPrecision(12))} ${unit}` : s;
}

function headerCol(cell: string): Col | null {
  const s = headerUnit(cell).rest.toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim();
  if (/^(name|component|part|item|part name|component name|identifier|slug)$/.test(s)) return 'name';
  if (/^(#|unit|unit no|instance|no)$/.test(s)) return 'unit';
  if (/^(shape|type|geometry)$/.test(s)) return 'shape';
  const pos = /^(?:cg|cog|com|pos|position|centre|center|location)?\s*([xyz])(?:\s*(?:cg|cog|com|pos|position|bar))?$/.exec(s);
  if (pos) return pos[1] as Col;
  const size = /^(?:size|dim|dimension|length|d|s|l)\s*([xyz])$|^([xyz])\s*(?:size|dim|dimension|length)$/.exec(s);
  if (size) return `s${size[1] ?? size[2]}` as Col;
  return null;
}

function parseShape(s: string): LayoutShape | null {
  const t = s.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  if (/^(box|cuboid|block|plate)$/.test(t)) return 'box';
  if (/^(point|point mass)$/.test(t)) return 'point';
  const c = /^(?:cyl|cylinder)(?: (?:along )?([xyz]))?$/.exec(t);
  return c ? (`cyl-${c[1] ?? 'z'}` as LayoutShape) : null;
}

/** Table with one named row per unit: name, optional #, X, Y, Z, optional size X, Y, Z and shape. */
export function parseLayoutTable(text: string, targets: PasteTarget[], defaultUnit = 'mm'): PasteResult {
  const cells = splitCells(text);
  let sheetUnit: [string, number] = [defaultUnit, 1];
  let unknownUnit: string | undefined;
  const res: PasteResult = { rows: [], problems: [], ignoredColumns: [], unit: defaultUnit, hadHeader: false };
  const first = cells.findIndex((r) => r.some((c) => c !== ''));
  if (first < 0) return res;
  const head = cells[first].map(headerCol);
  let cols: (Col | null)[] | null = null;
  const units: ([string, number] | null)[] = [];
  if (head.filter((c) => c && c !== 'name').length >= 2) {
    res.hadHeader = true;
    cols = head.map((c) => c ?? 'ignore');
    // CAD tables often leave the first header cell empty.
    if (!cols.includes('name')) cols[0] = 'name';
    let written: string | undefined;
    cells[first].forEach((c, i) => {
      const u = headerUnit(c);
      const isLength = /^s?[xyz]$/.test(cols![i]!); // "Mass (g)" says nothing about the positions
      units[i] = (isLength && u.unit) || null;
      if (isLength && u.unit) written ??= u.written;
      if (isLength) unknownUnit ??= u.unknown;
      if (cols![i] === 'ignore' && c) res.ignoredColumns.push(c);
    });
    const main = units.find((u) => u);
    if (main) sheetUnit = main;
    res.unit = written ?? defaultUnit;
    if (unknownUnit) {
      res.problems.push({ line: first + 1, text: cells[first].filter(Boolean).join(' | ').slice(0, 80), reason: `the unit "${unknownUnit}" is not known; use mm, cm, m, in or ft` });
      return res;
    }
  }
  const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const byName = new Map<string, PasteTarget[]>();
  for (const t of targets) for (const k of new Set([key(t.name), key(t.slug)])) byName.set(k, [...(byName.get(k) ?? []), t]);
  const used = new Map<string, Set<number>>();

  cells.forEach((row, i) => {
    if (row.every((c) => c === '') || (res.hadHeader && i === first)) return;
    const bad = (reason: string) => res.problems.push({ line: i + 1, text: row.filter(Boolean).join(' | ').slice(0, 80), reason });
    let map = cols;
    if (!map) {
      const nums: Col[] = ['x', 'y', 'z', 'sx', 'sy', 'sz'];
      map = row.map((c, k) => (k === 0 ? 'name' : parseShape(c) ? 'shape' : nums.shift() ?? (c ? null : 'ignore')));
      if (map.includes(null)) return bad('more than six number columns; add a header row (Name, X, Y, Z, Size X, Size Y, Size Z)');
    }
    const get = (c: Col) => row[map!.indexOf(c)] ?? '';
    let label = get('name');
    if (!label) return bad('no component name');
    let unitNo = get('unit') ? Number(get('unit')) : NaN;
    let hits = byName.get(key(label));
    const numbered = /^(.*?)\s*#\s*(\d+)$/.exec(label);
    if (!hits && numbered) {
      label = numbered[1];
      hits = byName.get(key(label));
      unitNo = Number(numbered[2]);
    }
    if (!hits) return bad('no component with this name');
    if (hits.length > 1) return bad(`${hits.length} components have this name; use the identifier`);
    const t = hits[0];
    const taken = used.get(t.id) ?? new Set<number>();
    used.set(t.id, taken);
    let unit = unitNo - 1;
    if (Number.isNaN(unitNo)) for (unit = 0; taken.has(unit); ) unit++;
    if (!Number.isInteger(unit) || unit < 0) return bad('unit number must be 1 or higher');
    if (unit >= t.units) return bad(t.units === 1 ? 'this component has one position only' : `this component has ${t.units} units only`);
    if (taken.has(unit)) return bad(`unit ${unit + 1} appears twice`);
    const read = (keys: Col[]): XyzExpr | undefined => {
      const v: XyzExpr = {};
      keys.forEach((c, k) => {
        const at = map!.indexOf(c);
        const e = at < 0 ? null : cellToExpr(row[at] ?? '', ...(units[at] ?? sheetUnit));
        if (e !== null) v['xyz'[k] as 'x'] = e;
      });
      return Object.keys(v).length ? v : undefined;
    };
    try {
      const position = read(['x', 'y', 'z']);
      const size = read(['sx', 'sy', 'sz']);
      const shapeText = get('shape');
      const shape = shapeText ? parseShape(shapeText) : null;
      if (shapeText && !shape) return bad(`shape "${shapeText}" is not box, cylinder x/y/z or point`);
      if (!position && !size && !shape) return bad('no position or size');
      if (position && Object.keys(position).length < 3) return bad('X, Y and Z are all needed');
      taken.add(unit);
      res.rows.push({ componentId: t.id, name: t.name, unit, ...(position ? { position } : {}), ...(size ? { size } : {}), ...(shape ? { shape } : {}) });
    } catch (e) {
      bad(e instanceof Error ? e.message : String(e));
    }
  });
  return res;
}

/** Cells copied without names, to be filled in from the focused cell. null = leave the cell as it is. */
export function parseBlock(text: string, unit = 'mm'): (string | null)[][] {
  return splitCells(text).filter((r, i, all) => i < all.length - 1 || r.some((c) => c !== '')).map((r) => r.map((c) => cellToExpr(c, unit)));
}

/** True when the clipboard holds a table with names or a header, false for a plain block of numbers. */
export function looksNamed(text: string): boolean {
  const row = splitCells(text).find((r) => r.some((c) => c !== ''));
  return !!row && row.length > 1 && row[0] !== '' && !/^[-+.\d]/.test(row[0]);
}
