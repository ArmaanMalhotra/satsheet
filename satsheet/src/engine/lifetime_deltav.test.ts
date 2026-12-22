import { describe, expect, test } from 'vitest';
import type { Project } from '../model/types';
import { listSamples } from '../samples';
import { evaluateProject } from '.';
import { fakeLinks, fakeOrbit } from './__tests__/fixtures';

const JULIAN_YEAR_S = 365.25 * 86400;
const G0 = 9.80665;

const demo3u = () => listSamples()[0].build();
const demo6u = () => listSamples()[1].build();
const ext3 = (p: Project) => ({ orbit: fakeOrbit(), links: fakeLinks(p) });
const ext6 = (p: Project) => ({
  orbit: fakeOrbit({ periodMin: 95.6, altitudeKm: 550, inclinationDeg: 97.6, eclipseFractionMax: 0.36, eclipseFractionMin: 0.33, eclipseFractionMean: 0.345, noEclipseDays: 0, contactMinPerDay: 110, passesPerDay: 14, maxGapHours: 8 }),
  links: fakeLinks(p),
});
const ref = (ev: ReturnType<typeof evaluateProject>, r: string) => ev.references.find((x) => x.ref === r);

describe('orbital lifetime wiring', () => {
  test('3U sample: lifetime result, references and compliance requirement', () => {
    const p = demo3u();
    const ev = evaluateProject(p, ext3(p));
    expect(ev.lifetime).toBeDefined();
    const lt = ev.lifetime!;
    expect(Number.isFinite(lt.lifetimeYears)).toBe(true);
    expect(lt.lifetimeYears).toBeGreaterThan(0);
    // B = m / (Cd·A): the 3U sample's system total over 2.2 × 0.05 m².
    const mTot = ref(ev, 'system.mass.total')!.si;
    expect(lt.ballisticCoefficientKgM2).toBeCloseTo(mTot / (2.2 * 0.05), 6);
    const r = ref(ev, 'orbit.lifetime')!;
    expect(r.unit).toBe('s');
    expect(r.displayUnit).toBe('yr');
    expect(r.group).toBe('lifetime');
    expect(ref(ev, 'lifetime.compliant')!.group).toBe('lifetime');
    expect(r.si / JULIAN_YEAR_S).toBeCloseTo(lt.lifetimeYears, 9);
    expect(ref(ev, 'lifetime.compliant')!.si).toBe(lt.compliant ? 1 : 0);
    expect(ref(ev, 'lifetime.limit')!.si / JULIAN_YEAR_S).toBeCloseTo(5, 12);
    const sys012 = p.requirements.find((q) => q.identifier === 'SYS-012')!;
    expect(ev.requirements[sys012.id]!.status).toBe('pass');
  });

  test('heavier spacecraft (higher ballistic coefficient) lives longer', () => {
    const p = demo3u();
    const base = evaluateProject(p, ext3(p)).lifetime!.lifetimeYears;
    p.lifetime = { ...p.lifetime!, massExpr: '20 kg' };
    const heavy = evaluateProject(p, ext3(p)).lifetime!.lifetimeYears;
    expect(heavy).toBeGreaterThan(base);
  });

  test('missing lifetime config: no result, references error explicitly', () => {
    const p = demo3u();
    delete p.lifetime;
    const ev = evaluateProject(p, ext3(p));
    expect(ev.lifetime).toBeUndefined();
    expect(ref(ev, 'orbit.lifetime')).toBeUndefined();
    const sys012 = p.requirements.find((q) => q.identifier === 'SYS-012')!;
    const re = ev.requirements[sys012.id]!;
    expect(re.status).toBe('error');
    expect(re.message).toMatch(/lifetime/i);
  });

  test('bad drag area dimension is an explicit error, not NaN', () => {
    const p = demo3u();
    p.lifetime = { ...p.lifetime!, dragAreaM2: '0.05 kg' };
    const ev = evaluateProject(p, ext3(p));
    const sys012 = p.requirements.find((q) => q.identifier === 'SYS-012')!;
    expect(ev.requirements[sys012.id]!.status).toBe('error');
    for (const r of ev.references) expect(Number.isFinite(r.si)).toBe(true);
  });
});

