/**
 * Single-node, orbit-average thermal balance (hot and cold cases).
 *
 * Standard radiative energy balance (Gilmore, "Spacecraft Thermal Control Handbook",
 * Vol. I, 2nd ed., Aerospace Press 2002, ch. 2 & 5; SMAD 3rd ed. §11.5):
 *
 *   ε·σ·A_rad·T⁴ = Q_sun + Q_albedo + Q_IR + Q_int (+ Q_heater)
 *
 * Orbit-averaged environmental terms used here (f_e = eclipse fraction, F = (R/(R+h))²):
 *   Q_sun    = α·S·A_sun·(1 − f_e)
 *   Q_albedo = α·S·a·A_earth·F·(1 − f_e)      ← simplification: albedo at full strength over
 *                                               the sunlit arc (conservative for the hot case;
 *                                               slightly optimistic for the cold case)
 *   Q_IR     = ε·q_IR·A_earth·F                ← Earth IR over the whole orbit
 *   Q_int    = dissipationFraction × load of the hot/cold mode (incl. margins)
 * F = (R_E/(R_E+h))² is the visibility factor of the Earth seen by a nadir-facing flat surface
 * (exact for a flat plate facing nadir: view factor = (R/(R+h))²).
 * Hot case: min eclipse fraction, hot fluxes. Cold case: max eclipse fraction, cold fluxes.
 */
import type { CheckStatus, ThermalBudget } from '../model/types';
import { ZERO_CELSIUS_K } from './units';

export const STEFAN_BOLTZMANN = 5.670374419e-8; // W m^-2 K^-4 (CODATA 2018, exact)
export const R_EARTH_KM_THERMAL = 6378.137;
/** Status 'warn' when a component's margin is below this many °C. */
export const THERMAL_WARN_BAND_C = 5;

export function earthViewFactor(altitudeKm: number): number {
  const r = R_EARTH_KM_THERMAL / (R_EARTH_KM_THERMAL + altitudeKm);
  return r * r;
}

/** Equilibrium temperature (K) of a single node: T = (Q / (ε·σ·A_rad))^(1/4). */
export function equilibriumTempK(qW: number, emissivity: number, radiatingAreaM2: number): number {
  if (!(qW >= 0) || !(emissivity > 0) || !(radiatingAreaM2 > 0)) return NaN;
  return Math.pow(qW / (emissivity * STEFAN_BOLTZMANN * radiatingAreaM2), 0.25);
}

/** Power (W) radiated by the node at temperature T (K). */
export function radiatedPowerW(tK: number, emissivity: number, radiatingAreaM2: number): number {
  return emissivity * STEFAN_BOLTZMANN * radiatingAreaM2 * Math.pow(tK, 4);
}

export interface ThermalCaseInputs {
  solarFlux: number;
  albedo: number;
  earthIr: number;
  eclipseFraction: number;
  internalW: number;
}

export interface ThermalInputs {
  absorptivity: number;
  emissivity: number;
  sunAreaM2: number;
  earthAreaM2: number;
  radiatingAreaM2: number;
  altitudeKm: number;
  hot: ThermalCaseInputs;
  cold: ThermalCaseInputs;
  heaterAvailableW: number; // 0 if none
  uncertaintyC: number;
  components: { componentId: string; name: string; opMinC?: number; opMaxC?: number }[];
  hotModeName?: string;
  coldModeName?: string;
  /** Lumped heat capacity m·c (J/K). With eclipseDurationS, enables the end-of-eclipse transient. */
  heatCapacityJK?: number;
  /** Longest eclipse (s) for the cold-case transient. */
  eclipseDurationS?: number;
}

/**
 * Lumped single-node cooling through one eclipse: m·c·dT/dt = Q_in − ε·σ·A·T⁴, starting at the
 * orbit-average cold temperature (an approximation: the real eclipse-entry temperature is higher,
 * so this end-of-eclipse value is conservative). RK4, 1-second steps (at most 20 000).
 */
