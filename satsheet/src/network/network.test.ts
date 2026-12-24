import { expect, test } from 'vitest';
import type { GroundStation, OrbitSpec } from '../model/types';
import { computeOrbit } from '../orbit';
import { ALL_SITES, bandOf, planSites, surveySites, type Site, type SiteRow } from '.';

const orbit: OrbitSpec = {
  source: 'elements',
  elements: { altitudeKm: 525, eccentricity: 0, inclinationDeg: 97.5, raanDeg: 20, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: '2027-01-01T00:00:00Z' },
  analysis: { startUtc: '2027-01-01T00:00:00Z', durationDays: 7, missionDays: 30, shadowModel: 'cylindrical' },
};
const gs = (s: Site, minElevationDeg: number): GroundStation => ({ id: s.name, name: s.name, latDeg: s.latDeg, lonDeg: s.lonDeg, altM: 0, minElevationDeg, useForData: true });
const site = (name: string): Site => ({ provider: 'P', name, latDeg: 0, lonDeg: 0, bands: ['S'] });
const row = (name: string, wins: [number, number][]): SiteRow => ({ site: site(name), wins: wins.map(([start, end]) => ({ start, end })), minPerDay: 0, passesPerDay: wins.length });

test('contact per site equals the orbit analysis, and overlapping passes count once like in the data budget', () => {
  const pick = ALL_SITES.filter((s) => s.provider === 'KSAT' && ['Svalbard', 'Tromso', 'Punta Arenas', 'Singapore'].includes(s.name));
  expect(pick).toHaveLength(4);
  const r = computeOrbit(orbit, pick.map((s) => gs(s, 10)), { skipEnvelope: true });
  const s = surveySites(orbit, pick, [], 10);
  s.rows.forEach((x, i) => {
    expect(x.minPerDay).toBeCloseTo(r.stations[i].contactMinPerDay, 1); // edges are found to 0.5 s
    expect(x.passesPerDay).toBeCloseTo(r.stations[i].passesPerDay, 9);
  });
  const all = planSites([], surveySites(orbit, [], pick.map((x) => gs(x, 10)), 10).own, s.T, { minPerDay: 1 });
  expect(all.minPerDay).toBeCloseTo(r.contactMinPerDay, 1);
  expect(all.minPerDay).toBeLessThan(s.rows.reduce((a, x) => a + x.minPerDay, 0) - 10); // Svalbard and Tromso overlap
});

test('plans, by hand: a pair beats growing from the best single site; own contacts count; gaps', () => {
  const D = 86400;
  // Minutes per day: A 10, B 9, C 9. B and C do not overlap (18), A overlaps both by 6 (13).
  const rows = [row('A', [[0, 600]]), row('B', [[240, 780]]), row('C', [[1000, 1540]]), row('Z', [])];
  const ab = planSites(rows, [], D, { minPerDay: 18 });
  expect([ab.meets, ab.sites.map((s) => s.name)]).toEqual([true, ['A', 'C']]); // 10 + 9
  const only = planSites([rows[0], row('B', [[60, 600]]), row('C', [[0, 60], [600, 1080]])], [], D, { minPerDay: 18 });
  expect([only.meets, only.minPerDay, only.sites.map((s) => s.name)]).toEqual([true, 18, ['A', 'C']]);
  expect(planSites(rows, [{ start: 5000, end: 5600 }], D, { minPerDay: 10 })).toMatchObject({ sites: [], meets: true, minPerDay: 10 });
  const gap = planSites([row('A', [[0, 60]]), row('B', [[43200, 43260]])], [], D, { gapHours: 11.99 });
  expect(gap.maxGapHours).toBeCloseTo((D - 43260) / 3600, 9);
  expect([gap.meets, gap.sites.length]).toEqual([true, 2]);
  expect(planSites([row('A', [[0, 60]]), row('B', [[43200, 43260]])], [], D, { gapHours: 12 }).sites.map((s) => s.name)).toEqual(['B']); // 12 h, then 11.98 h
  expect(planSites(rows, [], D, { minPerDay: 500 })).toMatchObject({ meets: false });
  expect(() => planSites(rows, [], D, {})).toThrow(/Enter/);
  expect(() => planSites([row('Z', [])], [], D, { gapHours: 24 })).toThrow(/too short/); // would pass with no contact at all
});

test('three sites are found when growing from the best pair would need four', () => {
  // Best pair AB covers 0-10 and 10-20 h; the only triple without a gap over 6 h is C, D, E.
  const h = (x: number) => x * 3600;
  const rows = [row('A', [[0, h(8)]]), row('B', [[h(8), h(15)]]), row('C', [[h(5), h(5.1)]]), row('D', [[h(11), h(11.1)]]), row('E', [[h(17), h(18.1)]])];
  const p = planSites(rows, [], 86400, { gapHours: 6 });
  expect([p.meets, p.sites.length <= 3]).toEqual([true, true]);
});

test('real case: from a 97.5° orbit one polar site gives over an hour a day, and equatorial sites need several', () => {
  const s = surveySites(orbit, ALL_SITES, [], 5);
  const best = [...s.rows].sort((a, b) => b.minPerDay - a.minPerDay)[0];
  expect(['Svalbard', 'Troll']).toContain(best.site.name);
  expect(planSites(s.rows, [], s.T, { minPerDay: 60 }).sites).toHaveLength(1);
  const low = s.rows.filter((r) => Math.abs(r.site.latDeg) < 30);
  expect(planSites(low, [], s.T, { minPerDay: 60 }).sites.length).toBeGreaterThan(1);
});

test('site list is sane; bands from frequency', () => {
  expect(ALL_SITES.length).toBe(96);
  expect(new Set(ALL_SITES.map((s) => `${s.provider}/${s.name}`)).size).toBe(96);
  expect([437e6, 2.2e9, 8.2e9, 26e9, 145e6].map(bandOf)).toEqual(['UHF', 'S', 'X', 'Ka', null]);
});
