import { describe, expect, test } from 'vitest';
import * as D from './disturbance';
import { combinePointing, groundErrorM } from './pointing';

const DEG = Math.PI / 180;

/**
 * Independent check of the detumble estimate: rigid-body Euler equations with a B-dot law (dipole limited per axis) in a
 * tilt-free dipole field along a circular orbit. RK4, attitude as a quaternion.
 */
function simulateDetumble(I: [number, number, number], altKm: number, incDeg: number, dip: number, w0: [number, number, number], target: number): number {
  const R = D.orbitRadiusM(altKm);
  const n = D.meanMotion(R);
  const k = D.bdotGain(n, (incDeg > 90 ? 180 - incDeg : incDeg) * DEG, Math.min(...I));
  const B0 = D.dipoleField(R, 1);
  const [ci, si] = [Math.cos(incDeg * DEG), Math.sin(incDeg * DEG)];
  const field = (t: number) => {
    const u = n * t;
    const r = [Math.cos(u), Math.sin(u) * ci, Math.sin(u) * si];
    return [3 * r[2] * r[0], 3 * r[2] * r[1], 3 * r[2] * r[2] - 1].map((x) => x * B0);
  };
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const f = (t: number, y: number[]) => {
    const [q0, q1, q2, q3] = y;
    const w = y.slice(4);
    const b = field(t);
    // inertial → body
    const C = [
      [1 - 2 * (q2 * q2 + q3 * q3), 2 * (q1 * q2 + q0 * q3), 2 * (q1 * q3 - q0 * q2)],
      [2 * (q1 * q2 - q0 * q3), 1 - 2 * (q1 * q1 + q3 * q3), 2 * (q2 * q3 + q0 * q1)],
      [2 * (q1 * q3 + q0 * q2), 2 * (q2 * q3 - q0 * q1), 1 - 2 * (q1 * q1 + q2 * q2)],
    ];
    const bb = C.map((r) => r[0] * b[0] + r[1] * b[1] + r[2] * b[2]);
    const B2 = bb[0] ** 2 + bb[1] ** 2 + bb[2] ** 2;
    // dB/dt in body axes ≈ −ω×B (tumbling much faster than the orbit), so m = −k/B²·Ḃ = k/B²·(ω×B)
    const m = cross(w, bb).map((x) => Math.max(-dip, Math.min(dip, (k / B2) * x)));
    const T = cross(m, bb);
    const L = w.map((x, i) => I[i] * x);
    const g = cross(w, L);
    return [
      0.5 * (-q1 * w[0] - q2 * w[1] - q3 * w[2]), 0.5 * (q0 * w[0] + q2 * w[2] - q3 * w[1]),
      0.5 * (q0 * w[1] - q1 * w[2] + q3 * w[0]), 0.5 * (q0 * w[2] + q1 * w[1] - q2 * w[0]),
      ...T.map((x, i) => (x - g[i]) / I[i]),
    ];
  };
  let y = [1, 0, 0, 0, ...w0];
  let t = 0;
  const h = 1;
  while (t < 60 * 5700) {
    if (Math.hypot(y[4], y[5], y[6]) <= target) return t;
    const add = (a: number[], b: number[], s: number) => a.map((x, i) => x + s * b[i]);
    const k1 = f(t, y), k2 = f(t + h / 2, add(y, k1, h / 2)), k3 = f(t + h / 2, add(y, k2, h / 2)), k4 = f(t + h, add(y, k3, h));
    y = y.map((x, i) => x + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
    const q = Math.hypot(y[0], y[1], y[2], y[3]);
    for (let i = 0; i < 4; i++) y[i] /= q;
    t += h;
  }
  return Infinity;
}

const estimate = (I: [number, number, number], altKm: number, inc: number, dip: number, from: number, to: number) => {
  const R = D.orbitRadiusM(altKm);
  const gain = D.bdotGain(D.meanMotion(R), (inc > 90 ? 180 - inc : inc) * DEG, Math.min(...I));
  return D.detumbleTimeS({ iMax: Math.max(...I), gain, dipole: dip, meanFieldT: D.orbitField(R, inc).meanT, duty: 1, from, to });
};

describe('detumble estimate', () => {
  const cases: [string, [number, number, number], number, number, number, number][] = [
    ['3U, 0.2 A·m², 10 deg/s', [0.035, 0.034, 0.007], 500, 97.4, 0.2, 10],
    ['3U, 0.02 A·m² (saturated), 10 deg/s', [0.035, 0.034, 0.007], 500, 97.4, 0.02, 10],
    ['6U, 51.6 deg orbit', [0.12, 0.1, 0.05], 500, 51.6, 0.2, 5],
  ];
  for (const [name, I, alt, inc, dip, rate] of cases) {
    test(`${name}: within a factor of two of a numerical simulation`, () => {
      const w = (rate * DEG) / Math.sqrt(3);
      const sim = simulateDetumble(I, alt, inc, dip, [w, w, w], 0.5 * DEG);
      const est = estimate(I, alt, inc, dip, rate * DEG, 0.5 * DEG);
      console.log(`${name}: estimate ${(est / 3600).toFixed(2)} h, simulation ${(sim / 3600).toFixed(2)} h`);
      expect(est / sim).toBeGreaterThan(0.5);
      expect(est / sim).toBeLessThan(2);
    });
  }
  test('Delfi-PQ, 180 deg/s on all axes: within a factor of two of the published Monte Carlo mean', () => {
    // Fonod & Gill, IAC-18-C1.3.11 (2018), table 2 and fig. 5: mean 22.6 h, σ 4.8 h, stop at 5 deg/s per axis.
    const est = estimate([1.731e-3, 1.726e-3, 0.264e-3], 350, 96.85, 0.002, Math.sqrt(3) * 180 * DEG, Math.sqrt(3) * 5 * DEG) / 3600;
    console.log(`Delfi-PQ estimate ${est.toFixed(1)} h, paper 22.6 h`);
    expect(est / 22.6).toBeGreaterThan(0.5);
    expect(est / 22.6).toBeLessThan(2);
  });
  test('nothing to do when already slow; continuous where saturation ends', () => {
    expect(D.detumbleTimeS({ iMax: 1, gain: 1, dipole: 1, meanFieldT: 1, duty: 1, from: 0.1, to: 0.2 })).toBe(0);
    const at = (from: number) => D.detumbleTimeS({ iMax: 1, gain: 2, dipole: 1, meanFieldT: 1, duty: 1, from, to: 0.1 });
    expect(at(0.5 + 1e-9) - at(0.5 - 1e-9)).toBeLessThan(1e-7);
  });
});

describe('field and torque properties', () => {
  test('dipole factor is 1 at the equator and 2 at the pole; field order min ≤ mean ≤ max', () => {
    expect(D.latitudeFactor(0)).toBe(1);
    expect(D.latitudeFactor(Math.PI / 2)).toBeCloseTo(2, 14);
    for (const i of [0, 30, 51.6, 97.6]) {
      const f = D.orbitField(D.orbitRadiusM(500), i);
      expect(f.minT).toBeLessThanOrEqual(f.meanT);
      expect(f.meanT).toBeLessThan(f.maxT);
    }
    expect(D.maxMagneticLatitudeDeg(97.6)).toBe(90);
    expect(D.maxMagneticLatitudeDeg(150)).toBeCloseTo(41.5, 10);
  });
  test('gravity gradient: zero for equal moments, worst angle capped at 45°', () => {
    expect(D.gravityGradientTorque(7e6, 0, 1)).toBe(0);
    expect(D.gravityGradientTorque(7e6, 1, 80 * DEG)).toBe(D.gravityGradientTorque(7e6, 1, 45 * DEG));
  });
});

describe('pointing', () => {
  test('biases add linearly, random terms as root-sum-square, σ scales with the quoted level', () => {
    expect(combinePointing([{ kind: 'bias', valueRad: 1 }, { kind: 'bias', valueRad: -2 }], 3).total).toBeCloseTo(3, 14);
    expect(combinePointing([{ kind: 'random', valueRad: 3 }, { kind: 'random', valueRad: 4 }], 1).total).toBeCloseTo(5, 14);
    expect(combinePointing([{ kind: 'random', valueRad: 3, sigma: 3 }], 3).total).toBeCloseTo(3, 14);
  });
  test('ground error grows with look angle and disappears past the horizon', () => {
    const e = 0.1 * DEG;
    const nadir = groundErrorM(e, 550)!;
    const side = groundErrorM(e, 550, 30 * DEG)!;
    // flat-Earth hand value at 30°: h·δ/cos²30° = 1.28 km; curvature makes it a little larger
    expect(side).toBeGreaterThan((550e3 * e) / Math.cos(30 * DEG) ** 2);
    expect(side).toBeLessThan(1.1 * (550e3 * e) / Math.cos(30 * DEG) ** 2);
    expect(side).toBeGreaterThan(nadir);
    expect(groundErrorM(e, 550, 80 * DEG)).toBeNull();
  });
});