export function eclipseCooldownK(t0K: number, qInW: number, emissivity: number, radiatingAreaM2: number, heatCapacityJK: number, durationS: number): number {
  if (!(heatCapacityJK > 0) || !(durationS > 0) || !Number.isFinite(t0K)) return t0K;
  const f = (T: number) => (qInW - emissivity * STEFAN_BOLTZMANN * radiatingAreaM2 * Math.pow(Math.max(T, 0), 4)) / heatCapacityJK;
  const n = Math.min(20000, Math.max(10, Math.ceil(durationS)));
  const h = durationS / n;
  let T = t0K;
  for (let i = 0; i < n; i++) {
    const k1 = f(T);
    const k2 = f(T + (h / 2) * k1);
    const k3 = f(T + (h / 2) * k2);
    const k4 = f(T + h * k3);
    T += (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
  }
  return Number.isFinite(T) ? T : t0K;
}

export function environmentalHeatW(inp: ThermalInputs, c: ThermalCaseInputs): { sun: number; albedo: number; ir: number } {
  const F = earthViewFactor(inp.altitudeKm);
  const sunlit = 1 - Math.min(1, Math.max(0, c.eclipseFraction));
  return {
    sun: inp.absorptivity * c.solarFlux * inp.sunAreaM2 * sunlit,
    albedo: inp.absorptivity * c.solarFlux * c.albedo * inp.earthAreaM2 * F * sunlit,
    ir: inp.emissivity * c.earthIr * inp.earthAreaM2 * F,
  };
}

export function computeThermal(inp: ThermalInputs): ThermalBudget {
  const warnings: string[] = [];
  const envHot = environmentalHeatW(inp, inp.hot);
  const envCold = environmentalHeatW(inp, inp.cold);
  const qHot = envHot.sun + envHot.albedo + envHot.ir + inp.hot.internalW;
  const qColdNoHeater = envCold.sun + envCold.albedo + envCold.ir + inp.cold.internalW;
  const qCold = qColdNoHeater + inp.heaterAvailableW;
  const tHot = equilibriumTempK(qHot, inp.emissivity, inp.radiatingAreaM2);
  const tCold = equilibriumTempK(qCold, inp.emissivity, inp.radiatingAreaM2);
  const hotC = tHot - ZERO_CELSIUS_K;
  const coldC = tCold - ZERO_CELSIUS_K;
  const u = inp.uncertaintyC;
  // End-of-eclipse transient: in eclipse only Earth IR, internal dissipation and heaters heat the node.
  let coldEclipseC = coldC;
  const transient = !!(inp.heatCapacityJK && inp.heatCapacityJK > 0 && inp.eclipseDurationS && inp.eclipseDurationS > 0);
  if (transient) {
    const qEcl = envCold.ir + inp.cold.internalW + inp.heaterAvailableW;
    coldEclipseC = Math.min(coldC, eclipseCooldownK(tCold, qEcl, inp.emissivity, inp.radiatingAreaM2, inp.heatCapacityJK!, inp.eclipseDurationS!) - ZERO_CELSIUS_K);
  }
  if (inp.heaterAvailableW > 0) warnings.push(`Cold case includes ${inp.heaterAvailableW.toFixed(2)} W of heater power.`);

  // Heater needed (from the no-heater cold case) so cold − uncertainty ≥ highest op-min.
  let heaterRequiredW = 0;
  const opMins = inp.components.map((c) => c.opMinC).filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  if (opMins.length) {
    const targetK = Math.max(...opMins) + u + ZERO_CELSIUS_K;
    heaterRequiredW = Math.max(0, radiatedPowerW(targetK, inp.emissivity, inp.radiatingAreaM2) - qColdNoHeater);
    if (transient) {
      // Smallest heater (bisection) that keeps the end-of-eclipse temperature at the target.
      const endK = (hW: number) => {
        const t0 = equilibriumTempK(qColdNoHeater + hW, inp.emissivity, inp.radiatingAreaM2);
        return eclipseCooldownK(t0, envCold.ir + inp.cold.internalW + hW, inp.emissivity, inp.radiatingAreaM2, inp.heatCapacityJK!, inp.eclipseDurationS!);
      };
      if (endK(heaterRequiredW) < targetK) {
        let lo = heaterRequiredW;
        let hi = Math.max(1, heaterRequiredW * 2);
        for (let i = 0; i < 40 && endK(hi) < targetK; i++) hi *= 2;
        for (let i = 0; i < 40; i++) {
          const mid = (lo + hi) / 2;
          if (endK(mid) < targetK) lo = mid;
          else hi = mid;
        }
        heaterRequiredW = hi;
      }
    }
    if (inp.heaterAvailableW > 0 && inp.heaterAvailableW + 1e-9 < heaterRequiredW) {
      warnings.push(`Available heater power ${inp.heaterAvailableW.toFixed(2)} W is less than the ${heaterRequiredW.toFixed(2)} W required.`);
    }
  }

  const predictedMinC = coldEclipseC - u;
  const predictedMaxC = hotC + u;
  const perComponent: ThermalBudget['perComponent'] = [];
  for (const c of inp.components) {
    const hasMin = typeof c.opMinC === 'number' && Number.isFinite(c.opMinC);
    const hasMax = typeof c.opMaxC === 'number' && Number.isFinite(c.opMaxC);
    if (!hasMin && !hasMax) continue;
    const row: ThermalBudget['perComponent'][number] = { componentId: c.componentId, name: c.name, predictedMinC, predictedMaxC, status: 'pass' };
    let worst = Infinity;
    if (hasMin) {
      row.opMinC = c.opMinC;
      row.marginColdC = predictedMinC - c.opMinC!;
      worst = Math.min(worst, row.marginColdC);
    }
    if (hasMax) {
      row.opMaxC = c.opMaxC;
      row.marginHotC = c.opMaxC! - predictedMaxC;
      worst = Math.min(worst, row.marginHotC);
    }
    let status: CheckStatus = 'pass';
    if (!Number.isFinite(worst)) status = 'error';
    else if (worst < 0) status = 'fail';
    else if (worst < THERMAL_WARN_BAND_C) status = 'warn';
    row.status = status;
    perComponent.push(row);
  }
  if (perComponent.some((r) => r.status === 'fail')) warnings.push('Some components are predicted outside their operating range.');

  const model =
    `Single-node orbit-average balance (Gilmore 2002 / SMAD §11.5): Q_sun=α·S·A_sun·(1−fe), ` +
    `Q_alb=α·S·a·A_earth·F·(1−fe), Q_IR=ε·q_IR·A_earth·F, F=(R/(R+h))²=${earthViewFactor(inp.altitudeKm).toFixed(3)}; ` +
    `hot: fe=${inp.hot.eclipseFraction.toFixed(3)}${inp.hotModeName ? `, mode "${inp.hotModeName}"` : ''}; ` +
    `cold: fe=${inp.cold.eclipseFraction.toFixed(3)}${inp.coldModeName ? `, mode "${inp.coldModeName}"` : ''}` +
    (transient ? `; end-of-eclipse transient with m·c=${inp.heatCapacityJK!.toFixed(0)} J/K over ${(inp.eclipseDurationS! / 60).toFixed(1)} min` : '; no transient (cold minimum = orbit average)') +
    `; ±${u} °C uncertainty.`;

  return {
    hotCaseC: hotC,
    coldCaseC: coldC,
    coldEclipseC,
    uncertaintyC: u,
    hotDissipationW: inp.hot.internalW,
    coldDissipationW: inp.cold.internalW,
    heaterRequiredW,
    perComponent,
    model,
    warnings,
  };
}
