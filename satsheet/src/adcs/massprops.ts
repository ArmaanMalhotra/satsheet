/**
 * Rigid-body mass properties: CG, inertia tensor about the CG, principal moments and axes.
 *
 * - CG: r = Σ m·r_i / Σ m.
 * - Parallel-axis theorem: I_cg = Σ [ I_i + m_i·(|d_i|²·E − d_i·d_iᵀ) ], d_i = r_i − r.
 * - Own inertia of uniform solids: box I_xx = m(b²+c²)/12; cylinder m·r²/2 about its axis, m(3r²+L²)/12 across it.
 *   Textbook results; massprops.test.ts checks them against direct numerical integration of the solid.
 */
import type { LayoutShape, Tensor, Vec3 } from './types';

export const ZERO_TENSOR: Readonly<Tensor> = Object.freeze({ xx: 0, yy: 0, zz: 0, xy: 0, xz: 0, yz: 0 });

export interface Body { massKg: number; position: Vec3; own: Tensor | null }

export interface RigidBodyResult { massKg: number; cg: Vec3; inertia: Tensor }

export function boxInertia(m: number, [a, b, c]: Vec3): Tensor {
  return { xx: (m * (b * b + c * c)) / 12, yy: (m * (a * a + c * c)) / 12, zz: (m * (a * a + b * b)) / 12, xy: 0, xz: 0, yz: 0 };
}

export function cylinderInertia(m: number, diameter: number, length: number, axis: 'x' | 'y' | 'z'): Tensor {
  const r2 = (diameter * diameter) / 4;
  const along = (m * r2) / 2;
  const across = (m * (3 * r2 + length * length)) / 12;
  return { xx: axis === 'x' ? along : across, yy: axis === 'y' ? along : across, zz: axis === 'z' ? along : across, xy: 0, xz: 0, yz: 0 };
}

/** Own inertia from shape and bounding size. Throws when a cylinder's two cross dimensions differ. */
export function shapeInertia(m: number, shape: LayoutShape, size: Vec3): Tensor {
  if (shape === 'point') return { ...ZERO_TENSOR };
  if (shape === 'box') return boxInertia(m, size);
  const axis = shape.slice(4) as 'x' | 'y' | 'z';
  const i = 'xyz'.indexOf(axis);
  const d1 = size[(i + 1) % 3];
  const d2 = size[(i + 2) % 3];
  if (Math.abs(d1 - d2) > 1e-6 * Math.max(d1, d2)) throw new Error(`a cylinder along ${axis.toUpperCase()} needs the same diameter on the other two axes`);
  return cylinderInertia(m, d1, size[i], axis);
}

/** Mass properties of placed bodies about their common CG. null when there is no mass. */
export function combineBodies(bodies: readonly Body[]): RigidBodyResult | null {
  let m = 0;
  const s: Vec3 = [0, 0, 0];
  for (const b of bodies) {
    m += b.massKg;
    for (let k = 0; k < 3; k++) s[k] += b.massKg * b.position[k];
  }
  if (!(m > 0)) return null;
  const cg: Vec3 = [s[0] / m, s[1] / m, s[2] / m];
  const I: Tensor = { ...ZERO_TENSOR };
  for (const b of bodies) {
    const [x, y, z] = [b.position[0] - cg[0], b.position[1] - cg[1], b.position[2] - cg[2]];
    const o = b.own ?? ZERO_TENSOR;
    I.xx += o.xx + b.massKg * (y * y + z * z);
    I.yy += o.yy + b.massKg * (x * x + z * z);
    I.zz += o.zz + b.massKg * (x * x + y * y);
    I.xy += o.xy - b.massKg * x * y;
    I.xz += o.xz - b.massKg * x * z;
    I.yz += o.yz - b.massKg * y * z;
  }
  return { massKg: m, cg, inertia: I };
}

/** Eigenvalues (ascending) and right-handed unit eigenvectors of a symmetric 3×3 tensor (cyclic Jacobi). */
export function principalAxes(t: Tensor): { moments: Vec3; axes: [Vec3, Vec3, Vec3] } {
  const a = [[t.xx, t.xy, t.xz], [t.xy, t.yy, t.yz], [t.xz, t.yz, t.zz]];
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const scale = Math.max(Math.abs(t.xx), Math.abs(t.yy), Math.abs(t.zz), 1e-300);
  for (let sweep = 0; sweep < 50; sweep++) {
    if (Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]) < 1e-15 * scale) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const tt = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(tt * tt + 1);
      const s = tt * c;
      for (let k = 0; k < 3; k++) {
        const [kp, kq] = [a[k][p], a[k][q]];
        a[k][p] = c * kp - s * kq;
        a[k][q] = s * kp + c * kq;
      }
      for (let k = 0; k < 3; k++) {
        const [pk, qk] = [a[p][k], a[q][k]];
        a[p][k] = c * pk - s * qk;
        a[q][k] = s * pk + c * qk;
      }
      for (let k = 0; k < 3; k++) {
        const [vp, vq] = [v[k][p], v[k][q]];
        v[k][p] = c * vp - s * vq;
        v[k][q] = s * vp + c * vq;
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]);
  const col = (i: number): Vec3 => {
    const e: Vec3 = [v[0][i], v[1][i], v[2][i]];
    // Sign convention: the largest component is positive.
    const big = e.reduce((m, x) => (Math.abs(x) > Math.abs(m) + 1e-12 ? x : m), 0);
    return big < 0 ? [-e[0], -e[1], -e[2]] : e;
  };
  const e1 = col(order[0]);
  const e2 = col(order[1]);
  const e3: Vec3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  return { moments: [a[order[0]][order[0]], a[order[1]][order[1]], a[order[2]][order[2]]], axes: [e1, e2, e3] };
}

/** A real body has positive principal moments that satisfy I1 + I2 ≥ I3. */
export function isPhysical(t: Tensor): boolean {
  const [a, b, c] = principalAxes(t).moments;
  const tol = 1e-9 * Math.abs(c);
  return a >= -tol && a + b >= c - tol;
}

export function scaleTensor(t: Tensor, f: number): Tensor {
  return { xx: t.xx * f, yy: t.yy * f, zz: t.zz * f, xy: t.xy * f, xz: t.xz * f, yz: t.yz * f };
}
