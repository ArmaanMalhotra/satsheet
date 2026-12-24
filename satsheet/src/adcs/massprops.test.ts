import { describe, expect, test } from 'vitest';
import * as fc from 'fast-check';
import { boxInertia, combineBodies, cylinderInertia, isPhysical, principalAxes, shapeInertia, type Body } from './massprops';
import { runAdcsGoldenCases, ADCS_GOLDEN_CASES } from './golden';
import type { Tensor, Vec3 } from './types';

const M = (t: Tensor) => [[t.xx, t.xy, t.xz], [t.xy, t.yy, t.yz], [t.xz, t.yz, t.zz]];
const T = (m: number[][]): Tensor => ({ xx: m[0][0], yy: m[1][1], zz: m[2][2], xy: m[0][1], xz: m[0][2], yz: m[1][2] });
const mul = (a: number[][], b: number[][]) => a.map((r) => b[0].map((_, j) => r.reduce((s, x, k) => s + x * b[k][j], 0)));
const tr = (a: number[][]) => a[0].map((_, j) => a.map((r) => r[j]));
const near = (a: Tensor, b: Tensor, tol: number) => (Object.keys(a) as (keyof Tensor)[]).forEach((k) => expect(Math.abs(a[k] - b[k]), k).toBeLessThan(tol));
function rot([a, b, c]: Vec3): number[][] {
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return mul(mul([[cc, -sc, 0], [sc, cc, 0], [0, 0, 1]], [[cb, 0, sb], [0, 1, 0], [-sb, 0, cb]]), [[1, 0, 0], [0, ca, -sa], [0, sa, ca]]);
}
const v3 = (r: number) => fc.tuple(...[0, 0, 0].map(() => fc.double({ min: -r, max: r, noNaN: true }))) as fc.Arbitrary<Vec3>;
const body: fc.Arbitrary<Body> = fc.record({ m: fc.double({ min: 0.01, max: 5, noNaN: true }), p: v3(0.5), s: v3(0.3) })
  .map(({ m, p, s }) => ({ massKg: m, position: p, own: boxInertia(m, s.map(Math.abs) as Vec3) }));
const bodies = fc.array(body, { minLength: 1, maxLength: 12 });

describe('golden cases (validation/golden/adcs.json)', () => {
  const rs = runAdcsGoldenCases();
  test('unique ids, citations, tolerances', () => {
    expect(new Set(rs.map((r) => r.id)).size).toBe(ADCS_GOLDEN_CASES.length);
    for (const c of ADCS_GOLDEN_CASES) expect(c.source.length, c.id).toBeGreaterThan(20);
  });
  for (const r of rs) test(`${r.id}: ${r.title}`, () => expect(Math.abs(r.actual - r.expected), `got ${r.actual}`).toBeLessThanOrEqual(r.tolerance));
});

describe('solids', () => {
  /** Midpoint-rule integration over a grid, independent of the closed forms. */
  function integrate(size: Vec3, inside: (x: number, y: number, z: number) => boolean, n: number): Tensor {
    const I = { xx: 0, yy: 0, zz: 0, xy: 0, xz: 0, yz: 0 };
    let c = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
      const [x, y, z] = [((i + 0.5) / n - 0.5) * size[0], ((j + 0.5) / n - 0.5) * size[1], ((k + 0.5) / n - 0.5) * size[2]];
      if (!inside(x, y, z)) continue;
      c++;
      I.xx += y * y + z * z; I.yy += x * x + z * z; I.zz += x * x + y * y;
      I.xy -= x * y; I.xz -= x * z; I.yz -= y * z;
    }
    return T(M(I).map((r) => r.map((v) => v / c)));
  }
  test('box formula matches numerical integration', () => near(boxInertia(1, [0.1, 0.2, 0.3]), integrate([0.1, 0.2, 0.3], () => true, 60), 1e-5));
  test('cylinder formula matches numerical integration, each axis', () => {
    near(cylinderInertia(1, 0.2, 0.3, 'z'), integrate([0.2, 0.2, 0.3], (x, y) => x * x + y * y <= 0.01, 80), 3e-5);
    near(shapeInertia(1, 'cyl-x', [0.3, 0.2, 0.2]), integrate([0.3, 0.2, 0.2], (_x, y, z) => y * y + z * z <= 0.01, 80), 3e-5);
    near(shapeInertia(1, 'cyl-y', [0.2, 0.3, 0.2]), integrate([0.2, 0.3, 0.2], (x, _y, z) => x * x + z * z <= 0.01, 80), 3e-5);
  });
  test('an oval cylinder is refused', () => expect(() => shapeInertia(1, 'cyl-z', [0.1, 0.12, 0.3])).toThrow(/same diameter/));
});

