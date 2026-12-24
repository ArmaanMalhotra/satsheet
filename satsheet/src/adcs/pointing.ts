/**
 * Pointing error budget, per axis.
 *
 * Combination rule (read): ECSS-E-HB-60-10A (14 Dec 2010) §5.5.4: means add linearly, standard deviations of
 * uncorrelated errors add as root-sum-square; requirement met when μ + n·σ is below the limit (worked in annex C.7.2.4,
 * where biases are summed at worst case and a harmonic of amplitude A counts as σ = A/√2).
 * The rule assumes the errors are uncorrelated and the total is close to Gaussian.
 */
import { R_EARTH_KM } from '../orbit/constants';

export interface PointingTerm { kind: 'bias' | 'random' | 'harmonic'; valueRad: number; sigma?: number }

export function termStats(t: PointingTerm): { mean: number; sigma: number } {
  const v = Math.abs(t.valueRad);
  if (t.kind === 'bias') return { mean: v, sigma: 0 };
  if (t.kind === 'harmonic') return { mean: 0, sigma: v / Math.SQRT2 };
  return { mean: 0, sigma: v / (t.sigma ?? 1) };
}

export function combinePointing(terms: readonly PointingTerm[], n: number): { bias: number; sigma: number; total: number } {
  let bias = 0;
  let v = 0;
  for (const t of terms) {
    const s = termStats(t);
    bias += s.mean;
    v += s.sigma * s.sigma;
  }
  const sigma = Math.sqrt(v);
  return { bias, sigma, total: bias + n * sigma };
}

/** Earth central angle between nadir and the point seen at off-nadir angle η (spherical Earth). null = misses Earth. */
function centralAngle(etaRad: number, altitudeKm: number): number | null {
  const s = ((R_EARTH_KM + altitudeKm) / R_EARTH_KM) * Math.sin(etaRad);
  return Math.abs(s) > 1 ? null : Math.asin(s) - etaRad;
}

/** Distance on the ground (m) between the point aimed at and the point seen with a pointing error away from nadir. */
export function groundErrorM(errorRad: number, altitudeKm: number, lookAngleRad = 0): number | null {
  const a = centralAngle(lookAngleRad, altitudeKm);
  const b = centralAngle(lookAngleRad + errorRad, altitudeKm);
  return a === null || b === null ? null : Math.abs(b - a) * R_EARTH_KM * 1000;
}
