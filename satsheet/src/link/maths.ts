/**
 * RF link-budget building blocks. Pure functions, no I/O, no clocks.
 *
 * References
 * - [AMSAT] J. A. King et al., AMSAT/IARU Annotated Link Model System v2.5.5,
 *   NEUTRON-1 (Hawaii Space Flight Laboratory, 2019-02-22).
 *   https://community.libre.space/uploads/short-url/zC5qvNdR3BAPOp7jXcLL5Hww06.pdf
 * - [SMAD] Wertz & Larson, Space Mission Analysis and Design, 3rd ed. (slant range, FSPL, pointing loss).
 * - [Ippolito] L. J. Ippolito, Radiowave Propagation in Satellite Communications, 1986,
 *   pp. 33-34, Tables 3-3a-c (atmospheric-gas loss vs elevation, as tabulated in [AMSAT]).
 */

/** WGS-84 equatorial radius, km (the AMSAT model uses 6378.14 km). */
export const EARTH_RADIUS_KM = 6378.137;
/** Speed of light, m/s (exact, SI). */
export const SPEED_OF_LIGHT = 299_792_458;
/**
 * Boltzmann's constant in dB: 10·log10(1.380649e-23) = −228.599 dBW/K/Hz.
 * We use the rounded −228.6 dBW/K/Hz exactly as the AMSAT/IARU model does, so that
 * C/N0 = … + G/T + 228.6.
 */
export const BOLTZMANN_DBW_PER_K_HZ = -228.6;

export const DEG = Math.PI / 180;

export function toDb(linear: number): number {
  return 10 * Math.log10(linear);
}

export function fromDb(db: number): number {
  return Math.pow(10, db / 10);
}

/** Wavelength in metres for a frequency in MHz. */
export function wavelengthM(frequencyMHz: number): number {
  return SPEED_OF_LIGHT / (frequencyMHz * 1e6);
}

/**
 * Slant range from a ground station (on a spherical Earth) to a satellite at altitude h,
 * seen at elevation ε:  d = R·[ sqrt( ((R+h)/R)² − cos²ε ) − sin ε ]   [SMAD §5]
 */
export function slantRangeKm(altitudeKm: number, elevationDeg: number, earthRadiusKm = EARTH_RADIUS_KM): number {
  const R = earthRadiusKm;
  const e = elevationDeg * DEG;
  const ratio = (R + altitudeKm) / R;
  return R * (Math.sqrt(ratio * ratio - Math.cos(e) ** 2) - Math.sin(e));
}

/** Free-space path loss, dB:  FSPL = 20·log10(4πd/λ). */
export function fsplDb(distanceKm: number, frequencyMHz: number): number {
  const d = distanceKm * 1000;
  return 20 * Math.log10((4 * Math.PI * d) / wavelengthM(frequencyMHz));
}

/**
 * Polarization loss between two antennas with axial ratios given in dB and an angle θ
 * between their major axes (as implemented in [AMSAT], "Polarization Loss" worksheet):
 *   PLF = 0.5·(1 + ((1−r1²)(1−r2²)·cos2θ + 4·r1·r2) / ((1+r1²)(1+r2²)))
 * Returns the loss in dB (positive number). A linear antenna is an axial ratio of ~30+ dB;
 * [AMSAT] uses 500 dB for "perfectly linear". A circular antenna is 0 dB.
 */
export function polarizationLossDb(axialRatioTxDb: number, axialRatioRxDb: number, angleDeg: number): number {
  const r1 = Math.pow(10, axialRatioTxDb / 20);
  const r2 = Math.pow(10, axialRatioRxDb / 20);
  const th = angleDeg * DEG;
  // Divide numerator and denominator by r1²·r2² when ratios are huge, to stay finite.
  const a1 = 1 / (r1 * r1);
  const a2 = 1 / (r2 * r2);
  const num = (a1 - 1) * (a2 - 1) * Math.cos(2 * th) + 4 * Math.sqrt(a1 * a2);
  const den = (a1 + 1) * (a2 + 1);
  const plf = 0.5 * (1 + num / den);
  return -toDb(plf);
}