describe('delta-v budget wiring', () => {
  test('6U sample: budget, rocket equation and references', () => {
    const p = demo6u();
    const ev = evaluateProject(p, ext6(p));
    const dv = ev.deltaV!;
    expect(dv).toBeDefined();
    expect(dv.maneuvers.map((m) => m.id)).toEqual(['mv_makeup', 'mv_cam', 'mv_deorbit']);
    const cam = dv.maneuvers.find((m) => m.id === 'mv_cam')!;
    expect(cam.dvMs).toBeCloseTo(5, 12);
    const sumDvm = dv.maneuvers.reduce((s, m) => s + m.dvWithMarginMs, 0);
    expect(dv.totalDvWithMarginMs).toBeCloseTo(sumDvm, 9);
    // Tsiolkovsky (SMAD eq. 17-6): m_p = m0 (1 − exp(−Δv / (Isp g0))), m0 = wet mass = system total.
    const m0 = ref(ev, 'system.mass.total')!.si;
    const expected = m0 * (1 - Math.exp(-dv.totalDvWithMarginMs / (220 * G0)));
    expect(Math.abs(dv.requiredPropellantKg - expected) / expected).toBeLessThan(0.01);
    // Loaded 0.6 kg → margin = (0.6 − req)/req.
    expect(dv.propellantMarginPct!).toBeCloseTo(((0.6 - dv.requiredPropellantKg) / dv.requiredPropellantKg) * 100, 9);

    expect(ref(ev, 'deltav.total')!.si).toBeCloseTo(dv.totalDvMs, 9);
    expect(ref(ev, 'deltav.total')!.unit).toBe('m/s');
    expect(ref(ev, 'deltav.total_with_margin')!.si).toBeCloseTo(dv.totalDvWithMarginMs, 9);
    const pr = ref(ev, 'deltav.propellant_required')!;
    expect(pr.unit).toBe('kg');
    expect(pr.displayUnit).toBe('g');
    expect(pr.group).toBe('deltav');
    expect(pr.si).toBeCloseTo(dv.requiredPropellantKg, 12);
    expect(ref(ev, 'deltav.propellant_margin')!.si).toBeCloseTo(dv.propellantMarginPct! / 100, 12);

    const prop001 = p.requirements.find((q) => q.identifier === 'PROP-001')!;
    expect(ev.requirements[prop001.id]!.status).toBe('pass');
  });

  test('cutting loaded propellant fails the propellant-margin requirement', () => {
    const p = demo6u();
    p.parameters.find((x) => x.slug === 'propellant_mass')!.expr = '0.2 kg';
    const ev = evaluateProject(p, ext6(p));
    expect(ev.deltaV!.propellantMarginPct!).toBeLessThan(0);
    const prop001 = p.requirements.find((q) => q.identifier === 'PROP-001')!;
    expect(ev.requirements[prop001.id]!.status).toBe('fail');
  });

  test('no loaded propellant: required is reported, margin reference errors explicitly', () => {
    const p = demo6u();
    p.propulsion = { ...p.propulsion!, propellantMassExpr: undefined };
    const ev = evaluateProject(p, ext6(p));
    expect(ev.deltaV!.requiredPropellantKg).toBeGreaterThan(0);
    expect(ev.deltaV!.propellantMarginPct).toBeUndefined();
    expect(ref(ev, 'deltav.propellant_margin')).toBeUndefined();
    const prop001 = p.requirements.find((q) => q.identifier === 'PROP-001')!;
    const re = ev.requirements[prop001.id]!;
    expect(re.status).toBe('error');
    expect(re.message).toMatch(/propellant/i);
  });

  test('custom manoeuvre with wrong dimension is an explicit error', () => {
    const p = demo6u();
    const cam = p.propulsion!.maneuvers.find((m) => m.id === 'mv_cam')!;
    cam.dvExpr = '5 kg';
    const ev = evaluateProject(p, ext6(p));
    const prop001 = p.requirements.find((q) => q.identifier === 'PROP-001')!;
    expect(ev.requirements[prop001.id]!.status).toBe('error');
    for (const r of ev.references) expect(Number.isFinite(r.si)).toBe(true);
  });

  test('3U sample has no propulsion: no budget', () => {
    const p = demo3u();
    expect(evaluateProject(p, ext3(p)).deltaV).toBeUndefined();
  });
});

describe('imaging targets in 6U sample', () => {
  test('three targets with off-nadir and Sun-elevation limits', () => {
    const t = demo6u().targets!;
    expect(t.length).toBe(3);
    for (const x of t) {
      expect(x.maxOffNadirDeg).toBe(30);
      expect(x.minSunElevationDeg).toBe(10);
      expect(Math.abs(x.latDeg)).toBeLessThanOrEqual(90);
      expect(Math.abs(x.lonDeg)).toBeLessThanOrEqual(180);
    }
  });
});
