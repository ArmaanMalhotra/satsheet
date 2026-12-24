import { describe, expect, test } from 'vitest';
import type { Component, Evaluation, Project, Requirement } from '../model/types';
import { createBlankProject } from '../samples';
import { evaluateProject } from '../engine';
import { fakeOrbit } from '../engine/__tests__/fixtures';
import { massPropertiesSummary } from '.';
import type { AdcsConfig, ComponentLayout } from './types';

const near = (a: number | null | undefined, b: number, tol = 1e-9) => {
  expect(a, `expected ${b}`).toBeTypeOf('number');
  expect(Math.abs(a! - b)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));
};
const comp = (id: string, mass: string | null, layout?: ComponentLayout, o: Partial<Component> = {}): Component => ({
  id, parentId: 'c_spacecraft', name: id, slug: id, quantity: 1, maturity: 'measured', sort: 1,
  values: mass === null ? {} : { mass: { expr: mass } }, ...(layout ? { layout } : {}), ...o,
});
const req = (check: string): Requirement => {
  const [, left, op, right] = /^(.*?) (<=|>=|<|>) (.*)$/.exec(check)!;
  return { id: 'r', identifier: 'R-1', title: 't', text: '', status: 'draft', verification: ['auto'], check: { left, op: op as '<', right } };
};
const mk = (comps: Component[], adcs?: Partial<AdcsConfig>, o: Partial<Project> = {}): Project => {
  const p = createBlankProject();
  p.components.push(...comps);
  if (adcs) p.adcs = { massBasis: 'cbe', ...adcs };
  return { ...p, ...o };
};
const run = (p: Project): Evaluation => evaluateProject(p, { orbit: fakeOrbit() });
const status = (p: Project, check: string) => {
  const r = run({ ...p, requirements: [req(check)] }).requirements.r;
  return { s: r.status, m: r.message ?? '' };
};
const at = (x: string, y: string, z: string) => ({ x, y, z });
const O = at('0', '0', '0');
const cube = (s: string) => ({ shape: 'box' as const, size: at(s, s, s) });

