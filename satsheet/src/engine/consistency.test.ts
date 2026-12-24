import { describe, expect, it } from 'vitest';
import { listSamples } from '../samples';
import { evaluateProject } from '.';
import { fakeOrbit } from './__tests__/fixtures';
import { disposalPlan, missionLengthNotes } from './consistency';

const demo = () => {
  const p = listSamples().find((x) => x.id === 'demo-6u-eo')!.build();
  p.power.arrayMode = 'panels';
  return p;
};

describe('mission length entered on several pages', () => {
  it('the demo projects agree with themselves', () => {
    for (const s of listSamples()) expect(missionLengthNotes(s.build()), s.id).toEqual([]);
  });
  it('reports only disagreements that flatter the design', () => {
    const p = demo();
    p.orbit.analysis.missionDays = 365;
    expect(missionLengthNotes(p)).toEqual([expect.stringMatching(/365 days ahead.*3 years.*1095 days/)]);
    p.orbit.analysis.missionDays = 1500; // looking further ahead is safe
    expect(missionLengthNotes(p)).toEqual([]);
    p.regulatory!.missionYears = 5;
    expect(missionLengthNotes(p)).toEqual([expect.stringContaining('1825 days'), expect.stringMatching(/aged for 3 years.*lasts 5 years/), expect.stringMatching(/Drag make-up covers 3 years/)]);
    p.regulatory!.missionYears = 2;
    expect(missionLengthNotes(p)).toEqual([]);
    p.propulsion!.maneuvers.find((m) => m.kind === 'dragMakeup')!.years = 4; // the longest plan counts, not only licensing
    expect(missionLengthNotes(p)).toEqual([expect.stringMatching(/aged for 3 years.*drag make-up is planned for 4 years/)]);
  });
  it('missing or unreadable entries are not guessed', () => {
    const p = demo();
    p.power.panels!.missionYears = 'three';
    delete p.regulatory!.missionYears;
    p.propulsion!.maneuvers = [];
    p.orbit.analysis.missionDays = 30;
    expect(missionLengthNotes(p)).toEqual([]);
  });
});

describe('the deorbit burn counts only when the propulsion budget holds it', () => {
  const orbit = { ...fakeOrbit(), altitudeKm: 700, perigeeKm: 700, apogeeKm: 700 }; // too high for natural decay
  const plan = (edit: (p: ReturnType<typeof demo>) => void = () => {}) => {
    const p = demo();
    p.regulatory!.disposalPerigeeKm = 200;
    p.propulsion!.maneuvers.find((m) => m.kind === 'deorbit')!.targetAltitudeKm = 200;
    p.propulsion!.propellantMassExpr = '3 kg';
    edit(p);
    const ext = { orbit, links: [] };
    return disposalPlan(p, ext, evaluateProject(p, ext));
  };
  it('burn planned, deep enough and with propellant', () => {
    const r = plan();
    expect([r.drag, r.burn, r.problem]).toEqual(['fail', 'pass', null]);
  });
  const burnOf = (p: ReturnType<typeof demo>) => p.propulsion!.maneuvers.find((m) => m.kind === 'deorbit')!;
  it('a burn with an empty target (50 km) or typed as plain Δv counts too', () => {
    expect(plan((p) => void delete burnOf(p).targetAltitudeKm).burn).toBe('pass');
    expect(plan((p) => void Object.assign(burnOf(p), { kind: 'custom', name: 'Deorbit burn', dvExpr: '140 m/s', targetAltitudeKm: undefined })).burn).toBe('pass');
    const r = plan((p) => void Object.assign(burnOf(p), { kind: 'custom', name: 'Deorbit burn', dvExpr: '40 m/s', targetAltitudeKm: undefined }));
    expect([r.burn, r.problem]).toEqual(['unchecked', expect.stringMatching(/takes 13\d m\/s, but “Deorbit burn” has 40 m\/s/)]);
  });
  it('station keeping until end of life is not a disposal burn', () => {
    for (const name of ['Station keeping until end of life', 'Collision avoidance to end of mission'])
      expect(plan((p) => void Object.assign(burnOf(p), { kind: 'custom', name, dvExpr: '150 m/s', targetAltitudeKm: undefined })).burn, name).toBe('unchecked');
  });
  it('a lifetime mass typed or taken from a parameter does not wait for the missing part', () => {
    const drag = (massExpr?: string) => {
      const p = demo();
      p.parameters.push({ id: 'pm', slug: 'flown', name: 'Flown', expr: '8 kg' } as never);
      p.lifetime!.limitYears = 25;
      p.lifetime!.massExpr = massExpr;
      delete p.components.find((c) => c.values.mass && !p.components.some((k) => k.parentId === c.id))!.values.mass;
      const ext = { orbit: { ...fakeOrbit(), altitudeKm: 450, perigeeKm: 450, apogeeKm: 450 }, links: [] };
      return disposalPlan(p, ext, evaluateProject(p, ext)).drag;
    };
    expect([drag(), drag('8 kg'), drag('flown')]).toEqual(['unchecked', 'pass', 'pass']);
  });
  it.each<[string, (p: ReturnType<typeof demo>) => void, string, RegExp]>([
    ['no manoeuvre', (p) => void (p.propulsion!.maneuvers = p.propulsion!.maneuvers.filter((m) => m.kind !== 'deorbit')), 'unchecked', /no manoeuvre of type Deorbit/],
    ['too shallow', (p) => void (p.propulsion!.maneuvers.find((m) => m.kind === 'deorbit')!.targetAltitudeKm = 400), 'unchecked', /goes to 400 km/],
    ['no propellant entered', (p) => void delete p.propulsion!.propellantMassExpr, 'unchecked', /loaded propellant/],
    ['not enough propellant', (p) => void (p.propulsion!.propellantMassExpr = '1 g'), 'fail', /does not cover/],
    ['no perigee on Licensing', (p) => void delete p.regulatory!.disposalPerigeeKm, 'unchecked', /Set the perigee/],
    ['a part without a mass', (p) => void delete p.components.find((c) => c.values.mass && !p.components.some((k) => k.parentId === c.id))!.values.mass, 'unchecked', /No mass entered/],
  ])('%s', (_n, edit, burn, why) => {
    const r = plan(edit);
    expect([r.burn, r.problem]).toEqual([burn, expect.stringMatching(why)]);
  });
});
