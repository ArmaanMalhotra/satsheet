/**
 * Spreadsheet import: turn the rows of a team's existing mass/power budget
 * spreadsheet (as read by read-excel-file / CSV parsing) into Satsheet components.
 *
 * Pure and deterministic: no DOM, no clock, no randomness. Messy input never
 * throws; anything we cannot interpret becomes a warning.
 *
 * Supported layouts (auto-detected):
 * - header row anywhere in the first 15 rows (title rows above are skipped)
 * - hierarchy from a Parent column, a Level column, WBS numbering ("1.2.3"),
 *   leading-space indentation of the name, or a Subsystem + Component
 *   two-column layout with carried-down subsystem cells; otherwise flat
 * - units in the header ("Mass [g]", "P_safe (mW)", "Weight kg") or in the
 *   cells ("310 g", "450 mW"); cell units win over header units
 * - per-mode power / data-rate columns matched to the project's modes by
 *   slug or name; a generic "Power [W]" column applies to all modes
 * - totals / margin rows are skipped; parent rows that are just the subtotal
 *   of their children have their own value dropped (no double counting)
 */
import type { Component, MaturityClass, Mode, Project, PropertyDef, ValueEntry } from '../model/types';
import { collectRefs, evalNode, ExprError, parseExpression } from './expr';
import { RESERVED_FIRST_SEGMENTS } from './evaluate';
import { dimEq, DIMS, formatNumber, isDimless, parseUnit, type Dim } from './units';

export type Cell = string | number | boolean | null | undefined | Date;

export interface ImportOptions {
  /** Component under which top-level imported rows are placed. Default: the project root. */
  parentId?: string | null;
  /** 0-based index of the header row. Default: auto-detect in the first 15 rows. */
  headerRow?: number;
  /** Prefix for generated ids. Default 'c_imp'. */
  idPrefix?: string;
  /** Maturity for rows without a (recognisable) maturity cell. Default 'estimate'. */
  defaultMaturity?: MaturityClass;
}

