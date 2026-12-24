/**
 * Dimension-vector unit system.
 *
 * Every quantity is stored as an SI magnitude plus a dimension vector over the
 * base dimensions [kg, m, s, A, K, mol, cd, bit]. Angles (rad, deg, …) are
 * dimensionless (rad = 1, deg = π/180). `dB`/`dBi` are dimensionless *labels*
 * (factor 1): "3 dB" is the number 3; use db()/undb() to convert ratios.
 *
 * Unit strings: atoms joined with `*` and `/`, each with an optional integer
 * exponent `^n` (e.g. "W/m^2", "kg*m^2", "bit/s"). `/` is left-associative,
 * so "W/m^2/K" = W·m⁻²·K⁻¹. A leading "1" is allowed ("1/s").
 */

export type Dim = readonly number[]; // length 8

export const BASE_NAMES = ['kg', 'm', 's', 'A', 'K', 'mol', 'cd', 'bit'] as const;
const N = 8;

export const DIMLESS: Dim = Object.freeze([0, 0, 0, 0, 0, 0, 0, 0]);

function d(kg = 0, m = 0, s = 0, A = 0, K = 0, mol = 0, cd = 0, bit = 0): Dim {
  return Object.freeze([kg, m, s, A, K, mol, cd, bit]);
}

export const DIMS = {
  none: DIMLESS,
  mass: d(1),
  length: d(0, 1),
  time: d(0, 0, 1),
  current: d(0, 0, 0, 1),
  temperature: d(0, 0, 0, 0, 1),
  amount: d(0, 0, 0, 0, 0, 1),
  luminous: d(0, 0, 0, 0, 0, 0, 1),
  data: d(0, 0, 0, 0, 0, 0, 0, 1),
  area: d(0, 2),
  volume: d(0, 3),
  frequency: d(0, 0, -1),
  force: d(1, 1, -2),
  pressure: d(1, -1, -2),
  energy: d(1, 2, -2),
  power: d(1, 2, -3),
  charge: d(0, 0, 1, 1),
  voltage: d(1, 2, -3, -1),
  resistance: d(1, 2, -3, -2),
  dataRate: d(0, 0, -1, 0, 0, 0, 0, 1),
  irradiance: d(1, 0, -3),
  inertia: d(1, 2),
  magneticField: d(1, 0, -2, -1),
} as const;

export function dimEq(a: Dim, b: Dim): boolean {
  for (let i = 0; i < N; i++) if (Math.abs(a[i] - b[i]) > 1e-9) return false;
  return true;
}
export function isDimless(a: Dim): boolean {
  return dimEq(a, DIMLESS);
}
export function dimMul(a: Dim, b: Dim): Dim {
  const r = new Array(N);
  for (let i = 0; i < N; i++) r[i] = a[i] + b[i];
  return r;
}
export function dimDiv(a: Dim, b: Dim): Dim {
  const r = new Array(N);
  for (let i = 0; i < N; i++) r[i] = a[i] - b[i];
  return r;
}
export function dimPow(a: Dim, p: number): Dim {
  const r = new Array(N);
  for (let i = 0; i < N; i++) r[i] = a[i] * p;
  return r;
}
/** True if every exponent is (numerically) an integer. */
export function dimIsIntegral(a: Dim): boolean {
  for (let i = 0; i < N; i++) if (Math.abs(a[i] - Math.round(a[i])) > 1e-9) return false;
  return true;
}
export function dimRound(a: Dim): Dim {
  const r = new Array(N);
  for (let i = 0; i < N; i++) r[i] = Math.round(a[i]) === 0 ? 0 : Math.round(a[i]);
  return r;
}

/* ------------------------------------------------------------------ */
/* Unit table                                                          */
/* ------------------------------------------------------------------ */

interface UnitDef {
  factor: number; // SI value of 1 unit
  dim: Dim;
  prefixable: boolean;
}

const PREFIXES: Record<string, number> = {
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  'µ': 1e-6, // U+00B5 micro sign
  'μ': 1e-6, // U+03BC greek mu
  m: 1e-3,
  c: 1e-2,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
};