/** Antenna pointing loss approximation [SMAD eq. 13-21]: L ≈ 12·(e/θ3dB)² dB. */
export function pointingLossDb(pointingErrorDeg: number, halfPowerBeamwidthDeg: number): number {
  if (halfPowerBeamwidthDeg <= 0) return NaN;
  return 12 * (pointingErrorDeg / halfPowerBeamwidthDeg) ** 2;
}

/**
 * Atmospheric-gas loss vs elevation (below ~2 GHz), from [Ippolito] as tabulated in [AMSAT]
 * ("Atmos. & Ionos. Losses" worksheet). The 2.5° point is AMSAT's own interpolation.
 */
export const ATMOSPHERIC_LOSS_TABLE: ReadonlyArray<readonly [elevationDeg: number, lossDb: number]> = [
  [0, 10.2],
  [2.5, 4.6],
  [5, 2.1],
  [10, 1.1],
  [30, 0.4],
  [45, 0.3],
  [90, 0.0],
];

/**
 * Rough frequency scaling of the low-frequency table above 2 GHz (gas absorption rises
 * with frequency, with the 22.2 GHz water-vapour line). APPROXIMATE — engineering
 * judgement, not ITU-R P.676. Piecewise linear in frequency.
 */
const FREQUENCY_SCALE: ReadonlyArray<readonly [ghz: number, factor: number]> = [
  [2, 1.0],
  [4, 1.1],
  [8, 1.3],
  [12, 1.6],
  [18, 2.2],
  [22, 3.5],
  [30, 3.0],
  [40, 4.0],
];

function interp(table: ReadonlyArray<readonly [number, number]>, x: number): number {
  if (x <= table[0][0]) return table[0][1];
  const last = table[table.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i];
    if (x <= x1) {
      const [x0, y0] = table[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return last[1];
}

export interface AtmosphericEstimate {
  lossDb: number;
  /** Human-readable model description for the line item / provenance. */
  model: string;
  warnings: string[];
}

/**
 * Estimate atmospheric-gas loss (dB) from elevation and frequency.
 * Approximate; not ITU-R P.676/P.618. Linear interpolation of the Ippolito/AMSAT table,
 * scaled roughly for frequencies above 2 GHz.
 */
export function atmosphericLossEstimateDb(elevationDeg: number, frequencyMHz: number): AtmosphericEstimate {
  const warnings: string[] = [];
  const el = Math.min(90, Math.max(0, elevationDeg));
  const base = interp(ATMOSPHERIC_LOSS_TABLE, el);
  const ghz = frequencyMHz / 1000;
  const factor = ghz <= 2 ? 1 : interp(FREQUENCY_SCALE, ghz);
  if (ghz > 10) {
    warnings.push(
      `Atmospheric loss at ${ghz.toFixed(1)} GHz is a rough estimate; above 10 GHz use ITU-R P.676 (gases) and P.618 (rain, scintillation) and enter the value manually.`,
    );
  }
  if (ghz > 40) warnings.push('Frequency above 40 GHz is outside the atmospheric estimate table; value clamped.');
  return {
    lossDb: base * factor,
    model:
      'Approximate: Ippolito elevation table via AMSAT/IARU (interpolated)' +
      (factor !== 1 ? `, ×${factor.toFixed(2)} frequency scaling` : '') +
      '; not ITU-R P.676/P.618',
    warnings,
  };
}

/** Mean ionospheric loss vs frequency from the [AMSAT] table (146 MHz 0.7, 438 MHz 0.4, 2410 MHz 0.1 dB). */
export const IONOSPHERIC_LOSS_TABLE: ReadonlyArray<readonly [frequencyMHz: number, lossDb: number]> = [
  [146, 0.7],
  [438, 0.4],
  [2410, 0.1],
];

/** Suggested ionospheric loss (dB) for a frequency, interpolated in log-frequency from the AMSAT table. */
export function ionosphericLossEstimateDb(frequencyMHz: number): number {
  const t = IONOSPHERIC_LOSS_TABLE.map(([f, l]) => [Math.log10(f), l] as const);
  if (frequencyMHz > 2410) return Math.max(0, 0.1 * (2410 / frequencyMHz) ** 2);
  return interp(t, Math.log10(frequencyMHz));
}

/** Margin guideline: GSFC-STD-1000 Rev I recommends ≥ 3 dB for nominal direct-to-Earth links. */
export const RECOMMENDED_MARGIN_DB = 3;
