import { describe, expect, test } from 'vitest';
import { createBlankProject, defaultProperties, listSamples } from '.';
import { evaluateProject } from '../engine';
import { fakeLinks, fakeOrbit } from '../engine/__tests__/fixtures';

const orbitFor = (id: string) =>
  id === 'estcube-1'
    ? fakeOrbit({ periodMin: 97.7, altitudeKm: 660, inclinationDeg: 98, eclipseFractionMax: 0.361, eclipseFractionMean: 0.3, eclipseFractionMin: 0, eclipseDurationMaxMin: 35.3, contactMinPerDay: 40, passesPerDay: 5 })
    : id === 'demo-6u-eo'
    ? fakeOrbit({ periodMin: 95.6, altitudeKm: 550, inclinationDeg: 97.6, eclipseFractionMax: 0.36, eclipseFractionMin: 0.33, eclipseFractionMean: 0.345, noEclipseDays: 0, contactMinPerDay: 110, passesPerDay: 14, maxGapHours: 8 })
    : fakeOrbit();

describe('samples', () => {
  const samples = listSamples();
  test('at least two samples with unique ids', () => {
    expect(samples.length).toBeGreaterThanOrEqual(2);
    expect(new Set(samples.map((s) => s.id)).size).toBe(samples.length);
  });

  for (const s of samples) {
    describe(s.name, () => {
      const p = s.build();
      const ev = evaluateProject(p, { orbit: orbitFor(s.id), links: fakeLinks(p) });
      test('evaluates with zero errors', () => {
        expect(ev.errors).toEqual([]);
        for (const pe of Object.values(ev.params)) expect(pe.error).toBeUndefined();
      });
      test('no budget warnings with representative orbit/link inputs', () => {
        expect(ev.power.warnings).toEqual([]);
        expect(ev.data.warnings).toEqual([]);
      });
      test('every checked requirement passes or warns; none error', () => {
        for (const r of p.requirements) {
          const re = ev.requirements[r.id];
          expect(re.status, `${r.identifier}: ${re.message}`).toMatch(r.check ? /pass|warn/ : /unchecked/);
          expect(re.renderedText).not.toContain('⟨error⟩');
          expect(re.renderedText).not.toContain('{{');
        }
      });
      test('deterministic (same input → same output)', () => {
        const ev2 = evaluateProject(s.build(), { orbit: orbitFor(s.id), links: fakeLinks(p) });
        expect({ ...ev2, durationMs: 0 }).toEqual({ ...ev, durationMs: 0 });
      });
      test('stable ids and fixed timestamps', () => {
        expect(p.createdAt).toBe('2027-01-15T00:00:00Z');
        expect(p.orbit.analysis).toMatchObject({ startUtc: '2027-01-15T00:00:00Z', durationDays: 7, missionDays: { 'demo-3u': 730, 'demo-6u-eo': 1095 }[s.id as string] ?? 365, shadowModel: 'conical-umbra' });
        expect(p.components.filter((c) => c.parentId === null)).toHaveLength(1);
        expect(new Set(p.components.map((c) => c.id)).size).toBe(p.components.length);
      });
      test('plausible headline numbers', () => {
        // Mission samples use flight-model masses with no margins; demos must carry margins.
        if (s.id.startsWith('demo-')) expect(ev.mass.totalWithSystemMargin).toBeGreaterThan(ev.mass.totalCbe);
        else expect(ev.mass.totalWithSystemMargin).toBeCloseTo(ev.mass.totalCbe, 12);
        expect(ev.power.scenario.positive).toBe(true);
        expect(ev.data.marginPct).toBeGreaterThan(0);
        expect(ev.power.profile.length).toBeGreaterThan(50);
      });
    });
  }

  test('3U demo has ~25 components and the expected modes', () => {
    const p = samples[0].build();
    expect(p.components.length).toBeGreaterThanOrEqual(20);
    expect(p.modes.map((m) => m.slug)).toEqual(['safe', 'nominal', 'payload', 'downlink']);
    expect(p.modes.find((m) => m.slug === 'payload')!.duty.kind).toBe('eclipse');
    expect(p.modes.find((m) => m.slug === 'downlink')!.duty.kind).toBe('contact');
  });

  test('blank project evaluates (no orbit yet) without errors', () => {
    const ev = evaluateProject(createBlankProject(), {});
    expect(ev.errors).toEqual([]);
  });

  test('default properties', () => {
    const d = defaultProperties();
    expect(d.map((x) => x.key)).toEqual(['mass', 'power', 'data_rate']);
    expect(d.find((x) => x.key === 'data_rate')!.applyMargin).toBe(false);
    expect(d.find((x) => x.key === 'power')!.modeDependent).toBe(true);
  });
});
