/**
 * Mission simulation tests. There is no published reference case for this exact model, so it is checked four ways:
 * a hand-worked orbit, conservation of energy and data on random inputs, agreement with the per-orbit budget
 * (SMAD 3rd ed. §11.4, itself golden-tested) for a steady orbit, and an independent 1-second stepper.
 */
import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { allocateModes, batteryRateW, computePowerBudget } from '../engine/power';
import type { ModeDuty } from '../model/types';
import { buildSchedule } from './schedule';
import { simulate, weightedMedianAge } from './simulate';
import type { Interval, SimInputs, SimMode } from './types';

const H = 3600;
const mode = (id: string, duty: ModeDuty, loadW: number, dataBps = 0): SimMode => ({ id, slug: id, name: id, duty, loadW, dataBps });

/** Regular orbits: sunlight first, then eclipse. */
function orbits(n: number, T: number, ecl: number): Interval[] {
  return Array.from({ length: n }, (_, k) => ({ start: (k + 1) * T - ecl, end: (k + 1) * T }));
}

function inputs(o: Partial<SimInputs> & { D?: number; eclipses?: Interval[]; passes?: (Interval & { stationId: string })[]; targets?: (Interval & { targetId: string })[] } = {}): SimInputs {
  const { D = 6000, eclipses = orbits(1, 6000, 2400), passes = [], targets, ...rest } = o;
  return {
    timeline: { startUtc: '2027-01-01T00:00:00Z', durationSec: D, eclipses, passes, ...(targets ? { targets } : {}) },
    modes: [mode('nom', { kind: 'remainder' }, 10, 1000)],
    periodSec: 6000,
    arrayW: 40,
    eclipsePathEfficiency: 0.5,
    daylightPathEfficiency: 0.8,
    usableBatteryJ: 72000,
    maxDod: 0.3,
    downlinkBps: 20000,
    storageBits: 1e9,
    stations: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    ...rest,
  };
}
const pass = (start: number, end: number, stationId = 'a') => ({ start, end, stationId });

describe('hand-worked orbit', () => {
  // 100 min orbit, 40 min eclipse, 10 W load, 40 W array, Xe 0.5, Xd 0.8, 20 Wh usable.
  test('battery: 10 W × 2400 s = 24 kJ out, back in at (40 − 10/0.8)·0.5 = 13.75 W', () => {
    const r = simulate(inputs({ D: 12000, eclipses: orbits(2, 6000, 2400) }), {}, { series: true });
    expect(r.minSoc).toBeCloseTo(1 - 24000 / 72000, 12);
    expect(r.minSocAt).toBe(6000);
    // Full again 24000/13.75 = 1745.45 s after eclipse exit.
    const full = r.series!.find((p) => p.t > 6000 && p.soc >= 1)!;
    expect(full.t).toBeCloseTo(6000 + 24000 / 13.75, 6);
    expect(r.longestBelowFullSec).toBeCloseTo(2400 + 24000 / 13.75, 6);
    expect(r.recovers).toBe(true);
    // Limit 70 %: below it from 21600/10 = 2160 s into the eclipse, and until 2400/13.75 s after it, in orbit 1.
    expect(r.belowLimitCount).toBe(2);
    expect(r.belowLimitSec).toBeCloseTo(2 * 240 + 2400 / 13.75, 6);
  });

  test('data: 5 Mbit waiting at the pass, drained at 19 kbit/s, ages 5000 s → 0', () => {
    const r = simulate(inputs({ passes: [pass(5000, 5600)] }));
    expect(r.peakStorageBits).toBeCloseTo(5e6, 3);
    expect(r.peakStorageAt).toBe(5000);
    expect(r.data.deliveredBits).toBeCloseTo(5.6e6, 3); // everything captured by the end of the pass
    expect(r.data.onboardBits).toBeCloseTo(4e5, 3);
    expect(r.latencyMaxSec).toBeCloseTo(5000, 6);
    // Queue empty after 5e6/19000 = 263.16 s: 5.26316 Mbit with ages spread evenly over 0…5000 s, 0.33684 Mbit with age 0.
    // Median: 0.33684 + 5.26316·x/5000 = 2.8 → x = 2340 s.
    expect(r.latencyMedianSec!).toBeCloseTo(2340, 0);
    expect(r.latencyMaxPending).toBe(false);
  });

  test('sunlit load above the array draws the battery by P − Psa·Xd', () => {
    // 50 W load, 40 W array: 50 − 32 = 18 W from the battery.
    const r = simulate(inputs({ D: 1000, eclipses: [], modes: [mode('x', { kind: 'remainder' }, 50)] }));
    expect(r.energy.dischargedJ).toBeCloseTo(18000, 6);
    expect(r.endSoc).toBeCloseTo(1 - 18000 / 72000, 12);
  });

  test('median of ages', () => {
    expect(weightedMedianAge([])).toBeNull();
    expect(weightedMedianAge([{ a0: 0, a1: 100, bits: 5 }])!).toBeCloseTo(50, 1);
    expect(weightedMedianAge([{ a0: 10, a1: 10, bits: 1 }, { a0: 20, a1: 20, bits: 3 }])!).toBeCloseTo(20, 1);
  });
});

