/**
 * Orbit golden cases, computed live from validation/golden/orbit-*.json (imported, so it runs in the browser).
 * Each GroundResult cites its source; expected values are never edited to make a case pass.
 */
import type { GoldenResult } from '../model/types';
import analytic from '../../validation/golden/orbit-analytic.json';
import { R_EARTH_KM } from './constants';
import { betaStarDeg, eclipseFractionAnalytic, keplerPeriodSec, raanRateDegPerDay, slantRangeKm, ssoInclinationDeg } from './analytic';
import { XCHECK_FIXTURES, compareEclipses, comparePasses, compareTargets, TARGET_FIXTURE } from './xcheck';
import dvg from '../../validation/golden/orbit-deltav.json';
import ltg from '../../validation/golden/orbit-lifetime.json';
import ltx from '../../validation/golden/orbit-lifetime-xcheck.json';
import { deorbitDv, hohmannDvAlt, planeChangeDv, propellantMass } from './deltav';
import { estimateLifetime } from './lifetime';
import { valladoExponentialDensity, type SolarActivity } from './atmosphere';

function gr(id: string, title: string, source: string, quantity: string, expected: number, actual: number, unit: string, tolerance: number, notes?: string): GoldenResult {
  const pass = Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance;
  return { id, area: 'orbit', title, source, quantity, expected, actual, unit, tolerance, pass, ...(notes ? { notes } : {}) };
}

export function analyticGoldenCases(): GoldenResult[] {
  const out: GoldenResult[] = [];
  const src = analytic.sources;
  const et = analytic.eclipseTable;
  for (const row of et.rows) {
    const a = R_EARTH_KM + row.altKm;
    const T = keplerPeriodSec(a) / 60;
    const fe = eclipseFractionAnalytic(row.altKm, row.betaDeg);
    const tag = `h${row.altKm}-b${row.betaDeg}`;
    out.push(gr(`orbit-ecl-frac-${tag}`, `Eclipse fraction, ${row.altKm} km, β = ${row.betaDeg}°`, `${src.R}; ${src.SMAD}; table: ${src.R06}`, 'Eclipse fraction (cylindrical, circular)', row.eclipseFraction, fe, '', et.tolerance.eclipseFraction));
    out.push(gr(`orbit-ecl-min-${tag}`, `Eclipse duration, ${row.altKm} km, β = ${row.betaDeg}°`, `${src.R06}`, 'Eclipse duration', row.eclipseMin, fe * T, 'min', et.tolerance.eclipseMin));
    if (row.betaDeg === 0) out.push(gr(`orbit-period-h${row.altKm}`, `Keplerian period, ${row.altKm} km`, `${src.R06}`, 'Orbital period', row.periodMin, T, 'min', et.tolerance.periodMin));
  }
  for (const row of analytic.betaStar.rows) {
    out.push(gr(`orbit-betastar-h${row.altKm}`, `No-eclipse β*, ${row.altKm} km`, `${src.R}; ${src.R06}`, 'β*', row.betaStarDeg, betaStarDeg(row.altKm), '°', analytic.betaStar.toleranceDeg));
  }
  for (const row of analytic.raanRate.rows) {
    out.push(gr(`orbit-raanrate-h${row.altKm}`, `J2 nodal regression, ${row.altKm} km, ${row.incDeg}°`, row.source === 'R' ? src.R : src.R06, 'RAAN rate', row.raanRateDegPerDay, raanRateDegPerDay(R_EARTH_KM + row.altKm, 0, row.incDeg), '°/day', row.tolerance));
  }
  for (const row of analytic.slantRange.rows) {
    out.push(gr(`orbit-slant-h${row.altKm}-e${row.elevDeg}`, `Slant range, ${row.altKm} km at ${row.elevDeg}° elevation`, row.source.includes('NEUTRON') ? src.NEUTRON1 : `${src.R06}; ${src.PULSEA}`, 'Slant range', row.slantRangeKm, slantRangeKm(row.altKm, row.elevDeg), 'km', row.tolerance));
  }
  for (const row of analytic.ssoInclination.rows) {
    out.push(gr(`orbit-sso-h${row.altKm}`, `Sun-synchronous inclination, ${row.altKm} km`, analytic.ssoInclination.source, 'Inclination', row.incDeg, ssoInclinationDeg(R_EARTH_KM + row.altKm, 0), '°', analytic.ssoInclination.toleranceDeg));
  }
  return out;
}