/** CubeSat unit volume: 10 cm × 10 cm × 11.35 cm (CubeSat Design Specification). */
export const CUBESAT_U_M3 = 0.1 * 0.1 * 0.1135;
export const JULIAN_YEAR_S = 365.25 * 86400;

const U: Record<string, UnitDef> = {
  // mass
  g: { factor: 1e-3, dim: DIMS.mass, prefixable: true },
  t: { factor: 1000, dim: DIMS.mass, prefixable: false },
  lb: { factor: 0.45359237, dim: DIMS.mass, prefixable: false },
  oz: { factor: 0.45359237 / 16, dim: DIMS.mass, prefixable: false }, // avoirdupois ounce
  // length
  m: { factor: 1, dim: DIMS.length, prefixable: true },
  // time
  s: { factor: 1, dim: DIMS.time, prefixable: true },
  min: { factor: 60, dim: DIMS.time, prefixable: false },
  h: { factor: 3600, dim: DIMS.time, prefixable: false },
  d: { factor: 86400, dim: DIMS.time, prefixable: false },
  day: { factor: 86400, dim: DIMS.time, prefixable: false },
  yr: { factor: JULIAN_YEAR_S, dim: DIMS.time, prefixable: false },
  // electrical, thermal, other base
  A: { factor: 1, dim: DIMS.current, prefixable: true },
  K: { factor: 1, dim: DIMS.temperature, prefixable: true },
  mol: { factor: 1, dim: DIMS.amount, prefixable: true },
  cd: { factor: 1, dim: DIMS.luminous, prefixable: false },
  // data
  bit: { factor: 1, dim: DIMS.data, prefixable: true },
  b: { factor: 1, dim: DIMS.data, prefixable: true },
  B: { factor: 8, dim: DIMS.data, prefixable: true },
  bps: { factor: 1, dim: DIMS.dataRate, prefixable: true },
  // derived
  W: { factor: 1, dim: DIMS.power, prefixable: true },
  J: { factor: 1, dim: DIMS.energy, prefixable: true },
  Wh: { factor: 3600, dim: DIMS.energy, prefixable: true },
  Ah: { factor: 3600, dim: DIMS.charge, prefixable: true },
  C: { factor: 1, dim: DIMS.charge, prefixable: true },
  V: { factor: 1, dim: DIMS.voltage, prefixable: true },
  Ohm: { factor: 1, dim: DIMS.resistance, prefixable: true },
  ohm: { factor: 1, dim: DIMS.resistance, prefixable: true },
  'Ω': { factor: 1, dim: DIMS.resistance, prefixable: true },
  Hz: { factor: 1, dim: DIMS.frequency, prefixable: true },
  N: { factor: 1, dim: DIMS.force, prefixable: true },
  Pa: { factor: 1, dim: DIMS.pressure, prefixable: true },
  T: { factor: 1, dim: DIMS.magneticField, prefixable: true }, // tesla (prefixed: uT, nT)
  L: { factor: 1e-3, dim: DIMS.volume, prefixable: true },
  U: { factor: CUBESAT_U_M3, dim: DIMS.volume, prefixable: false },
  rpm: { factor: (2 * Math.PI) / 60, dim: DIMS.frequency, prefixable: false },
  // absolute temperature with offset (only allowed alone, never in compound units)
  degC: { factor: 1, dim: DIMS.temperature, prefixable: false },
  '°C': { factor: 1, dim: DIMS.temperature, prefixable: false },
  // angles & dimensionless
  rad: { factor: 1, dim: DIMLESS, prefixable: true },
  deg: { factor: Math.PI / 180, dim: DIMLESS, prefixable: false },
  arcmin: { factor: Math.PI / 180 / 60, dim: DIMLESS, prefixable: false },
  arcsec: { factor: Math.PI / 180 / 3600, dim: DIMLESS, prefixable: false },
  sr: { factor: 1, dim: DIMLESS, prefixable: false },
  '%': { factor: 0.01, dim: DIMLESS, prefixable: false },
  ppm: { factor: 1e-6, dim: DIMLESS, prefixable: false },
  dB: { factor: 1, dim: DIMLESS, prefixable: false },
  dBi: { factor: 1, dim: DIMLESS, prefixable: false },
  dBic: { factor: 1, dim: DIMLESS, prefixable: false },
};

