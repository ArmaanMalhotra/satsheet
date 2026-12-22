import { describe, expect, test } from 'vitest';
import type { Component, Project, Requirement } from '../model/types';
import { createBlankProject } from '../samples';
import { evaluateExpression, evaluateProject, listMarginPolicies, slugify } from '.';
import { fakeLinks, fakeOrbit } from './__tests__/fixtures';

const close = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));

function comp(id: string, parentId: string, slug: string, values: Component['values'], extra: Partial<Component> = {}): Component {
  return { id, parentId, name: slug, slug, quantity: 1, maturity: 'measured', sort: 0, values, ...extra };
}

/** Project: root → eps → {battery, panel ×2}, obc; four modes. Policy none, no system margin unless set. */
function base(): Project {
  const p = createBlankProject();
  p.marginPolicy = 'none';
  p.systemMarginPct = 0;
  p.modes = [
    { id: 'm_safe', slug: 'safe', name: 'Safe', duty: { kind: 'none' } },
    { id: 'm_nom', slug: 'nominal', name: 'Nominal', duty: { kind: 'remainder' } },
  ];
  p.components.push(
    comp('c_eps', 'c_spacecraft', 'eps', {}),
    comp('c_bat', 'c_eps', 'battery', { mass: { expr: '310 g' }, power: { expr: '0.1 W' } }, { sort: 1 }),
    comp('c_pan', 'c_eps', 'panel', { mass: { expr: '0.15 kg' } }, { quantity: 2, sort: 2 }),
    comp('c_obc', 'c_spacecraft', 'obc', { mass: { expr: '60 g' }, power: { byMode: { m_safe: '0.3 W', m_nom: '0.5 W' } }, data_rate: { byMode: { m_nom: '1 kbit/s' } } }),
  );
  return p;
}
const ext = (p: Project) => ({ orbit: fakeOrbit(), links: fakeLinks(p) });

describe('roll-ups', () => {
  test('sum with quantity', () => {
    const p = base();
    const ev = evaluateProject(p, ext(p));
    expect(ev.errors).toEqual([]);
    close(ev.components.c_pan.props.mass.totalCbe, 0.3);
    close(ev.components.c_eps.props.mass.totalCbe, 0.61);
    close(ev.mass.totalCbe, 0.67);
    expect(ev.components.c_pan.props.mass.ownCbe).toBeCloseTo(0.15, 12);
    expect(ev.components.c_eps.props.mass.ownCbe).toBeNull();
  });
  test('quantity multiplies own value and children', () => {
    const p = base();
    p.components.find((c) => c.id === 'c_eps')!.quantity = 2;
    p.components.find((c) => c.id === 'c_eps')!.values = { mass: { expr: '10 g' } };
    const ev = evaluateProject(p, ext(p));
    close(ev.components.c_eps.props.mass.totalCbe, 2 * (0.01 + 0.31 + 0.3));
  });
  test('mode fallback: byMode missing → expr → 0', () => {
    const p = base();
    const ev = evaluateProject(p, ext(p));
    const bat = ev.components.c_bat.props.power;
    expect(bat.ownCbeByMode).toEqual({ m_safe: 0.1, m_nom: 0.1 });
    const obc = ev.components.c_obc.props.data_rate;
    expect(obc.ownCbeByMode!.m_safe).toBeNull();
    expect(obc.totalCbeByMode!.m_safe).toBe(0);
    close(ev.components.c_spacecraft.props.power.totalCbeByMode!.m_nom, 0.6);
    close(ev.components.c_spacecraft.props.power.totalCbeByMode!.m_safe, 0.4);
    close(ev.components.c_spacecraft.props.power.totalCbe, 0.6); // max over modes
  });
  test("'max' aggregation", () => {
    const p = base();
    p.properties.push({ key: 'temp_max', label: 'Max temp', unit: 'K', displayUnit: 'K', modeDependent: false, applyMargin: false, aggregation: 'max' });
    p.components.find((c) => c.id === 'c_bat')!.values.temp_max = { expr: '318 K' };
    p.components.find((c) => c.id === 'c_obc')!.values.temp_max = { expr: '358 K' };
    const ev = evaluateProject(p, ext(p));
    close(ev.components.c_spacecraft.props.temp_max.totalCbe, 358);
  });
  test('plain 0 is accepted for any property; other unitless numbers are errors', () => {
    const p = base();
    p.components.find((c) => c.id === 'c_bat')!.values.mass = { expr: '0' };
    expect(evaluateProject(p, ext(p)).errors).toEqual([]);
    p.components.find((c) => c.id === 'c_bat')!.values.mass = { expr: '0.31' };
    const ev = evaluateProject(p, ext(p));
    expect(ev.errors[0].message).toMatch(/Missing unit/);
    expect(ev.components.c_bat.props.mass.error).toMatch(/Missing unit/);
  });
  test('wrong dimension for a property is an error', () => {
    const p = base();
    p.components.find((c) => c.id === 'c_bat')!.values.mass = { expr: '2 W' };
    const ev = evaluateProject(p, ext(p));
    expect(ev.errors[0].message).toMatch(/Mass must be mass \(kg\), got power \(W\)/);
  });
});