export function xcheckGoldenCases(): GoldenResult[] {
  const out: GoldenResult[] = [];
  for (const fx of XCHECK_FIXTURES) {
    const prov = fx.provenance as { skyfield?: string; sgp4?: string; ephemeris?: string };
    const source = `Independent reference: python-sgp4 ${prov.sgp4} + Skyfield ${prov.skyfield} + ${prov.ephemeris} (${fx.id}.json)`;
    const tol = fx.tolerances;
    const e = compareEclipses(fx, 'conical-umbra');
    out.push(gr(`${fx.id}-ecl-dur`, `${fx.title}: mean umbra duration`, source, 'Mean eclipse duration (conical umbra, 2 days)', e.meanDurationRefSec, e.meanDurationTsSec, 's', tol.eclipseDurationSec));
    out.push(gr(`${fx.id}-ecl-edge`, `${fx.title}: worst eclipse entry/exit time difference`, source, 'Max |Δt| of umbra entry/exit vs reference', 0, e.maxEdgeErrSec, 's', tol.eclipseEdgeSec, `${e.countTs} events (reference ${e.countRef})`));
    const p = comparePasses(fx);
    out.push(gr(`${fx.id}-pass-count`, `${fx.title}: passes over Chicago, 7 days, 10° mask`, source, 'Pass count', p.countRef, p.countTs, 'passes', tol.passCount));
    out.push(gr(`${fx.id}-pass-aos`, `${fx.title}: first AOS time difference`, source, 'First AOS Δt vs reference', 0, p.firstAosErrSec, 's', tol.passEdgeSec, `worst AOS/LOS |Δt| over all passes ${p.maxEdgeErrSec.toFixed(3)} s; worst max-elevation Δ ${p.maxElevErrDeg.toFixed(4)}°`));
  }
  return out;
}

export function deltaVGoldenCases(): GoldenResult[] {
  const out: GoldenResult[] = [];
  for (const h of dvg.hohmann) {
    const r = hohmannDvAlt(h.fromAltKm, h.toAltKm);
    out.push(gr(`orbit-dv-hohmann-${h.id}`, `Hohmann ${h.fromAltKm} → ${h.toAltKm} km: total Δv`, h.source, 'Total Δv', h.totalMs, r.totalMs, 'm/s', h.toleranceMs));
    if ('dv1Ms' in h && h.dv1Ms !== undefined) {
      out.push(gr(`orbit-dv-hohmann-${h.id}-dv1`, `Hohmann ${h.fromAltKm} → ${h.toAltKm} km: first burn`, h.source, 'Δv₁', h.dv1Ms, r.dv1Ms, 'm/s', h.toleranceMs));
      out.push(gr(`orbit-dv-hohmann-${h.id}-tof`, `Hohmann ${h.fromAltKm} → ${h.toAltKm} km: transfer time`, h.source, 'Transfer time', h.transferTimeH!, r.transferTimeSec / 3600, 'h', h.toleranceH!));
    }
  }
  for (const d of dvg.deorbit) {
    out.push(gr(`orbit-dv-deorbit-${d.id}`, `Deorbit burn ${d.fromAltKm} km → perigee ${d.targetPerigeeKm} km`, d.source, 'Δv', d.dvMs, deorbitDv(d.fromAltKm, d.targetPerigeeKm), 'm/s', d.toleranceMs));
  }
  for (const p of dvg.planeChange) {
    out.push(gr(`orbit-dv-plane-${p.id}`, `Plane change ${p.deg}° at ${p.vMs} m/s`, p.source, 'Δv', p.dvMs, planeChangeDv(p.vMs, p.deg), 'm/s', p.toleranceMs));
  }
  for (const k of dvg.rocket) {
    out.push(gr(`orbit-dv-rocket-${k.id}`, `Rocket equation: Δv = Isp·g0 burns m0(1 − 1/e)`, k.source, 'Propellant mass', k.propellantKg, propellantMass(k.dvMs, k.ispS, k.m0Kg), 'kg', k.toleranceKg));
  }
  return out;
}