export interface ParsedUnit {
  factor: number;
  dim: Dim;
  /** Offset units (degC): SI = value·factor + offset. */
  offset?: number;
}

/** Offset (affine) units. Only valid as a standalone unit. */
export const OFFSET_UNITS: Record<string, number> = { degC: 273.15, '°C': 273.15 };
export const ZERO_CELSIUS_K = 273.15;

const SUB_UNIT_FORBIDDEN = new Set(['bit', 'b', 'B', 'bps']);

/** Error text for an unknown unit atom, with a hint for lower-case "mbps"/"mbit". */
export function unknownUnitMessage(sym: string): string {
  const m = /^m(bit|b|B|bps)$/.exec(sym);
  return m ? `Unknown unit "${sym}": use "M${m[1]}" for mega (10^6); a small m means milli` : `Unknown unit "${sym}"`;
}

/** Look up a single unit atom such as "kg", "mW", "kbit", "%". Returns null if unknown. */
export function lookupAtom(sym: string): ParsedUnit | null {
  const exact = U[sym];
  if (exact) return { factor: exact.factor, dim: exact.dim };
  // Try SI prefix + prefixable unit (prefixes are 1 char).
  if (sym.length >= 2) {
    const p = PREFIXES[sym[0]];
    const base = U[sym.slice(1)];
    // Nobody budgets in milli-bits: "10 mbps" means 10 Mbps, not 0.01 bit/s. Reject it rather than guess.
    if (p !== undefined && p < 1 && base && SUB_UNIT_FORBIDDEN.has(sym.slice(1))) return null;
    if (p !== undefined && base && base.prefixable) return { factor: p * base.factor, dim: base.dim };
  }
  return null;
}

export function isUnitAtom(sym: string): boolean {
  return lookupAtom(sym) !== null;
}

export class UnitError extends Error {}

const unitCache = new Map<string, ParsedUnit>();

/** Parse a unit string ("W/m^2", "kbit/s", "kg*m^2", "%", ""). Throws UnitError if invalid. */
export function parseUnit(text: string): ParsedUnit {
  const key = text;
  const cached = unitCache.get(key);
  if (cached) return cached;
  const s = text.trim();
  if (OFFSET_UNITS[s] !== undefined) {
    const r = { factor: 1, dim: DIMS.temperature, offset: OFFSET_UNITS[s] };
    unitCache.set(key, r);
    return r;
  }
  if (s === '' || s === '1') {
    const r = { factor: 1, dim: DIMLESS };
    unitCache.set(key, r);
    return r;
  }
  let i = 0;
  let factor = 1;
  let dim: Dim = DIMLESS;
  let op: '*' | '/' = '*';
  let expectAtom = true;
  while (i < s.length) {
    const ch = s[i];
    if (ch === ' ') {
      i++;
      continue;
    }
    if (expectAtom) {
      const m = /^([A-Za-z%µμΩ°][A-Za-z0-9µμΩ]*|1)/.exec(s.slice(i));
      if (!m) throw new UnitError(`Invalid unit "${text}" near "${s.slice(i)}"`);
      const sym = m[1];
      if (OFFSET_UNITS[sym] !== undefined) {
        throw new UnitError(`"${sym}" is an absolute temperature and cannot be part of a compound unit; use K for temperature differences and rates`);
      }
      i += sym.length;
      let atom: ParsedUnit | null = sym === '1' ? { factor: 1, dim: DIMLESS } : lookupAtom(sym);
      if (!atom) throw new UnitError(unknownUnitMessage(sym));
      let exp = 1;
      if (s[i] === '^') {
        const em = /^\^(-?\d+)/.exec(s.slice(i));
        if (!em) throw new UnitError(`Invalid exponent in unit "${text}"`);
        exp = parseInt(em[1], 10);
        i += em[0].length;
      }
      const f = Math.pow(atom.factor, exp);
      const ad = dimPow(atom.dim, exp);
      if (op === '*') {
        factor *= f;
        dim = dimMul(dim, ad);
      } else {
        factor /= f;
        dim = dimDiv(dim, ad);
      }
      expectAtom = false;
    } else {
      if (ch === '*' || ch === '·') op = '*';
      else if (ch === '/') op = '/';
      else throw new UnitError(`Invalid unit "${text}": unexpected "${ch}"`);
      i++;
      expectAtom = true;
    }
  }
  if (expectAtom) throw new UnitError(`Invalid unit "${text}": ends with an operator`);
  const r = { factor, dim: dimRound(dim) };
  if (unitCache.size > 2000) unitCache.clear();
  unitCache.set(key, r);
  return r;
}