describe('conservation', () => {
  const kind = fc.constantFrom<ModeDuty['kind']>('contact', 'eclipse', 'sunlit', 'fraction', 'minutesPerOrbit', 'remainder', 'none');
  const arb = fc.record({
    ecl: fc.integer({ min: 0, max: 2500 }),
    n: fc.integer({ min: 2, max: 40 }),
    modes: fc.array(fc.record({ kind, value: fc.integer({ min: 0, max: 100 }), load: fc.double({ min: 0, max: 80, noNaN: true }), data: fc.integer({ min: 0, max: 50000 }), tg: fc.boolean() }), { minLength: 1, maxLength: 5 }),
    passes: fc.array(fc.record({ s: fc.double({ min: 0, max: 0.99, noNaN: true }), d: fc.integer({ min: 1, max: 900 }), st: fc.constantFrom('a', 'b', 'unused') }), { maxLength: 30 }),
    array: fc.double({ min: 0, max: 80, noNaN: true }),
    batt: fc.double({ min: 1000, max: 2e5, noNaN: true }),
    storage: fc.option(fc.integer({ min: 0, max: 5e7 }), { nil: null }),
    soc: fc.integer({ min: 0, max: 100 }),
    everyN: fc.integer({ min: 0, max: 4 }),
    safe: fc.integer({ min: 0, max: 20 }),
  });

  test('energy and data balance to 1e-9 on 300 random missions, and the schedule has no gaps', () => {
    fc.assert(
      fc.property(arb, (x) => {
        const D = x.n * 6000;
        const passes = x.passes.map((p) => pass(p.s * D, Math.min(D, p.s * D + p.d), p.st)).sort((a, b) => a.start - b.start);
        const inp = inputs({
          D,
          eclipses: x.ecl ? orbits(x.n, 6000, x.ecl) : [],
          passes,
          targets: passes.map((p) => ({ start: p.start, end: p.end, targetId: 't' })),
          modes: x.modes.map((m, i) => mode(`m${i}`, { kind: m.kind, value: m.value, duringTargets: m.tg }, m.load, m.data)),
          arrayW: x.array,
          usableBatteryJ: x.batt,
          storageBits: x.storage,
        });
        const w = { initialSocPct: x.soc, failEveryN: x.everyN, ...(x.safe ? { safeMode: { modeId: 'm0', fromHours: 1, hours: x.safe } } : {}) };
        const s = buildSchedule(inp, w);
        expect(s.blocks[0].start).toBe(0);
        expect(s.blocks[s.blocks.length - 1].end).toBe(D);
        for (let i = 1; i < s.blocks.length; i++) expect(s.blocks[i].start).toBe(s.blocks[i - 1].end);

        const r = simulate(inp, w);
        const e = r.energy;
        const tol = 1e-9 * Math.max(1, e.arrayJ, e.loadJ, e.startJ);
        expect(Math.abs(e.startJ + e.chargedJ - e.dischargedJ - e.endJ)).toBeLessThan(tol);
        expect(Math.abs(e.directJ + e.dischargedJ + e.unmetJ - e.loadJ)).toBeLessThan(tol);
        expect(Math.abs(e.directJ / 0.8 + e.chargedJ / 0.5 + e.curtailedJ - e.arrayJ)).toBeLessThan(2 * tol);
        const d = r.data;
        expect(Math.abs(d.deliveredBits + d.lostBits + d.onboardBits - d.capturedBits)).toBeLessThan(1e-9 * Math.max(1, d.capturedBits));
        expect(r.minSoc).toBeGreaterThanOrEqual(0);
        expect(r.peakStorageBits).toBeLessThanOrEqual(x.storage ?? Infinity);
        for (const k of ['capturedBits', 'deliveredBits', 'lostBits'] as const) {
          expect(Math.abs(r.days.reduce((a, q) => a + q[k], 0) - d[k])).toBeLessThan(1e-9 * Math.max(1, d.capturedBits));
        }
        if (d.deliveredBits > 0) expect(r.latencyMedianSec!).toBeLessThanOrEqual(r.latencyMaxSec! + 0.01);
      }),
      { numRuns: 300, seed: 7 },
    );
  });
});

