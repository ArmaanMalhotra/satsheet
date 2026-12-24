/** The simulation on the demo projects with real orbit results, and its use in formulas and requirements. */
import { describe, expect, test } from 'vitest';
import { createBaseline, dependentsOf, evaluateProject } from '../engine';
import { computeLink } from '../link';
import type { ExternalInputs, Project, Requirement } from '../model/types';
import { computeOrbit, summarizeOrbit } from '../orbit';
import { listSamples } from '../samples';
import { sweepPhases } from './phases';
import { buildTimeline, describeSimulation, reconcile, simTimeIso, SIM_REFS, worstEclipse } from '.';

function setup(id: string) {
  const p = listSamples().find((s) => s.id === id)!.build();
  const orbit = computeOrbit(p.orbit, p.groundStations, { targets: p.targets });
  const ext: ExternalInputs = { orbit: summarizeOrbit(orbit), links: p.links.map((l) => computeLink(l, { altitudeKm: orbit.meanAltitudeKm })), timeline: buildTimeline(orbit) };
  return { p, orbit, ext };
}
const check = (left: string, op: '>=' | '<=', right: string): Requirement => ({ id: `t_${left}`, identifier: 'T-1', title: left, text: `{{${left}}}`, status: 'draft', verification: ['auto'], check: { left, op, right } });
function statusOf(p: Project, ext: ExternalInputs, r: Requirement) {
  const q = structuredClone(p);
  q.requirements.push(r);
  return evaluateProject(q, ext).requirements[r.id];
}

const demo3u = setup('demo-3u');
const demo6u = setup('demo-6u-eo');

describe('reconciliation on real orbits', () => {
  test.each([['demo-3u', demo3u], ['demo-6u-eo', demo6u], ['estcube-1', setup('estcube-1')]] as const)('%s: averages match the budget for the same window', (_id, { p, ext }) => {
    const ev = evaluateProject(p, ext);
    const rows = Object.fromEntries(reconcile(ev.sim!.inputs, ev.sim!.result, ev.power, ev.data).rows.map((r) => [r.key, r]));
    const rel = (k: string) => Math.abs(rows[k].simulated - rows[k].budgetForWindow) / rows[k].budgetForWindow;
    expect(rel('array')).toBeLessThan(1e-9);
    expect(rel('capacity')).toBeLessThan(1e-9);
    expect(rel('load')).toBeLessThan(0.01);
    if (rows.captured.budget > 0) expect(rel('captured')).toBeLessThan(0.01);
    // Capacity uses the same passes as the budget itself, whatever the season.
    expect(Math.abs(rows.capacity.simulated / rows.capacity.budget - 1)).toBeLessThan(1e-6);
    // Timing can only make the deepest discharge worse than the average orbit.
    expect(rows.dod.simulated).toBeGreaterThanOrEqual(rows.dod.budgetForWindow - 1e-6);
  });

  test('6U demo: clustered passes discharge the battery about 1.5 times deeper than the average orbit', () => {
    const ev = evaluateProject(demo6u.p, demo6u.ext);
    expect(ev.sim!.result.maxDod / (ev.power.scenario.dodPct / 100)).toBeGreaterThan(1.3);
  });

  test('imaging during real target access captures only what the targets allow', () => {
    const q = structuredClone(demo6u.p);
    q.modes.find((m) => m.slug === 'imaging')!.duty.duringTargets = true;
    const a = evaluateProject(demo6u.p, demo6u.ext);
    const b = evaluateProject(q, demo6u.ext);
    const access = demo6u.ext.timeline!.targets!.reduce((s, t) => s + t.end - t.start, 0);
    expect(b.sim!.result.modeTime.m_imaging.scheduledSec).toBeLessThanOrEqual(access + 1e-6);
    expect(b.sim!.result.data.capturedBits).toBeLessThan(0.2 * a.sim!.result.data.capturedBits);
    expect(b.data).toEqual(a.data); // budgets untouched
  });
});

