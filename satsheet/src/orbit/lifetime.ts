/**
 * Orbital lifetime by semi-analytic, orbit-averaged drag decay.
 *
 * Equations (Gauss variational equations with tangential drag a_t = −½ρv²/B, B = m/(Cd·A), averaged over
 * one orbit; King-Hele, "Satellite Orbits in an Atmosphere" (1987); Vallado (2013) §9.6):
 *   da/dt = −⟨ρ v³⟩ a² / (μ B)          (circular: −ρ √(μ a) / B)
 *   de/dt = −⟨ρ v (e + cos ν)⟩ / B
 * averaged over mean anomaly with 64-point trapezoidal quadrature in eccentric anomaly; integrated with RK4,
 * adaptive step (≈ 1–2 km of mean-altitude change per step) until the mean altitude reaches 120 km
 * (reentry; the remaining time is days) or 200 years.
 * Density: NRLMSIS 2.1 global-mean table at a CONSTANT solar-activity level (atmosphere.ts).
 * Not modelled: solar-cycle variation over the lifetime, atmospheric co-rotation (≲10 %), lift, attitude
 * changes, third-body/J2 effects on perigee. Real lifetimes vary by ~×2 or more around these values.
 */
import type { LifetimeResult } from '../model/types';
import { MU_EARTH, R_EARTH_KM, SEC_PER_DAY } from './constants';
import { atmosphereDensity, type SolarActivity } from './atmosphere';

export const REENTRY_ALTITUDE_KM = 120;
export const MAX_LIFETIME_YEARS = 200;
const YEAR_S = 365.25 * SEC_PER_DAY;
const MU_SI = MU_EARTH * 1e9; // m^3/s^2

export interface LifetimeInput {
  /** Mean altitude a − R (km). For circular orbits, the altitude. Ignored if perigee/apogee are given. */
  altitudeKm?: number;
  eccentricity?: number;
  perigeeKm?: number;
  apogeeKm?: number;
  massKg: number;
  dragAreaM2: number;
  cd: number;
  solarActivity: SolarActivity;
  /** Regulatory limit to compare against (years). Default 5 (FCC 22-74). */
  limitYears?: number;
  /** Start date (only echoed in notes; the model has no calendar dependence). */
  startIso?: string;
  /** Override density function (tests / model comparison). */
  densityFn?: (altKm: number) => number;
}

/** Orbit-averaged (da/dt [m/s], de/dt [1/s]) for semi-major axis a (m), eccentricity e, ballistic coefficient B (kg/m²). */
export function decayRates(aM: number, e: number, B: number, rho: (altKm: number) => number): { dadt: number; dedt: number } {
  if (e < 1e-4) {
    const r = rho(aM / 1000 - R_EARTH_KM);
    return { dadt: (-r * Math.sqrt(MU_SI * aM)) / B, dedt: 0 };
  }
  const N = 64;
  let sa = 0;
  let se = 0;
  for (let k = 0; k < N; k++) {
    const E = (2 * Math.PI * k) / N;
    const cE = Math.cos(E);
    const w = 1 - e * cE; // dM/dE
    const r = aM * w;
    const v = Math.sqrt(MU_SI * (2 / r - 1 / aM));
    const cosNu = (cE - e) / w;
    const d = rho(r / 1000 - R_EARTH_KM);
    sa += d * v * v * v * w;
    se += d * v * (e + cosNu) * w;
  }
  return { dadt: (-(sa / N) * aM * aM) / (MU_SI * B), dedt: -(se / N) / B };
}

