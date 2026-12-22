import { describe, expect, it } from 'vitest';
import { findWindows, goldenMax, sampleTimes } from './events';

const run = (f: (t: number) => number, t0: number, t1: number, step: number) => {
  const ts = sampleTimes(t0, t1, step);
  const vs = new Float64Array(ts.length);
  for (let k = 0; k < ts.length; k++) vs[k] = f(ts[k]);
  return findWindows(f, ts, vs, 1e-4);
};

describe('window finder', () => {
  it('finds roots of a sine to < 1 ms', () => {
    const P = 5400;
    const w = run((t) => Math.sin((2 * Math.PI * t) / P), 1, 3 * P, 30);
    expect(w.length).toBe(3);
    expect(Math.abs(w[1].start - P)).toBeLessThan(1e-3);
    expect(Math.abs(w[1].end - 1.5 * P)).toBeLessThan(1e-3);
    expect(w[w.length - 1].endClipped).toBe(false);
  });
  it('does not miss a window shorter than the sampling step (local-maximum refinement)', () => {
    // A 10-second-wide bump centred between samples, peak just above zero.
    const f = (t: number) => 1 - ((t - 1015) / 5) ** 2 - 0.0;
    const w = run(f, 0, 3000, 30);
    expect(w.length).toBe(1);
    expect(Math.abs(w[0].start - 1010)).toBeLessThan(1e-3);
    expect(Math.abs(w[0].end - 1020)).toBeLessThan(1e-3);
  });
  it('flags windows clipped by the interval edges', () => {
    const w = run((t) => Math.cos((2 * Math.PI * t) / 1000), 0, 1000, 30);
    expect(w[0].startClipped).toBe(true);
    expect(w[w.length - 1].endClipped).toBe(true);
  });
  it('golden-section max finds a parabola peak', () => {
    const m = goldenMax((t) => -((t - 12.345) ** 2) + 3, 0, 30, 1e-6);
    expect(Math.abs(m.t - 12.345)).toBeLessThan(1e-5);
    expect(Math.abs(m.v - 3)).toBeLessThan(1e-9);
  });
});
