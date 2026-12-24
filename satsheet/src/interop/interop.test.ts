import { massPropertiesSummary } from '../adcs';
import { describe, expect, test } from 'vitest';
import type { Project } from '../model/types';
import { listSamples } from '../samples';
import { buildSatellite } from '../orbit/elements';
import { Propagator } from '../orbit/propagator';
import { meanSunRaDeg } from '../orbit/sun';
import { isoToJd } from '../orbit/time';
import { evaluateFully } from '../cli/evaluateFile';
import { InteropError, toBasiliskScenario, trueAnomalyDeg } from './basilisk';
import { toMassMeasurementProcedure, toVerificationProcedure } from './ingenium';

const NOW = '2027-01-15T00:00:00Z';
const sample = (id: string) => listSamples().find((s) => s.id === id)!.build();
const run = (p: Project) => {
  const f = evaluateFully(p, NOW);
  return { ...f, ...toBasiliskScenario(p, f.evaluation, f.ext) };
};

test('true anomaly matches Vallado, Fundamentals of Astrodynamics, Example 2-1 (M = 235.4°, e = 0.4 → E = 220.512074°)', () => {
  const E = (220.512074767522 * Math.PI) / 180;
  const nu = (2 * Math.atan2(Math.sqrt(1.4) * Math.sin(E / 2), Math.sqrt(0.6) * Math.cos(E / 2)) * 180) / Math.PI;
  expect(trueAnomalyDeg(235.4, 0.4)).toBeCloseTo((nu + 360) % 360, 8);
  expect(trueAnomalyDeg(0, 0.4)).toBeCloseTo(0, 10);
  expect(trueAnomalyDeg(-90, 0)).toBeCloseTo(270, 10);
});

describe.each(['demo-3u', 'demo-6u-eo', 'estcube-1'])('Basilisk export of %s keeps the energy budget', (id) => {
  const { evaluation: ev, scenario, project } = run(sample(id));
  const sc = scenario.spacecraft;
  const on = (when: string) => sc.loads.filter((l: any) => l.when === when).reduce((a: number, l: any) => a + l.power_W, 0);
  const T = ev.power.periodMin;
  const contactMin = ev.power.perMode.filter((m) => project.modes.find((x) => x.id === m.modeId)!.duty.kind === 'contact').reduce((a, m) => a + m.orbitFraction * T, 0);

  test('array energy needed per orbit', () => {
    const wh = (on('sunlight') * ev.power.sunlitMin + on('eclipse') * ev.power.eclipseMin + sc.comms.transmitter_power_W * contactMin) / 60;
    expect(wh).toBeLessThan(1.06 * ev.power.scenario.requiredArrayEnergyWh!); // transmitter counted at Xe also in sunlight
    expect(wh).toBeGreaterThan(0.99 * ev.power.scenario.requiredArrayEnergyWh!); // never optimistic
    expect(wh).toBeGreaterThan(0.97 * ev.power.scenario.requiredArrayEnergyWh!);
  });
  test('sunlit generation', () => {
    const p = sc.solar_panels[0];
    expect(1361 * p.area_m2 * p.efficiency).toBeCloseTo(ev.power.sunlitGenerationW, 9);
  });
  test('depth of discharge', () => {
    const fe = ev.power.eclipseMin / T;
    const dod = ((on('eclipse') * ev.power.eclipseMin + sc.comms.transmitter_power_W * contactMin * fe) / 60 / sc.battery.capacity_Wh) * 100;
    expect(Math.abs(dod - ev.power.scenario.dodPct)).toBeLessThan(0.05 * ev.power.scenario.dodPct + 0.05);
  });
  test('names are unique', () => {
    for (const list of [sc.loads, scenario.ground_stations, scenario.targets]) expect(new Set(list.map((x: any) => x.name)).size).toBe(list.length);
  });
});

test('Basilisk export refuses an unusable design instead of writing a misleading one', () => {
  const p = sample('demo-3u');
  p.power.batteryCapacityWh = '0 Wh';
  expect(() => run(p)).toThrow(InteropError);
  const q = sample('demo-3u');
  q.components.find((c) => c.values.mass)!.values.mass = { expr: '1 W' };
  expect(() => run(q)).toThrow(/formula error/);
});

