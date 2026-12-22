/**
 * Display-unit conversion for exports (self-contained; not coupled to the engine).
 */
import { toDisplay } from './format';

export interface Conversion {
  unit: string;
  factor: number;
  offset: number;
}

const BASE: Record<string, Record<string, number>> = {
  kg: { kg: 1, g: 1000, t: 1e-3 },
  W: { W: 1, mW: 1000, kW: 1e-3 },
  J: { J: 1, Wh: 1 / 3600, kWh: 1 / 3.6e6, kJ: 1e-3 },
  'bit/s': { 'bit/s': 1, 'kbit/s': 1e-3, 'Mbit/s': 1e-6, bps: 1, kbps: 1e-3, Mbps: 1e-6 },
  bit: { bit: 1, kbit: 1e-3, Mbit: 1e-6, Gbit: 1e-9, B: 1 / 8, kB: 1 / 8e3, MB: 1 / 8e6, GB: 1 / 8e9 },
  s: { s: 1, min: 1 / 60, h: 1 / 3600, d: 1 / 86400, day: 1 / 86400, days: 1 / 86400, yr: 1 / (365.25 * 86400), years: 1 / (365.25 * 86400) },
  m: { m: 1, km: 1e-3, mm: 1000, cm: 100 },
  rad: { rad: 1, deg: 180 / Math.PI, '°': 180 / Math.PI },
  '': { '': 1, '%': 100, ppm: 1e6 },
  '1': { '': 1, '%': 100 },
  'm/s': { 'm/s': 1, 'km/s': 1e-3 },
  'm^2': { 'm^2': 1, 'cm^2': 1e4 },
  Hz: { Hz: 1, kHz: 1e-3, MHz: 1e-6, GHz: 1e-9 },
};

/**
 * Conversion from an SI unit to a display unit. If `displayUnit` is not given or not known,
 * a readable unit is chosen from `reference` (a representative SI magnitude).
 * Units already in display form (dB, °C, …) pass through unchanged.
 */
export function conversionFor(siUnit: string | undefined, displayUnit?: string, reference = 1): Conversion {
  const si = (siUnit ?? '').trim();
  if (displayUnit !== undefined) {
    const du = displayUnit.trim();
    if (du === si) return { unit: du, factor: 1, offset: 0 };
    const f = BASE[si]?.[du];
    if (f !== undefined) return { unit: du, factor: f, offset: 0 };
    if (si === 'K' && (du === '°C' || du === 'degC' || du === 'C')) return { unit: '°C', factor: 1, offset: -273.15 };
  }
  const ref = Number.isFinite(reference) && reference !== 0 ? reference : 1;
  const d = toDisplay(ref, si);
  return { unit: d.unit, factor: d.value / ref, offset: 0 };
}

export function applyConversion(v: number | null | undefined, c: Conversion, isDelta = false): number | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  return v * c.factor + (isDelta ? 0 : c.offset);
}

/** Decimals that keep ~4 significant figures for a magnitude. */
export function decimalsFor(magnitude: number): number {
  const a = Math.abs(magnitude);
  if (!Number.isFinite(a) || a === 0) return 2;
  if (a >= 1000) return 0;
  if (a >= 100) return 1;
  if (a >= 10) return 2;
  if (a >= 1) return 3;
  return 4;
}

/** Fixed resolution for unit families where engineers expect a particular precision. */
const UNIT_DECIMALS: Record<string, number> = {
  '%': 1, '°C': 1, K: 1, deg: 1, '°': 1,
  dB: 2, dBW: 2, dBm: 1, dBi: 2, 'dB/K': 2, 'dB-Hz': 2, dBHz: 2,
  kg: 3, g: 1, t: 3,
  W: 2, mW: 0, kW: 3,
  Wh: 1, kWh: 3, J: 0, kJ: 1,
  km: 1, m: 2, 'm/s': 2, 'km/s': 3,
  min: 1, h: 1, d: 2, s: 0, years: 2, yr: 2,
  'bit/s': 0, 'kbit/s': 1, 'Mbit/s': 2,
  bit: 0, kbit: 1, Mbit: 1, Gbit: 2, B: 0, kB: 1, MB: 1, GB: 2,
};

/** Decimals giving 3 significant figures (0..3 decimals) for a magnitude. */
function sigFigDecimals(magnitude: number): number {
  const a = Math.abs(magnitude);
  if (!Number.isFinite(a) || a === 0) return 2;
  if (a >= 100) return 0;
  if (a >= 10) return 1;
  if (a >= 1) return 2;
  return 3;
}

/**
 * Display decimals for a set of values that share a unit (one table column or one metric row):
 * a fixed resolution for known units (e.g. % → 1, dB → 2, kg → 3), otherwise 3 significant
 * figures of the largest value. If a non-zero value (typically a small Δ) would round to zero,
 * up to two more decimals are added so the change stays visible.
 */
export function decimalsForQuantity(unit: string, values: Array<number | null | undefined>): number {
  const finite = values.filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
  const largest = finite.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  let d = UNIT_DECIMALS[unit.trim()] ?? sigFigDecimals(largest);
  const smallest = finite.filter((v) => v !== 0).reduce((m, v) => Math.min(m, Math.abs(v)), Infinity);
  for (let extra = 0; extra < 2 && Number.isFinite(smallest) && smallest < 0.5 * 10 ** -d; extra++) d++;
  return d;
}