describe('margins', () => {
  test('policy margins by maturity, override per entry, effective margin', () => {
    const p = base();
    p.marginPolicy = 'esa-sre-pa';
    const bat = p.components.find((c) => c.id === 'c_bat')!;
    bat.maturity = 'cots'; // 5 %
    const pan = p.components.find((c) => c.id === 'c_pan')!;
    pan.maturity = 'new'; // 20 %
    const obc = p.components.find((c) => c.id === 'c_obc')!;
    obc.values.mass = { expr: '60 g', marginPct: 50 };
    const ev = evaluateProject(p, ext(p));
    expect(ev.components.c_bat.props.mass.marginPct).toBe(5);
    expect(ev.components.c_obc.props.mass.marginPct).toBe(50);
    const mev = 0.31 * 1.05 + 0.3 * 1.2 + 0.06 * 1.5;
    close(ev.mass.totalMev, mev);
    const row = ev.mass.rows.find((r) => r.componentId === 'c_spacecraft')!;
    close(row.marginPct, (mev / 0.67 - 1) * 100);
    const r = evaluateExpression('spacecraft.mass.margin', p, ext(p));
    expect('si' in r && Math.abs(r.si - (mev / 0.67 - 1)) < 1e-12).toBe(true);
  });
  test('no margin on properties with applyMargin false (data rate)', () => {
    const p = base();
    p.marginPolicy = 'cubesat-simple';
    const ev = evaluateProject(p, ext(p));
    expect(ev.components.c_obc.props.data_rate.marginPct).toBe(0);
    close(ev.components.c_obc.props.data_rate.totalMevByMode!.m_nom, 1000);
  });
  test('system margin on mass and power loads', () => {
    const p = base();
    p.systemMarginPct = 20;
    const ev = evaluateProject(p, ext(p));
    close(ev.mass.totalWithSystemMargin, 0.67 * 1.2);
    close(ev.mass.effectiveMarginPct, 20);
    const nom = ev.power.perMode.find((m) => m.modeId === 'm_nom')!;
    close(nom.loadWithSystemMarginW, 0.6 * 1.2);
    const r = evaluateExpression('system.mass.total', p, ext(p));
    expect('si' in r && Math.abs(r.si - 0.804) < 1e-12).toBe(true);
    const r2 = evaluateExpression('system.power.nominal.total', p, ext(p));
    expect('si' in r2 && Math.abs(r2.si - 0.72) < 1e-12).toBe(true);
  });
  test('policy tables are complete and cited', () => {
    for (const pol of listMarginPolicies()) {
      expect(Object.keys(pol.table).sort()).toEqual(['cots', 'estimate', 'measured', 'modified', 'new']);
      expect(pol.source.length).toBeGreaterThan(10);
      expect(pol.denominator.length).toBeGreaterThan(0);
    }
    const esa = listMarginPolicies().find((p) => p.id === 'esa-sre-pa')!;
    expect(esa.table).toMatchObject({ cots: 5, modified: 10, new: 20 });
  });
});

