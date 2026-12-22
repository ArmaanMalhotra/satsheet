/**
 * Δv helpers (impulsive, two-body + simple drag). All inputs/outputs SI-ish as named (km, m/s, kg, s).
 * References:
 *  [V]  D. A. Vallado, Fundamentals of Astrodynamics and Applications, 4th ed. (2013), §6.3 (Hohmann; Example 6-1),
 *       §6.4 (plane change), §8.6 (drag).
 *  [C]  H. D. Curtis, Orbital Mechanics for Engineering Students, 3rd ed. (2014), §6.2–6.3, §6.6 (rocket equation).
 *  [SMAD] Larson & Wertz, Space Mission Analysis and Design, 3rd ed., §7.3 / §17 (Δv budget, drag make-up).
 */
import type { DeltaVBudget, Id } from '../model/types';
import { MU_EARTH, R_EARTH_KM, SEC_PER_DAY } from './constants';
import { atmosphereDensity, type SolarActivity } from './atmosphere';

/** Standard gravity, m/s² (CGPM 1901 / ISO 80000-3). */
export const G0 = 9.80665;
const YEAR_S = 365.25 * SEC_PER_DAY;

/** Circular orbital speed, m/s, at radius r (km). */
export function circularSpeedMs(rKm: number): number {
  return Math.sqrt(MU_EARTH / rKm) * 1000;
}

/** Vis-viva speed, m/s, at radius r (km) on an orbit of semi-major axis a (km). */
export function visVivaMs(rKm: number, aKm: number): number {
  return Math.sqrt(MU_EARTH * (2 / rKm - 1 / aKm)) * 1000;
}

/** Hohmann transfer between circular orbits of radii r1, r2 (km) [V §6.3; C §6.2]. Δv in m/s, transfer time in s. */
export function hohmannDv(r1Km: number, r2Km: number): { dv1Ms: number; dv2Ms: number; totalMs: number; transferTimeSec: number } {
  const at = (r1Km + r2Km) / 2;
  const dv1 = Math.abs(visVivaMs(r1Km, at) - circularSpeedMs(r1Km));
  const dv2 = Math.abs(circularSpeedMs(r2Km) - visVivaMs(r2Km, at));
  return { dv1Ms: dv1, dv2Ms: dv2, totalMs: dv1 + dv2, transferTimeSec: Math.PI * Math.sqrt((at * at * at) / MU_EARTH) };
}

/** Hohmann transfer between circular altitudes (km). */
export function hohmannDvAlt(fromAltKm: number, toAltKm: number) {
  return hohmannDv(R_EARTH_KM + fromAltKm, R_EARTH_KM + toAltKm);
}

/** Single retro burn from a circular orbit at fromAltKm that lowers perigee to targetPerigeeKm (m/s). */
export function deorbitDv(fromAltKm: number, targetPerigeeKm: number): number {
  const ra = R_EARTH_KM + fromAltKm;
  const rp = R_EARTH_KM + targetPerigeeKm;
  if (rp >= ra) return 0;
  return circularSpeedMs(ra) - visVivaMs(ra, (ra + rp) / 2);
}

/** Plane change Δv at speed v (m/s) by Δi degrees: 2 v sin(Δi/2) [V eq. 6-21; C eq. 6.7]. */
export function planeChangeDv(vMs: number, deg: number): number {
  return 2 * vMs * Math.sin((Math.abs(deg) * Math.PI) / 360);
}

/** Drag acceleration (m/s²) on a circular orbit at altKm with ballistic coefficient BC = m/(Cd·A) (kg/m²). */
export function dragAccelerationMs2(altKm: number, ballisticCoeffKgM2: number, solarActivity: SolarActivity): number {
  const v = circularSpeedMs(R_EARTH_KM + altKm);
  return (0.5 * atmosphereDensity(altKm, solarActivity) * v * v) / ballisticCoeffKgM2;
}

/** Δv per year to cancel drag at a fixed circular altitude: a_drag × 1 year [SMAD §7.3]. m/s/yr. */
export function dragMakeupDvPerYear(altKm: number, ballisticCoeffKgM2: number, solarActivity: SolarActivity): number {
  return dragAccelerationMs2(altKm, ballisticCoeffKgM2, solarActivity) * YEAR_S;
}

/** Propellant mass (kg) for Δv (m/s) from initial mass m0 (kg): m0·(1 − e^(−Δv/(Isp·g0))) [C §6.6, Tsiolkovsky]. */
export function propellantMass(dvMs: number, ispS: number, m0Kg: number): number {
  return m0Kg * (1 - Math.exp(-dvMs / (ispS * G0)));
}

