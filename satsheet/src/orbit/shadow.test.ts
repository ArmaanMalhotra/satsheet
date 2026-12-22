import { describe, expect, it } from 'vitest';
import { shadowFraction as sjsShadowFraction } from 'satellite.js';
import { AU_KM, R_EARTH_KM } from './constants';
import { cylindricalShadowG, penumbraG, shadowFraction, shadowG, umbraG } from './shadow';

const SUN = { x: AU_KM, y: 0, z: 0 };

describe('shadow geometry (spherical Earth, R = 6378.137 km)', () => {
  it('cylindrical: directly behind Earth is in shadow, sunward and beside are not', () => {
    expect(cylindricalShadowG({ x: -7000, y: 0, z: 0 }, SUN)).toBeGreaterThan(0);
    expect(cylindricalShadowG({ x: 7000, y: 0, z: 0 }, SUN)).toBeLessThan(0);
    expect(cylindricalShadowG({ x: -7000, y: R_EARTH_KM + 1, z: 0 }, SUN)).toBeLessThan(0);
    expect(cylindricalShadowG({ x: -7000, y: R_EARTH_KM - 1, z: 0 }, SUN)).toBeGreaterThan(0);
    expect(cylindricalShadowG({ x: 0, y: 7000, z: 0 }, SUN)).toBeLessThan(0);
  });
  it('umbra ⊂ cylinder ⊂ penumbra near the shadow edge (LEO)', () => {
    for (let y = 6300; y <= 6460; y += 2) {
      const r = { x: -Math.sqrt(6878 ** 2 - y * y), y, z: 0 };
      const u = umbraG(r, SUN) > 0;
      const c = cylindricalShadowG(r, SUN) > 0;
      const p = penumbraG(r, SUN) > 0;
      if (u) expect(c).toBe(true);
      if (c) expect(p).toBe(true);
    }
  });
  it('shadow fraction: 0 in sunlight, 1 in umbra, monotone across the penumbra and matches satellite.js 7.2 shadowFraction', () => {
    let prev = 2;
    for (let y = 6200; y <= 6600; y += 5) {
      const r = { x: -Math.sqrt(6878 ** 2 - y * y), y, z: 0 };
      const f = shadowFraction(r, SUN);
      expect(f).toBeLessThanOrEqual(prev + 1e-12);
      prev = f;
      const ref = sjsShadowFraction({ x: 1, y: 0, z: 0 }, r);
      expect(Math.abs(f - ref)).toBeLessThan(0.02);
      if (umbraG(r, SUN) > 0) expect(f).toBe(1);
      if (penumbraG(r, SUN) < 0) expect(f).toBe(0);
    }
  });
  it('shadowG dispatches per model', () => {
    const r = { x: -7000, y: 0, z: 0 };
    expect(shadowG('cylindrical', r, SUN)).toBeGreaterThan(0);
    expect(shadowG('conical-umbra', r, SUN)).toBeGreaterThan(0);
    expect(shadowG('conical-penumbra', r, SUN)).toBeGreaterThan(0);
  });
});