describe('references & parameters', () => {
  test('parameters can reference components and each other', () => {
    const p = base();
    p.parameters = [
      { id: 'p1', slug: 'max_mass', name: 'Max', expr: '1 kg' },
      { id: 'p2', slug: 'headroom', name: 'Headroom', expr: 'max_mass - spacecraft.mass' },
      { id: 'p3', slug: 'obc_energy', name: 'E', expr: 'obc.power.nominal * 1 h' },
    ];
    const ev = evaluateProject(p, ext(p));
    expect(ev.errors).toEqual([]);
    close(ev.params.p2.si, 0.33);
    expect(ev.params.p2.unit).toBe('kg');
    close(ev.params.p3.si, 1800);
    expect(ev.params.p3.unit).toBe('J');
    expect(ev.params.p1.displayUnit).toBe('kg');
  });
  test('component value referencing a parameter and another component', () => {
    const p = base();
    p.parameters = [{ id: 'p1', slug: 'harness_frac', name: 'h', expr: '5 %' }];
    p.components.push(comp('c_h', 'c_spacecraft', 'harness', { mass: { expr: 'harness_frac * eps.mass' } }));
    const ev = evaluateProject(p, ext(p));
    expect(ev.errors).toEqual([]);
    close(ev.components.c_h.props.mass.totalCbe, 0.05 * 0.61);
  });
  test.each([
    ['battery', /is a component/],
    ['battery.volume', /Unknown property "volume"/],
    ['obc.power', /mode-dependent/],
    ['obc.power.mev', /mode-dependent/],
    ['obc.power.cruise', /Unknown mode "cruise"/],
    ['battery.mass.foo', /Unknown field "foo"/],
    ['battery.mass.mev.x', /Too many parts/],
    ['nothing.mass', /no component "nothing"/],
    ['orbit.foo', /Unknown orbit value/],
    ['power.foo', /Unknown power value/],
    ['data.foo', /Unknown data value/],
    ['link.nope.margin', /Unknown link/],
  ])('bad ref %s', (src, re) => {
    const p = base();
    const r = evaluateExpression(src, p, ext(p));
    expect('error' in r && r.error).toMatch(re);
  });
  test('orbit refs carry SI units', () => {
    const p = base();
    const per = evaluateExpression('orbit.period', p, ext(p));
    expect(per).toMatchObject({ unit: 's', displayUnit: 'min' });
    expect('si' in per && Math.abs(per.si - 94.6 * 60) < 1e-9).toBe(true);
    const inc = evaluateExpression('orbit.inclination', p, ext(p));
    expect('si' in inc && Math.abs(inc.si - (51.6 * Math.PI) / 180) < 1e-12).toBe(true);
    const alt = evaluateExpression('orbit.altitude', p, ext(p));
    expect('si' in alt && alt.si).toBe(500000);
  });
  test('orbit refs error when no orbit results', () => {
    const p = base();
    const r = evaluateExpression('orbit.period', p, {});
    expect('error' in r && r.error).toMatch(/not available/);
  });
  test('link refs', () => {
    const p = base();
    p.links = [{ ...createLink(), id: 'l1', slug: 'uhf' }];
    expect(evaluateExpression('link.uhf.margin', p, { links: fakeLinks(p, 4.2) })).toMatchObject({ si: 4.2, unit: '' });
    expect(evaluateExpression('link.uhf.slant_range', p, { links: fakeLinks(p) })).toMatchObject({ si: 1.7e6, unit: 'm' });
    const r = evaluateExpression('link.uhf.margin', p, {});
    expect('error' in r && r.error).toMatch(/not been computed/);
  });
  test('references list covers params, components, system, orbit, power, data, link', () => {
    const p = base();
    p.parameters = [{ id: 'p1', slug: 'max_mass', name: 'Max', expr: '1 kg' }];
    p.links = [{ ...createLink(), id: 'l1', slug: 'uhf' }];
    const ev = evaluateProject(p, ext(p));
    const names = new Set(ev.references.map((r) => r.ref));
    for (const r of ['max_mass', 'battery.mass', 'battery.mass.mev', 'battery.mass.own', 'obc.power.nominal', 'obc.power.safe.mev', 'system.mass.total', 'system.power.nominal.total', 'orbit.period', 'power.margin', 'power.nominal.load', 'data.margin', 'link.uhf.margin']) {
      expect(names.has(r), r).toBe(true);
    }
    // every listed ref evaluates to the listed value
    for (const r of ev.references) {
      const x = evaluateExpression(r.ref, p, ext(p));
      expect('si' in x, r.ref).toBe(true);
      if ('si' in x) close(x.si, r.si, 1e-9);
    }
  });
});

function createLink() {
  return {
    name: 'UHF', direction: 'downlink' as const, frequencyMHz: 435, dataRateBps: 9600, txPowerW: 1, txLineLossDb: 0.5, txAntennaGainDbi: 0,
    txPointingLossDb: 0, polarizationLossDb: 3, ionosphericLossDb: 0.5, rainLossDb: 0, rxAntennaGainDbi: 14, rxLineLossDb: 1,
    rxPointingLossDb: 0.5, systemNoiseTempK: 500, requiredEbN0Db: 9.6, implementationLossDb: 1, elevationDeg: 10,
  };
}