/* ------------------------------------------------------------------ */
/* Canonical SI unit names                                             */
/* ------------------------------------------------------------------ */

const NAMED: [string, Dim][] = [
  ['kg', DIMS.mass],
  ['m', DIMS.length],
  ['s', DIMS.time],
  ['A', DIMS.current],
  ['K', DIMS.temperature],
  ['mol', DIMS.amount],
  ['cd', DIMS.luminous],
  ['bit', DIMS.data],
  ['bit/s', DIMS.dataRate],
  ['m^2', DIMS.area],
  ['m^3', DIMS.volume],
  ['W', DIMS.power],
  ['J', DIMS.energy],
  ['N', DIMS.force],
  ['Pa', DIMS.pressure],
  ['Hz', DIMS.frequency],
  ['V', DIMS.voltage],
  ['Ohm', DIMS.resistance],
  ['C', DIMS.charge],
  ['T', DIMS.magneticField],
  ['W/m^2', DIMS.irradiance],
  ['kg*m^2', DIMS.inertia],
];

/** Derived units we try to factor out of an arbitrary dimension (e.g. W/K, J/kg, N*m). */
const FACTORABLE: [string, Dim][] = [
  ['W', DIMS.power],
  ['J', DIMS.energy],
  ['N', DIMS.force],
  ['V', DIMS.voltage],
  ['bit', DIMS.data],
];

function baseString(dim: Dim): string {
  const num: string[] = [];
  const den: string[] = [];
  for (let i = 0; i < N; i++) {
    const e = dim[i];
    if (e === 0) continue;
    const name = BASE_NAMES[i];
    const a = Math.abs(e);
    const t = a === 1 ? name : `${name}^${a}`;
    (e > 0 ? num : den).push(t);
  }
  let s = num.length ? num.join('*') : den.length ? '1' : '';
  for (const t of den) s += '/' + t;
  return s;
}

function complexity(dim: Dim): number {
  let c = 0;
  for (let i = 0; i < N; i++) c += Math.abs(dim[i]);
  return c;
}

