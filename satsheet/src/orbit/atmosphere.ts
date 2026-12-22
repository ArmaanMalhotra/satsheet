/**
 * Thermospheric density for decay/drag estimates.
 *
 * Default model: NRLMSIS 2.1 global-mean table (atmosphereTable.ts, generated offline by
 * validation/reference_python/generate_atmosphere_table.py) at three solar-activity levels, interpolated
 * log-linearly in altitude (piecewise exponential). Above the top node the last scale height is used.
 *
 * Comparison model: Vallado's exponential atmosphere, Table 8-4 of D. A. Vallado, Fundamentals of
 * Astrodynamics and Applications, 4th ed. (2013) (CIRA-72 based, a single "mean" condition).
 *
 * A global mean ignores the diurnal bulge, latitude/season effects and geomagnetic storms; actual density at
 * a given time can differ by a factor of 2 or more from these values. Treat lifetimes as ± a factor ~2.
 */
import { ATMOSPHERE_ALTITUDES_KM, ATMOSPHERE_DENSITY_KG_M3 } from './atmosphereTable';

export type SolarActivity = 'low' | 'moderate' | 'high';

const LOG_TABLES: Record<SolarActivity, number[]> = {
  low: ATMOSPHERE_DENSITY_KG_M3.low.map(Math.log),
  moderate: ATMOSPHERE_DENSITY_KG_M3.moderate.map(Math.log),
  high: ATMOSPHERE_DENSITY_KG_M3.high.map(Math.log),
};

function interpLog(altKm: number, hs: readonly number[], logs: readonly number[]): number {
  const n = hs.length;
  if (altKm <= hs[0]) {
    const H = (hs[1] - hs[0]) / (logs[0] - logs[1]);
    return Math.exp(logs[0] - (altKm - hs[0]) / H);
  }
  if (altKm >= hs[n - 1]) {
    const H = (hs[n - 1] - hs[n - 2]) / (logs[n - 2] - logs[n - 1]);
    return Math.exp(logs[n - 1] - (altKm - hs[n - 1]) / H);
  }
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (hs[m] <= altKm) lo = m;
    else hi = m;
  }
  const f = (altKm - hs[lo]) / (hs[hi] - hs[lo]);
  return Math.exp(logs[lo] + f * (logs[hi] - logs[lo]));
}

/** Global-mean mass density (kg/m³) at geometric altitude altKm for a solar-activity level (NRLMSIS 2.1 table). */
export function atmosphereDensity(altKm: number, activity: SolarActivity = 'moderate'): number {
  return interpLog(altKm, ATMOSPHERE_ALTITUDES_KM, LOG_TABLES[activity] ?? LOG_TABLES.moderate);
}

/** Vallado (2013) Table 8-4 exponential atmosphere: base altitude h0 (km), nominal density ρ0 (kg/m³), scale height H (km). */
export const VALLADO_EXPONENTIAL: readonly [number, number, number][] = [
  [0, 1.225, 7.249], [25, 3.899e-2, 6.349], [30, 1.774e-2, 6.682], [40, 3.972e-3, 7.554], [50, 1.057e-3, 8.382],
  [60, 3.206e-4, 7.714], [70, 8.77e-5, 6.549], [80, 1.905e-5, 5.799], [90, 3.396e-6, 5.382], [100, 5.297e-7, 5.877],
  [110, 9.661e-8, 7.263], [120, 2.438e-8, 9.473], [130, 8.484e-9, 12.636], [140, 3.845e-9, 16.149], [150, 2.07e-9, 22.523],
  [180, 5.464e-10, 29.74], [200, 2.789e-10, 37.105], [250, 7.248e-11, 45.546], [300, 2.418e-11, 53.628], [350, 9.518e-12, 53.298],
  [400, 3.725e-12, 58.515], [450, 1.585e-12, 60.828], [500, 6.967e-13, 63.822], [600, 1.454e-13, 71.835], [700, 3.614e-14, 88.667],
  [800, 1.17e-14, 124.64], [900, 5.245e-15, 181.05], [1000, 3.019e-15, 268.0],
];

/** Density from Vallado's exponential model (kg/m³). */
export function valladoExponentialDensity(altKm: number): number {
  let row = VALLADO_EXPONENTIAL[0];
  for (const r of VALLADO_EXPONENTIAL) if (altKm >= r[0]) row = r;
  return row[1] * Math.exp(-(altKm - row[0]) / row[2]);
}

/** Local density scale height (km) of the default model. */
export function scaleHeightKm(altKm: number, activity: SolarActivity = 'moderate'): number {
  const d = 1;
  return (2 * d) / Math.log(atmosphereDensity(altKm - d, activity) / atmosphereDensity(altKm + d, activity));
}