describe('cycles and error propagation', () => {
  test('parameter cycle reports the path', () => {
    const p = base();
    p.parameters = [
      { id: 'p1', slug: 'a', name: 'a', expr: 'b + 1' },
      { id: 'p2', slug: 'b', name: 'b', expr: 'c * 2' },
      { id: 'p3', slug: 'c', name: 'c', expr: 'a' },
      { id: 'p4', slug: 'd', name: 'd', expr: 'a + 1' },
    ];
    const ev = evaluateProject(p, ext(p));
    const cyc = ev.errors.filter((e) => /Circular reference/.test(e.message));
    expect(cyc).toHaveLength(1);
    expect(cyc[0].message).toMatch(/a → b → c → a/);
    expect(ev.params.p1.error).toMatch(/Circular/);
    expect(ev.params.p3.error).toMatch(/Circular/);
    expect(ev.params.p4.error).toMatch(/circular|Circular/);
    // d is not itself part of the cycle → no separate origin error for it
    expect(ev.errors.find((e) => e.where === 'Parameter d')).toBeUndefined();
  });
  test('self reference', () => {
    const p = base();
    p.parameters = [{ id: 'p1', slug: 'a', name: 'a', expr: 'a + 1' }];
    const ev = evaluateProject(p, ext(p));
    expect(ev.errors[0].message).toMatch(/a → a/);
  });
  test('cycle through a roll-up (child references its ancestor total)', () => {
    const p = base();
    p.components.find((c) => c.id === 'c_bat')!.values.mass = { expr: 'spacecraft.mass * 10 %' };
    const ev = evaluateProject(p, ext(p));
    expect(ev.errors.some((e) => /Circular reference/.test(e.message) && /spacecraft\.mass/.test(e.message))).toBe(true);
  });
  test('cycle through the power budget', () => {
    const p = base();
    p.parameters = [{ id: 'p1', slug: 'gen', name: 'g', expr: 'power.avg_load * 2' }];
    p.power.sunlitGenerationW = 'gen';
    const ev = evaluateProject(p, ext(p));
    expect(ev.errors.some((e) => /Circular reference/.test(e.message))).toBe(true);
    expect(ev.power.warnings.join(' ')).toMatch(/could not be computed|Circular/);
  });
  test('an error in a child makes references to ancestor totals errors, but the partial sum is shown', () => {
    const p = base();
    p.components.find((c) => c.id === 'c_pan')!.values.mass = { expr: '0.15 kgg' };
    p.requirements = [req('r1', 'spacecraft.mass', '<=', '4 kg')];
    const ev = evaluateProject(p, ext(p));
    expect(ev.errors).toHaveLength(1);
    expect(ev.errors[0].message).toMatch(/Unknown unit "kgg"/);
    close(ev.mass.totalCbe, 0.37);
    expect(ev.requirements.r1.status).toBe('error');
    expect(ev.requirements.r1.message).toMatch(/incomplete/);
  });
  test('structural errors: duplicate & reserved slugs, two roots, orphan', () => {
    const p = base();
    p.parameters = [
      { id: 'p1', slug: 'battery', name: 'dup', expr: '1' },
      { id: 'p2', slug: 'power', name: 'reserved', expr: '1' },
    ];
    p.components.push(comp('c_root2', null as unknown as string, 'root2', {}));
    p.components.push(comp('c_orphan', 'c_missing', 'orphan', { mass: { expr: '1 kg' } }));
    p.modes.push({ id: 'm_bad', slug: 'margin', name: 'Bad', duty: { kind: 'none' } });
    const ev = evaluateProject(p, ext(p));
    const msgs = ev.errors.map((e) => e.message).join('\n');
    expect(msgs).toMatch(/already used/);
    expect(msgs).toMatch(/reserved word/);
    expect(msgs).toMatch(/2 root components/);
    expect(msgs).toMatch(/Not connected to the root/);
    expect(msgs).toMatch(/"margin" is a reserved word/);
  });
});

