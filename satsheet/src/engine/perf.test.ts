import { expect, test } from 'vitest';
import type { Component, Project } from '../model/types';
import { listSamples } from '../samples';
import { evaluateProject } from '.';
import { fakeLinks, fakeOrbit } from './__tests__/fixtures';

/** 3U demo inflated to ~500 components (20 subsystems × 24 units) with per-mode power and requirements. */
function bigProject(): Project {
  const p = listSamples()[0].build();
  const modes = p.modes.map((m) => m.id);
  const extra: Component[] = [];
  for (let s = 0; s < 20; s++) {
    const sid = `c_sub${s}`;
    extra.push({ id: sid, parentId: 'c_spacecraft', name: `Sub ${s}`, slug: `sub${s}`, quantity: 1, maturity: 'estimate', sort: 100 + s, values: {} });
    for (let u = 0; u < 24; u++) {
      const byMode: Record<string, string> = {};
      modes.forEach((m, i) => (byMode[m] = `${(0.01 * (u + 1) * (i + 1)).toFixed(3)} W`));
      extra.push({
        id: `c_${s}_${u}`, parentId: sid, name: `Unit ${s}.${u}`, slug: `u${s}_${u}`, quantity: 1 + (u % 3), maturity: 'cots', sort: u,
        values: { mass: { expr: u % 5 === 0 ? `u${s}_${u - 1 < 0 ? 1 : u - 1}.mass * 0.5` : `${10 + u} g` }, power: { byMode }, data_rate: { expr: '10 bit/s' } },
      });
    }
  }
  p.components.push(...extra);
  return p;
}

test('evaluates ~500 components in < 20 ms (median of 7 warm runs)', () => {
  const p = bigProject();
  expect(p.components.length).toBeGreaterThanOrEqual(500);
  const ext = { orbit: fakeOrbit(), links: fakeLinks(p) };
  const first = evaluateProject(p, ext);
  expect(first.errors).toEqual([]);
  for (let i = 0; i < 3; i++) evaluateProject(p, ext); // warm-up (JIT, parse cache)
  const times: number[] = [];
  for (let i = 0; i < 7; i++) {
    const t0 = performance.now();
    evaluateProject(p, ext);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[3];
  console.log(`500-component evaluation: median ${median.toFixed(2)} ms`);
  // 20 ms locally; shared CI runners are ~2–3× slower.
  expect(median).toBeLessThan(process.env.CI ? 100 : 20);
});
