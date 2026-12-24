import { describe, expect, test } from 'vitest';
import type { ImagingTarget, OrbitSpec } from '../model/types';
import { computeOrbit } from '../orbit';
import { buildSatellite } from '../orbit/elements';
import { sampleTimes } from '../orbit/events';
import { Propagator } from '../orbit/propagator';
import { sunPositionKm } from '../orbit/sun';
import { accessWindows } from '../orbit/targets';
import { isoToJd } from '../orbit/time';
import { ConstellationStudy, gapStats, patternProblem, revisitVerdict, satelliteRows, sizeConstellation, sizingPatterns, walkerSlots } from '.';

const D = Math.PI / 180;
const R = 6378.137;
const orbit = (altitudeKm: number, inclinationDeg: number, more: Partial<NonNullable<OrbitSpec['elements']>> = {}): OrbitSpec => ({
  source: 'elements',
  elements: { altitudeKm, eccentricity: 0, inclinationDeg, raanDeg: 20, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: '2027-01-01T00:00:00Z', ...more },
  analysis: { startUtc: '2027-01-01T00:00:00Z', durationDays: 7, missionDays: 30, shadowModel: 'cylindrical' },
});
const nadir = (deg: number) => ({ kind: 'offNadir' as const, deg });

describe('pattern', () => {
  test('24/6/1: 60° between planes, 90° in plane, 15° between neighbouring planes', () => {
    const s = walkerSlots({ total: 24, planes: 6, phasing: 1, spread: 'delta' });
    expect(s).toHaveLength(24);
    expect(s[1]).toMatchObject({ plane: 0, nodeOffsetDeg: 0, phaseDeg: 90 });
    expect(s[4]).toMatchObject({ plane: 1, nodeOffsetDeg: 60, phaseDeg: 15 });
    expect(walkerSlots({ total: 6, planes: 6, phasing: 0, spread: 'star' })[5].nodeOffsetDeg).toBe(150);
  });
  test('impossible patterns are named', () => {
    expect(patternProblem({ total: 5, planes: 2, phasing: 0 })).toMatch(/equally/);
    expect(patternProblem({ total: 4, planes: 2, phasing: 2 })).toMatch(/Phasing/);
    expect(patternProblem({ total: 2.5, planes: 1, phasing: 0 })).toMatch(/whole/);
    expect(sizingPatterns(6, 3)).toHaveLength(1 + 2 + 2 + 2 + 1 + 3);
  });
});

test('gap statistics: hand example, overlaps merged, ends of the window count', () => {
  // [0,10] h: access 1–2, 1.5–3 and 7–8 → gaps 1, 4, 2 h
  const s = gapStats([{ start: 3600, end: 7200 }, { start: 5400, end: 10800 }, { start: 25200, end: 28800 }], 36000);
  expect(s.maxGapHours).toBeCloseTo(4, 12);
  expect(s.meanGapHours).toBeCloseTo(4, 12);
  expect(s.responseHours).toBeCloseTo((1 + 16 + 4) / 20, 12);
  expect(s.coverage).toBeCloseTo(0.3, 12);
  expect(gapStats([], 36000)).toEqual({ meanGapHours: 10, maxGapHours: 10, responseHours: 5, coverage: 0, gaps: 1 });
});

const TARGETS: ImagingTarget[] = [
  { id: 'a', name: 'Chicago', latDeg: 41.88, lonDeg: -87.63, maxOffNadirDeg: 30 },
  { id: 'b', name: 'Nairobi', latDeg: -1.29, lonDeg: 36.82, maxOffNadirDeg: 30 },
];

test('one satellite gives exactly the single-satellite target results', () => {
  const o = orbit(550, 97.6);
  const one = computeOrbit(o, [], { targets: TARGETS, skipEnvelope: true }).targets!;
  const r = new ConstellationStudy(o, TARGETS, { view: nadir(30), points: 'targets', days: 7 }).run({ total: 1, planes: 1, phasing: 0, spread: 'delta' });
  r.rows.forEach((row, i) => {
    expect(row.accessesPerDay).toBeCloseTo(one[i].accessesPerDay, 9);
    expect(row.maxGapHours).toBeCloseTo(one[i].maxRevisitHours, 3);
    expect(row.meanGapHours).toBeCloseTo(one[i].meanRevisitHours, 3);
  });
});