/** Δv (m/s) available from burning propellant mp (kg) out of initial mass m0: Isp·g0·ln(m0/(m0 − mp)). */
export function availableDv(ispS: number, m0Kg: number, propellantKg: number): number {
  if (propellantKg >= m0Kg) return Number.POSITIVE_INFINITY;
  return ispS * G0 * Math.log(m0Kg / (m0Kg - propellantKg));
}

/** A maneuver with numbers already resolved (the engine evaluates expressions first). */
export interface ResolvedManeuver {
  id: Id;
  name: string;
  kind: 'custom' | 'hohmann' | 'deorbit' | 'dragMakeup' | 'planeChange' | 'attitude';
  /** For custom/attitude: Δv in m/s. */
  dvMs?: number;
  targetAltitudeKm?: number;
  planeChangeDeg?: number;
  years?: number;
  marginPct?: number;
}

export interface DeltaVBudgetInput {
  maneuvers: ResolvedManeuver[];
  ispS: number;
  /** Wet (initial) spacecraft mass, kg. */
  wetMassKg: number;
  /** Loaded propellant, kg (optional). */
  propellantKg?: number;
  /** Starting circular altitude, km (orbit mean altitude). */
  altitudeKm: number;
  ballisticCoeffKgM2?: number;
  solarActivity?: SolarActivity;
}

/**
 * Sequential Δv budget. Maneuvers are applied in order: hohmann/deorbit change the current altitude;
 * propellant is computed with the rocket equation from the current mass using Δv incl. margin.
 */
export function computeDeltaVBudget(inp: DeltaVBudgetInput): DeltaVBudget {
  const warnings: string[] = [];
  let alt = inp.altitudeKm;
  let mass = inp.wetMassKg;
  const rows: DeltaVBudget['maneuvers'] = [];
  if (!(inp.ispS > 0)) warnings.push('Specific impulse must be positive.');
  if (!(inp.wetMassKg > 0)) warnings.push('Spacecraft mass must be positive.');
  for (const m of inp.maneuvers) {
    let dv = 0;
    switch (m.kind) {
      case 'custom':
      case 'attitude':
        dv = m.dvMs ?? 0;
        if (m.dvMs === undefined) warnings.push(`"${m.name}": no Δv given.`);
        break;
      case 'hohmann':
        if (m.targetAltitudeKm === undefined) warnings.push(`"${m.name}": no target altitude.`);
        else {
          dv = hohmannDvAlt(alt, m.targetAltitudeKm).totalMs;
          alt = m.targetAltitudeKm;
        }
        break;
      case 'deorbit': {
        const tp = m.targetAltitudeKm ?? 50;
        if (m.targetAltitudeKm === undefined) warnings.push(`"${m.name}": target perigee not set; using 50 km (prompt reentry).`);
        dv = deorbitDv(alt, tp);
        break;
      }
      case 'dragMakeup':
        if (!inp.ballisticCoeffKgM2) warnings.push(`"${m.name}": needs a ballistic coefficient (drag area, Cd, mass).`);
        else dv = dragMakeupDvPerYear(alt, inp.ballisticCoeffKgM2, inp.solarActivity ?? 'moderate') * (m.years ?? 1);
        break;
      case 'planeChange':
        dv = planeChangeDv(circularSpeedMs(R_EARTH_KM + alt), m.planeChangeDeg ?? 0);
        break;
    }
    const dvm = dv * (1 + (m.marginPct ?? 0) / 100);
    const mp = inp.ispS > 0 && mass > 0 ? propellantMass(dvm, inp.ispS, mass) : 0;
    mass -= mp;
    rows.push({ id: m.id, name: m.name, dvMs: dv, dvWithMarginMs: dvm, propellantKg: mp });
  }
  const totalDv = rows.reduce((s, r) => s + r.dvMs, 0);
  const totalDvm = rows.reduce((s, r) => s + r.dvWithMarginMs, 0);
  const req = rows.reduce((s, r) => s + r.propellantKg, 0);
  const out: DeltaVBudget = { maneuvers: rows, totalDvMs: totalDv, totalDvWithMarginMs: totalDvm, requiredPropellantKg: req, warnings };
  if (inp.propellantKg !== undefined && inp.propellantKg !== null) {
    out.availableDvMs = availableDv(inp.ispS, inp.wetMassKg, inp.propellantKg);
    out.propellantMarginPct = req > 0 ? ((inp.propellantKg - req) / req) * 100 : undefined;
    if (inp.propellantKg < req) warnings.push(`Loaded propellant (${inp.propellantKg.toFixed(3)} kg) is less than required (${req.toFixed(3)} kg).`);
  }
  return out;
}