test('verification procedure carries live limits in the units the team uses', () => {
  const p = sample('demo-3u');
  const mass = p.requirements.find((r) => r.identifier === 'SYS-001')!;
  mass.verification = ['test'];
  mass.title = 'Launch mass (wet) <= limit [hold]';
  const f = evaluateFully(p, NOW);
  const r = toVerificationProcedure(p, f.evaluation);
  expect(r.steps).toBe(1);
  expect(r.text).toContain('- Measure: Launch mass wet limit hold <= 4 kg');
  expect(r.text).not.toMatch(/^### .*\[hold\]/m);
});

test('a requirement without a computable limit asks for a written result', () => {
  const p = sample('demo-3u');
  const ops = p.requirements.find((r) => r.identifier === 'OPS-001')!;
  ops.verification = ['inspection'];
  const r = toVerificationProcedure(p, evaluateFully(p, NOW).evaluation);
  expect(r.text).toContain('- Choose: Requirement met (Yes|No) = Yes');
  expect(r.warnings).toHaveLength(1);
});

test('no testable requirement is an error, not an empty file', () => {
  const p = sample('demo-3u');
  expect(() => toVerificationProcedure(p, evaluateFully(p, NOW).evaluation)).toThrow(InteropError);
});

test('weighing procedure limits each unit to its estimate plus margin and skips measured units', () => {
  const p = sample('demo-3u');
  const bat = p.components.find((c) => c.id === 'c_battery')!;
  bat.values.mass = { expr: '310 g', marginPct: 10 };
  bat.maturity = 'cots';
  const before = toMassMeasurementProcedure(p, evaluateFully(p, NOW).evaluation);
  expect(before.text).toContain(`${bat.name.replace(/[(),]/g, '')} mass <= 341 g`);
  bat.maturity = 'measured';
  const after = toMassMeasurementProcedure(p, evaluateFully(p, NOW).evaluation);
  expect(after.steps).toBe(before.steps - 1);
});

test('Basilisk: inertia is the deployed tensor of the mass-properties page, scaled to the mass with margins', () => {
  const p = listSamples()[0].build();
  const f = evaluateFully(p, '2027-01-15T00:00:00Z');
  const mp = massPropertiesSummary(f.evaluation, 'deployed')!;
  const sc = toBasiliskScenario(p, f.evaluation, f.ext).scenario.spacecraft;
  expect(mp.inertiaFinal).toBe(true);
  for (const i of [0, 1, 2]) for (const j of [0, 1, 2]) expect(sc.inertia_kg_m2[i][j] / sc.mass_kg).toBeCloseTo(mp.inertiaKgM2![i][j] / mp.massKg, 12);
  delete p.adcs;
  p.components.forEach((c) => delete c.layout);
  const g = evaluateFully(p, '2027-01-15T00:00:00Z');
  expect(toBasiliskScenario(p, g.evaluation, g.ext).notes.join(' ')).toMatch(/Inertia is a placeholder/);
});

describe('Basilisk orbit: starts where Satsheet has the satellite', () => {
  const start = (el: object) => {
    const p = sample('demo-3u');
    p.orbit = { ...p.orbit, source: 'elements', elements: { ...p.orbit.elements!, ssoLtanHours: undefined, epoch: NOW, ...el }, analysis: { ...p.orbit.analysis, startUtc: NOW } };
    const { scenario, project } = run(p);
    const o = scenario.orbit;
    // Position from the exported elements (two-body), against SGP4 at the start time.
    const sat = buildSatellite(project.orbit);
    const pos = new Propagator(sat, isoToJd(NOW)).pos(0);
    const D = Math.PI / 180;
    const sso = o.type === 'sun_synchronous';
    const a = sso ? 6378.137 + o.altitude_km : o.semi_major_axis_km;
    const e = sso ? 0 : o.eccentricity;
    const r = (a * (1 - e * e)) / (1 + e * Math.cos(o.true_anomaly_deg * D));
    const u = ((sso ? 0 : o.arg_perigee_deg) + o.true_anomaly_deg) * D;
    const i = (sso ? sat.inclinationDeg : o.inclination_deg) * D;
    const node = (sso ? meanSunRaDeg(isoToJd(NOW)) + (o.ltan_hours - 12) * 15 : o.raan_deg) * D;
    const x = [r * (Math.cos(node) * Math.cos(u) - Math.sin(node) * Math.sin(u) * Math.cos(i)), r * (Math.sin(node) * Math.cos(u) + Math.cos(node) * Math.sin(u) * Math.cos(i)), r * Math.sin(u) * Math.sin(i)];
    return { o, scenario, km: Math.hypot(x[0] - pos.x, x[1] - pos.y, x[2] - pos.z) };
  };
  test.each([
    ['circular', { altitudeKm: 525, eccentricity: 0, inclinationDeg: 51.6, raanDeg: 120, argPerigeeDeg: 40, meanAnomalyDeg: 10 }],
    ['elements a year old', { altitudeKm: 525, eccentricity: 0, inclinationDeg: 51.6, raanDeg: 120, argPerigeeDeg: 0, meanAnomalyDeg: 10, epoch: '2026-01-15T00:00:00Z' }],
    ['Sun-synchronous, counted from the node', { altitudeKm: 525, eccentricity: 0, argPerigeeDeg: 90, meanAnomalyDeg: 10, ssoLtanHours: 10.5 }],
    ['eccentric Sun-synchronous', { altitudeKm: 800, eccentricity: 0.03, argPerigeeDeg: 90, meanAnomalyDeg: 10, ssoLtanHours: 10.5 }],
  ])('%s', (_n, el) => {
    // Mean elements differ from the instantaneous position by J2 short-period terms of about 10 km.
    expect(start(el).km).toBeLessThan(40);
  });
  test('an orbit that cannot be built is an export error, not a crash', () => {
    expect(() => start({ altitudeKm: 90 })).toThrow(InteropError);
  });
  test('moving the elements is said in the scenario itself', () => {
    expect(start({ epoch: '2026-01-15T00:00:00Z' }).scenario.description).toMatch(/moved from their epoch/);
  });
});