test('Globalstar, 48/8/1 at 1414 km and 52°: always a satellite above 10° up to 60° latitude', () => {
  // Published design: Walker 48/8/1 at 52°, coverage between 70° N and S (Microwave Journal, 9 Oct 2022, article 38970);
  // 1414 km and 10° minimum elevation (Turner, SSC16-P4-18, 2016).
  const r = new ConstellationStudy(orbit(1414, 52), [], { view: { kind: 'elevation', deg: 10 }, points: 'latitudes', days: 1 }).run({ total: 48, planes: 8, phasing: 1, spread: 'delta' });
  for (const row of r.rows.filter((x) => x.latDeg <= 60)) {
    expect(row.coverage, row.name).toBeGreaterThan(0.9999);
    expect(row.maxGapHours, row.name).toBeLessThan(0.01);
  }
  // Half the satellites leave holes, so the check above is not trivially true.
  const half = new ConstellationStudy(orbit(1414, 52), [], { view: { kind: 'elevation', deg: 10 }, points: 'latitudes', days: 1 }).run({ total: 24, planes: 8, phasing: 1, spread: 'delta' });
  expect(half.rows[0].coverage).toBeLessThan(0.99);
}, 30000);

test('long-run coverage by latitude matches the closed-form integral over the orbit', () => {
  // A cap of Earth angle λ around the sub-satellite point: averaged over node longitude and argument of latitude u,
  // P(φ) = 1/(2π²) ∫ arccos[(cos λ − sin φ sin φs)/(cos φ cos φs)] du with sin φs = sin i sin u.
  const [h, i, el] = [700, 63, 15];
  const lam = Math.acos((R * Math.cos(el * D)) / (R + h)) - el * D;
  const P = (lat: number) => {
    let s = 0;
    const N = 20000;
    for (let k = 0; k < N; k++) {
      const ls = Math.asin(Math.sin(i * D) * Math.sin((2 * Math.PI * (k + 0.5)) / N));
      s += Math.acos(Math.max(-1, Math.min(1, (Math.cos(lam) - Math.sin(lat * D) * Math.sin(ls)) / (Math.cos(lat * D) * Math.cos(ls)))));
    }
    return s / N / Math.PI;
  };
  const r = new ConstellationStudy(orbit(h, i), [], { view: { kind: 'elevation', deg: el }, points: 'latitudes', days: 20 }).run({ total: 1, planes: 1, phasing: 0, spread: 'delta' });
  for (const row of r.rows.filter((x) => x.latDeg <= 60)) expect(row.coverage / P(row.latDeg), row.name).toBeGreaterThan(0.95);
  for (const row of r.rows.filter((x) => x.latDeg <= 60)) expect(row.coverage / P(row.latDeg), row.name).toBeLessThan(1.05);
}, 30000);

