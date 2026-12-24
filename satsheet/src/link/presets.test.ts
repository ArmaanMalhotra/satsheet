import { expect, test } from 'vitest';
import { listSamples } from '../samples';
import { computeLink } from './index';
import { LINK_PRESETS } from './presets';

test('presets equal the demo links and close at 550 km', () => {
  const demo = listSamples().slice(0, 2).flatMap((s) => s.build().links);
  for (const p of LINK_PRESETS) {
    const { marginDb } = computeLink({ id: 'x', ...p.link }, { altitudeKm: 550 });
    expect(marginDb, p.key).toBeGreaterThan(3);
    expect(p.link.notes).toBeUndefined();
    if (p.key === 'uhf-down') continue;
    const d = demo.find((l) => l.slug === p.link.slug)!;
    const { id: _i, name: _n, notes: _t, ...numbers } = d;
    expect({ ...p.link, name: undefined }, p.key).toEqual({ ...numbers, name: undefined });
  }
});