describe('layout roll-up', () => {
  test('nothing is computed until a layout or configuration exists', () => {
    const e = run(mk([comp('a', '1 kg')]));
    expect(e.massProperties).toBeUndefined();
    expect(e.adcs).toBeUndefined();
    expect(status(mk([comp('a', '1 kg')]), 'cg.offset_x < 20 mm').s).toBe('error');
  });

  test('two unit masses: CG and parallel-axis by hand', () => {
    // 1 kg at x=+100 mm and 3 kg at x=-20 mm: CG = (0.1 − 0.06)/4 = 0.01 m. Iyy = 1·0.09² + 3·0.03² = 0.0108.
    const s = run(mk([comp('a', '1 kg', { shape: 'point', placements: [at('100 mm', '0', '0')] }), comp('b', '3 kg', { shape: 'point', placements: [at('-20 mm', '0', '0')] })])).massProperties!.stowed;
    near(s.cg![0], 0.01); near(s.inertia!.xx, 0); near(s.inertia!.yy, 0.0108); near(s.inertia!.zz, 0.0108);
    expect(s.cgFinal && s.inertiaFinal).toBe(true);
  });

  test('identical units are never stacked: a missing position leaves that unit unplaced', () => {
    const p = mk([comp('w', '0.5 kg', { ...cube('20 mm'), placements: [at('50 mm', '0', '0')] }, { quantity: 4 })]);
    const s = run(p).massProperties!.stowed;
    near(s.totalMassKg, 2); near(s.unplacedMassKg, 1.5); near(s.unplacedFraction, 0.75);
    expect(s.unplaced[0].units).toBe(3);
    expect(s.cgFinal).toBe(false);
    for (const c of ['cg.offset_x < 1 m', 'cg.offset < 1 m', 'inertia.max < 100 kg*m^2']) {
      const r = status(p, c);
      expect(r.s, c).toBe('error');
      expect(r.m).toMatch(/75\.0 % of the mass has no position/);
    }
    expect(status(p, 'cg.mass_without_position <= 0 %').s).toBe('fail');
  });

  test('quantity multiplies through parents', () => {
    const p = mk([comp('panel', null, undefined, { quantity: 2 }), comp('cell', '10 g', { shape: 'point', placements: [O, O, O] }, { parentId: 'panel', quantity: 3 })]);
    const s = run(p).massProperties!.stowed;
    near(s.totalMassKg, 0.06); near(s.unplacedMassKg, 0.03);
  });

  test('more positions than units is an error, not extra mass', () => {
    const p = mk([comp('w', '1 kg', { ...cube('10 mm'), placements: [O, O] })]);
    const m = run(p).massProperties!;
    expect(m.errors[0]).toMatch(/2 positions for 1 body/);
    expect(status(p, 'cg.offset < 1 m').s).toBe('error');
  });

  test('together: all units are one body, fractional quantity allowed only there', () => {
    const l: ComponentLayout = { ...cube('100 mm'), arrangement: 'together', placements: [at('10 mm', '0', '0')] };
    const s = run(mk([comp('bolt', '2 g', l, { quantity: 100 })])).massProperties!.stowed;
    expect(s.bodies).toHaveLength(1);
    near(s.bodies[0].massKg, 0.2); near(s.inertia!.xx, (0.2 / 12) * 0.02);
    near(run(mk([comp('wire', '10 g', l, { quantity: 1.5 })])).massProperties!.stowed.totalMassKg, 0.015);
    expect(run(mk([comp('wire', '10 g', { ...l, arrangement: 'each' }, { quantity: 1.5 })])).massProperties!.errors[0]).toMatch(/whole quantity/);
  });

  test('assembly scope covers own mass and children once', () => {
    const p = mk([
      comp('box', '1 kg', { scope: 'assembly', ...cube('100 mm'), placements: [at('0', '0', '30 mm')] }),
      comp('card', '0.5 kg', { shape: 'point', placements: [at('1 m', '0', '0')] }, { parentId: 'box', quantity: 2 }),
    ]);
    const m = run(p).massProperties!;
    near(m.stowed.totalMassKg, 2); near(m.stowed.cg![2], 0.03); near(m.stowed.cg![0], 0);
    expect(m.warnings.join()).toMatch(/card.*not used/);
  });

  test('inertia override replaces the shape; impossible tensors are refused', () => {
    const l = (xx: string): ComponentLayout => ({ ...cube('100 mm'), inertia: { xx, yy: '0.02 kg*m^2', zz: '0.03 kg*m^2' }, placements: [O] });
    near(run(mk([comp('a', '2 kg', l('0.015 kg*m^2'))])).massProperties!.stowed.inertia!.xx, 0.015);
    expect(run(mk([comp('a', '2 kg', l('0.2 kg*m^2'))])).massProperties!.errors[0]).toMatch(/not possible/);
  });

  test('position without size: CG is final, inertia is not', () => {
    const p = mk([comp('a', '1 kg', { placements: [O] })]);
    expect(status(p, 'cg.offset < 1 mm').s).toBe('pass');
    expect(status(p, 'inertia.max < 1 kg*m^2')).toMatchObject({ s: 'error', m: expect.stringMatching(/no size/) });
  });

  test('mass basis: margins move the CG when maturities differ', () => {
    // Simple CubeSat policy: estimate 30 %, measured 5 %.
    const p = mk([comp('a', '1 kg', { shape: 'point', placements: [at('100 mm', '0', '0')] }, { maturity: 'estimate' }), comp('b', '1 kg', { shape: 'point', placements: [at('-100 mm', '0', '0')] })]);
    const e = run(p);
    const b = e.massProperties!.stowed.byBasis;
    near(b.cbe.cg![0], 0);
    near(b.mev.cg![0], (0.1 * (1.3 - 1.05)) / (1.3 + 1.05));
    near(b.total.massKg, b.mev.massKg * 1.2);
    near(b.total.cg![0], b.mev.cg![0]);
  });

  test('deployed layout overrides only what changes', () => {
    const p = mk([comp('hub', '3 kg', { ...cube('100 mm'), placements: [O] }), comp('wing', '1 kg', { ...cube('10 mm'), placements: [at('50 mm', '0', '7 mm')], deployed: { placements: [{ x: '250 mm' }] } })]);
    const m = run(p).massProperties!;
    near(m.stowed.cg![0], 0.0125); near(m.deployed!.cg![0], 0.0625); near(m.deployed!.cg![2], m.stowed.cg![2]);
    expect(status(p, 'cg.offset_x < 15 mm').s).toBe('pass');
    expect(status(p, 'cg.deployed_offset_x < 15 mm').s).toBe('fail');
  });

  test('positions can be formulas; a circular one is reported', () => {
    const p = mk([comp('a', '1 kg', { shape: 'point', placements: [at('offset * 2', '0', '0')] })], undefined, { parameters: [{ id: 'q', name: 'offset', slug: 'offset', expr: '5 mm' }] });
    near(run(p).massProperties!.stowed.cg![0], 0.01);
    p.parameters[0].expr = 'cg.offset_x';
    expect(status(p, 'cg.offset_x < 1 m').s).toBe('error');
  });

  test('negative mass and bad units are errors', () => {
    expect(run(mk([comp('a', '-1 kg', { shape: 'point', placements: [O] })])).massProperties!.errors.join()).toMatch(/Mass cannot be negative/);
    expect(status(mk([comp('a', '1 kg', { shape: 'point', placements: [at('3 kg', '0', '0')] })]), 'cg.offset < 1 m').s).toBe('error');
  });
});