describe('agreement with the per-orbit budget', () => {
  test('steady orbit with eclipse, sunlit and remainder modes: same load, generation and depth of discharge', () => {
    const N = 15;
    const inp = inputs({
      D: N * 6000,
      eclipses: orbits(N, 6000, 2100),
      modes: [mode('pay', { kind: 'eclipse', value: 60 }, 14), mode('sun', { kind: 'sunlit', value: 25 }, 18), mode('img', { kind: 'minutesPerOrbit', value: 6 }, 22), mode('nom', { kind: 'remainder' }, 8)],
    });
    const alloc = allocateModes(inp.modes, 100, 0.35, 0);
    const b = computePowerBudget({
      periodMin: 100, eclipseFraction: 0.35, sunlitGenerationW: 40, capacityWh: 20, maxDodPct: 30, batteryEfficiency: 1, Xe: 0.5, Xd: 0.8, modes: inp.modes,
      loads: inp.modes.map((m) => ({ modeId: m.id, name: m.name, loadCbeW: m.loadW, loadMevW: m.loadW, loadW: m.loadW })), alloc, warnings: [],
    });
    const r = simulate(inp);
    const D = inp.timeline.durationSec;
    expect(r.energy.loadJ / D).toBeCloseTo(b.scenario.avgLoadW, 9);
    expect(r.energy.arrayJ / D).toBeCloseTo(b.scenario.avgGenerationW, 9);
    expect(r.maxDod * 100).toBeCloseTo(b.scenario.dodPct, 9);
    expect(1 - r.maxDod).toBeCloseTo(Math.min(...b.profile.map((p) => p.socPct)) / 100, 9);
    expect(r.recovers).toBe(b.scenario.positive);
  });

  test('the battery stops recovering exactly where the budget turns power-negative', () => {
    // Balance per orbit is zero at Psa = (Pe·Te/Xe + Pd·Td/Xd)/Td = (10·2400/0.5 + 10·3600/0.8)/3600 = 25.8333 W.
    const run = (arrayW: number) => simulate(inputs({ D: 20 * 6000, eclipses: orbits(20, 6000, 2400), arrayW }));
    expect(run(25.84).recovers).toBe(true);
    expect(run(25.8).recovers).toBe(false);
  });
});

