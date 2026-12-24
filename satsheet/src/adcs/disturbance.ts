/**
 * Worst-case disturbance torques and actuator sizing.
 *
 * Source (read): S. R. Starin and J. Eterno, "Attitude Determination and Control Systems", section 19.1 of
 * Space Mission Engineering: The New SMAD (2011), NASA NTRS 20110007876. Equations: text before table 19-4.
 * Worked numbers: table 19-4 (FireSat II and SCS) and table 19-11 (wheels and torquers); see validation/golden/adcs.json.
 *
 * Detumbling: gain from G. Avanzini and F. Giulietti, J. Guidance, Control, and Dynamics 35(4), 2012, as quoted in
 * R. Fonod and E. Gill, "Magnetic Detumbling of Fast-tumbling Picosatellites", IAC-18-C1.3.11, eq. (11) (read; the
 * original paper was not). The time estimate is derived here from that law; see detumbleTimeS.
 */
import { MU_EARTH, R_EARTH_KM } from '../orbit/constants';

const MU = MU_EARTH * 1e9; // m³/s²
export const LIGHT_SPEED = 299792458;
/** Dipole constant used by the source: B = M·λ/R³, M = 7.8e15 T·m³. */
export const EARTH_DIPOLE_TM3 = 7.8e15;
/** Tilt between the geomagnetic dipole and the rotation axis, rounded up. */
export const DIPOLE_TILT_DEG = 11.5;
/** Solar flux at perihelion (highest of the year), W/m². */
export const SOLAR_FLUX_MAX = 1414;

export const orbitRadiusM = (altitudeKm: number) => (R_EARTH_KM + altitudeKm) * 1000;
export const meanMotion = (radiusM: number) => Math.sqrt(MU / radiusM ** 3);

/** T_g = 3μ/(2R³)·|I_max − I_min|·sin 2θ, with θ capped at 45° (the worst angle on the way to θ). */
export function gravityGradientTorque(radiusM: number, inertiaDifference: number, thetaRad: number, mu = MU): number {
  return ((3 * mu) / (2 * radiusM ** 3)) * Math.abs(inertiaDifference) * Math.sin(2 * Math.min(Math.abs(thetaRad), Math.PI / 4));
}

/** T_a = ½·ρ·C_d·A·V²·arm. */
export function aeroTorque(density: number, cd: number, areaM2: number, speedMs: number, armM: number): number {
  return 0.5 * density * cd * areaM2 * speedMs * speedMs * Math.abs(armM);
}

/** T_s = Φ/c·A·(1 + q)·arm (Sun normal to the surface). */
export function solarTorque(areaM2: number, reflectance: number, armM: number, flux = SOLAR_FLUX_MAX, c = LIGHT_SPEED): number {
  return (flux / c) * areaM2 * (1 + reflectance) * Math.abs(armM);
}

/** Dipole latitude factor λ = √(1 + 3·sin²φ): 1 at the magnetic equator, 2 at the poles. */
export const latitudeFactor = (magLatRad: number) => Math.sqrt(1 + 3 * Math.sin(magLatRad) ** 2);

export const dipoleField = (radiusM: number, factor: number) => (EARTH_DIPOLE_TM3 * factor) / radiusM ** 3;

/** Highest magnetic latitude reached: inclination plus dipole tilt, at most 90°. */
export function maxMagneticLatitudeDeg(inclinationDeg: number): number {
  const i = Math.abs(inclinationDeg);
  return Math.min(90, (i > 90 ? 180 - i : i) + DIPOLE_TILT_DEG);
}

/** Largest, smallest and orbit-average field strength. The average ignores the tilt, which averages out over a day. */
export function orbitField(radiusM: number, inclinationDeg: number): { maxT: number; minT: number; meanT: number } {
  const si = Math.sin((inclinationDeg * Math.PI) / 180);
  let sum = 0;
  const n = 360;
  for (let k = 0; k < n; k++) sum += Math.sqrt(1 + 3 * (si * Math.sin(((k + 0.5) * 2 * Math.PI) / n)) ** 2);
  return {
    maxT: dipoleField(radiusM, latitudeFactor((maxMagneticLatitudeDeg(inclinationDeg) * Math.PI) / 180)),
    minT: dipoleField(radiusM, 1),
    meanT: dipoleField(radiusM, sum / n),
  };
}

/* ---------------- Actuators ---------------- */

/** Momentum from a torque that changes sign over the orbit: h = T·P/4·0.707 (table 19-11). */
export const cyclicMomentum = (torque: number, periodS: number) => (torque * periodS * 0.707) / 4;
/** Momentum from a constant torque between dumps. */
export const secularMomentum = (torque: number, periodS: number, orbits: number) => torque * periodS * orbits;
/** Accelerate for half the time, brake for the other half: T = 4θI/t² (table 19-11). */
export const slewTorque = (angleRad: number, inertia: number, timeS: number) => (4 * angleRad * inertia) / (timeS * timeS);
/** Peak wheel momentum in that slew: T·t/2. */
export const slewMomentum = (angleRad: number, inertia: number, timeS: number) => (slewTorque(angleRad, inertia, timeS) * timeS) / 2;
/** D = T/B (table 19-11). */
export const torquerDipole = (torque: number, fieldT: number) => torque / fieldT;

/**
 * Time to dump momentum h with a dipole. Torque is always perpendicular to B; averaged over all angles between h and B
 * a cross-product law delivers 2/3 of m·B along h.
 */
export const desaturationTime = (h: number, dipole: number, meanFieldT: number, duty: number) => h / ((2 / 3) * dipole * meanFieldT * duty);

/** B-dot gain k = 2n(1 + sin ξ)·I_min (N·m·s), ξ = inclination to the geomagnetic equator. */
export const bdotGain = (n: number, xiRad: number, iMin: number) => 2 * n * (1 + Math.abs(Math.sin(xiRad))) * iMin;

/** Mean of |u_x|+|u_y|+|u_z| for a random direction (3 axes saturated separately), times the mean of sin α = π/4. */
const SATURATED_FACTOR = 1.5 * (Math.PI / 4);

export interface DetumbleInput {
  iMax: number;
  gain: number;
  dipole: number;
  meanFieldT: number;
  duty: number;
  from: number;
  to: number;
}

/**
 * Detumble time with a B-dot law, averaged over random field directions:
 * 1. torquers saturated: rate falls at 1.178·m·B/I_max until the commanded dipole k·ω/B equals m;
 * 2. then exponential decay with time constant 3·I_max/(2k).
 * I_max is used for all axes (slow side). Order of magnitude only: checked against a numerical simulation
 * (disturbance.test.ts) and the Monte Carlo mean in Fonod and Gill.
 */
export function detumbleTimeS({ iMax, gain, dipole, meanFieldT, duty, from, to }: DetumbleInput): number {
  if (from <= to) return 0;
  const knee = Math.max(to, (dipole * meanFieldT) / gain);
  const saturated = from > knee ? (iMax * (from - knee)) / (SATURATED_FACTOR * dipole * meanFieldT) : 0;
  const linear = ((3 * iMax) / (2 * gain)) * Math.log(Math.min(from, knee) / to);
  return (saturated + linear) / duty;
}