describe('limits', () => {
  const one = (x: string, adcs: Partial<AdcsConfig>) => mk([comp('a', '3 kg', { ...cube('90 mm'), placements: [at(x, '0', '0')] })], adcs);
  const cg = (p: Project, id = 'cg_cds') => run(p).massProperties!.findings.find((f) => f.id === id)!;
  test('CDS 3U: ±20 mm in X', () => {
    expect(cg(one('10 mm', { formFactor: '3U' })).status).toBe('pass');
    expect(cg(one('19.5 mm', { formFactor: '3U' })).status).toBe('warn');
    expect(cg(one('-21 mm', { formFactor: '3U' })).status).toBe('fail');
    expect(cg(one('30 mm', { formFactor: '6U' })).status).toBe('pass'); // 6U allows ±45 mm in X
    expect(cg(one('10 mm', { formFactor: '3U' })).source).toMatch(/14\.1/);
  });
  test('centre offset, datum and radial limits', () => {
    expect(cg(one('40 mm', { formFactor: '3U', centre: { x: '35 mm' } })).status).toBe('pass');
    const lim = (from: 'centre' | 'datum') => ({ centre: { x: '35 mm' }, limits: [{ id: 'l', name: 'Ring', from, radialMax: '10 mm' }] });
    expect(cg(one('40 mm', lim('centre')), 'cg_l').status).toBe('pass');
    expect(cg(one('40 mm', lim('datum')), 'cg_l').status).toBe('fail');
  });
  test('unplaced mass, an empty limit and a broken limit never pass', () => {
    const p = one('0', { formFactor: '3U' });
    p.components.push(comp('b', '10 g'));
    expect(cg(p).status).toBe('unchecked');
    expect(cg(one('0', { limits: [{ id: 'l', name: 'x' }] }), 'cg_l').status).toBe('unchecked');
    expect(cg(one('0', { limits: [{ id: 'l', name: 'x', xMax: '5 kg' }] }), 'cg_l').status).toBe('error');
    expect(cg(one('0', {}), 'cg_none').status).toBe('unchecked');
  });
  test('a pass that fails with margined masses is a warning', () => {
    const p = mk([comp('a', '1 kg', { shape: 'point', placements: [at('100 mm', '0', '0')] }, { maturity: 'estimate' }), comp('b', '1 kg', { shape: 'point', placements: [at('-100 mm', '0', '0')] })], { limits: [{ id: 'l', name: 'tight', xMax: '1 mm' }] });
    expect(cg(p, 'cg_l')).toMatchObject({ status: 'warn', detail: expect.stringMatching(/outside with masses with maturity margin/) });
  });
  test('CDS mass is a warning above the typical maximum', () => {
    const p = mk([comp('a', '7 kg', { ...cube('90 mm'), placements: [O] })], { formFactor: '3U' });
    expect(cg(p, 'cds_mass').status).toBe('warn');
  });
});