test('6/3/1 agrees with an independent propagator (circular orbit, J2 node drift, spherical Earth, 10 s steps)', () => {
  const [h, inc] = [600, 53];
  const days = 3;
  const a = R + h;
  const n = Math.sqrt(398600.4418 / a ** 3);
  const j2 = 1.08263e-3 * 1.5 * (R / a) ** 2 * n;
  const nodeRate = -j2 * Math.cos(inc * D);
  const uRate = n + j2 * (4 * Math.cos(inc * D) ** 2 - 1); // dω/dt + dM/dt for e = 0
  const el = 20;
  const lam = Math.acos((R * Math.cos(el * D)) / a) - el * D;
  const jd = Date.UTC(2027, 0, 1) / 86400000 + 2440587.5;
  const theta0 = (280.46061837 + 360.98564736629 * (jd - 2451545)) * D;
  const pt = { latDeg: 40, lonDeg: 10 };
  let last = 0;
  let max = 0;
  let inView = 0;
  const T = days * 86400;
  for (let t = 0; t <= T; t += 10) {
    let seen = false;
    for (let p = 0; p < 3 && !seen; p++)
      for (let s = 0; s < 2 && !seen; s++) {
        const node = (20 + p * 120) * D + nodeRate * t;
        const u = (s * 180 + p * 60) * D + uRate * t;
        const lat = Math.asin(Math.sin(inc * D) * Math.sin(u));
        const lon = node + Math.atan2(Math.cos(inc * D) * Math.sin(u), Math.cos(u)) - (theta0 + (2 * Math.PI * 1.00273791 * t) / 86400);
        const c = Math.sin(lat) * Math.sin(pt.latDeg * D) + Math.cos(lat) * Math.cos(pt.latDeg * D) * Math.cos(lon - pt.lonDeg * D);
        seen = c > Math.cos(lam);
      }
    if (seen) {
      inView += 10;
      max = Math.max(max, t - last);
      last = t;
    }
  }
  max = Math.max(max, T - last);
  const r = new ConstellationStudy(orbit(h, inc), [{ id: 'x', name: 'x', maxOffNadirDeg: 90, ...pt }], { view: { kind: 'elevation', deg: el }, points: 'targets', days }).run({ total: 6, planes: 3, phasing: 1, spread: 'delta' });
  expect(r.rows[0].coverage / (inView / T)).toBeGreaterThan(0.97);
  expect(r.rows[0].coverage / (inView / T)).toBeLessThan(1.03);
  expect(Math.abs(r.rows[0].maxGapHours - max / 3600)).toBeLessThan(0.05);
});

test('sizing stops at the first count that meets the need, and Sun-synchronous orbits keep their local time', () => {
  const o = orbit(550, 0, { ssoLtanHours: 10.5 });
  const study = new ConstellationStudy(o, TARGETS, { view: nadir(35), minSunElevationDeg: 10, points: 'targets', days: 5 });
  expect(study.inclinationDeg).toBeGreaterThan(97);
  const steps = [...sizeConstellation(study, { needHours: 30, maxTotal: 12, maxPlanes: 3, spread: 'delta' })];
  expect(steps.slice(0, -1).every((s) => !s.meets && s.best.worstGapHours > 30)).toBe(true);
  expect(steps[steps.length - 1].meets).toBe(true);
  expect(steps[steps.length - 1].best.worstGapHours).toBeLessThanOrEqual(30);
}, 30000);

test('missing targets are an error, not an empty result', () => {
  expect(() => new ConstellationStudy(orbit(550, 97), [], { view: nadir(30), points: 'targets', days: 3 })).toThrow(/no imaging targets/);
});

test('skipping far-away samples changes nothing: 60 random orbits and points, identical windows', () => {
  let seed = 7;
  const rnd = (a: number, b: number) => a + (b - a) * ((seed = (seed * 48271) % 2147483647) / 2147483647);
  let found = 0;
  for (let i = 0; i < 60; i++) {
    const ecc = i % 3 === 0 ? rnd(0, 0.6) : 0;
    const perigee = R + rnd(350, 1500);
    const o = orbit(i % 7 === 6 ? 35786 : perigee / (1 - ecc) - R, rnd(0, 130), { eccentricity: i % 7 === 6 ? 0 : ecc, argPerigeeDeg: rnd(0, 360), meanAnomalyDeg: rnd(0, 360) });
    const prop = new Propagator(buildSatellite(o), isoToJd(o.analysis.startUtc));
    const ts = sampleTimes(0, 2 * 86400, i % 2 ? 30 : 60);
    const c = { ts, px: new Float64Array(ts.length), py: new Float64Array(ts.length), pz: new Float64Array(ts.length), gm: new Float64Array(ts.length) };
    ts.forEach((t, k) => {
      const r = prop.pos(t);
      [c.px[k], c.py[k], c.pz[k], c.gm[k]] = [r.x, r.y, r.z, prop.gmst(t)];
    });
    const pt = { latDeg: rnd(-80, 80), lonDeg: rnd(-180, 180), maxOffNadirDeg: i % 4 === 0 ? 90 : rnd(2, 60), minElevationDeg: i % 4 === 0 ? rnd(0, 60) : 0, minSunElevationDeg: i % 5 === 0 ? 10 : null };
    const slow = accessWindows(prop, c, sunPositionKm, pt, 0.5, false);
    expect(accessWindows(prop, c, sunPositionKm, pt, 0.5), `case ${i}`).toEqual(slow);
    found += slow.length;
  }
  expect(found).toBeGreaterThan(150);
}, 60000);