function req(id: string, left: string, op: '<=' | '<' | '>=' | '>' | '==', right: string, warnBandPct?: number, text = ''): Requirement {
  return { id, identifier: id.toUpperCase(), title: id, text, status: 'approved', verification: ['auto'], check: { left, op, right, ...(warnBandPct !== undefined ? { warnBandPct } : {}) } };
}

describe('requirements', () => {
  const run = (r: Requirement[]) => {
    const p = base(); // total mass 0.67 kg
    p.parameters = [{ id: 'p1', slug: 'max_mass', name: 'Max', expr: '0.7 kg' }];
    p.requirements = r;
    return evaluateProject(p, ext(p)).requirements;
  };
  test('pass / warn / fail / error / unchecked', () => {
    const res = run([
      req('a', 'spacecraft.mass', '<=', '1 kg'),
      req('b', 'spacecraft.mass', '<=', 'max_mass'), // 4.3 % headroom → warn
      req('c', 'spacecraft.mass', '<=', '600 g'),
      req('d', 'spacecraft.mass', '<=', '1 W'),
      { id: 'e', identifier: 'E', title: 'e', text: 'no check', status: 'draft', verification: ['test'] },
      req('f', 'spacecraft.mass', '>=', '500 g'),
      req('g', 'spacecraft.mass', '<=', 'max_mass', 1), // narrower band → pass
      req('h', 'spacecraft.mass', '==', '670 g'),
      req('i', 'power.energy_balance', '>=', '0'),
    ]);
    expect(res.a.status).toBe('pass');
    close(res.a.marginPct!, 33);
    expect(res.b.status).toBe('warn');
    expect(res.c.status).toBe('fail');
    close(res.c.marginPct!, ((0.6 - 0.67) / 0.6) * 100);
    expect(res.d.status).toBe('error');
    expect(res.d.message).toMatch(/Cannot compare mass/);
    expect(res.e.status).toBe('unchecked');
    expect(res.f.status).toBe('pass');
    close(res.f.marginPct!, 34);
    expect(res.g.status).toBe('pass');
    expect(res.h.status).toBe('pass');
    expect(res.i.status).toBe('pass');
    expect(res.a.unit).toBe('kg');
    close(res.a.left!, 0.67);
    close(res.a.right!, 1);
  });
  test('boundary: equal values pass <= and fail <', () => {
    const res = run([req('a', '0.1 kg + 0.2 kg', '<=', '0.3 kg'), req('b', '0.3 kg', '<', '0.3 kg')]);
    expect(res.a.status).not.toBe('fail');
    expect(res.b.status).toBe('fail');
  });
  test('rendered text with live values', () => {
    const p = base();
    p.parameters = [{ id: 'p1', slug: 'max_mass', name: 'Max', expr: '4 kg' }, { id: 'p2', slug: 'dod', name: 'd', expr: '30 %' }];
    p.requirements = [{ id: 'r', identifier: 'R', title: 't', status: 'draft', verification: [], text: 'Mass {{spacecraft.mass}} ≤ {{max_mass}}; DoD {{dod}}; {{to(spacecraft.mass, "kg")}}; {{nope}}; {{orbit.period}}' }];
    const ev = evaluateProject(p, ext(p));
    expect(ev.requirements.r.renderedText).toBe('Mass 0.67 kg ≤ 4 kg; DoD 30 %; 0.67 kg; ⟨error⟩; 94.6 min');
  });
});

describe('slugify', () => {
  test('basic', () => {
    expect(slugify('Battery Pack', [])).toBe('battery_pack');
    expect(slugify('  UHF  Transceiver (1 W)!', [])).toBe('uhf_transceiver_1_w');
    expect(slugify('Ångström sensor', [])).toBe('angstrom_sensor');
    expect(slugify('3U structure', [])).toBe('x_3u_structure');
    expect(slugify('', [])).toBe('item');
    expect(slugify('***', [])).toBe('item');
  });
  test('unique and avoids reserved words', () => {
    expect(slugify('Battery', ['battery'])).toBe('battery_2');
    expect(slugify('Battery', ['battery', 'battery_2'])).toBe('battery_3');
    expect(slugify('Power', [])).toBe('power_2');
    expect(slugify('System', [])).toBe('system_2');
    expect(slugify('Margin', [])).toBe('margin_2');
  });
  test('result is always a valid slug', () => {
    for (const s of ['a', 'A-B', '9', '__x__', 'élan vital', 'link', 'data']) expect(slugify(s, [])).toMatch(/^[a-z][a-z0-9_]*$/);
  });
});
