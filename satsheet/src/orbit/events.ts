/**
 * Generic event (window) finder for a scalar function f(t), t in seconds.
 * A "window" is a maximal interval where f(t) > 0.
 *
 * Method: sample f on a uniform grid (step ≤ 30 s), then
 *  1. every sign change between samples is refined by bisection to `tol` seconds;
 *  2. every sampled local maximum that is ≤ 0 is refined by golden-section search, so that
 *     windows shorter than the step (low passes, grazing eclipses) are not missed;
 *  3. windows open at t0 / still open at t1 are clipped and flagged.
 * Assumes f has at most one local maximum per window (true for LEO elevation and shadow functions).
 */

export interface Window {
  start: number;
  end: number;
  startClipped: boolean;
  endClipped: boolean;
}

/** Bisection for a root of f in [lo, hi] given f(lo) and f(hi) of opposite sign (f > 0 is "inside"). */
export function bisectRoot(f: (t: number) => number, lo: number, hi: number, loInside: boolean, tol: number): number {
  let a = lo;
  let b = hi;
  while (b - a > tol) {
    const m = 0.5 * (a + b);
    const inside = f(m) > 0;
    if (inside === loInside) a = m;
    else b = m;
  }
  return 0.5 * (a + b);
}

const GR = (Math.sqrt(5) - 1) / 2;

/** Golden-section search for the maximum of a unimodal f on [lo, hi]. Returns {t, v}. */
export function goldenMax(f: (t: number) => number, lo: number, hi: number, tol: number): { t: number; v: number } {
  let a = lo;
  let b = hi;
  let c = b - GR * (b - a);
  let d = a + GR * (b - a);
  let fc = f(c);
  let fd = f(d);
  while (b - a > tol) {
    if (fc > fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - GR * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + GR * (b - a);
      fd = f(d);
    }
  }
  const t = 0.5 * (a + b);
  const v = f(t);
  // guard against flat ends: keep the best of the probe points
  if (fc > v && fc >= fd) return { t: c, v: fc };
  if (fd > v) return { t: d, v: fd };
  return { t, v };
}

/** Sample times for [t0, t1] with a given step (last sample exactly at t1). */
export function sampleTimes(t0: number, t1: number, step: number): Float64Array {
  const n = Math.max(2, Math.ceil((t1 - t0) / step - 1e-9) + 1);
  const ts = new Float64Array(n);
  for (let k = 0; k < n; k++) ts[k] = Math.min(t1, t0 + k * step);
  ts[n - 1] = t1;
  return ts;
}

export function findWindows(
  f: (t: number) => number,
  ts: Float64Array,
  vs: Float64Array,
  tol = 1e-3,
): Window[] {
  const n = ts.length;
  const roots: { t: number; rising: boolean }[] = [];
  for (let k = 0; k < n - 1; k++) {
    const a = vs[k] > 0;
    const b = vs[k + 1] > 0;
    if (a !== b) roots.push({ t: bisectRoot(f, ts[k], ts[k + 1], a, tol), rising: !a });
  }
  // Hidden windows around sampled local maxima that are not positive.
  for (let k = 0; k < n; k++) {
    const v = vs[k];
    if (v > 0) continue;
    const left = k > 0 ? vs[k - 1] : Number.NEGATIVE_INFINITY;
    const right = k < n - 1 ? vs[k + 1] : Number.NEGATIVE_INFINITY;
    if (!(v > left && v >= right) && !(k === 0 && v >= right) && !(k === n - 1 && v > left)) continue;
    if (left > 0 || right > 0) continue;
    const lo = k > 0 ? ts[k - 1] : ts[k];
    const hi = k < n - 1 ? ts[k + 1] : ts[k];
    if (hi <= lo) continue;
    const m = goldenMax(f, lo, hi, tol);
    if (m.v > 0) {
      if (f(lo) <= 0) roots.push({ t: bisectRoot(f, lo, m.t, false, tol), rising: true });
      if (f(hi) <= 0) roots.push({ t: bisectRoot(f, m.t, hi, true, tol), rising: false });
    }
  }
  roots.sort((x, y) => x.t - y.t);
  const out: Window[] = [];
  let inside = vs[0] > 0;
  let start = ts[0];
  let startClipped = inside;
  for (const r of roots) {
    if (r.rising && !inside) {
      inside = true;
      start = r.t;
      startClipped = false;
    } else if (!r.rising && inside) {
      inside = false;
      if (r.t > start) out.push({ start, end: r.t, startClipped, endClipped: false });
    }
  }
  if (inside) out.push({ start, end: ts[n - 1], startClipped, endClipped: true });
  return out;
}