test('polar night, long nights and unreachable latitudes are named instead of asking for more satellites', () => {
  // January, Sun at least 10° up. At 45° N the Sun is above 10° for 2·acos[(sin 10° − sin φ sin δ)/(cos φ cos δ)]/15 h.
  const r = new ConstellationStudy(orbit(525, 97.5), [], { view: nadir(30), minSunElevationDeg: 10, points: 'latitudes', days: 7 });
  const rows = r.run({ total: 4, planes: 1, phasing: 0, spread: 'delta' }).rows;
  const at = (lat: number) => rows.find((x) => x.latDeg === lat)!;
  expect(at(75).never).toBe('dark');
  const delta = -22.95 * D; // Sun's declination, 2–3 January
  const day = (2 * Math.acos((Math.sin(10 * D) - Math.sin(45 * D) * Math.sin(delta)) / (Math.cos(45 * D) * Math.cos(delta)))) / D / 15;
  expect(at(45).darkHours).toBeGreaterThan(24 - day - 0.15);
  expect(at(45).darkHours).toBeLessThan(24 - day + 0.15);
  expect(r.floorHours).toBeGreaterThanOrEqual(at(45).darkHours);
  const low = new ConstellationStudy(orbit(525, 30), [], { view: nadir(30), points: 'latitudes', days: 2 }).run({ total: 1, planes: 1, phasing: 0, spread: 'delta' }).rows;
  expect(low.map((x) => x.never)).toEqual([null, null, null, 'reach', 'reach', 'reach']);
  expect(low.filter((x) => x.never).every((x) => x.accessesPerDay === 0)).toBe(true);
  expect(() => new ConstellationStudy(orbit(525, 10), [TARGETS[0]], { view: nadir(20), points: 'targets', days: 2 })).toThrow(/Chicago is outside the latitudes/);
});

test('satellite list: absolute node and mean anomaly per satellite', () => {
  const rows = satelliteRows(orbit(550, 53, { meanAnomalyDeg: 350 }), { total: 4, planes: 2, phasing: 1, spread: 'delta' });
  expect(rows.slice(1).map((r) => [r[1], r[6], r[8]])).toEqual([['P1', '20.0000', '350.0000'], ['P1', '20.0000', '170.0000'], ['P2', '200.0000', '80.0000'], ['P2', '200.0000', '260.0000']]);
});

test('a place that is never seen cannot pass because the window is as short as the need', () => {
  const pattern = { total: 1, planes: 1, phasing: 0, spread: 'delta' as const };
  const study = (days: number, need: number) => {
    const s = new ConstellationStudy(orbit(550, 97.6), [TARGETS[0]], { view: nadir(5), points: 'targets', days });
    return { s, r: s.run(pattern), v: revisitVerdict(s.run(pattern), need, days) };
  };
  const day = study(1, 24);
  expect([day.r.rows[0].accessesPerDay, day.r.worstGapHours, day.v]).toEqual([0, 24, 'unchecked']);
  expect(() => [...sizeConstellation(day.s, { needHours: 24, maxTotal: 1, maxPlanes: 1, spread: 'delta' })]).toThrow(/Simulate more days/);
  expect(study(2, 24).v).toBe('fail');
  const far = new ConstellationStudy(orbit(550, 30), [TARGETS[1], { ...TARGETS[0], latDeg: 78 }], { view: nadir(45), points: 'targets', days: 5 }).run(pattern);
  expect(revisitVerdict(far, 100, 5)).toBe('warn'); // met only because 78° N is left out
});
