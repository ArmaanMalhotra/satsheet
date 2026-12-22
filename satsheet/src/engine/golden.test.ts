import { describe, expect, test } from 'vitest';
import { runEngineGoldenCases } from '.';
import { ENGINE_GOLDEN_CASES } from './golden';

describe('engine golden cases (validation/golden/engine-*.json)', () => {
  const results = runEngineGoldenCases();
  test('all JSON cases are loaded and have citations', () => {
    expect(results.length).toBe(ENGINE_GOLDEN_CASES.length);
    expect(results.length).toBeGreaterThanOrEqual(10);
    for (const c of ENGINE_GOLDEN_CASES) {
      expect(c.source.length, c.id).toBeGreaterThan(20);
      expect(c.tolerance, c.id).toBeGreaterThan(0);
    }
    expect(new Set(results.map((r) => r.id)).size).toBe(results.length);
  });
  for (const r of results) {
    test(`${r.id}: ${r.title}`, () => {
      expect(r.notes ?? '').not.toMatch(/^ERROR/);
      expect(Math.abs(r.actual - r.expected), `${r.quantity}: expected ${r.expected} ${r.unit}, got ${r.actual}`).toBeLessThanOrEqual(r.tolerance);
      expect(r.pass).toBe(true);
    });
  }
});