describe('sim.* in formulas and requirements', () => {
  const { p, ext } = demo6u;
  test('pass and fail', () => {
    expect(statusOf(p, ext, check('sim.min_soc', '>=', '50 %')).status).toBe('pass');
    expect(statusOf(p, ext, check('sim.min_soc', '>=', '90 %')).status).toBe('fail');
    expect(statusOf(p, ext, check('sim.data_latency_max', '<=', '1 h')).status).toBe('fail');
    expect(statusOf(p, ext, check('sim.data_lost', '<=', '0')).status).toBe('pass');
  });
  test('every reference has the right value in the reference list', () => {
    const ev = evaluateProject(p, ext);
    for (const k of Object.keys(SIM_REFS)) expect(ev.references.find((r) => r.ref === `sim.${k}`)?.si, k).toBe(SIM_REFS[k].get(ev.sim!.result, ev.sim!.inputs));
  });
  test('missing results are errors, never a pass', () => {
    for (const e of [{}, { ...ext, timeline: null }, { ...ext, orbit: null }]) {
      const r = statusOf(p, e, check('sim.min_soc', '>=', '0 %'));
      expect(r.status).toBe('error');
      expect(r.message).toMatch(/orbit analysis/);
    }
    const noStorage = structuredClone(p);
    delete noStorage.data.storageExpr;
    expect(statusOf(noStorage, ext, check('sim.data_lost', '<=', '0'))).toMatchObject({ status: 'error', message: expect.stringMatching(/onboard storage/) });
    const noStations = structuredClone(p);
    for (const g of noStations.groundStations) g.useForData = false;
    expect(statusOf(noStations, ext, check('sim.data_latency_max', '<=', '99 h')).status).toBe('error');
    const badBattery = structuredClone(p);
    badBattery.power.batteryCapacityWh = '77 kg';
    expect(statusOf(badBattery, ext, check('sim.min_soc', '>=', '0 %')).status).toBe('error');
    const noBattery = structuredClone(p);
    noBattery.power.batteryCapacityWh = '0 Wh';
    expect(statusOf(noBattery, ext, check('sim.min_soc', '>=', '0 %')).status).toBe('error');
  });
  test('unknown names and cycles are reported', () => {
    expect(statusOf(p, ext, check('sim.nope', '>=', '0')).message).toMatch(/sim\.min_soc/);
    const q = structuredClone(p);
    q.parameters.push({ id: 'cyc', slug: 'cyc', name: 'cyc', expr: '77 Wh * sim.min_soc' });
    q.power.batteryCapacityWh = 'cyc';
    expect(evaluateProject(q, ext).errors.some((e) => /Circular/.test(e.message))).toBe(true);
  });
  test('dependencies: battery mode loads reach a requirement through the simulation', () => {
    const q = structuredClone(p);
    q.requirements.push(check('sim.min_soc', '>=', '50 %'));
    expect(dependentsOf(q, 'xband_tx.power.downlink').map((d) => d.ref)).toEqual(expect.arrayContaining(['sim.*', 'T-1']));
  });
  test('a baseline keeps its event times', () => {
    const b = createBaseline(p, 'PDR', undefined, ext.orbit, { timeline: ext.timeline });
    expect(evaluateProject(b.snapshot, { orbit: b.orbitSummary, timeline: b.timeline }).sim!.result.minSoc).toBeCloseTo(evaluateProject(p, ext).sim!.result.minSoc, 12);
  });
});

test('starting positions: the first row is the project itself, and a TLE is refused', () => {
  const { p, ext } = demo6u;
  const s = evaluateProject(p, ext).sim!;
  const rows = sweepPhases(p.orbit, p.groundStations, p.targets, s.inputs, {}, 3);
  expect(rows.map((r) => r.shiftDeg)).toEqual([0, 120, 240]);
  expect(rows[0].minSoc).toBeCloseTo(s.result.minSoc, 9);
  expect(rows[1].minSoc).not.toBe(rows[0].minSoc);
  expect(() => sweepPhases({ ...p.orbit, source: 'tle' }, [], undefined, s.inputs, {})).toThrow(/already known/);
});

describe('findings and timeline', () => {
  test('times convert back to UTC', () => {
    const t = demo6u.ext.timeline!;
    expect(simTimeIso(t, t.eclipses[3].start).slice(0, 19)).toBe(demo6u.orbit.eclipseEvents[3].start.slice(0, 19));
    expect(buildTimeline({ ...demo6u.orbit, window: undefined })).toBeNull();
  });
  test('a mild eclipse season is called out with the worst date', () => {
    const { p, ext, orbit } = setup('estcube-1');
    const s = evaluateProject(p, ext).sim!;
    const w = worstEclipse(orbit)!;
    const f = describeSimulation(s.inputs, s.result, w).find((x) => x.id === 'season')!;
    expect(f.level).toBe('warn');
    expect(f.text).toContain(w.dateIso.slice(0, 10));
  });
  test('every level of battery outcome has its own message', () => {
    const s = evaluateProject(demo6u.p, demo6u.ext).sim!;
    const lvl = (over: object) => describeSimulation({ ...s.inputs, ...over }, s.result)[0];
    expect(lvl({}).level).toBe('ok');
    expect(describeSimulation(s.inputs, { ...s.result, belowLimitCount: 2 })[0]).toMatchObject({ level: 'fail', title: expect.stringMatching(/2 times/) });
    expect(describeSimulation(s.inputs, { ...s.result, firstUnmetAt: 100 })[0].title).toMatch(/runs empty/);
  });
});