const FULL: Partial<AdcsConfig> = {
  formFactor: '3U',
  disturbance: { attitude: 'earth', maxOffNadir: '10 deg', ramArea: '0.03 m^2', sunArea: '0.09 m^2', cd: '2.2', reflectance: '0.6', aeroArm: '20 mm', solarArm: '20 mm', residualDipole: '0.01 A*m^2' },
  actuators: { marginFactor: '2', slewAngle: '30 deg', slewTime: '60 s', orbitsBetweenDumps: '1', wheelMomentum: '10 mN*m*s', wheelTorque: '1 mN*m', torquerDipole: '0.2 A*m^2', torquerDuty: '0.6', detumbleFrom: '10 deg/s', detumbleTo: '0.5 deg/s' },
  pointing: { requirement: '1 deg', sigmaLevel: 3, sources: [{ id: 'b', name: 'Mount', group: 'alignment', kind: 'bias', value: '0.3 deg' }, { id: 'n', name: 'Noise', group: 'control', kind: 'random', value: '0.1 deg' }] },
};
const sized = (adcs: Partial<AdcsConfig> = FULL) => mk([comp('bus', '4 kg', { shape: 'box', size: at('100 mm', '100 mm', '340 mm'), placements: [O] })], adcs);

describe('disturbances and actuators', () => {
  test('gravity gradient and magnetic torque by hand', () => {
    const p = sized();
    p.orbit.elements!.altitudeKm = 500;
    const a = run(p).adcs!;
    expect(a.errors).toEqual([]);
    // I = 4/12·(0.1² + 0.34²) = 0.0418667 and 4/12·0.02 = 0.0066667; 3μ/2R³ · ΔI · sin 20°
    const R = 6878137;
    near(a.torques[0].torqueNm, ((3 * 3.986004418e14) / (2 * R ** 3)) * 0.0352 * Math.sin((20 * Math.PI) / 180), 1e-4);
    near(a.torques[3].torqueNm, 0.01 * a.field!.maxT);
    near(a.totalTorqueNm, a.torques.reduce((s, t) => s + t.torqueNm!, 0));
    near(a.wheel.momentumMargin, 0.01 / a.wheel.requiredNms! - 1);
    expect(status(p, 'adcs.wheel_momentum_margin >= 0 %').s).toBe('pass');
  });
  test.each([
    ['maxOffNadir', 'adcs.torque_gravity_gradient'], ['ramArea', 'adcs.torque_aero'], ['cd', 'adcs.torque_aero'], ['sunArea', 'adcs.torque_solar'],
    ['reflectance', 'adcs.torque_solar'], ['residualDipole', 'adcs.torque_magnetic'],
  ])('without %s, %s and everything built on it is an error', (k, ref) => {
    const p = sized({ ...FULL, disturbance: { ...FULL.disturbance!, [k]: undefined } });
    for (const r of [ref, 'adcs.torque_total', 'adcs.wheel_momentum_required', 'adcs.wheel_momentum_margin', 'adcs.torquer_dipole_required']) {
      const e = status(p, `${r} < 1e9 * ${r.endsWith('margin') ? '1' : r.includes('momentum') ? '1 N*m*s' : r.includes('dipole') && !r.includes('torque_') ? '1 A*m^2' : '1 N*m'}`);
      expect(e.s, r).toBe('error');
      expect(e.m, r).toMatch(/needs/);
    }
    expect(run(p).adcs!.findings.filter((f) => f.id !== 'pointing').every((f) => f.status === 'unchecked')).toBe(true);
  });
  test('no orbit, unplaced mass: unchecked, never pass', () => {
    const q = sized();
    q.components.push(comp('late', '50 g'));
    const a = run(q).adcs!;
    expect(a.torques[0].torqueNm).toBeNull();
    expect(a.detumble.timeS).toBeNull();
    expect(a.findings.filter((f) => f.id.startsWith('wheel')).map((f) => f.status)).toEqual(['unchecked', 'unchecked']);
  });
  test('target rate below twice the orbital rate is refused', () => {
    const p = sized({ ...FULL, actuators: { ...FULL.actuators, detumbleTo: '0.05 deg/s' } });
    expect(run(p).adcs!.errors.join()).toMatch(/twice the orbital rate/);
    expect(status(p, 'adcs.detumble_time < 1000 h').s).toBe('error');
  });
});

