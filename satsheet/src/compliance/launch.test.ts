import { describe, expect, test } from 'vitest';
import type { LaunchConfig, Project } from '../model/types';
import { listSamples } from '../samples';
import { evaluateFully } from '../cli/evaluateFile';
import { checkLaunch, launchCg, launchCsv, transmitterDelaySec, type CgInput } from './launch';

const ALL: LaunchConfig = { guides: ['cds-14.1', 'spacex-v11', 'exopod-nova-1.2'], formFactor: '3U' };
function rows(cfg: Partial<LaunchConfig> = {}, edit: (p: Project) => void = () => {}, cg: CgInput | null = null) {
  const p = listSamples()[0].build();
  p.launch = { ...ALL, ...cfg };
  edit(p);
  const e = evaluateFully(p, '2027-01-15T00:00:00Z');
  const list = checkLaunch(p, e.evaluation, e.links, cg);
  return { list, get: (id: string) => list.find((r) => r.id === id)! };
}
const setMass = (kg: number) => (p: Project) => {
  p.systemMarginPct = 0;
  p.components.forEach((c) => delete c.values.mass);
  p.components.find((c) => c.parentId === null)!.values.mass = { expr: `${kg} kg`, marginPct: 0 };
};

test('transmitter delay reproduces SpaceX Rideshare Guide v11 Table 4-10 and interpolates between its entries', () => {
  expect(transmitterDelaySec(10, 1)).toBe(18);
  expect(transmitterDelaySec(1000, 0.3)).toBe(578);
  expect(transmitterDelaySec(0.001, 5)).toBe(1);
  expect(transmitterDelaySec(20, 2)).toBe(13);
  const mid = transmitterDelaySec(3, 0.7)!;
  expect(mid).toBeGreaterThan(transmitterDelaySec(1, 1)!);
  expect(mid).toBeLessThan(transmitterDelaySec(10, 0.5)!);
});
test('transmitter delay is not extrapolated beyond the published table', () => {
  expect(transmitterDelaySec(1001, 1)).toBeNull();
  expect(transmitterDelaySec(10, 0.2)).toBeNull();
  expect(transmitterDelaySec(10, 6)).toBeNull();
});

test('nothing passes when nothing has been provided', () => {
  const { list } = rows({}, (p) => {
    p.components.forEach((c) => delete c.values.mass);
    delete p.lifetime;
  });
  expect(list.filter((r) => r.status === 'pass')).toEqual([]);
});

describe('mass limits for a 3U (CDS 6 kg typical, EXOpod Nova 7 kg qualified)', () => {
  test.each([[6, 'pass', 'pass'], [6.5, 'warn', 'pass'], [7.01, 'warn', 'fail']])('%s kg', (kg, cds, nova) => {
    const r = rows({}, setMass(kg as number));
    expect([r.get('cds-14.1/mass').status, r.get('exopod-nova-1.2/mass').status]).toEqual([cds, nova]);
  });
  test('a formula error blocks the check instead of using a partial mass', () => {
    const r = rows({}, (p) => void (p.components.find((c) => c.id === 'c_battery')!.values.mass = { expr: '1 W' }));
    expect(r.get('cds-14.1/mass').status).toBe('unchecked');
  });
});

describe('centre of gravity', () => {
  test('inside, outside, and with unplaced mass', () => {
    expect(rows({}, undefined, { offsetMm: [19, -5, 69], unplacedPct: 0 }).get('cds-14.1/cg').status).toBe('pass');
    const out = rows({}, undefined, { offsetMm: [0, -21, 0], unplacedPct: 0 });
    expect(out.get('cds-14.1/cg').status).toBe('fail');
    expect(out.get('exopod-nova-1.2/cg').status).toBe('warn');
    expect(rows({}, undefined, { offsetMm: [0, 0, 0], unplacedPct: 3 }).get('cds-14.1/cg').status).toBe('unchecked');
  });
});

test('timing rules use the stricter document separately', () => {
  const r = rows({ transmitDelayMin: 30, deployDelayMin: 30, attitudeDelayMin: 1.9, separationSpeedMps: 1.5 });
  expect(r.get('cds-14.1/tx').status).toBe('fail');
  expect(r.get('spacex-v11/tx-l_uhf_down').status).toBe('pass');
  expect(r.get('cds-14.1/deploy').status).toBe('pass');
  expect(r.get('spacex-v11/attitude').status).toBe('fail');
});

test('an S-band downlink in a protected range is never auto-passed', () => {
  const r = rows({ transmitDelayMin: 600, separationSpeedMps: 1 }, (p) => void (p.links.find((l) => l.id === 'l_uhf_down')!.frequencyMHz = 2245));
  expect(r.get('spacex-v11/tx-l_uhf_down')).toMatchObject({ status: 'unchecked', limit: 'end of the launch mission' });
});

