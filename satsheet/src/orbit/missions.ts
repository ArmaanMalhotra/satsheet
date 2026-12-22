/**
 * Real-mission validation: published numbers from flown small satellites (validation/golden/mission-*.json).
 * Each case: citation, our inputs, the published value, our value, a tolerance justified in `notes`.
 * Pure: JSON is imported, so it runs in the browser too.
 */
import type { GoldenResult, GroundStation, OrbitSpec } from '../model/types';
import { R_EARTH_KM } from './constants';
import { eclipseFractionAnalytic, keplerPeriodSec } from './analytic';
import { computeOrbitImpl } from './compute';
import { estimateLifetime } from './lifetime';
import type { SolarActivity } from './atmosphere';
import { isoToJd } from './time';
import eclipseCases from '../../validation/golden/mission-eclipse.json';
import contactCases from '../../validation/golden/mission-contact.json';
import decayCases from '../../validation/golden/mission-decay.json';

interface Base {
  id: string;
  mission: string;
  title: string;
  source: string;
  quantity: string;
  published: number;
  unit: string;
  tolerance: number;
  notes: string;
}
export interface EclipseCase extends Base {
  /** 'analytic': closed-form eclipse at given altitude and β; 'analytic-sunlit': period − eclipse; 'envelope': max over an orbit spec's envelope. */
  method: 'analytic' | 'analytic-sunlit' | 'envelope';
  outputUnit?: 'min' | 's';
  altitudeKm?: number;
  betaDeg?: number;
  orbitSpec?: OrbitSpec;
}
export interface ContactCase extends Base {
  altitudeKm: number;
  inclinationDeg?: number;
  ssoLtanHours?: number;
  metric: 'passesPerDay' | 'contactMinPerDay' | 'meanPassMin';
}
export interface DecayCase extends Base {
  massKg: number;
  dragAreaM2: number;
  cd: number;
  deployAltitudeKm: number;
  deployDate: string;
  decayDate: string;
  /** Activity level that best represents the decay period (stated in notes). */
  activity: SolarActivity;
}

/** Contact statistics are averaged over 14 days from a fixed epoch (the paper's epoch is not stated). */
const CONTACT_EPOCH = '2026-12-21T00:00:00Z';
const CONTACT_DAYS = 14;

const g = (c: Base, actual: number, extra = ''): GoldenResult => ({
  id: `mission-${c.id}`,
  area: 'orbit',
  title: `${c.mission}: ${c.title}`,
  source: c.source,
  quantity: c.quantity,
  expected: c.published,
  actual,
  unit: c.unit,
  tolerance: c.tolerance,
  pass: Number.isFinite(actual) && Math.abs(actual - c.published) <= c.tolerance,
  notes: extra ? `${c.notes} ${extra}` : c.notes,
});

export function missionEclipseResults(): GoldenResult[] {
  return (eclipseCases.cases as unknown as EclipseCase[]).map((c) => {
    if (c.method === 'analytic' || c.method === 'analytic-sunlit') {
      const T = keplerPeriodSec(R_EARTH_KM + c.altitudeKm!) / 60;
      const ecl = eclipseFractionAnalytic(c.altitudeKm!, c.betaDeg ?? 0) * T;
      const v = c.method === 'analytic' ? ecl : T - ecl;
      return g(c, c.outputUnit === 's' ? v * 60 : v, `(Satsheet: period ${T.toFixed(2)} min, eclipse ${ecl.toFixed(2)} min at β = ${c.betaDeg ?? 0}°, cylindrical shadow.)`);
    }
    const r = computeOrbitImpl(c.orbitSpec!, []);
    return g(c, r.envelope.eclipseDurationMaxMin, `(Satsheet: period ${r.periodMin.toFixed(2)} min, β range ${r.envelope.betaMinDeg.toFixed(1)}…${r.envelope.betaMaxDeg.toFixed(1)}°.)`);
  });
}

export function missionContactResults(): GoldenResult[] {
  const station = contactCases.station as GroundStation;
  return (contactCases.cases as unknown as ContactCase[]).map((c) => {
    const spec: OrbitSpec = {
      source: 'elements',
      elements: { altitudeKm: c.altitudeKm, eccentricity: 0, inclinationDeg: c.inclinationDeg ?? 0, raanDeg: 0, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: CONTACT_EPOCH, ...(c.ssoLtanHours !== undefined ? { ssoLtanHours: c.ssoLtanHours } : {}) },
      analysis: { startUtc: CONTACT_EPOCH, durationDays: CONTACT_DAYS, missionDays: 1, shadowModel: 'cylindrical' },
    };
    const r = computeOrbitImpl(spec, [station], { skipEnvelope: true, skipGroundTrack: true });
    const s = r.stations[0];
    const v = c.metric === 'passesPerDay' ? s.passesPerDay : c.metric === 'contactMinPerDay' ? s.contactMinPerDay : s.meanPassMin;
    return g(c, v, `(Satsheet over ${CONTACT_DAYS} days: ${s.passesPerDay.toFixed(2)} passes/day, ${s.contactMinPerDay.toFixed(1)} min/day, mean pass ${s.meanPassMin.toFixed(1)} min.)`);
  });
}

export function missionDecayResults(): GoldenResult[] {
  return (decayCases.cases as unknown as DecayCase[]).map((c) => {
    const base = { altitudeKm: c.deployAltitudeKm, massKg: c.massKg, dragAreaM2: c.dragAreaM2, cd: c.cd };
    const lt = (a: SolarActivity) => estimateLifetime({ ...base, solarActivity: a }).lifetimeYears;
    const ours = lt(c.activity);
    const actualYears = (isoToJd(c.decayDate) - isoToJd(c.deployDate)) / 365.25;
    // Compared quantity: log10(ours / observed). Tolerance is a factor (log10 of it), see notes.
    return {
      ...g(c, Math.log10(ours / actualYears),
        `Observed ${actualYears.toFixed(2)} yr (deploy ${c.deployDate} → decay ${c.decayDate}); Satsheet ${ours.toFixed(2)} yr at ${c.activity} activity (low ${lt('low').toFixed(2)} / moderate ${lt('moderate').toFixed(2)} / high ${lt('high').toFixed(2)} yr).`),
      expected: 0,
      pass: Number.isFinite(ours) && Math.abs(Math.log10(ours / actualYears)) <= c.tolerance,
    };
  });
}

export function runMissionGoldenCasesImpl(): GoldenResult[] {
  return [...missionEclipseResults(), ...missionContactResults(), ...missionDecayResults()];
}