describe('pointing', () => {
  test('0.3° bias + 3 × 0.1° = 0.6° at 500 km is 5.24 km at nadir', () => {
    const a = run(sized()).adcs!.pointing!;
    near(a.totalRad, (0.6 * Math.PI) / 180);
    near(a.margin, 0.4);
    near(a.groundErrorM, 500000 * Math.tan((0.6 * Math.PI) / 180), 1e-3);
    expect(status(sized(), 'adcs.pointing_error <= 1 deg').s).toBe('pass');
    expect(status(sized(), 'adcs.pointing_error <= 0.5 deg').s).toBe('fail');
  });
  test('an empty source, no sources and a bare number are not a pass', () => {
    const P = FULL.pointing!;
    const w = (x: Partial<typeof P>) => status(sized({ ...FULL, pointing: { ...P, ...x } }), 'adcs.pointing_error <= 90 deg');
    expect(w({ sources: [] }).s).toBe('error');
    expect(w({ sources: [...P.sources, { id: 'e', name: 'Thermal', group: 'thermal', kind: 'bias' }] })).toMatchObject({ s: 'error', m: expect.stringMatching(/Thermal/) });
    expect(w({ sources: [{ ...P.sources[0], value: '0.3' }] }).s).toBe('error');
  });
});

test('summary for other pages: mm per axis, percent unplaced, symmetric matrix, null on errors', () => {
  const p = mk([comp('a', '3 kg', { ...cube('100 mm'), placements: [at('12 mm', '-4 mm', '30 mm')] }), comp('b', '1 kg')], { centre: { x: '2 mm' } });
  const m = massPropertiesSummary(run(p))!;
  near(m.cgOffsetMm!.x, 10); near(m.cgOffsetMm!.y, -4); near(m.cgOffsetMm!.z, 30); near(m.unplacedPct, 25);
  expect([m.cgFinal, m.inertiaFinal]).toEqual([false, false]);
  near(m.inertiaKgM2![1][1], 0.005);
  expect(m.inertiaKgM2![0][2]).toBe(m.inertiaKgM2![2][0]);
  expect(massPropertiesSummary(run(mk([comp('a', '1 kg')])))).toBeNull();
  p.components[1].layout!.placements!.push(O);
  expect(massPropertiesSummary(run(p))).toBeNull();
});

describe('names', () => {
  test('a component called adcs keeps its own properties', () => {
    const p = sized();
    p.components.push(comp('adcs', '0.5 kg', { ...cube('50 mm'), placements: [O] }));
    expect(status(p, 'adcs.mass <= 1 kg').s).toBe('pass');
    expect(status(p, 'adcs.pointing_error <= 1 deg').s).toBe('pass');
  });
  test('unknown result names are errors and list what exists', () => {
    expect(status(sized(), 'cg.wrong < 1 m')).toMatchObject({ s: 'error', m: expect.stringMatching(/cg\.offset_x/) });
  });
  test('available references resolve with units', () => {
    const refs = run(sized()).references.filter((r) => r.group === 'adcs').map((r) => r.ref);
    for (const r of ['cg.offset_x', 'inertia.max', 'adcs.wheel_momentum_required', 'adcs.ground_error', 'adcs.detumble_time']) expect(refs).toContain(r);
  });
});