describe('hand-worked cases', () => {
  test('CG of 3 kg at x = 0 and 1 kg at x = 0.4 m is x = 0.1 m; I = 3·0.1² + 1·0.3² = 0.12', () => {
    const r = combineBodies([{ massKg: 3, position: [0, 0, 0], own: null }, { massKg: 1, position: [0.4, 0, 0], own: null }])!;
    expect(r.cg[0]).toBeCloseTo(0.1, 14);
    expect(r.inertia.yy).toBeCloseTo(0.12, 14);
    expect(r.inertia.xx).toBeCloseTo(0, 14);
  });
  test('product of inertia: ±1 kg on the xy diagonal gives Ixy = −2·0.1·0.2 (tensor sign)', () => {
    const r = combineBodies([{ massKg: 1, position: [0.1, 0.2, 0], own: null }, { massKg: 1, position: [-0.1, -0.2, 0], own: null }])!;
    expect(r.inertia.xy).toBeCloseTo(-0.04, 14);
    const p = principalAxes(r.inertia);
    expect(p.moments[0]).toBeCloseTo(0, 12); // about the line through both masses
    expect(p.moments[2]).toBeCloseTo(0.1, 12);
    expect(Math.abs(p.axes[0][0] / p.axes[0][1])).toBeCloseTo(0.5, 10);
  });
  test('splitting a box into pieces does not change the result', () => {
    const whole = combineBodies([{ massKg: 4, position: [0, 0, 0], own: boxInertia(4, [0.1, 0.1, 0.4]) }])!;
    const parts = combineBodies([-0.15, -0.05, 0.05, 0.15].map((z) => ({ massKg: 1, position: [0, 0, z] as Vec3, own: boxInertia(1, [0.1, 0.1, 0.1]) })))!;
    near(whole.inertia, parts.inertia, 1e-14);
  });
  test('no mass gives no result', () => expect(combineBodies([])).toBeNull());
  test('impossible inertia is recognised', () => {
    expect(isPhysical({ xx: 1, yy: 1, zz: 3, xy: 0, xz: 0, yz: 0 })).toBe(false);
    expect(isPhysical({ xx: 1, yy: 1, zz: 2, xy: 0, xz: 0, yz: 0 })).toBe(true);
    expect(isPhysical({ xx: 1, yy: 1, zz: 1, xy: 2, xz: 0, yz: 0 })).toBe(false);
  });
});

describe('invariances', () => {
  test('moving everything moves the CG and leaves inertia unchanged', () => {
    fc.assert(fc.property(bodies, v3(2), (bs, d) => {
      const a = combineBodies(bs)!;
      const b = combineBodies(bs.map((x) => ({ ...x, position: x.position.map((v, k) => v + d[k]) as Vec3 })))!;
      for (let k = 0; k < 3; k++) expect(Math.abs(b.cg[k] - a.cg[k] - d[k])).toBeLessThan(1e-9);
      near(a.inertia, b.inertia, 1e-8);
    }));
  });
  test('rotating everything rotates the tensor and keeps the principal moments', () => {
    fc.assert(fc.property(bodies, v3(3), (bs, ang) => {
      const Q = rot(ang);
      const a = combineBodies(bs)!;
      const b = combineBodies(bs.map((x) => ({
        massKg: x.massKg,
        position: Q.map((r) => r[0] * x.position[0] + r[1] * x.position[1] + r[2] * x.position[2]) as Vec3,
        own: T(mul(mul(Q, M(x.own!)), tr(Q))),
      })))!;
      near(b.inertia, T(mul(mul(Q, M(a.inertia)), tr(Q))), 1e-9);
      const [pa, pb] = [principalAxes(a.inertia).moments, principalAxes(b.inertia).moments];
      for (let k = 0; k < 3; k++) expect(Math.abs(pa[k] - pb[k])).toBeLessThan(1e-9);
    }));
  });
  test('principal axes rebuild the tensor, are right-handed, and real bodies are physical', () => {
    fc.assert(fc.property(bodies, (bs) => {
      const I = combineBodies(bs)!.inertia;
      const { moments: m, axes: e } = principalAxes(I);
      const D = [[m[0], 0, 0], [0, m[1], 0], [0, 0, m[2]]];
      near(T(mul(mul(tr(e), D), e)), I, 1e-9);
      expect(m[0] <= m[1] && m[1] <= m[2]).toBe(true);
      expect(isPhysical(I)).toBe(true);
      const det = e[0][0] * (e[1][1] * e[2][2] - e[1][2] * e[2][1]) - e[0][1] * (e[1][0] * e[2][2] - e[1][2] * e[2][0]) + e[0][2] * (e[1][0] * e[2][1] - e[1][1] * e[2][0]);
      expect(det).toBeCloseTo(1, 9);
    }));
  });
});