export function lifetimeGoldenCases(): GoldenResult[] {
  const out: GoldenResult[] = [];
  const x = ltx as unknown as { toleranceRelative: number; provenance: { pymsis: string }; cases: { id: string; massKg: number; dragAreaM2: number; cd: number; altitudeKm: number; solarActivity: SolarActivity; lifetimeYears: number }[] };
  for (const c of x.cases) {
    const r = estimateLifetime({ altitudeKm: c.altitudeKm, massKg: c.massKg, dragAreaM2: c.dragAreaM2, cd: c.cd, solarActivity: c.solarActivity });
    out.push(gr(`orbit-lifetime-xcheck-${c.id}`, `Lifetime ${c.massKg} kg / ${c.dragAreaM2} m² from ${c.altitudeKm} km, ${c.solarActivity} activity`,
      `Independent Python quadrature with fine NRLMSIS 2.1 grid (pymsis ${x.provenance.pymsis}; orbit-lifetime-xcheck.json)`, 'Lifetime (same atmosphere, independent code)',
      c.lifetimeYears, r.lifetimeYears, 'yr', x.toleranceRelative * c.lifetimeYears, 'Tests the integrator and density interpolation, not the atmosphere model itself.'));
  }
  const pub = ltg.published;
  for (const row of pub.rows) {
    const r = estimateLifetime({ altitudeKm: row.altitudeKm, massKg: pub.massKg, dragAreaM2: pub.dragAreaM2, cd: pub.cd, solarActivity: 'moderate' });
    const lo = row.lowYears / 2;
    const hi = row.highYears * 2;
    const mid = (lo + hi) / 2;
    out.push(gr(`orbit-lifetime-published-${row.altitudeKm}`, `Lifetime 6U (B ≈ 121 kg/m²) from ${row.altitudeKm} km vs published ${row.lowYears}–${row.highYears} yr`, pub.source,
      'Lifetime within [low/2, high×2] of published range', mid, r.lifetimeYears, 'yr', (hi - lo) / 2, pub.note));
  }
  const ms = ltg.modelSpread;
  for (const h of ms.altitudesKm) {
    const a = estimateLifetime({ altitudeKm: h, massKg: ms.massKg, dragAreaM2: ms.dragAreaM2, cd: ms.cd, solarActivity: 'moderate' }).lifetimeYears;
    const b = estimateLifetime({ altitudeKm: h, massKg: ms.massKg, dragAreaM2: ms.dragAreaM2, cd: ms.cd, solarActivity: 'moderate', densityFn: valladoExponentialDensity }).lifetimeYears;
    out.push(gr(`orbit-lifetime-modelspread-${h}`, `Lifetime model spread at ${h} km: MSIS moderate vs Vallado exponential`, ms.source, 'log10(lifetime ratio)', 0, Math.log10(a / b), '', Math.log10(1.5), ms.note));
  }
  return out;
}

export function targetGoldenCases(): GoldenResult[] {
  const prov = TARGET_FIXTURE.provenance as { skyfield?: string; sgp4?: string };
  const src = `Independent reference: python-sgp4 ${prov.sgp4} + Skyfield ${prov.skyfield} + DE421 (orbit-xcheck-targets.json)`;
  const out: GoldenResult[] = [];
  for (const c of compareTargets()) {
    out.push(gr(`orbit-target-${c.caseId}-${c.targetId}-count`, `Imaging accesses, ${c.targetId} (${c.caseId}), 14 days`, src, 'Access count', c.countRef, c.countTs, 'accesses', TARGET_FIXTURE.tolerances.count));
    if (c.countRef > 0) out.push(gr(`orbit-target-${c.caseId}-${c.targetId}-edge`, `Imaging access start/end, ${c.targetId} (${c.caseId})`, src, 'Max |Δt| of access start/end', 0, c.maxEdgeErrSec, 's', TARGET_FIXTURE.tolerances.edgeSec));
  }
  return out;
}

export function runOrbitGoldenCasesImpl(): GoldenResult[] {
  return [...analyticGoldenCases(), ...xcheckGoldenCases(), ...deltaVGoldenCases(), ...lifetimeGoldenCases(), ...targetGoldenCases()];
}
