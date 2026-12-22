import { describe, expect, it } from 'vitest';
import { SHADOW_MODELS, XCHECK_FIXTURES, compareEclipses, comparePasses } from './xcheck';
import { sunPositionKm, withSunLongitudeError } from './sun';
import { xcheckGoldenCases } from './golden';
import { runOrbitGoldenCases } from './index';

describe('cross-check vs independent Python reference (python-sgp4 + Skyfield + DE421)', () => {
  for (const fx of XCHECK_FIXTURES) {
    describe(fx.title, () => {
      it('fixture is self-consistent (hand-written search agrees with Skyfield find_events)', () => {
        expect(fx.passes.list.length - (fx.passes.list[0]?.startClipped ? 1 : 0)).toBe(fx.passes.skyfieldFindEvents.rises);
      });
      for (const model of SHADOW_MODELS) {
        it(`eclipses (${model}): same count, entry/exit within ${fx.tolerances.eclipseEdgeSec} s, durations within ${fx.tolerances.eclipseDurationSec} s`, () => {
          const c = compareEclipses(fx, model);
          expect(c.countTs).toBe(c.countRef);
          expect(c.maxEdgeErrSec).toBeLessThanOrEqual(fx.tolerances.eclipseEdgeSec);
          expect(c.maxDurationErrSec).toBeLessThanOrEqual(fx.tolerances.eclipseDurationSec);
        });
      }
      it('passes over Chicago (10° mask, 7 days): exact count, AOS/LOS within 2 s, max elevation within 0.1°', () => {
        const p = comparePasses(fx);
        expect(p.countTs).toBe(p.countRef);
        expect(p.maxEdgeErrSec).toBeLessThanOrEqual(fx.tolerances.passEdgeSec);
        expect(p.maxElevErrDeg).toBeLessThanOrEqual(fx.tolerances.maxElevationDeg);
        expect(Math.abs(p.contactMinPerDayTs - p.contactMinPerDayRef) / p.contactMinPerDayRef).toBeLessThan(0.005);
      });
    });
  }
});

describe('canary: the suite catches a 1° Sun-position error (satellite.js < 7.1 had up to 1.1°)', () => {
  it('a 1° ecliptic-longitude error moves eclipse entry/exit by well over the 2 s tolerance', () => {
    const bad = withSunLongitudeError(sunPositionKm, 1);
    let worst = 0;
    for (const fx of XCHECK_FIXTURES.slice(0, 3)) {
      const c = compareEclipses(fx, 'cylindrical', { sunFn: bad });
      worst = Math.max(worst, c.maxEdgeErrSec);
    }
    expect(worst).toBeGreaterThan(fx0Tol() * 3);
  });
  it('a 0.01° error (the formula’s stated accuracy) stays within tolerance', () => {
    const slight = withSunLongitudeError(sunPositionKm, 0.01);
    const c = compareEclipses(XCHECK_FIXTURES[0], 'cylindrical', { sunFn: slight });
    expect(c.maxEdgeErrSec).toBeLessThan(XCHECK_FIXTURES[0].tolerances.eclipseEdgeSec);
  });
});
const fx0Tol = () => XCHECK_FIXTURES[0].tolerances.eclipseEdgeSec;

describe('golden runner', () => {
  it('all cross-check golden cases pass', () => {
    const failed = xcheckGoldenCases().filter((c) => !c.pass);
    expect(failed).toEqual([]);
  });
  it('runOrbitGoldenCases returns analytic + cross-check cases, all passing, with citations', () => {
    const all = runOrbitGoldenCases();
    expect(all.length).toBeGreaterThan(50);
    expect(all.every((c) => c.area === 'orbit' && c.source.length > 10)).toBe(true);
    expect(all.filter((c) => !c.pass)).toEqual([]);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
  });
});