test('an independent 1-second stepper gives the same battery and storage history', () => {
  const N = 12;
  const inp = inputs({
    D: N * 6000,
    eclipses: orbits(N, 6000, 2100),
    passes: [pass(5000, 5600), pass(11200, 11800), pass(17300, 17900), pass(30000, 30400, 'b')],
    modes: [mode('dl', { kind: 'contact', value: 100 }, 45, 100), mode('img', { kind: 'fraction', value: 10 }, 30, 60000), mode('nom', { kind: 'remainder' }, 12, 200)],
    storageBits: 6e7,
    downlinkBps: 90000,
  });
  const r = simulate(inp);
  const blocks = buildSchedule(inp).blocks;
  let E = 72000;
  let Q = 0;
  let minE = E;
  let peak = 0;
  let lost = 0;
  let bi = 0;
  for (let t = 0; t < inp.timeline.durationSec; t++) {
    while (blocks[bi].end <= t + 0.5) bi++;
    const b = blocks[bi];
    const m = inp.modes.find((x) => x.id === b.modeId)!;
    E = Math.min(72000, Math.max(0, E + batteryRateW(m.loadW, b.sunlit, 40, 0.5, 0.8)));
    Q = Math.max(0, Q + m.dataBps - (b.downlink ? 90000 : 0));
    if (Q > 6e7) (lost += Q - 6e7), (Q = 6e7);
    minE = Math.min(minE, E);
    peak = Math.max(peak, Q);
  }
  expect(lost).toBeGreaterThan(0);
  expect(r.minSoc).toBeCloseTo(minE / 72000, 2);
  expect(r.endSoc).toBeCloseTo(E / 72000, 2);
  expect(r.peakStorageBits).toBeCloseTo(peak, -4);
  expect(Math.abs(r.data.lostBits - lost) / lost).toBeLessThan(0.01);
});

describe('schedule priority', () => {
  const inp = inputs({
    eclipses: orbits(1, 6000, 2400),
    passes: [pass(3500, 4100)],
    targets: [{ start: 3400, end: 3700, targetId: 't' }],
    modes: [
      mode('ecl', { kind: 'eclipse', value: 50 }, 1),
      mode('dl', { kind: 'contact' }, 2),
      mode('img', { kind: 'minutesPerOrbit', value: 5, duringTargets: true }, 3),
      mode('nom', { kind: 'remainder' }, 4),
    ],
  });
  const at = (t: number, w = {}) => buildSchedule(inp, w).blocks.find((b) => b.start <= t && b.end > t)!.modeId;
  test('contact beats target access beats eclipse beats remainder; displaced time moves later in the arc', () => {
    expect(at(3450)).toBe('img');
    expect(at(3550)).toBe('dl');
    expect(at(4200)).toBe('ecl');
    expect(at(1000)).toBe('nom');
    const s = buildSchedule(inp);
    expect(s.modeTime.ecl.scheduledSec).toBeCloseTo(1200, 6);
    expect(s.modeTime.img).toEqual({ requestedSec: 300, scheduledSec: 100 });
    expect(s.warnings.join()).toMatch(/"img"/);
  });
  test('safe mode replaces everything and stops the downlink', () => {
    const s = buildSchedule(inp, { safeMode: { modeId: 'ecl', fromHours: 0, hours: 10 } });
    expect(new Set(s.blocks.map((b) => b.modeId))).toEqual(new Set(['ecl']));
    expect(s.blocks.some((b) => b.downlink)).toBe(false);
  });
  test('without targets the mode is spread over the orbit and a warning says so', () => {
    const s = buildSchedule({ ...inp, timeline: { ...inp.timeline, targets: undefined } });
    expect(s.modeTime.img.scheduledSec).toBeCloseTo(300, 6);
    expect(s.warnings.join()).toMatch(/no imaging targets/);
  });
  test('long sunlight is cut into orbits, so an orbit share is not run in one go', () => {
    const s = buildSchedule(inputs({ D: 60000, eclipses: [], modes: [mode('img', { kind: 'fraction', value: 10 }, 1), mode('nom', { kind: 'remainder' }, 1)] }));
    const img = s.blocks.filter((b) => b.modeId === 'img');
    expect(img).toHaveLength(10);
    for (const b of img) expect(b.end - b.start).toBeCloseTo(600, 6);
  });
});