export interface ImportResult {
  /** New components only (append them to project.components). */
  components: Component[];
  warnings: string[];
  /** Header text → interpreted field, e.g. { "Mass [g]": "mass (g)", "P_safe (mW)": "power:safe (mW)" }. */
  mapping: Record<string, string>;
  /** 0-based index of the header row used (-1 if none was found). */
  headerRow: number;
  /** 0-based indices of rows deliberately skipped (totals, margins, rows without a name). */
  skippedRows: number[];
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

const RESERVED_SLUGS = new Set<string>([
  ...RESERVED_FIRST_SEGMENTS,
  'cbe', 'mev', 'own', 'margin', 'total', 'load', 'dod', 'fraction',
  'avg_load', 'avg_generation', 'energy_balance', 'sunlit_generation', 'required_generation',
  'battery_capacity', 'eclipse_energy', 'period', 'eclipse_time', 'sunlit_time',
]);
const SLUG_RE = /^[a-z][a-z0-9_]*$/;

/** Same rules as engine `slugify` (kept local to avoid an import cycle with ./index). */
function slugify(name: string, used: Set<string>): string {
  let base = (name ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  if (base === '') base = 'item';
  if (!/^[a-z]/.test(base)) base = 'x_' + base;
  if (base.length > 40) base = base.slice(0, 40).replace(/_+$/, '');
  let candidate = base;
  let n = 2;
  while (used.has(candidate) || RESERVED_SLUGS.has(candidate)) candidate = `${base}_${n++}`;
  return candidate;
}

function isBlank(c: Cell): boolean {
  return c === null || c === undefined || (typeof c === 'string' && c.replace(/[\s\u00a0]+/g, '') === '');
}

function isDate(c: Cell): c is Date {
  return c instanceof Date;
}

function cellText(c: Cell): string {
  if (c === null || c === undefined) return '';
  if (isDate(c)) return Number.isNaN(c.getTime()) ? '' : c.toISOString().slice(0, 10);
  return String(c).replace(/\u00a0/g, ' ').trim().replace(/\s+/g, ' ');
}

/** Lowercase, punctuation → spaces, '#' kept as its own token. */
function norm(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/#/g, ' # ')
    .replace(/[^a-z0-9#°µ%]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function rowLabel(r: number): string {
  return `Row ${r + 1}`;
}

function fmtUnit(n: number, unit: string): string {
  return unit ? `${formatNumber(n, 6)} ${unit}` : formatNumber(n, 6);
}

/* ------------------------------------------------------------------ */
/* Units                                                               */
/* ------------------------------------------------------------------ */

const UNIT_ALIASES: Record<string, string> = {
  g: 'g', gm: 'g', gms: 'g', gr: 'g', grs: 'g', gram: 'g', grams: 'g', gramm: 'g',
  kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  mg: 'mg', milligram: 'mg', milligrams: 'mg',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  oz: 'oz', ozs: 'oz', ounce: 'oz', ounces: 'oz',
  w: 'W', watt: 'W', watts: 'W',
  mw: 'mW', milliwatt: 'mW', milliwatts: 'mW',
  kw: 'kW', kilowatt: 'kW', kilowatts: 'kW',
  uw: 'uW', 'µw': 'uW', microwatt: 'uW', microwatts: 'uW',
  bps: 'bit/s', 'bit/s': 'bit/s', 'bits/s': 'bit/s', 'b/s': 'bit/s', 'bit/sec': 'bit/s', 'bits/sec': 'bit/s',
  kbps: 'kbit/s', 'kbit/s': 'kbit/s', 'kbits/s': 'kbit/s', 'kb/s': 'kbit/s', 'kbit/sec': 'kbit/s',
  mbps: 'Mbit/s', 'mbit/s': 'Mbit/s', 'mbits/s': 'Mbit/s', 'mb/s': 'Mbit/s',
  gbps: 'Gbit/s', 'gbit/s': 'Gbit/s', 'gbits/s': 'Gbit/s', 'gb/s': 'Gbit/s',
};

interface ResolvedUnit {
  unit: string;
  factor: number;
  dim: Dim;
}

function tryParseUnit(u: string): ResolvedUnit | null {
  try {
    const p = parseUnit(u);
    return { unit: u, factor: p.factor, dim: p.dim };
  } catch {
    return null;
  }
}

/** Resolve a unit as written in a header or cell. Tolerates "Kbps", "KG", "watts", "mbps" (= Mbit/s). */
function resolveUnit(text: string): ResolvedUnit | null {
  const t = text.trim().replace(/\s+/g, '');
  if (t === '') return null;
  const lower = t.toLowerCase();
  // Data rates are never milli-bits: "mbps"/"mb/s" mean megabit.
  if (/^m(b|bit|bits|bps)(\/s(ec)?|ps)?$/.test(t) && UNIT_ALIASES[lower]) return tryParseUnit(UNIT_ALIASES[lower]);
  // All-caps sheets write "POWER (MW)" for milliwatts; no spacecraft unit draws megawatts.
  if (t === 'MW') return tryParseUnit('mW');
  // Likewise "mB/s" is megabyte per second (8 × a megabit).
  if (/^mB(\/s(ec)?|ps)?$/.test(t)) return tryParseUnit('MB/s');
  const exact = tryParseUnit(t);
  if (exact) return exact;
  if (t.startsWith('K')) {
    const k = tryParseUnit('k' + t.slice(1));
    if (k) return k;
  }
  const alias = UNIT_ALIASES[lower];
  return alias ? tryParseUnit(alias) : null;
}

/* ------------------------------------------------------------------ */
/* Cell value parsing                                                  */
/* ------------------------------------------------------------------ */

type ParsedValue =
  | { kind: 'empty'; tbd?: boolean }
  | { kind: 'value'; si: number; expr: string; num: number; unit: string; usedDefault: boolean }
  | { kind: 'expr'; expr: string; refs: string[]; si?: number }
  | { kind: 'bad'; reason: string };

const EMPTY_WORDS = new Set(['-', '--', '–', '—', 'n/a', 'na', 'n.a.', 'none', 'nil', '/']);
const TBD_WORDS = new Set(['tbd', 'tbc', 'tbs', '?', '??', 'unknown']);

/** How a sheet writes decimals: '1,5' (comma), '1.5' (dot), both, or no evidence either way. */
type DecimalStyle = 'comma' | 'dot' | 'mixed' | 'unknown';

/** What one number string proves about the decimal separator (null = nothing, e.g. "1,250" or "310"). */
export function decimalEvidence(s: string): 'comma' | 'dot' | null {
  const t = s.match(/^[+-]?\s*(\d[\d.,]*)/)?.[1]?.replace(/[.,]+$/, '');
  if (!t) return null;
  const commas = (t.match(/,/g) ?? []).length;
  const dots = (t.match(/\./g) ?? []).length;
  if (commas && dots) return t.lastIndexOf(',') > t.lastIndexOf('.') ? 'comma' : 'dot';
  if (commas > 1) return 'dot';
  if (dots > 1) return 'comma';
  if (!commas && !dots) return null;
  const [int, frac] = t.split(/[.,]/);
  if (frac.length === 3 && int.length <= 3 && !/^0/.test(int)) return null; // could be a thousands group
  return commas ? 'comma' : 'dot';
}

/**
 * Parse a number written with optional thousands/decimal separators. Returns null if not a plain number.
 * "0,310" is always 0.31 (no thousands group starts with 0). "1,250" is 1.25 in a decimal-comma sheet, else 1250;
 * "1.250" is 1250 in a decimal-comma sheet, else 1.25.
 */
function parseLooseNumber(s: string, style: DecimalStyle = 'unknown'): number | null {
  // Spaces and apostrophes only as thousands separators ("1 250", "1'250"): "10 20" is two numbers.
  let t = s.trim().replace(/(\d)[\s\u00a0'](?=\d{3}(?!\d))/g, '$1').replace(/^([+-])\s+/, '$1');
  if (t === '') return null;
  const grouped = (sep: string) => new RegExp(`^[+-]?[1-9]\\d{0,2}(\\${sep}\\d{3})+`).test(t);
  const lastComma = t.lastIndexOf(',');
  const lastDot = t.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const [thou, dec] = lastComma > lastDot ? ['.', ','] : [',', '.'];
    if (!grouped(thou) || t.split(dec).length > 2) return null;
    t = t.split(thou).join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    const all = /^[+-]?[1-9]\d{0,2}(,\d{3})+$/.test(t);
    const many = t.split(',').length > 2;
    if (all && (many || style !== 'comma')) t = t.replace(/,/g, '');
    else if (!many) t = t.replace(',', '.');
  } else if (lastDot >= 0) {
    const all = /^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(t);
    if (all && (t.split('.').length > 2 || style === 'comma')) t = t.replace(/\./g, '');
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function cleanString(s: string): string {
  return s
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2212\u2012\u2013]/g, '-')
    .trim()
    .replace(/^=\s*/, '')
    .replace(/^(~|≈|ca\.?\s|approx\.?\s|circa\s)\s*/i, '')
    .trim();
}

/**
 * Parse a numeric cell for a property of dimension `dim`.
 * `defaultUnit` applies to bare numbers.
 */
function parseValueCell(c: Cell, dim: Dim, defaultUnit: ResolvedUnit, style: DecimalStyle = 'unknown'): ParsedValue {
  if (isBlank(c)) return { kind: 'empty' };
  if (isDate(c)) return { kind: 'bad', reason: 'is a date, not a number' };
  if (typeof c === 'boolean') return { kind: 'bad', reason: `is a boolean (${c}), not a number` };
  const fromNumber = (n: number, u: ResolvedUnit, usedDefault: boolean): ParsedValue => ({
    kind: 'value',
    si: n * u.factor,
    expr: fmtUnit(n, u.unit),
    num: n,
    unit: u.unit,
    usedDefault,
  });
  if (typeof c === 'number') {
    if (!Number.isFinite(c)) return { kind: 'bad', reason: 'is not a finite number' };
    return fromNumber(c, defaultUnit, true);
  }
  const raw = String(c);
  const s = cleanString(raw);
  const lower = s.toLowerCase();
  if (s === '' || EMPTY_WORDS.has(lower)) return { kind: 'empty' };
  if (TBD_WORDS.has(lower)) return { kind: 'empty', tbd: true };

  // 1. number + optional unit (optionally followed by a parenthetical remark)
  const m = s.match(/^([+-]?[\d.,'\s]*\d[\d.,']*(?:[eE][+-]?\d+)?)\s*(.*?)\s*(\([^)]*\))?$/);
  if (m) {
    const n = parseLooseNumber(m[1], style);
    if (n !== null) {
      const unitText = m[2].replace(/\.$/, '').trim();
      if (unitText === '' || /^(each|ea|per unit|\/unit|\/ea)$/i.test(unitText)) return fromNumber(n, defaultUnit, true);
      const u = resolveUnit(unitText);
      if (u) {
        if (!dimEq(u.dim, dim)) return { kind: 'bad', reason: `has unit "${unitText}", which is not compatible with ${defaultUnit.unit}` };
        return fromNumber(n, u, false);
      }
    }
  }

  // "100-120" or "50 g - 60 g" typed in a cell is a range, not a subtraction (a real formula starts with "=").
  if (!/^\s*=/.test(raw) && /^[\d.,]+\s*[^\d\s+*/()^.,-]*\s*-\s*[\d.,]+\s*[^\d\s+*/()^.,-]*$/.test(s)) {
    return { kind: 'bad', reason: `"${raw.trim()}" looks like a range; enter one value` };
  }

  // 2. a formula: Satsheet expression syntax (e.g. "2*150 g", "battery.mass * 2")
  try {
    const ast = parseExpression(s);
    const refs = collectRefs(ast);
    if (refs.length > 0) return { kind: 'expr', expr: s, refs };
    const q = evalNode(ast, (name, pos) => {
      throw new ExprError(`unknown reference ${name}`, pos);
    });
    if (!Number.isFinite(q.v)) return { kind: 'bad', reason: 'is not a finite number' };
    if (isDimless(q.d) && !isDimless(dim)) return fromNumber(q.v, defaultUnit, true);
    if (!dimEq(q.d, dim)) return { kind: 'bad', reason: `"${raw.trim()}" has the wrong dimension (expected ${defaultUnit.unit})` };
    return { kind: 'expr', expr: s, refs: [], si: q.v };
  } catch {
    return { kind: 'bad', reason: `"${raw.trim()}" is not a number` };
  }
}

type TempUnit = 'C' | 'K' | 'F';

function parseTempCell(c: Cell, headerUnit: TempUnit, style: DecimalStyle): { ok: true; value: number } | { ok: false; reason: string } | null {
  if (isBlank(c)) return null;
  if (isDate(c) || typeof c === 'boolean') return { ok: false, reason: 'is not a temperature' };
  let n: number | null;
  let unit: TempUnit = headerUnit;
  if (typeof c === 'number') n = Number.isFinite(c) ? c : null;
  else {
    const s = cleanString(String(c));
    if (s === '' || EMPTY_WORDS.has(s.toLowerCase()) || TBD_WORDS.has(s.toLowerCase())) return null;
    const m = s.match(/^([+-]?[\d.,]+)\s*(°\s*c|deg\s*c|degc|c|celsius|k|kelvin|°\s*f|f)?$/i);
    if (!m) return { ok: false, reason: `"${s}" is not a temperature` };
    n = parseLooseNumber(m[1], style);
    const u = (m[2] ?? '').toLowerCase().replace(/[^a-z]/g, '');
    if (u === 'k' || u === 'kelvin') unit = 'K';
    else if (u === 'f') unit = 'F';
    else if (u !== '') unit = 'C';
  }
  if (n === null) return { ok: false, reason: 'is not a temperature' };
  const value = unit === 'K' ? n - 273.15 : unit === 'F' ? ((n - 32) * 5) / 9 : n;
  return { ok: true, value: Number(value.toPrecision(10)) };
}

/* ------------------------------------------------------------------ */
/* Maturity & quantity                                                 */
/* ------------------------------------------------------------------ */

function maturityFromTrl(trl: number): MaturityClass | null {
  if (!Number.isFinite(trl) || trl < 1 || trl > 9) return null;
  const t = Math.round(trl);
  if (t >= 9) return 'measured';
  if (t >= 7) return 'cots';
  if (t >= 5) return 'modified';
  if (t >= 3) return 'new';
  return 'estimate';
}

const MATURITY_RULES: [MaturityClass, RegExp][] = [
  ['estimate', /\b(estimate[sd]?|est|estim|guess|guessed|tbd|tbc|assumed|assumption|allocation|allocated|placeholder|rough|rom|preliminary|prelim|analogy|scaled)\b/],
  ['new', /\b(new|design|designed|new design|in design|custom|in house|developed|development|cad|calculated|calc|prototype)\b/],
  ['modified', /\b(modified|modification|mod|mods|heritage|adapted|rework|reworked|delta)\b/],
  ['cots', /\b(cots|off the shelf|ots|datasheet|data sheet|catalog|catalogue|purchased|bought|procured|vendor|spec|specified)\b/],
  ['measured', /\b(measured|measurement|weighed|weighted|flight|flown|actual|as built|tested)\b/],
];

function parseMaturity(c: Cell): MaturityClass | null {
  if (isBlank(c)) return null;
  if (typeof c === 'number') return maturityFromTrl(c);
  if (typeof c !== 'string') return null;
  if (/^\s*\d[.,]\d+\s*$/.test(c)) return maturityFromTrl(Number(c.trim().replace(',', '.')));
  const s = norm(c);
  if (['estimate', 'new', 'modified', 'cots', 'measured'].includes(s)) return s as MaturityClass;
  const trl = s.match(/^trl ?(\d)$|^(\d)$|\btrl ?(\d)\b/);
  if (trl) return maturityFromTrl(Number(trl[1] ?? trl[2] ?? trl[3]));
  for (const [cls, re] of MATURITY_RULES) if (re.test(s)) return cls;
  return null;
}

/* ------------------------------------------------------------------ */
/* Header classification                                               */
/* ------------------------------------------------------------------ */

type Field =
  | { f: 'name' }
  | { f: 'subsystem' }
  | { f: 'description' }
  | { f: 'parent' }
  | { f: 'level' }
  | { f: 'wbs' }
  | { f: 'slug' }
  | { f: 'quantity' }
  | { f: 'maturity' }
  | { f: 'partNumber' }
  | { f: 'supplier' }
  | { f: 'notes' }
  | { f: 'temp'; which: 'opMinC' | 'opMaxC' | 'survMinC' | 'survMaxC'; unit: TempUnit }
  | { f: 'prop'; key: string; modeId?: string; modeSlug?: string; total: boolean; unit?: ResolvedUnit }
  | { f: 'ignore'; reason: string };

interface Column {
  col: number;
  header: string;
  field: Field;
}

interface ClassifyCtx {
  modes: Mode[];
  props: PropertyDef[];
}

const PROP_DIM: Record<string, Dim> = { mass: DIMS.mass, power: DIMS.power, data_rate: DIMS.dataRate };

function propDim(p: PropertyDef): Dim {
  return tryParseUnit(p.unit)?.dim ?? PROP_DIM[p.key] ?? DIMS.none;
}

/** Find the project mode named in a normalised header. Longest name/slug match wins. */
function matchMode(n: string, modes: Mode[]): { mode: Mode; phrase: string } | null {
  let best: { mode: Mode; phrase: string } | null = null;
  const padded = ` ${n} `;
  for (const mode of modes) {
    for (const cand of [norm(mode.name), norm(mode.slug.replace(/_/g, ' '))]) {
      if (!cand) continue;
      if (padded.includes(` ${cand} `) && (!best || cand.length > best.phrase.length)) best = { mode, phrase: cand };
    }
  }
  return best;
}

const POWER_NOISE = new Set(['power', 'pwr', 'p', 'mode', 'modes', 'consumption', 'consumed', 'draw', 'electrical', 'load',
  'avg', 'average', 'orbit', 'typ', 'typical', 'in', 'per', 'unit', 'each', 'ea', 'the', 'of', 'cbe', 'value', 'on', 'nom']);
const DATA_NOISE = new Set(['data', 'rate', 'rates', 'bit', 'bits', 'bitrate', 'datarate', 'generation', 'gen', 'generated',
  'mode', 'modes', 'avg', 'average', 'typ', 'typical', 'in', 'per', 'unit', 'each', 'the', 'of', 'cbe', 'value', 'on', 'production']);
const MASS_RE = /\b(mass|weight|wt|masse|gewicht)\b/;
const isBudgetUnit = (u: ResolvedUnit | null): boolean => !!u && (dimEq(u.dim, DIMS.mass) || dimEq(u.dim, DIMS.power) || dimEq(u.dim, DIMS.dataRate));
const TOTAL_RE = /\b(total|totals|subtotal|sum|combined|overall|extended|all units|incl qty|x qty|qty x)\b/;
const PER_UNIT_RE = /\b(unit|per unit|each|single|ea)\b/;

function classifyHeader(raw: Cell, ctx: ClassifyCtx): Field | null {
  const text = cellText(raw);
  if (text === '' || isDate(raw) || typeof raw === 'number' || typeof raw === 'boolean') return null;
  const nFull = norm(text);
  if (nFull === '') return null;

  // Separate bracket groups into units vs words.
  let unitCand: ResolvedUnit | undefined;
  const words: string[] = [];
  const base = text.replace(/[[(]([^\])]*)[\])]/g, (_m, inner: string) => {
    const u = resolveUnit(inner);
    if (u && !unitCand) unitCand = u;
    else {
      // "(g/unit)", "[g each]", "(mW, average)": one budget unit among other words.
      const toks = inner.split(/[\s,;]+/).flatMap((t) => (isBudgetUnit(resolveUnit(t)) ? [t] : t.split('/'))).filter(Boolean);
      const hits = toks.filter((t) => isBudgetUnit(resolveUnit(t)));
      if (!unitCand && hits.length === 1) {
        unitCand = resolveUnit(hits[0])!;
        words.push(toks.filter((t) => t !== hits[0]).join(' '));
      } else words.push(inner);
    }
    return ' ';
  });
  let baseText = `${base} ${words.join(' ')}`;
  // Trailing unit token ("Weight kg", "P_safe_mW", "Mass, g").
  if (!unitCand) {
    const toks = base.split(/[\s,_/]+/).filter(Boolean);
    if (toks.length >= 2) {
      const last = toks[toks.length - 1];
      const u = resolveUnit(last);
      if (u && !isDimless(u.dim)) {
        unitCand = u;
        baseText = `${toks.slice(0, -1).join(' ')} ${words.join(' ')}`;
      }
    }
  }
  // A unit in the middle ("Mass g CBE"), only when it fits the keyword. "w/ margin" is not watts.
  if (!unitCand) {
    const mid = [...base.matchAll(/(?:^|[\s,_])([A-Za-zµμ]+(?:\/s(?:ec)?)?)(?=$|[\s,_])/g)].map((x) => x[1]).filter((t) => {
      const u = resolveUnit(t);
      return u && ((dimEq(u.dim, DIMS.mass) && MASS_RE.test(nFull)) || (dimEq(u.dim, DIMS.power) && /\b(power|pwr|consumption|draw)\b/.test(nFull)));
    });
    if (mid.length === 1) {
      unitCand = resolveUnit(mid[0])!;
      baseText = baseText.replace(new RegExp(`(^|[\\s,_])${mid[0]}(?=$|[\\s,_])`), '$1');
    }
  }
  // "w/o margin", "excl. margin": this IS the margin-free value we want.
  const n = norm(baseText).replace(/\b(w o|without|excl|excluding|before|no|ex) (the )?(margins?|contingency)\b/g, ' ').trim().replace(/\s+/g, ' ');
  const has = (re: RegExp) => re.test(nFull);

  // Temperatures (use the full text: "Op temp (min)" must keep "min").
  const tempWord = /\b(temp|temps|temperature|t|tmin|tmax|°c|deg c|degc|celsius)\b/.test(nFull) || nFull.includes('°');
  const opWord = /\b(op|oper|operating|operational|surv|survival|non op|storage)\b/.test(nFull);
  if ((tempWord || opWord) && !/\b(power|mass|weight|data|rate)\b/.test(nFull)) {
    const isMin = /\b(min|minimum|low|lower|cold|tmin)\b/.test(nFull);
    const isMax = /\b(max|maximum|high|upper|hot|tmax)\b/.test(nFull);
    const surv = /\b(surv|survival|non op|storage)\b/.test(nFull);
    if (isMin !== isMax) {
      const unit: TempUnit = /[[(]\s*k\s*[\])]|kelvin/i.test(text) ? 'K' : /°\s*f\b|[[(]\s*f\s*[\])]|fahrenheit/i.test(text) ? 'F' : 'C';
      return { f: 'temp', which: surv ? (isMin ? 'survMinC' : 'survMaxC') : isMin ? 'opMinC' : 'opMaxC', unit };
    }
    if (tempWord && opWord) return { f: 'ignore', reason: 'temperature range (use separate min/max columns)' };
  }

  if (/\bpart name\b/.test(nFull)) return { f: 'name' };
  if (/^(p n|pn|mpn|sku|model|model no|part|part no|part nr|part num|part number|part #|manufacturer part number|mfr part number|mfr p n)$/.test(nFull)
    || /\b(p n|part (no|nr|num|number|#))\b/.test(nFull)) {
    if (nFull !== 'part') return { f: 'partNumber' };
  }
  if (/^parent\b/.test(nFull)) return { f: 'parent' };
  if (/^(level|lvl|lev|indent|indentation|depth|tree level|hierarchy|hierarchy level|outline level)$/.test(nFull)) return { f: 'level' };
  if (/^(slug|formula id|formula name|identifier|satsheet id)$/.test(nFull)) return { f: 'slug' };

  // Numeric properties.
  const props = ctx.props;
  const findProp = (key: string) => props.find((p) => p.key === key);
  const makeProp = (key: string, noise: Set<string>, totalAllowed = true): Field => {
    const p = findProp(key);
    if (!p) return { f: 'ignore', reason: `project has no "${key}" property` };
    let prop = p;
    // Unit contradicts the keyword but matches another property's dimension → switch.
    if (unitCand && !dimEq(unitCand.dim, propDim(prop))) {
      const other = props.find((q) => dimEq(propDim(q), unitCand!.dim));
      if (other) prop = other;
      else return { f: 'ignore', reason: `unit "${unitCand.unit}" does not fit ${prop.label.toLowerCase()}` };
    }
    const total = totalAllowed && TOTAL_RE.test(n) && !/\b(per unit|each|single)\b/.test(n);
    let modeId: string | undefined;
    let modeSlug: string | undefined;
    let residual = n;
    const mm = matchMode(n, ctx.modes);
    if (mm && prop.modeDependent) {
      modeId = mm.mode.id;
      modeSlug = mm.mode.slug;
      residual = ` ${n} `.replace(` ${mm.phrase} `, ' ').trim();
    }
    const left = residual.split(' ').filter((w) => w && !noise.has(w) && !TOTAL_RE.test(w) && !PER_UNIT_RE.test(w));
    const labelWords = new Set(norm(prop.label).split(' ').concat(prop.key.split('_')));
    const extra = left.filter((w) => !labelWords.has(w));
    if (extra.length > 0 && prop.modeDependent && !modeId) {
      return { f: 'ignore', reason: `"${extra.join(' ')}" does not match any mode (${ctx.modes.map((m) => m.slug).join(', ')})` };
    }
    return { f: 'prop', key: prop.key, ...(modeId ? { modeId, modeSlug } : {}), total, ...(unitCand ? { unit: unitCand } : {}) };
  };

  if (MASS_RE.test(n)) {
    if (/\b(margin|contingency|mev|allocation|allocated|budget|limit|max|maximum|growth|uncertainty|percent)\b/.test(n) || unitCand?.unit === '%') {
      return { f: 'ignore', reason: 'margin/allocation column (margins are computed from maturity)' };
    }
    return makeProp('mass', new Set(['mass', 'weight', 'wt', 'masse', 'gewicht', 'cbe', 'value', 'per', 'unit', 'each', 'single', 'of', 'the', 'dry', 'nominal', 'est', 'estimated', 'current', 'best', 'estimate']), true);
  }
  if (/\b(data ?rate|datarate|bit ?rate|bitrate|data generation|data gen|throughput)\b/.test(n) || (/\bdata\b/.test(n) && unitCand && dimEq(unitCand.dim, DIMS.dataRate))) {
    if (/\b(margin|volume|storage|budget|capacity)\b/.test(n) && !(unitCand && dimEq(unitCand.dim, DIMS.dataRate))) return { f: 'ignore', reason: 'not a data-rate column' };
    return makeProp('data_rate', DATA_NOISE);
  }
  if (/\b(power|pwr|p|consumption|draw)\b/.test(n)) {
    if (/\b(margin|contingency|mev|peak|max|maximum|min|minimum|duty|time|energy|generation|generated|solar|array|budget|allocation|allocated|factor|supply|voltage|current|bus|rail|line)\b/.test(n) || unitCand?.unit === '%') {
      return { f: 'ignore', reason: 'not a load-power column' };
    }
    return makeProp('power', POWER_NOISE);
  }

  if (/\b(qty|quantity|count|pcs|pieces|multiplicity|nos)\b/.test(nFull) || /^(no|number|nr|#|num) (of )?(units|items|pieces|off)$/.test(nFull) || nFull === '# off' || nFull === 'n') {
    return { f: 'quantity' };
  }
  if (/^(wbs\b.*|#|no|nr|num|number|id|item no|item #|item number|item nr|pos|position|ref|ref no|index|idx|item id|s no|sl no|sr no|sno|line|line no)$/.test(nFull)) return { f: 'wbs' };
  if (/\b(maturity|status|heritage|trl|readiness|confidence|basis|boe|basis of estimate|mass source|value source|data source|estimate type)\b/.test(nFull)) return { f: 'maturity' };
  if (/\b(supplier|suppliers|vendor|vendors|manufacturer|mfr|mfg|maker|brand|make|company|provider)\b/.test(nFull)) return { f: 'supplier' };
  if (/\b(note|notes|comment|comments|remark|remarks|rationale|reference|references|link|url|justification|assumptions)\b/.test(nFull)) return { f: 'notes' };
  if (/^(sub ?system|subsystems|sub systems|system|group|category|section|module|sub ?system name|group name)$/.test(nFull)) return { f: 'subsystem' };
  if (/^(description|desc|item description|component description)$/.test(nFull)) return { f: 'description' };
  if (/\bname\b/.test(nFull) && !/\b(file|sheet|project|mission)\b/.test(nFull)) return { f: 'name' };
  if (/^(component|components|item|items|element|elements|equipment|product|hardware|assembly|line item|unit name|component unit|part|parts|box|device)$/.test(nFull)) return { f: 'name' };

  // Mode-only header with a power / data-rate unit: "Nominal (W)", "Payload [W]", "Safe [kbps]".
  const mm = matchMode(n, ctx.modes);
  if (mm && unitCand) {
    const residual = ` ${n} `.replace(` ${mm.phrase} `, ' ').trim().split(' ').filter((w) => w && !POWER_NOISE.has(w));
    if (residual.length === 0) {
      const prop = props.find((p) => p.modeDependent && dimEq(propDim(p), unitCand!.dim));
      if (prop) return { f: 'prop', key: prop.key, modeId: mm.mode.id, modeSlug: mm.mode.slug, total: false, unit: unitCand };
    }
  }

  // Custom project properties by label or key ("Volume [U]").
  for (const p of props) {
    if (p.key in PROP_DIM) continue;
    const label = norm(p.label);
    const key = norm(p.key.replace(/_/g, ' '));
    if (n === label || n === key || n.startsWith(label + ' ') || n.startsWith(key + ' ')) {
      return makeProp(p.key, new Set([...label.split(' '), ...key.split(' '), 'per', 'unit', 'each', 'cbe', 'value']), true);
    }
  }
  return null;
}

function fieldLabel(field: Field, modes: Mode[]): string {
  switch (field.f) {
    case 'temp':
      return `thermal.${field.which}${field.unit === 'C' ? '' : ` (from °${field.unit})`}`;
    case 'prop': {
      const mode = field.modeSlug ? `:${field.modeSlug}` : '';
      const tot = field.total ? ' total' : '';
      return `${field.key}${mode}${tot}${field.unit ? ` (${field.unit.unit})` : ''}`;
    }
    case 'ignore':
      return `ignored: ${field.reason}`;
    default:
      void modes;
      return field.f;
  }
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

interface Rec {
  /** 0-based sheet row (for groups: the row where the group first appeared). */
  row: number;
  name: string;
  isGroup: boolean;
  indent: number;
  level: number | null;
  wbs: string | null;
  parentName: string | null;
  slugWanted: string | null;
  /** Resolved parent: another Rec, an existing component id, or null (= top). */
  parent: Rec | null;
  parentExisting: string | null;
  group: Rec | null;
  children: Rec[];
  quantity: number;
  maturity: MaturityClass;
  partNumber?: string;
  supplier?: string;
  notes?: string;
  thermal?: Component['thermal'];
  values: Record<string, ValueEntry>;
  /** SI numbers for literal values: key → (modeId | '*') → si. */
  si: Record<string, Record<string, number>>;
  /** Expressions with references, validated once slugs are known. */
  pendingRefs: { key: string; modeId: string | null; expr: string; refs: string[]; header: string }[];
}

function newRec(row: number, name: string, isGroup: boolean, maturity: MaturityClass): Rec {
  return {
    row, name, isGroup, indent: 0, level: null, wbs: null, parentName: null, slugWanted: null,
    parent: null, parentExisting: null, group: null, children: [], quantity: 1, maturity,
    values: {}, si: {}, pendingRefs: [],
  };
}

const SKIP_NAME_RE =
  /^(sub[\s-]*)?totals?\b|^sum\b|^grand\s+total|^(system\s+|mass\s+|power\s+|design\s+)?(margins?\b|contingency\s*($|[(\d:%]))|^((spacecraft|satellite|system|launch)\s+)?(dry|wet|launch)\s+mass\b|\b(sub[\s-]*)?totals?$/i;

/** A footnote under the table: "* mass excludes harness", "Note: ...", with nothing in the other columns. */
function isFootnote(raw: string, row: Cell[]): boolean {
  const s = raw.trim();
  if (row.filter((c) => !isBlank(c)).length > 1) return false;
  return /^notes?\s*[:.]/i.test(s) || (s.startsWith('*') && s.split(/\s+/).length >= 4);
}

/** Rows that state a total, a limit or a reserve under another name ("Dry mass", "Contingency 20 %", "Mass limit"). */
const SUMMARY_TAIL = '(\\s*[(\\[:=].*|\\s+(budget|limit|with|incl\\w*|excl\\w*|without|w/.*|cbe|mev|at launch)\\b.*)?$';
const SUMMARY_NAME_RE = new RegExp(
  [
    `^(overall|spacecraft|satellite|cubesat|system|s/c|estimated|current)?\\s*(dry|wet|launch|lift-?off|total|gross|net)\\s+(mass|weight|power)${SUMMARY_TAIL}`,
    '^((system|mass|power|design|launch|equipment)\\s+)?(contingency|reserve|margin|uncertainty)(\\s*\\(.*\\)|\\s*[\\d.,]+\\s*%)?$',
    '^(mass|weight|power)\\s+(limit|budget|allocation|allowance|available|remaining)(\\s*[(\\[:=].*)?$',
    `^(max|maximum|max\\.|allowable|available|remaining)\\s+(allowable\\s+|launch\\s+|available\\s+)?(mass|weight|power)${SUMMARY_TAIL}`,
    '^(gesamt\\w*|summe|totale)\\b.*$',
  ].join('|'),
  'i',
);
/** Skipped rows whose value should equal the sum of the hardware above (not limits, margins or partial sums). */
const SHEET_TOTAL_RE = /^((grand|overall|spacecraft|satellite|cubesat|system)\s+)?(totals?|dry|wet|launch|sum|gesamt\w*|summe)\b/i;

function detectHeaderRow(rows: Cell[][], ctx: ClassifyCtx): number {
  let best = -1;
  let bestScore = 0;
  const limit = Math.min(15, rows.length);
  for (let r = 0; r < limit; r++) {
    const row = rows[r] ?? [];
    let score = 0;
    let hasName = false;
    for (const c of row) {
      const f = classifyHeader(c, ctx);
      if (!f) continue;
      if (f.f === 'ignore') score += 0.25;
      else score += 1;
      if (f.f === 'name' || f.f === 'subsystem' || f.f === 'description') hasName = true;
    }
    if (hasName && score >= 2 && score > bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}

export function importComponentsFromRows(rows: Cell[][], project: Project, options: ImportOptions = {}): ImportResult {
  const warnings: string[] = [];
  const mapping: Record<string, string> = {};
  const skippedRows: number[] = [];
  const defaultMaturity: MaturityClass = options.defaultMaturity ?? 'estimate';
  const ctx: ClassifyCtx = { modes: project.modes ?? [], props: project.properties ?? [] };
  const empty = (headerRow: number): ImportResult => ({ components: [], warnings, mapping, headerRow, skippedRows });

  const root = project.components.find((c) => c.parentId === null);
  let importParent: string | null = options.parentId ?? root?.id ?? null;
  if (options.parentId && !project.components.some((c) => c.id === options.parentId)) {
    warnings.push(`Parent component "${options.parentId}" not found; importing under the spacecraft root.`);
    importParent = root?.id ?? null;
  }
  if (importParent === null) {
    warnings.push('The project has no root component; nothing imported.');
    return empty(-1);
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    warnings.push('The sheet is empty.');
    return empty(-1);
  }

  /* ---- header ---- */
  let headerRow = options.headerRow ?? detectHeaderRow(rows, ctx);
  if (headerRow < 0 || headerRow >= rows.length) {
    warnings.push('Could not find a header row (expected a column such as "Name" or "Component" plus "Mass", "Qty", "Power" … in the first 15 rows).');
    return empty(-1);
  }
  let headerCells: Cell[] = rows[headerRow] ?? [];
  let firstDataRow = headerRow + 1;
  // Two-row headers. (a) Units or mode names in the row below; (b) group titles ("Mass" merged over "CBE [g]")
  // in the row above. A merged cell arrives as one value followed by blanks, so titles are carried to the right.
  const isProp = (f: Field | null) => f?.f === 'prop' || f?.f === 'temp';
  const join = (top: string, sub: string): string => {
    const u = resolveUnit(sub.replace(/^[[(]|[\])]$/g, ''));
    return u && !/[[(]/.test(sub) ? `${top} [${sub}]` : `${top} ${sub}`;
  };
  const width = (a: Cell[], b: Cell[]) => Math.max(a.length, b.length);
  const below = rows[headerRow + 1] ?? [];
  const nameAt = headerCells.findIndex((c) => classifyHeader(c, ctx)?.f === 'name');
  if (
    Array.isArray(below) && below.some((c) => !isBlank(c)) &&
    below.every((c) => isBlank(c) || (typeof c === 'string' && !/^\s*[+-]?[\d.,]+/.test(c))) &&
    (nameAt < 0 || isBlank(below[nameAt]) || /^\W*units?\W*$/i.test(cellText(below[nameAt])))
  ) {
    const merged: Cell[] = [];
    let carry = '';
    let used = 0;
    for (let c = 0; c < width(headerCells, below); c++) {
      const top = cellText(headerCells[c]);
      const sub = cellText(below[c]);
      if (top) carry = top;
      const topField = classifyHeader(top, ctx);
      const title = top || (sub && isProp(classifyHeader(`${carry} ${sub}`, ctx)) ? carry : '');
      const both = sub && c !== nameAt ? join(title, sub) : top;
      if (sub && c !== nameAt && isProp(classifyHeader(both, ctx)) && !(isProp(topField) && (topField as { unit?: unknown }).unit)) {
        merged[c] = both;
        used++;
      } else merged[c] = headerCells[c];
    }
    if (used > 0) {
      headerCells = merged;
      firstDataRow = headerRow + 2;
      warnings.push(`${rowLabel(headerRow + 1)} was read as part of the header (units or mode names).`);
    }
  }
  const above = headerRow > 0 ? rows[headerRow - 1] : undefined;
  if (Array.isArray(above) && above.some((c) => MASS_RE.test(norm(cellText(c))) || /\b(power|data)\b/.test(norm(cellText(c))))) {
    let carry = '';
    headerCells = headerCells.map((c, i) => {
      if (cellText(above[i])) carry = cellText(above[i]);
      const own = classifyHeader(c, ctx);
      // A sheet title ("PULSE mass & power budget, rev C") is not a group title; a guess also needs a fitting unit.
      if (!carry || carry.split(' ').length > 3 || isBlank(c) || own) return c;
      const both = classifyHeader(`${carry} ${cellText(c)}`, ctx);
      return (both?.f === 'prop' && both.unit) || both?.f === 'ignore' ? `${carry} ${cellText(c)}` : c;
    });
  }
  const columns: Column[] = [];
  const seenHeader = new Map<string, number>();
  for (let col = 0; col < headerCells.length; col++) {
    const header = cellText(headerCells[col]);
    if (header === '') continue;
    const field = classifyHeader(headerCells[col], ctx) ?? { f: 'ignore', reason: 'not recognised' };
    columns.push({ col, header, field });
  }

  // Resolve duplicates / role conflicts.
  const firstOf = (f: Field['f']) => columns.find((c) => c.field.f === f);
  const dedupe = (pred: (c: Column) => boolean, keyOf: (c: Column) => string) => {
    const seen = new Set<string>();
    for (const c of columns) {
      if (!pred(c)) continue;
      const k = keyOf(c);
      if (seen.has(k)) c.field = { f: 'ignore', reason: 'duplicate column' };
      else seen.add(k);
    }
  };
  if (!firstOf('name')) {
    const desc = firstOf('description');
    const sub = columns.filter((c) => c.field.f === 'subsystem');
    if (desc) desc.field = { f: 'name' };
    else if (sub.length > 0) sub[0].field = { f: 'name' };
  }
  for (const c of columns) if (c.field.f === 'description') c.field = { f: 'notes' };
  dedupe((c) => c.field.f !== 'prop' && c.field.f !== 'ignore' && c.field.f !== 'notes', (c) => (c.field.f === 'temp' ? `temp:${(c.field as { which: string }).which}` : c.field.f));
  dedupe((c) => c.field.f === 'prop', (c) => {
    const f = c.field as Extract<Field, { f: 'prop' }>;
    return `${f.key}|${f.modeId ?? '*'}|${f.total}`;
  });

  for (const c of columns) {
    let key = c.header;
    const n = (seenHeader.get(key) ?? 0) + 1;
    seenHeader.set(key, n);
    if (n > 1) key = `${c.header} (column ${c.col + 1})`;
    mapping[key] = fieldLabel(c.field, ctx.modes);
  }

  const nameCol = firstOf('name');
  if (!nameCol) {
    warnings.push('No name/component column found; nothing imported.');
    return empty(headerRow);
  }
  const col = (f: Field['f']) => columns.find((c) => c.field.f === f)?.col;
  const subsysCol = col('subsystem');
  const parentCol = col('parent');
  const levelCol = col('level');
  const wbsCol = col('wbs');
  const qtyCol = col('quantity');
  const matCol = col('maturity');
  const slugCol = col('slug');
  const propCols = columns.filter((c) => c.field.f === 'prop') as (Column & { field: Extract<Field, { f: 'prop' }> })[];
  const tempCols = columns.filter((c) => c.field.f === 'temp') as (Column & { field: Extract<Field, { f: 'temp' }> })[];
  const textCols = columns.filter((c) => c.field.f === 'partNumber' || c.field.f === 'supplier' || c.field.f === 'notes');

  // Default units per property column.
  const defaultUnitUsed = new Set<string>();
  const unitFor = (c: Column & { field: Extract<Field, { f: 'prop' }> }): ResolvedUnit => {
    if (c.field.unit) return c.field.unit;
    const p = ctx.props.find((q) => q.key === c.field.key)!;
    const fallback = c.field.key === 'mass' ? 'kg' : p.unit;
    return tryParseUnit(fallback) ?? tryParseUnit(p.unit) ?? { unit: '', factor: 1, dim: DIMS.none };
  };

  // Decimal separator: decided once for the whole sheet from the text cells that prove it.
  // If columns disagree (loads as "0.5", masses as "1,5"), each column decides for itself.
  const numericText: string[] = [];
  const textCol: number[] = [];
  const byCol = new Map<number, Set<'comma' | 'dot' | null>>();
  for (let r = firstDataRow; r < rows.length; r++) {
    for (const c of [...propCols, ...tempCols]) {
      const v = (rows[r] ?? [])[c.col];
      if (typeof v === 'string' && /\d/.test(v)) {
        const t = cleanString(v);
        numericText.push(t);
        textCol.push(c.col);
        if (!byCol.has(c.col)) byCol.set(c.col, new Set());
        byCol.get(c.col)!.add(decimalEvidence(t));
      }
    }
  }
  const styleOf = (e: Set<'comma' | 'dot' | null>): DecimalStyle => (e.has('comma') ? (e.has('dot') ? 'mixed' : 'comma') : e.has('dot') ? 'dot' : 'unknown');
  const decimals = styleOf(new Set(numericText.map(decimalEvidence)));
  const styleFor = (c: number): DecimalStyle => {
    const own = decimals === 'mixed' && byCol.has(c) ? styleOf(byCol.get(c)!) : 'unknown';
    return own === 'unknown' ? decimals : own;
  };
  if (decimals === 'comma') warnings.push('This sheet uses a decimal comma: "1,250" was read as 1.25 and "1.250" as 1250.');
  else if (decimals !== 'dot') {
    const open = numericText.filter((_, i) => styleFor(textCol[i]) === decimals); // the other columns settled it
    const odd = open.map((t) => t.match(/^[+-]?[1-9]\d{0,2},\d{3}(?![\d.,])/)?.[0]).find(Boolean);
    if (odd) warnings.push(`"${odd}" was read as ${parseLooseNumber(odd, decimals)} (comma = thousands). If your sheet uses a decimal comma, correct these values.`);
    const dotted = open.map((t) => t.match(/^[+-]?[1-9]\d{0,2}\.\d{3}(?![\d.,])/)?.[0]).find(Boolean);
    if (dotted) warnings.push(`"${dotted}" was read as ${parseLooseNumber(dotted, decimals)} (dot = decimal point). If your sheet uses dots for thousands, correct these values.`);
  }

  /* ---- rows → records ---- */
  const recs: Rec[] = [];
  const nodes: Rec[] = []; // creation order (groups + recs)
  const groups = new Map<string, Rec>();
  let currentGroup: Rec | null = null;
  const unknownMaturity = new Map<string, number[]>();
  const badCells: string[] = [];
  const sheetTotals: { row: number; label: string; si: number }[] = [];

  const fillRow = (rec: Rec, row: Cell[], r: number) => {
    if (matCol !== undefined && !isBlank(row[matCol])) {
      const m = parseMaturity(row[matCol]);
      if (m) rec.maturity = m;
      else {
        const k = cellText(row[matCol]);
        unknownMaturity.set(k, [...(unknownMaturity.get(k) ?? []), r + 1]);
      }
    }
    if (qtyCol !== undefined && !isBlank(row[qtyCol])) {
      const qc = row[qtyCol];
      let q: number | null = null;
      if (typeof qc === 'number') q = qc;
      else if (typeof qc === 'string') {
        const m = cleanString(qc).match(/^[x×]?\s*([\d.,]+)\s*[x×]?\s*(pcs|pc|units|unit|ea|off)?\.?$/i);
        q = m ? parseLooseNumber(m[1], styleFor(qtyCol)) : null;
      }
      if (q === null || !Number.isFinite(q) || q < 0 || !Number.isInteger(q)) {
        warnings.push(`${rowLabel(r)} "${rec.name}": quantity "${cellText(qc)}" is not a whole number ≥ 0; using 1.`);
        rec.quantity = 1;
      } else {
        rec.quantity = q;
        if (q === 0) warnings.push(`${rowLabel(r)} "${rec.name}": quantity 0 — it will count as nothing in the totals.`);
      }
    }
    for (const tc of textCols) {
      const v = cellText(row[tc.col]);
      if (!v) continue;
      if (tc.field.f === 'partNumber') rec.partNumber = rec.partNumber ? `${rec.partNumber} / ${v}` : v;
      else if (tc.field.f === 'supplier') rec.supplier = rec.supplier ? `${rec.supplier} / ${v}` : v;
      else rec.notes = rec.notes ? `${rec.notes} — ${v}` : v;
    }
    for (const tc of tempCols) {
      const t = parseTempCell(row[tc.col], tc.field.unit, styleFor(tc.col));
      if (t === null) continue;
      if (!t.ok) {
        badCells.push(`${rowLabel(r)} "${rec.name}", ${tc.header}: ${t.reason}; skipped.`);
        continue;
      }
      rec.thermal = { ...(rec.thermal ?? {}), [tc.field.which]: t.value };
    }
    // Numeric properties: per-unit columns first, then totals (÷ qty) where no per-unit value exists.
    const ordered = [...propCols.filter((c) => !c.field.total), ...propCols.filter((c) => c.field.total)];
    for (const pc of ordered) {
      const prop = ctx.props.find((q) => q.key === pc.field.key)!;
      const dim = propDim(prop);
      const unit = unitFor(pc);
      const v = parseValueCell(row[pc.col], dim, unit, styleFor(pc.col));
      if (v.kind === 'empty') {
        if (v.tbd) badCells.push(`${rowLabel(r)} "${rec.name}", ${pc.header}: "${cellText(row[pc.col])}" left blank.`);
        continue;
      }
      if (v.kind === 'bad') {
        badCells.push(`${rowLabel(r)} "${rec.name}", ${pc.header}: ${v.reason}; skipped.`);
        continue;
      }
      if (v.kind === 'value' && v.usedDefault && !pc.field.unit) defaultUnitUsed.add(`${pc.header}|${unit.unit}`);
      const modeKey = prop.modeDependent ? (pc.field.modeId ?? '*') : '*';
      if (!prop.modeDependent && pc.field.modeId) continue;
      const existing = rec.si[prop.key]?.[modeKey];
      const hasPerUnit = (prop.modeDependent ? (pc.field.modeId ? rec.values[prop.key]?.byMode?.[pc.field.modeId] : rec.values[prop.key]?.expr) : rec.values[prop.key]?.expr) !== undefined;
      let expr: string;
      let si: number | undefined;
      if (pc.field.total) {
        if (hasPerUnit) {
          if (v.kind === 'value' && existing !== undefined) {
            const expect = existing * rec.quantity;
            if (Math.abs(expect - v.si) > 0.01 * Math.max(Math.abs(v.si), 1e-12)) {
              warnings.push(`${rowLabel(r)} "${rec.name}": ${pc.header} (${v.expr}) ≠ quantity × unit value; the unit value was used.`);
            }
          }
          continue;
        }
        if (rec.quantity === 0) continue;
        if (v.kind === 'value') {
          expr = fmtUnit(v.num / rec.quantity, v.unit);
          si = v.si / rec.quantity;
        } else {
          expr = rec.quantity === 1 ? v.expr : `(${v.expr}) / ${rec.quantity}`;
          if (v.si !== undefined) si = v.si / rec.quantity;
        }
      } else {
        expr = v.expr;
        si = v.si;
      }
      if (v.si !== undefined && v.si < 0) warnings.push(`${rowLabel(r)} "${rec.name}", ${pc.header}: negative value ${v.expr} kept as entered.`);
      const entry: ValueEntry = rec.values[prop.key] ?? {};
      if (prop.modeDependent && pc.field.modeId) entry.byMode = { ...(entry.byMode ?? {}), [pc.field.modeId]: expr };
      else entry.expr = expr;
      rec.values[prop.key] = entry;
      if (si !== undefined) rec.si[prop.key] = { ...(rec.si[prop.key] ?? {}), [modeKey]: si };
      if (v.kind === 'expr' && v.refs.length > 0) rec.pendingRefs.push({ key: prop.key, modeId: prop.modeDependent ? (pc.field.modeId ?? null) : null, expr, refs: v.refs, header: pc.header });
    }
    if (slugCol !== undefined && !isBlank(row[slugCol])) rec.slugWanted = cellText(row[slugCol]);
  };

  const rowHasNumbers = (row: Cell[]) =>
    propCols.some((pc) => {
      const c = row[pc.col];
      return typeof c === 'number' || (typeof c === 'string' && /\d/.test(c));
    });

  for (let r = firstDataRow; r < rows.length; r++) {
    const row = rows[r] ?? [];
    if (!Array.isArray(row) || row.every(isBlank)) continue;
    const nameRaw = row[nameCol.col];
    const name = cellText(nameRaw).replace(/^[-•*·>└├│─|+]+\s*/, '').trim();
    const subText = subsysCol !== undefined ? cellText(row[subsysCol]) : '';

    const anyTotal = () => row.some((c) => typeof c === 'string' && /^(sub[\s-]*)?totals?\b|^grand\s+total|\btotals?$/i.test(c.trim()));
    if ((name && (SKIP_NAME_RE.test(name) || SUMMARY_NAME_RE.test(name))) || (!name && subText && SKIP_NAME_RE.test(subText)) || (!name && anyTotal())) {
      skippedRows.push(r);
      const label = name || subText || row.map(cellText).find(Boolean) || '';
      if (SHEET_TOTAL_RE.test(label)) {
        const mc = propCols.find((c) => c.field.key === 'mass' && c.field.total && !isBlank(row[c.col])) ?? propCols.find((c) => c.field.key === 'mass' && !isBlank(row[c.col]));
        const v = mc ? parseValueCell(row[mc.col], DIMS.mass, unitFor(mc), styleFor(mc.col)) : null;
        if (v && v.kind === 'value' && v.si > 0) sheetTotals.push({ row: r, label, si: v.si });
      }
      warnings.push(`${rowLabel(r)} "${name || subText || 'total'}" skipped (totals and margins are computed by Satsheet).`);
      continue;
    }

    const footnote = name ? cellText(nameRaw) : subText;
    if (isFootnote(footnote, row)) {
      skippedRows.push(r);
      warnings.push(`${rowLabel(r)} "${footnote.length > 40 ? `${footnote.slice(0, 40)}…` : footnote}" skipped (looks like a footnote).`);
      continue;
    }

    if (subsysCol !== undefined && subText) {
      const key = norm(subText);
      let g = groups.get(key);
      if (!g) {
        g = newRec(r, subText, true, defaultMaturity);
        groups.set(key, g);
        nodes.push(g);
      }
      currentGroup = g;
      if (!name) {
        // A subsystem row: its own cells describe the group.
        fillRow(g, row, r);
        continue;
      }
    }

    if (!name) {
      skippedRows.push(r);
      warnings.push(rowHasNumbers(row) ? `${rowLabel(r)} has values but no name; skipped.` : `${rowLabel(r)} has no name; skipped.`);
      continue;
    }

    const rec = newRec(r, name, false, defaultMaturity);
    if (typeof nameRaw === 'string') {
      const lead = nameRaw.match(/^[ \t\u00a0]*/)?.[0] ?? '';
      rec.indent = [...lead].reduce((s, ch) => s + (ch === '\t' ? 4 : 1), 0);
    }
    if (levelCol !== undefined && !isBlank(row[levelCol])) {
      const lv = typeof row[levelCol] === 'number' ? (row[levelCol] as number) : parseLooseNumber(cellText(row[levelCol]));
      if (lv !== null && Number.isFinite(lv)) rec.level = Math.round(lv);
    }
    if (wbsCol !== undefined && !isBlank(row[wbsCol])) {
      const w = cellText(row[wbsCol]).replace(/\.$/, '');
      if (/^\d+(\.\d+)*$/.test(w)) rec.wbs = w;
    }
    if (parentCol !== undefined && !isBlank(row[parentCol])) rec.parentName = cellText(row[parentCol]);
    rec.group = subsysCol !== undefined ? currentGroup : null;
    fillRow(rec, row, r);
    recs.push(rec);
    nodes.push(rec);
  }

  if (nodes.length === 0) {
    warnings.push('No component rows found below the header.');
    return empty(headerRow);
  }

  /* ---- hierarchy ---- */
  const hasParents = recs.some((x) => x.parentName !== null);
  const hasLevels = recs.some((x) => x.level !== null);
  const hasWbs = recs.some((x) => x.wbs !== null && x.wbs.includes('.'));
  const indents = recs.map((x) => x.indent);
  const minIndent = indents.length ? Math.min(...indents) : 0;
  const hasIndent = indents.some((i) => i !== minIndent);

  const byDepthStack = (depthOf: (x: Rec, prev: number) => number) => {
    const stack: { rec: Rec; depth: number }[] = [];
    let prevDepth = 1;
    let jumped = false;
    for (const x of recs) {
      const d = Math.max(1, depthOf(x, prevDepth));
      while (stack.length && stack[stack.length - 1].depth >= d) stack.pop();
      const top = stack[stack.length - 1];
      if (top && d > top.depth + 1) jumped = true;
      if (!top && d > 1) jumped = true;
      x.parent = top ? top.rec : null;
      stack.push({ rec: x, depth: d });
      prevDepth = d;
    }
    if (jumped) warnings.push('Some rows skip a hierarchy level; they were attached to the nearest row above.');
  };

  let method = 'flat';
  if (hasParents) {
    method = 'parent column';
    const byName = new Map<string, Rec>();
    for (const x of [...recs, ...groups.values()]) if (!byName.has(norm(x.name))) byName.set(norm(x.name), x);
    const existingByName = new Map<string, string>();
    for (const c of project.components) if (!existingByName.has(norm(c.name))) existingByName.set(norm(c.name), c.id);
    for (const x of recs) {
      if (x.parentName === null) continue;
      const p = byName.get(norm(x.parentName));
      if (p && p !== x) x.parent = p;
      else if (existingByName.has(norm(x.parentName))) x.parentExisting = existingByName.get(norm(x.parentName))!;
      else warnings.push(`${rowLabel(x.row)} "${x.name}": parent "${x.parentName}" not found; placed at the top level.`);
    }
    // Break cycles.
    for (const x of recs) {
      const seen = new Set<Rec>([x]);
      let p = x.parent;
      while (p) {
        if (seen.has(p)) {
          warnings.push(`${rowLabel(x.row)} "${x.name}": circular parent chain; placed at the top level.`);
          x.parent = null;
          break;
        }
        seen.add(p);
        p = p.parent;
      }
    }
  } else if (hasLevels) {
    method = 'level column';
    const minLevel = Math.min(...recs.filter((x) => x.level !== null).map((x) => x.level!));
    byDepthStack((x, prev) => (x.level === null ? prev : x.level - minLevel + 1));
  } else if (hasWbs) {
    method = 'WBS numbering';
    const byCode = new Map<string, Rec>();
    let prev: Rec | null = null;
    for (const x of recs) {
      if (x.wbs !== null) {
        if (byCode.has(x.wbs)) warnings.push(`${rowLabel(x.row)}: WBS number ${x.wbs} is used twice.`);
        else byCode.set(x.wbs, x);
        // "1.0" (or "2.1.0") is the parent of "1.1" ("2.1.1") in NASA/PMI-style numbering.
        const short = x.wbs.replace(/(\.0)+$/, '');
        if (short !== x.wbs && !byCode.has(short)) byCode.set(short, x);
        const segs = x.wbs.split('.');
        x.parent = null;
        for (let k = segs.length - 1; k >= 1; k--) {
          const p = byCode.get(segs.slice(0, k).join('.'));
          if (p && p !== x) {
            x.parent = p;
            break;
          }
        }
      } else if (prev) x.parent = prev.parent;
      prev = x;
    }
  } else if (hasIndent) {
    method = 'indentation';
    const steps = indents.map((i) => i - minIndent).filter((i) => i > 0);
    const unit = Math.min(...steps);
    byDepthStack((x) => Math.round((x.indent - minIndent) / unit) + 1);
  }
  if (method === 'flat' && subsysCol === undefined) {
    // No indentation, numbering or parent column, yet subsystem rows may carry the subtotal of the rows below
    // (often only bold in the original, which is lost here).
    const mass = (x: Rec) => (x.si.mass?.['*'] ?? 0) * x.quantity;
    const spans: { head: Rec; kids: Rec[] }[] = [];
    let covered = 0;
    for (let i = 0; i < recs.length; i++) {
      const own = mass(recs[i]);
      if (own <= 0 || recs[i].quantity !== 1) continue;
      let sum = 0;
      for (let k = i + 1; k < recs.length; k++) {
        sum += mass(recs[k]);
        if (sum > own * 1.005) break;
        if (Math.abs(sum - own) <= 0.005 * own) {
          spans.push({ head: recs[i], kids: recs.slice(i + 1, k + 1) });
          covered += k - i + 1;
          i = k;
          break;
        }
      }
    }
    const real = spans.filter((sp) => sp.kids.length >= 2);
    if (real.length >= 2 && covered === recs.length) {
      method = 'subtotal rows';
      for (const sp of spans) for (const kid of sp.kids) kid.parent = sp.head;
      warnings.push(`Rows ${spans.map((sp) => `"${sp.head.name}"`).join(', ')} equal the sum of the rows below them; they were read as subsystems containing those rows.`);
    } else {
      for (const sp of real) {
        warnings.push(`${rowLabel(sp.head.row)} "${sp.head.name}": its mass equals the sum of the ${sp.kids.length} rows below it. If it is a subtotal, delete it or indent those rows; as imported, that mass counts twice.`);
      }
      for (let i = 3; i < recs.length; i++) {
        const above = recs.slice(0, i).reduce((t, x) => t + mass(x), 0);
        if (above > 0 && Math.abs(mass(recs[i]) - above) <= 0.001 * above) {
          warnings.push(`${rowLabel(recs[i].row)} "${recs[i].name}": its mass equals the sum of all ${i} rows above it. If it is a total, delete it; as imported, that mass counts twice.`);
        }
      }
    }
  }
  if (method !== 'flat' && subsysCol !== undefined) method += ' + subsystem column';
  else if (subsysCol !== undefined) method = 'subsystem column';
  mapping['(hierarchy)'] = method;

  for (const x of recs) if (!x.parent && !x.parentExisting && x.group) x.parent = x.group;
  for (const x of nodes) if (x.parent) x.parent.children.push(x);

  /* ---- subtotal detection (bottom-up) ---- */
  const rolledCache = new Map<Rec, Map<string, number>>();
  const modeKeysFor = (key: string): string[] => {
    const p = ctx.props.find((q) => q.key === key);
    return p?.modeDependent ? ctx.modes.map((m) => m.id) : ['*'];
  };
  const ownSi = (x: Rec, key: string, mk: string): number | null => {
    const s = x.si[key];
    if (!s) return null;
    if (mk === '*') return s['*'] ?? null;
    return s[mk] ?? s['*'] ?? null;
  };
  const hasNonLiteral = (x: Rec, key: string) => x.values[key] !== undefined && x.pendingRefs.some((p) => p.key === key);
  const rolled = (x: Rec, key: string, mk: string): number => {
    const cacheKey = `${key}|${mk}`;
    const c = rolledCache.get(x)?.get(cacheKey);
    if (c !== undefined) return c;
    const own = x.values[key] ? (ownSi(x, key, mk) ?? 0) : 0;
    const v = x.quantity * (own + x.children.reduce((s, ch) => s + rolled(ch, key, mk), 0));
    if (!rolledCache.has(x)) rolledCache.set(x, new Map());
    rolledCache.get(x)!.set(cacheKey, v);
    return v;
  };
  const postOrder: Rec[] = [];
  const visit = (x: Rec) => {
    for (const ch of x.children) visit(ch);
    postOrder.push(x);
  };
  for (const x of nodes) if (!x.parent) visit(x);
  for (const x of postOrder) {
    if (x.children.length === 0) continue;
    for (const key of Object.keys(x.values)) {
      if (hasNonLiteral(x, key)) continue;
      const prop = ctx.props.find((q) => q.key === key);
      if (!prop) continue;
      let compared = 0;
      let matched = 0;
      let childSumShown = 0;
      let ownShown = 0;
      for (const mk of modeKeysFor(key)) {
        const own = ownSi(x, key, mk);
        if (own === null) continue;
        const sum = x.children.reduce((s, ch) => s + rolled(ch, key, mk), 0);
        if (sum === 0 && own === 0) continue;
        compared++;
        if (sum > 0 && Math.abs(own - sum) <= 0.005 * Math.abs(sum)) matched++;
        if (!childSumShown) {
          childSumShown = sum;
          ownShown = own;
        }
      }
      if (compared === 0) continue;
      const shownUnit = key === 'mass' ? 'kg' : prop.unit;
      if (matched === compared) {
        delete x.values[key];
        delete x.si[key];
        warnings.push(`${rowLabel(x.row)} "${x.name}": ${prop.label.toLowerCase()} equals the sum of its children (${formatNumber(childSumShown, 4)} ${shownUnit}); treated as subtotal, own value dropped.`);
      } else if (childSumShown > 0) {
        warnings.push(`${rowLabel(x.row)} "${x.name}": has its own ${prop.label.toLowerCase()} (${formatNumber(ownShown, 4)} ${shownUnit}) and children summing to ${formatNumber(childSumShown, 4)} ${shownUnit}; both are counted — check it is not a subtotal.`);
      }
      // Invalidate cached roll-ups of this node (values changed).
      rolledCache.delete(x);
    }
  }

  /* ---- cross-check against the sheet's own total ---- */
  if (sheetTotals.length > 0 && !nodes.some((x) => hasNonLiteral(x, 'mass'))) {
    rolledCache.clear();
    const tops = nodes.filter((x) => !x.parent);
    const got = tops.reduce((t, x) => t + rolled(x, 'mass', '*'), 0);
    const close = (a: number, b: number) => Math.abs(a - b) <= 0.01 * Math.max(a, b);
    if (!sheetTotals.some((t) => close(t.si, got))) {
      const t = sheetTotals[0];
      const once = (x: Rec): number => (ownSi(x, 'mass', '*') ?? 0) + x.children.reduce((q, c) => q + once(c), 0);
      const hint = sheetTotals.some((q) => close(q.si, tops.reduce((a, x) => a + once(x), 0)))
        ? ' The two agree if quantities are ignored, so the mass column seems to already include the quantity: rename its header to "Total mass" and import again.'
        : ' Check units, skipped cells and subtotals before using these numbers.';
      warnings.unshift(`The sheet's own total (${rowLabel(t.row)} "${t.label}", ${formatNumber(t.si, 4)} kg) does not match the imported mass (${formatNumber(got, 4)} kg).${hint}`);
    }
  }

  /* ---- ids, slugs, components ---- */
  const existingIds = new Set(project.components.map((c) => c.id));
  const taken = new Set<string>([...project.components.map((c) => c.slug), ...(project.parameters ?? []).map((p) => p.slug)]);
  const prefix = options.idPrefix ?? 'c_imp';
  let idN = 1;
  const nextId = () => {
    while (existingIds.has(`${prefix}_${idN}`)) idN++;
    const id = `${prefix}_${idN++}`;
    existingIds.add(id);
    return id;
  };
  const ids = new Map<Rec, string>();
  const slugs = new Map<Rec, string>();
  for (const x of nodes) {
    ids.set(x, nextId());
    let slug: string;
    if (x.slugWanted && SLUG_RE.test(x.slugWanted) && !taken.has(x.slugWanted) && !RESERVED_SLUGS.has(x.slugWanted)) slug = x.slugWanted;
    else {
      if (x.slugWanted) warnings.push(`${rowLabel(x.row)} "${x.name}": slug "${x.slugWanted}" is invalid or already used; generated a new one.`);
      slug = slugify(x.name, taken);
    }
    taken.add(slug);
    slugs.set(x, slug);
  }

  // Validate formulas with references now that all slugs are known.
  const firstSegs = new Set<string>([...taken, ...RESERVED_FIRST_SEGMENTS]);
  for (const x of nodes) {
    for (const p of x.pendingRefs) {
      const bad = p.refs.filter((ref) => !firstSegs.has(ref.split('.')[0]));
      if (bad.length === 0) continue;
      const entry = x.values[p.key];
      if (entry) {
        if (p.modeId && entry.byMode) delete entry.byMode[p.modeId];
        else delete entry.expr;
        if (!entry.expr && (!entry.byMode || Object.keys(entry.byMode).length === 0)) delete x.values[p.key];
      }
      badCells.push(`${rowLabel(x.row)} "${x.name}", ${p.header}: "${p.expr}" is not a number or a valid formula (unknown ${bad.join(', ')}); skipped.`);
    }
  }

  warnings.push(...badCells);
  for (const k of defaultUnitUsed) {
    const [header, unit] = k.split('|');
    warnings.push(`Column "${header}" has no unit; plain numbers were read as ${unit}.`);
  }
  for (const [word, rws] of unknownMaturity) {
    warnings.push(`Maturity "${word}" not recognised (rows ${rws.join(', ')}); used "${defaultMaturity}".`);
  }

  const baseSort = project.components.reduce((m, c) => Math.max(m, Number.isFinite(c.sort) ? c.sort : 0), 0) + 1;
  const components: Component[] = nodes.map((x, i) => {
    const parentId = x.parent ? ids.get(x.parent)! : (x.parentExisting ?? importParent!);
    const c: Component = {
      id: ids.get(x)!,
      parentId,
      name: x.name,
      slug: slugs.get(x)!,
      kind: x.children.length > 0 || x.isGroup ? 'subsystem' : 'unit',
      quantity: x.quantity,
      maturity: x.maturity,
      sort: baseSort + i,
      values: x.values,
    };
    if (x.partNumber) c.partNumber = x.partNumber;
    if (x.supplier) c.supplier = x.supplier;
    if (x.notes) c.notes = x.notes;
    if (x.thermal) c.thermal = x.thermal;
    return c;
  });

  return { components, warnings, mapping, headerRow, skippedRows };
}

/* ------------------------------------------------------------------ */
/* Template export                                                     */
/* ------------------------------------------------------------------ */

const BUILTIN_HEADER: Record<string, string> = { mass: 'Mass', power: 'Power', data_rate: 'Data rate' };

/**
 * Rows of a spreadsheet template for import, pre-filled with the project's
 * existing components (depth-first, root excluded). Importing these rows into a
 * copy of the project with only its root reproduces the same tree and values.
 */
export function exportImportTemplateRows(project: Project): Cell[][] {
  const modes = project.modes ?? [];
  const props = project.properties ?? [];
  interface Col { header: string; get: (c: Component, depth: number) => Cell }
  const cols: Col[] = [
    { header: 'Level', get: (_c, d) => d },
    { header: 'Name', get: (c) => c.name },
    { header: 'Qty', get: (c) => c.quantity },
    { header: 'Maturity', get: (c) => c.maturity },
  ];
  const valueCell = (expr: string | undefined, unit: string, dim: Dim): Cell => {
    if (expr === undefined || expr.trim() === '') return null;
    const target = tryParseUnit(unit);
    if (!target) return expr;
    const v = parseValueCell(expr, dim, target, 'dot');
    if (v.kind === 'value') return Number((v.si / target.factor).toPrecision(12));
    return expr;
  };
  const order = ['mass', 'power', 'data_rate', ...props.map((p) => p.key).filter((k) => !(k in BUILTIN_HEADER))];
  for (const key of order) {
    const p = props.find((q) => q.key === key);
    if (!p) continue;
    const unit = key === 'mass' ? 'kg' : key in BUILTIN_HEADER ? p.unit : p.displayUnit || p.unit;
    const label = BUILTIN_HEADER[key] ?? p.label;
    const dim = propDim(p);
    if (p.modeDependent) {
      for (const m of modes) {
        cols.push({
          header: `${label} ${m.name} [${unit}]`,
          get: (c) => valueCell(c.values[key]?.byMode?.[m.id] ?? c.values[key]?.expr, unit, dim),
        });
      }
    } else {
      cols.push({ header: `${label} [${unit}]`, get: (c) => valueCell(c.values[key]?.expr, unit, dim) });
    }
  }
  cols.push(
    { header: 'Part number', get: (c) => c.partNumber ?? null },
    { header: 'Supplier', get: (c) => c.supplier ?? null },
    { header: 'Op min [°C]', get: (c) => c.thermal?.opMinC ?? null },
    { header: 'Op max [°C]', get: (c) => c.thermal?.opMaxC ?? null },
    { header: 'Notes', get: (c) => c.notes ?? null },
    { header: 'Slug', get: (c) => c.slug },
  );

  const rows: Cell[][] = [cols.map((c) => c.header)];
  const root = project.components.find((c) => c.parentId === null);
  if (!root) return rows;
  const kids = new Map<string, Component[]>();
  for (const c of project.components) {
    if (c.parentId === null) continue;
    const list = kids.get(c.parentId) ?? [];
    list.push(c);
    kids.set(c.parentId, list);
  }
  for (const list of kids.values()) list.sort((a, b) => a.sort - b.sort);
  const seen = new Set<string>();
  const walk = (id: string, depth: number) => {
    for (const c of kids.get(id) ?? []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      rows.push(cols.map((col) => col.get(c, depth)));
      walk(c.id, depth + 1);
    }
  };
  walk(root.id, 1);
  return rows;
}