/** Canonical SI unit string for a dimension vector, e.g. [1,2,-3,…] → "W". */
export function unitStringOf(dimIn: Dim): string {
  const dim = dimRound(dimIn);
  for (const [name, nd] of NAMED) if (dimEq(nd, dim)) return name;
  if (isDimless(dim)) return '';
  let best = baseString(dim);
  let bestC = complexity(dim);
  for (const [name, fd] of FACTORABLE) {
    const rem = dimDiv(dim, fd);
    const c = 1 + complexity(rem);
    if (c < bestC) {
      bestC = c;
      const r = baseString(rem);
      best = r.startsWith('1/') ? name + r.slice(1) : `${name}*${r}`;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Conversion & formatting                                             */
/* ------------------------------------------------------------------ */

/** Convert an SI value to a display unit, e.g. (0.31, 'kg', 'g') → 310. Throws on incompatible units. */
export function convertFromSI(si: number, siUnit: string, displayUnit: string): number {
  const from = parseUnit(siUnit);
  const to = parseUnit(displayUnit);
  if (!dimEq(from.dim, to.dim)) {
    throw new UnitError(`Cannot convert ${describeDim(from.dim)} (${siUnit || 'dimensionless'}) to ${displayUnit || 'dimensionless'} (${describeDim(to.dim)})`);
  }
  return (si * from.factor + (from.offset ?? 0) - (to.offset ?? 0)) / to.factor;
}

/** Convert a value in `unit` to SI. */
export function convertToSI(value: number, unit: string): number {
  const u = parseUnit(unit);
  return value * u.factor + (u.offset ?? 0);
}

const DIM_DESCRIPTIONS: [Dim, string][] = [
  [DIMLESS, 'dimensionless'],
  [DIMS.mass, 'mass'],
  [DIMS.length, 'length'],
  [DIMS.time, 'time'],
  [DIMS.power, 'power'],
  [DIMS.energy, 'energy'],
  [DIMS.data, 'data'],
  [DIMS.dataRate, 'data rate'],
  [DIMS.area, 'area'],
  [DIMS.volume, 'volume'],
  [DIMS.frequency, 'frequency'],
  [DIMS.current, 'current'],
  [DIMS.voltage, 'voltage'],
  [DIMS.charge, 'charge'],
  [DIMS.temperature, 'temperature'],
  [DIMS.irradiance, 'irradiance'],
  [DIMS.force, 'force'],
];

/** Human description of a dimension, e.g. "mass", "power", or the unit string. */
export function describeDim(dim: Dim): string {
  for (const [dd, name] of DIM_DESCRIPTIONS) if (dimEq(dd, dim)) return name;
  return unitStringOf(dim);
}

/** Format a plain number with `digits` significant digits, no exponent for ordinary magnitudes, trailing zeros trimmed. */
export function formatNumber(x: number, digits = 4): string {
  if (Number.isNaN(x)) return '—';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '−∞';
  if (x === 0) return '0';
  const abs = Math.abs(x);
  digits = Math.max(1, Math.min(15, Math.round(digits)));
  if (abs >= 1e15 || abs < 1e-6) {
    const e = x.toExponential(digits - 1);
    const [mant, exp] = e.split('e');
    return `${trimZeros(mant)}e${exp}`;
  }
  if (abs >= Math.pow(10, digits)) return String(Math.round(x));
  let s = x.toPrecision(digits);
  if (s.includes('e')) s = Number(s).toFixed(Math.min(20, digits + 6));
  s = trimZeros(s);
  if (s === '-0') s = '0';
  return s;
}

function trimZeros(s: string): string {
  if (!s.includes('.')) return s;
  s = s.replace(/0+$/, '');
  if (s.endsWith('.')) s = s.slice(0, -1);
  return s;
}

type Family = [string, number][]; // [unit, SI factor] ascending

const FAMILIES: [Dim, Family][] = [
  [DIMS.mass, [['mg', 1e-6], ['g', 1e-3], ['kg', 1], ['t', 1000]]],
  [DIMS.power, [['uW', 1e-6], ['mW', 1e-3], ['W', 1], ['kW', 1e3], ['MW', 1e6]]],
  [DIMS.energy, [['J', 1], ['mWh', 3.6], ['Wh', 3600], ['kWh', 3.6e6], ['MWh', 3.6e9]]],
  [DIMS.time, [['ms', 1e-3], ['s', 1], ['min', 120], ['h', 3 * 3600], ['d', 2 * 86400]]],
  [DIMS.length, [['um', 1e-6], ['mm', 1e-3], ['m', 1], ['km', 1e3]]],
  [DIMS.data, [['bit', 1], ['kbit', 1e3], ['Mbit', 1e6], ['Gbit', 1e9], ['Tbit', 1e12]]],
  [DIMS.dataRate, [['bit/s', 1], ['kbit/s', 1e3], ['Mbit/s', 1e6], ['Gbit/s', 1e9]]],
  [DIMS.frequency, [['Hz', 1], ['kHz', 1e3], ['MHz', 1e6], ['GHz', 1e9]]],
  [DIMS.area, [['mm^2', 1e-6], ['cm^2', 1e-4], ['m^2', 1]]],
  [DIMS.volume, [['cm^3', 1e-6], ['U', 1e-4], ['m^3', 0.1]]],
  [DIMS.current, [['uA', 1e-6], ['mA', 1e-3], ['A', 1]]],
  [DIMS.voltage, [['mV', 1e-3], ['V', 1], ['kV', 1e3]]],
  [DIMS.charge, [['mAh', 0], ['Ah', 3600]]],
];

/**
 * For time and energy, the family threshold differs from the factor (we switch to
 * "min" only above 120 s etc.). Map threshold unit → actual display unit factor.
 */
function pickUnit(absSi: number, dim: Dim): string | null {
  for (const [fd, fam] of FAMILIES) {
    if (!dimEq(fd, dim)) continue;
    let chosen = fam[0][0];
    for (const [u, threshold] of fam) if (absSi >= threshold * (1 - 1e-12)) chosen = u;
    return chosen;
  }
  return null;
}

const SI_PREFIX_LIST: [string, number][] = [
  ['p', 1e-12], ['n', 1e-9], ['u', 1e-6], ['m', 1e-3], ['', 1], ['k', 1e3], ['M', 1e6], ['G', 1e9], ['T', 1e12],
];
const PREFIXABLE_NAMED = new Set(['A', 'V', 'N', 'Pa', 'Ohm', 'K', 'Hz', 'T', 'C', 'J']);

/**
 * Format an SI value for display. If displayUnit is omitted, picks a sensible unit
 * (0.31 kg → "310 g", 9600 bit/s → "9.6 kbit/s"). `digits` = significant digits (default 4).
 */
export function formatQuantity(si: number, siUnit: string, displayUnit?: string, digits = 4): string {
  const from = parseUnit(siUnit);
  const value = si * from.factor + (from.offset ?? 0);
  if (displayUnit !== undefined && displayUnit !== null) {
    const shown = convertFromSI(value, unitStringOf(from.dim), displayUnit);
    return joinUnit(formatNumber(shown, digits), OFFSET_UNITS[displayUnit] !== undefined ? '°C' : displayUnit);
  }
  const dim = from.dim;
  if (isDimless(dim)) return formatNumber(value, digits);
  if (!Number.isFinite(value)) return joinUnit(formatNumber(value, digits), unitStringOf(dim));
  const abs = Math.abs(value);
  const u = abs === 0 ? defaultUnitFor(dim) : pickUnit(abs, dim);
  if (u) return joinUnit(formatNumber(value / parseUnit(u).factor, digits), u);
  const canon = unitStringOf(dim);
  if (PREFIXABLE_NAMED.has(canon) && abs > 0) {
    let best = SI_PREFIX_LIST[4];
    for (const p of SI_PREFIX_LIST) if (abs >= p[1] * (1 - 1e-12)) best = p;
    return joinUnit(formatNumber(value / best[1], digits), best[0] + canon);
  }
  return joinUnit(formatNumber(value, digits), canon);
}

function defaultUnitFor(dim: Dim): string | null {
  const preferred: [Dim, string][] = [
    [DIMS.mass, 'kg'], [DIMS.power, 'W'], [DIMS.energy, 'Wh'], [DIMS.time, 's'], [DIMS.length, 'm'],
    [DIMS.data, 'bit'], [DIMS.dataRate, 'bit/s'], [DIMS.frequency, 'Hz'], [DIMS.volume, 'U'], [DIMS.area, 'm^2'],
  ];
  for (const [pd, u] of preferred) if (dimEq(pd, dim)) return u;
  return null;
}

function joinUnit(num: string, unit: string): string {
  if (!unit) return num;
  return `${num} ${unit}`;
}

/** Display unit that a value would be auto-formatted in (used for hints). */
export function autoUnit(si: number, siUnit: string): string {
  const from = parseUnit(siUnit);
  if (isDimless(from.dim)) return '';
  const abs = Math.abs(si * from.factor);
  return (abs === 0 ? defaultUnitFor(from.dim) : pickUnit(abs, from.dim)) ?? unitStringOf(from.dim);
}