export function estimateLifetime(inp: LifetimeInput): LifetimeResult {
  const warnings: string[] = [];
  const B = inp.massKg / (inp.cd * inp.dragAreaM2);
  const limit = inp.limitYears ?? 5;
  let a: number;
  let e: number;
  if (inp.perigeeKm !== undefined && inp.apogeeKm !== undefined) {
    const rp = R_EARTH_KM + Math.min(inp.perigeeKm, inp.apogeeKm);
    const ra = R_EARTH_KM + Math.max(inp.perigeeKm, inp.apogeeKm);
    a = ((rp + ra) / 2) * 1000;
    e = (ra - rp) / (ra + rp);
  } else {
    a = (R_EARTH_KM + (inp.altitudeKm ?? 0)) * 1000;
    e = inp.eccentricity ?? 0;
  }
  const model = `Orbit-averaged drag decay (RK4) · ${inp.densityFn ? 'custom density' : `NRLMSIS 2.1 global-mean density, constant ${inp.solarActivity} solar activity`} · B = m/(Cd·A) · reentry at ${REENTRY_ALTITUDE_KM} km · no co-rotation, no solar-cycle variation`;
  const bad = (msg: string): LifetimeResult => ({ lifetimeYears: Number.NaN, samples: [], ballisticCoefficientKgM2: B, model, compliant: false, warnings: [msg] });
  if (!(inp.massKg > 0) || !(inp.dragAreaM2 > 0) || !(inp.cd > 0)) return bad('Mass, drag area and Cd must all be positive.');
  if (!(e >= 0 && e < 1)) return bad('Eccentricity must be in [0, 1).');
  const rho = inp.densityFn ?? ((h: number) => atmosphereDensity(h, inp.solarActivity));
  const altOf = (am: number) => am / 1000 - R_EARTH_KM;

  let t = 0;
  const samples: { tYears: number; altitudeKm: number }[] = [{ tYears: 0, altitudeKm: altOf(a) }];
  const maxT = MAX_LIFETIME_YEARS * YEAR_S;
  let capped = false;
  if (altOf(a) * 1 <= REENTRY_ALTITUDE_KM) {
    return { lifetimeYears: 0, samples, ballisticCoefficientKgM2: B, model, compliant: true, warnings: ['Initial altitude is already at or below the reentry altitude.'] };
  }
  let guard = 0;
  while (altOf(a) > REENTRY_ALTITUDE_KM) {
    if (++guard > 200000) break;
    const k0 = decayRates(a, e, B, rho);
    const dhTarget = (altOf(a) < 250 ? 0.5 : 2) * 1000; // m of mean-altitude change per step
    let dt = dhTarget / Math.max(1e-30, -k0.dadt);
    dt = Math.min(dt, 30 * SEC_PER_DAY, maxT - t + 1);
    const f = (aa: number, ee: number) => decayRates(aa, Math.max(0, ee), B, rho);
    const k1 = k0;
    const k2 = f(a + 0.5 * dt * k1.dadt, e + 0.5 * dt * k1.dedt);
    const k3 = f(a + 0.5 * dt * k2.dadt, e + 0.5 * dt * k2.dedt);
    const k4 = f(a + dt * k3.dadt, e + dt * k3.dedt);
    let aN = a + (dt / 6) * (k1.dadt + 2 * k2.dadt + 2 * k3.dadt + k4.dadt);
    let eN = Math.max(0, e + (dt / 6) * (k1.dedt + 2 * k2.dedt + 2 * k3.dedt + k4.dedt));
    if (altOf(aN) < REENTRY_ALTITUDE_KM) {
      // linear interpolation of the crossing time inside the step
      const frac = (altOf(a) - REENTRY_ALTITUDE_KM) / (altOf(a) - altOf(aN));
      t += frac * dt;
      aN = (R_EARTH_KM + REENTRY_ALTITUDE_KM) * 1000;
      a = aN;
      e = eN;
      break;
    }
    a = aN;
    e = eN;
    t += dt;
    samples.push({ tYears: t / YEAR_S, altitudeKm: altOf(a) });
    if (t >= maxT) {
      capped = true;
      break;
    }
  }
  samples.push({ tYears: t / YEAR_S, altitudeKm: altOf(a) });
  // thin to ≤ 200 samples
  const step = Math.ceil(samples.length / 200);
  const thin = samples.filter((_, i) => i % step === 0 || i === samples.length - 1);
  const years = capped ? MAX_LIFETIME_YEARS : t / YEAR_S;
  if (capped) warnings.push(`Lifetime exceeds ${MAX_LIFETIME_YEARS} years (calculation capped).`);
  warnings.push('Lifetime assumes constant solar activity; real lifetimes typically fall within a factor ~2 of this value depending on the solar cycle. Compare low/moderate/high.');
  if (years > limit) warnings.push(`Estimated lifetime ${years.toFixed(1)} yr exceeds the ${limit}-year limit (FCC 22-74 5-year rule for LEO).`);
  if (e > 0.01) warnings.push('Eccentric orbit: decay uses orbit-averaged equations; perigee density dominates.');
  return { lifetimeYears: years, samples: thin, ballisticCoefficientKgM2: B, model, compliant: !capped && years <= limit, warnings };
}

/** Lifetime at all three activity levels (low/moderate/high) for honest ranges. */
export function lifetimeRange(inp: Omit<LifetimeInput, 'solarActivity'>): Record<SolarActivity, number> {
  return {
    low: estimateLifetime({ ...inp, solarActivity: 'low' }).lifetimeYears,
    moderate: estimateLifetime({ ...inp, solarActivity: 'moderate' }).lifetimeYears,
    high: estimateLifetime({ ...inp, solarActivity: 'high' }).lifetimeYears,
  };
}
