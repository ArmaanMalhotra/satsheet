/**
 * Re-entry casualty expectation for an uncontrolled re-entry, NASA-STD-8719.14C §4.7:
 *   D_A = Σ n·(0.6 + √A)²      debris casualty area, m² (Eq. 4.7-1); 0.6 m is the root of a person's projected area
 *   E   = D_A · P_D            (Eq. 4.7-2); P_D = average population density under the orbit, people/m²
 * Only objects reaching the ground with more than 15 J count. Which objects survive is an INPUT: it needs an
 * ablation analysis (NASA DAS, ESA DRAMA), which this module does not do.
 */

export const CASUALTY_LIMIT = 1e-4;
export const CASUALTY_ENERGY_J = 15;
/** Bacon & Matney (2016), Fig. 7: latitude bias can raise the risk by up to about this factor at high inclination. */
export const LATITUDE_BIAS_FACTOR = 1.14;

/** [inclination °, 2015, 2050] people/km², digitised from Ostrom (2017) Fig. 10. Symmetric about 90°. */
export const POPULATION_DENSITY: readonly (readonly [number, number, number])[] = [
  [5, 11.3, 15.5], [10, 15.7, 22.7], [15, 14.0, 19.0], [20, 14.4, 21.6], [25, 20.8, 31.2], [30, 20.9, 29.2],
  [35, 24.7, 33.1], [40, 21.4, 29.8], [45, 18.1, 23.9], [50, 16.7, 22.1], [55, 15.7, 20.6], [60, 13.9, 18.4],
  [65, 12.7, 16.8], [70, 11.8, 15.8], [75, 11.3, 14.9], [80, 11.0, 14.6], [85, 10.7, 14.3], [90, 10.6, 14.2],
];

/** Average population density under a decaying orbit (people/km²). null below 5° inclination, where the curve is too jagged to read. */
export function populationDensity(inclinationDeg: number, year: number): { perKm2: number; warnings: string[] } | null {
  const inc = inclinationDeg > 90 ? 180 - inclinationDeg : inclinationDeg;
  if (!(inc >= 5 && inc <= 90) || !Number.isFinite(year)) return null;
  const T = POPULATION_DENSITY;
  let k = T.findIndex((r) => r[0] >= inc);
  if (k < 1) k = 1;
  const f = (inc - T[k - 1][0]) / (T[k][0] - T[k - 1][0]);
  const at = (c: 1 | 2) => T[k - 1][c] + f * (T[k][c] - T[k - 1][c]);
  const warnings: string[] = [];
  if (year > 2050) warnings.push('The population table ends in 2050; the 2050 value is used.');
  if (year < 2015) warnings.push('The population table starts in 2015; the 2015 value is used.');
  const w = Math.min(1, Math.max(0, (year - 2015) / 35));
  return { perKm2: at(1) + w * (at(2) - at(1)), warnings };
}

/** Debris casualty area (m²). */
export function debrisCasualtyAreaM2(objects: { areaM2: number; count: number }[]): number {
  return objects.reduce((sum, o) => sum + o.count * (0.6 + Math.sqrt(o.areaM2)) ** 2, 0);
}

export function casualtyExpectation(casualtyAreaM2: number, densityPerKm2: number): number {
  return casualtyAreaM2 * densityPerKm2 * 1e-6;
}