describe('the cases averages hide', () => {
  const dl = [mode('dl', { kind: 'contact' }, 40, 0), mode('nom', { kind: 'remainder' }, 10, 1000)];
  test('three passes in consecutive eclipses drain far more than the same passes spread out', () => {
    const base = { D: 20 * 6000, eclipses: orbits(20, 6000, 2400), arrayW: 28, modes: dl };
    const inEclipse = (k: number) => pass(k * 6000 + 3700, k * 6000 + 4300);
    const cluster = simulate(inputs({ ...base, passes: [5, 6, 7].map(inEclipse) }));
    const spread = simulate(inputs({ ...base, passes: [1, 8, 15].map(inEclipse) }));
    expect(cluster.energy.loadJ).toBeCloseTo(spread.energy.loadJ, 6);
    expect(cluster.minSoc).toBeLessThan(spread.minSoc - 0.2);
  });
  test('a long gap overflows storage even though daily capacity is ample', () => {
    const passes = [pass(1000, 1600), pass(1000 + 10 * H, 1600 + 10 * H)];
    const r = simulate(inputs({ D: 12 * H, eclipses: [], passes, modes: [mode('nom', { kind: 'remainder' }, 1, 1000)], storageBits: 2e7, downlinkBps: 2e5 }));
    expect(r.capacityBitsPerDay).toBeGreaterThan(5 * r.data.capturedBits);
    // 1600 s → 1000 s + 10 h: 35.4 Mbit captured, 20 Mbit fits.
    expect(r.data.lostBits).toBeCloseTo(35.4e6 - 20e6, 0);
    expect(r.firstLossAt).toBeCloseTo(1600 + 20000, 6);
  });
  test('empty battery: unmet energy is counted and the downlink stops', () => {
    const r = simulate(inputs({ usableBatteryJ: 12000, passes: [pass(5000, 5600)] }));
    expect(r.firstUnmetAt).toBeCloseTo(3600 + 1200, 6);
    expect(r.energy.unmetJ).toBeCloseTo(12000, 6);
    expect(r.data.deliveredBits).toBe(0);
    expect(r.latencyMaxSec).toBeNull();
  });
  test('missed passes: every 2nd pass, and a named station out of service', () => {
    const passes = [pass(1000, 1300), pass(1100, 1500, 'b'), pass(3000, 3300), pass(9000, 9300, 'b')];
    const inp = inputs({ D: 12000, eclipses: [], passes });
    expect(simulate(inp).contactCount).toBe(3); // overlapping passes count as one contact
    const half = buildSchedule(inp, { failEveryN: 2 });
    expect(half.failedPasses.map((p) => p.start)).toEqual([1100, 9000]);
    expect(half.liveContacts).toEqual([{ start: 1000, end: 1300 }, { start: 3000, end: 3300 }]);
    expect(half.contacts).toHaveLength(3); // the transmitter still runs
    const out = buildSchedule(inp, { outage: { stationId: 'a', fromHours: 0.5, hours: 1 } });
    expect(out.failedPasses.map((p) => p.start)).toEqual([3000]);
    const none = simulate(inp, { failEveryN: 1 });
    expect(none.data.deliveredBits).toBe(0);
  });
  test('array loss, low starting charge and recovery after safe mode', () => {
    const inp = inputs({ downlinkBps: 40000, D: 10 * 6000, eclipses: orbits(10, 6000, 2400), passes: orbits(10, 6000, 300).map((o) => pass(o.start, o.end)), modes: [mode('safe', { kind: 'none' }, 2, 10), mode('nom', { kind: 'remainder' }, 10, 1000)] });
    expect(simulate(inp, { arrayLossPct: 40 }).recovers).toBe(false);
    expect(simulate(inp, { initialSocPct: 50 }).startSoc).toBe(0.5);
    const s = simulate(inp, { safeMode: { modeId: 'safe', fromHours: 2, hours: 5 } });
    expect(s.recovery!.fromSec).toBe(7 * H);
    expect(s.recovery!.backlogClearAt!).toBeGreaterThan(7 * H);
    expect(s.data.capturedBits).toBeLessThan(simulate(inp).data.capturedBits);
    expect(simulate(inp).recovery).toBeNull();
  });
  test('data never downlinked again counts in the worst age', () => {
    const r = simulate(inputs({ D: 12000, eclipses: [], passes: [pass(100, 200)] }));
    expect(r.latencyMaxPending).toBe(true);
    expect(r.latencyMaxSec).toBeCloseTo(11800, 3);
    expect(r.backlogGrowing).toBe(true);
  });
  test('invalid inputs throw instead of returning numbers', () => {
    expect(() => simulate(inputs({ usableBatteryJ: 0 }))).toThrow(/Battery/);
    expect(() => simulate(inputs({ arrayW: NaN }))).toThrow(/array/);
    expect(() => simulate(inputs({ modes: [] }))).toThrow(/modes/);
  });
});