test('submitted mass: ±5 % under 10 kg, ±1 % from 10 kg, ±15 % early', () => {
  const at = (kg: number) => rows({ submittedMass: { massKg: kg === 3 ? 3 : 10.2, date: '2027-01-01' } }, setMass(kg === 3 ? 3.1 : kg)).get('spacex-v11/drift').status;
  expect(at(3)).toBe('pass');
  expect(at(10.25)).toBe('pass');
  expect(at(10.5)).toBe('warn');
  expect(at(12)).toBe('fail');
});

test('a part without a mass opens only the rows it can change', () => {
  const blank = (p: Project) => void delete p.components.find((c) => c.values.mass && !p.components.some((k) => k.parentId === c.id))!.values.mass;
  const drift = (massKg: number) => rows({ submittedMass: { massKg, date: '2027-01-01' } }, blank).get('spacex-v11/drift').status;
  expect([drift(1), drift(50)]).toEqual(['fail', 'unchecked']); // far too heavy already; far too light for now
  const life = (massExpr?: string) => rows({}, (p) => {
    blank(p);
    p.lifetime = { dragAreaM2: '0.5 m^2', cd: '2.2', solarActivity: 'low', limitYears: 5, ...(massExpr ? { massExpr } : {}) };
  }).get('spacex-v11/disposal');
  expect([life(), life('4 kg')].map((r) => [r.status, r.note])).toEqual([['unchecked', expect.stringMatching(/no mass entered/)], ['pass', undefined]]);
});

test('team confirmations, propulsion-only rules and CSV', () => {
  const r = rows({ confirmed: { 'cds-14.1/rbf': { answer: 'yes' }, 'cds-14.1/switch': { answer: 'no', note: '=cmd()' } } });
  expect(r.get('cds-14.1/rbf').status).toBe('pass');
  expect(r.get('cds-14.1/switch').status).toBe('fail');
  expect(r.get('cds-14.1/prop-inhibit')).toBeUndefined();
  const csv = launchCsv(r.list);
  expect(csv.split('\r\n')).toHaveLength(r.list.length + 1);
  expect(csv).toContain(`"'=cmd()"`);
});

test('the demos feed their stowed centre of gravity into the launch check', () => {
  const p = listSamples().find((s) => /3U/.test(s.name))!.build();
  p.launch = { guides: ['cds-14.1'], formFactor: '3U' };
  const f = evaluateFully(p, '2026-12-23T00:00:00Z');
  const row = () => checkLaunch(p, f.evaluation, f.links, launchCg(f.evaluation)).find((r) => r.id === 'cds-14.1/cg')!;
  expect(row().status).toBe('pass'); // 0.9 / −0.3 / −4.9 mm against 20 / 20 / 70 mm
  expect(row().value).toMatch(/^0\.9 \/ -?−?0\.3 \/ -?−?4\.9 mm$/);
});

test('disposal within 5 years that needs an active Sun is a warning, with the solar-minimum lifetime', () => {
  const p = listSamples()[0].build();
  p.launch = { guides: ['spacex-v11'], formFactor: '3U' };
  const row = (activity: 'low' | 'moderate' | 'high') => {
    p.lifetime = { ...p.lifetime!, solarActivity: activity };
    const ev = evaluateFully(p, '2027-01-15T00:00:00Z').evaluation;
    return { r: checkLaunch(p, ev, [], launchCg(ev)).find((x) => x.id.endsWith('disposal') && x.guide === 'spacex-v11')!, ev };
  };
  const low = row('low').ev.lifetime!.lifetimeYears;
  const mod = row('moderate');
  expect(low).toBeGreaterThan(5);
  expect(mod.ev.lifetime!.lifetimeYears).toBeLessThan(5);
  expect(mod.r.status).toBe('warn');
  expect(mod.r.note).toContain(low.toFixed(1));
  p.lifetime!.limitYears = 1; // a stricter own limit must not hide it
  expect(row('moderate').r.status).toBe('warn');
});

test('SpaceX transmitter delay is open, not absent, without a downlink; an unrelated error does not hide the mass', () => {
  const { get } = rows({ transmitDelayMin: 0 }, (p) => void (p.links = []));
  expect(get('spacex-v11/tx').status).toBe('unchecked');
  const other = rows({}, (p) => void (p.requirements[0].check = { left: 'link.gone.margin', op: '>=', right: '3' }));
  expect(other.get('cds-14.1/mass').status).toBe('pass');
});
