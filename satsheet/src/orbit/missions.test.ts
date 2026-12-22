import { describe, expect, it } from 'vitest';
import { missionContactResults, missionDecayResults, missionEclipseResults } from './missions';
import { runMissionGoldenCases } from './index';
import { XCHECK_FIXTURES } from './xcheck';

describe('real missions: published eclipse durations (BIRDS/TSURU, MinXSS-1, InnoCube)', () => {
  for (const c of missionEclipseResults()) {
    it(`${c.title}: ${c.expected} ${c.unit} ± ${c.tolerance}`, () => {
      expect(Math.abs(c.actual - c.expected)).toBeLessThanOrEqual(c.tolerance);
    });
  }
});

describe('real missions: ground-station contact (InnoCube, Braunschweig, STK)', () => {
  for (const c of missionContactResults()) {
    it(`${c.title}: ${c.expected} ${c.unit} ± ${c.tolerance}`, () => {
      expect(Math.abs(c.actual - c.expected)).toBeLessThanOrEqual(c.tolerance);
    });
  }
});

describe('real missions: observed CubeSat decay (MinXSS-1, QBEE50-LTU-OC)', () => {
  for (const c of missionDecayResults()) {
    it(`${c.title}: within a factor of 2`, () => {
      expect(Math.abs(c.actual)).toBeLessThanOrEqual(c.tolerance);
    });
  }
  it('MinXSS-1: observed lifetime falls inside Satsheet’s low–high solar-activity band', () => {
    const band = (id: string) => {
      const c = missionDecayResults().find((x) => x.id === id)!;
      const m = /Observed ([\d.]+) yr.*low ([\d.]+) \/ moderate [\d.]+ \/ high ([\d.]+) yr/.exec(c.notes ?? '');
      return { obs: Number(m![1]), low: Number(m![2]), high: Number(m![3]) };
    };
    const mx = band('mission-minxss1-decay');
    expect(mx.obs).toBeLessThanOrEqual(mx.low);
    expect(mx.obs).toBeGreaterThanOrEqual(mx.high);
    // Documented finding (docs/VALIDATION.md): QBEE50 lived ~28 % LONGER than even our low-activity estimate
    // (1.78 vs 1.39 yr) — assumed deployment altitude/drag area, and the deep 2018–19 minimum. Still within ×2.
    const qb = band('mission-qbee50-decay');
    expect(qb.obs).toBeGreaterThan(qb.low);
    expect(qb.obs / qb.low).toBeLessThan(2);
  });
});

describe('mission golden runner', () => {
  it('all mission cases pass and carry citations', () => {
    const all = runMissionGoldenCases();
    expect(all.length).toBeGreaterThanOrEqual(15);
    expect(all.filter((c) => !c.pass)).toEqual([]);
    expect(all.every((c) => c.source.length > 30 && (c.notes ?? '').length > 20)).toBe(true);
  });
  it('real element sets (ISS, CUTE-1, QB50P1, KNACKSAT-2) are part of the Skyfield cross-check', () => {
    const ids = XCHECK_FIXTURES.map((f) => f.id);
    for (const k of ['tle-iss', 'tle-cute1', 'omm-qb50p1', 'omm-knacksat2']) expect(ids).toContain(`orbit-xcheck-${k}`);
  });
});
