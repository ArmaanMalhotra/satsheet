/**
 * Messy real-world budget sheets. In every case the expected total is what a person reading the sheet would
 * write down; the danger is a plausible total that is wrong by a factor of 2 or 1000.
 */
import { describe, expect, it } from 'vitest';
import type { Project } from '../model/types';
import { listSamples } from '../samples';
import { importComponentsFromRows, type Cell } from './import';
import { evaluateProject } from './index';

function imp(rows: Cell[][]) {
  const p: Project = listSamples()[0].build();
  p.components = p.components.filter((c) => c.parentId === null);
  p.requirements = [];
  const r = importComponentsFromRows(rows, p);
  const ev = evaluateProject({ ...p, components: [...p.components, ...r.components] }, {});
  const pw = ev.components[p.components[0].id].props.power.totalCbeByMode!;
  return { kg: ev.mass.totalCbe, w: (m: string) => pw[`m_${m}`], r, warn: r.warnings.join('\n') };
}

describe('decimal commas and thousands separators', () => {
  it('"0,310" kg is 310 g, not 310 kg; "1,250" in the same sheet is 1.25 kg', () => {
    const x = imp([['Bauteil name', 'Masse [kg]'], ['A', '0,310'], ['B', '1,250']]);
    expect(x.kg).toBeCloseTo(1.56, 9);
    expect(x.warn).toMatch(/decimal comma/);
  });
  it('"1.250" and "1.234,5" are thousands in a decimal-comma sheet', () => {
    const x = imp([['Component', 'Mass [g]'], ['A', '1.250'], ['B', '310,5'], ['C', '1.234,5']]);
    expect(x.kg).toBeCloseTo(1.25 + 0.3105 + 1.2345, 9);
  });
  it('English sheets are unchanged', () => {
    const x = imp([['Component', 'Mass [g]'], ['A', '1,250'], ['B', '310.5'], ['C', '1,234.5']]);
    expect(x.kg).toBeCloseTo(1.25 + 0.3105 + 1.2345, 9);
    expect(x.warn).toBe('');
  });
  it('"1,250" with nothing else to go by is read as 1250 and flagged', () => {
    const x = imp([['Component', 'Mass [g]'], ['A', '1,250'], ['B', 310]]);
    expect(x.kg).toBeCloseTo(1.56, 9);
    expect(x.warn).toMatch(/"1,250".*1250.*decimal comma/);
  });
});

describe('ranges are not subtractions', () => {
  it('"100-120" g is flagged and left out, not imported as −20 g', () => {
    const x = imp([['Component', 'Mass [g]'], ['A', '100-120'], ['B', '50 g – 60 g'], ['C', '10 20'], ['D', 300], ['E', '=320-20'], ['F', '1e-3 kg']]);
    expect(x.kg).toBeCloseTo(0.3 + 0.3 + 0.001, 9);
    expect(x.warn).toMatch(/"A".*range/);
    expect(x.warn).toMatch(/"B".*range/);
    expect(x.warn).toMatch(/"C".*not a number/);
  });
});

describe('units in headers', () => {
  // 310 g in every sheet. Losing the "g" makes it 310 kg.
  it.each([['Mass (g/unit)'], ['Mass [g each]'], ['Mass (g, CBE)'], ['Mass g CBE'], ['Mass (gm)'], ['Mass in g per unit'], ['MASS (G)'], ['Mass w/o margin [g]']])('%s', (h) => {
    const x = imp([['Component', 'Qty', h], ['A', 1, 310]]);
    expect(x.kg).toBeCloseTo(0.31, 9);
    expect(x.warn).toBe('');
  });
  it('ounces: 10 oz = 283.5 g (1 lb = 0.45359237 kg exactly; 1 oz = lb/16)', () => {
    expect(imp([['Component', 'Mass (oz)'], ['A', 10]]).kg).toBeCloseTo(0.28349523125, 9);
  });
  it('all-caps "POWER (MW)" is milliwatts: no spacecraft unit draws megawatts', () => {
    const x = imp([['COMPONENT', 'NOMINAL POWER (MW)', 'SAFE POWER (KW)'], ['A', 450, '20 MW']]);
    expect(x.w('nominal')).toBeCloseTo(0.45, 9);
    expect(x.w('safe')).toBeCloseTo(0.02, 9);
  });
  it('"Mass w/ margin" is still ignored, and "w/" is not watts', () => {
    const x = imp([['Component', 'Mass [g]', 'Mass w/ margin [g]'], ['A', 310, 372]]);
    expect(x.kg).toBeCloseTo(0.31, 9);
  });
});

describe('two-row and merged headers', () => {
  it('units on their own row below the header', () => {
    const x = imp([['Component', 'Qty', 'Mass', 'Power'], [null, '[-]', '[g]', '[mW]'], ['A', 1, 310, 450]]);
    expect(x.kg).toBeCloseTo(0.31, 9);
    expect(x.w('nominal')).toBeCloseTo(0.45, 9);
    expect(x.r.components.map((c) => c.name)).toEqual(['A']);
  });
  it('bare units, with "Unit" in the name column', () => {
    expect(imp([['Component', 'Mass'], ['Units', 'g'], ['A', 310]]).kg).toBeCloseTo(0.31, 9);
  });
  it('merged "Power" cell over the mode columns (merged cells arrive as one value and blanks)', () => {
    const x = imp([['Component', 'Mass', 'Power', null], [null, '[g]', 'Nominal [mW]', 'Safe [mW]'], ['A', 310, 100, 50]]);
    expect(x.kg).toBeCloseTo(0.31, 9);
    expect(x.w('nominal')).toBeCloseTo(0.1, 9);
    expect(x.w('safe')).toBeCloseTo(0.05, 9);
    expect(x.w('payload')).toBe(0);
  });
  it('group titles above the real header row', () => {
    const x = imp([[null, null, 'Mass', null, 'Power', null], ['Component', 'Qty', 'CBE [g]', 'Margin [%]', 'Nominal [W]', 'Safe [W]'], ['A', 2, 310, 20, 1, 0.5]]);
    expect(x.kg).toBeCloseTo(0.62, 9);
    expect(x.w('nominal')).toBeCloseTo(2, 9);
  });
  it('a first data row of text only is not swallowed as a header', () => {
    const x = imp([['Subsystem', 'Component', 'Mass [g]'], ['EPS', null, null], [null, 'Battery', 310]]);
    expect(x.r.components.map((c) => c.name)).toEqual(['EPS', 'Battery']);
    expect(x.kg).toBeCloseTo(0.31, 9);
  });
});

describe('totals and subtotals are not counted twice', () => {
  it('"Dry mass", "Contingency", "Launch mass" rows are totals, not hardware', () => {
    const x = imp([['Component', 'Mass [g]'], ['A', 310], ['B', 100], ['Dry mass', 410], ['Contingency (20 %)', 82], ['Launch mass', 492], ['Mass limit', 4000], ['Reserve battery', 50]]);
    expect(x.r.components.map((c) => c.name)).toEqual(['A', 'B', 'Reserve battery']);
    expect(x.kg).toBeCloseTo(0.46, 9);
  });
  it('hardware whose name merely starts like a total is kept', () => {
    const names = ['Max power point tracker', 'Launch power inhibit switch', 'Power distribution unit', 'Mass memory', 'Proof mass'];
    expect(imp([['Component', 'Mass [g]'], ...names.map((n, i) => [n, 10 + i])]).r.components.map((c) => c.name)).toEqual(names);
  });
  it('unindented subsystem rows that carry the subtotal of the rows below: 860 g, not 1720 g', () => {
    const x = imp([['Component', 'Mass [g]'], ['EPS', 560], ['Battery', 310], ['Solar', 250], ['ADCS', 300], ['Wheel', 200], ['MTQ', 100]]);
    expect(x.kg).toBeCloseTo(0.86, 9);
    expect(x.r.mapping['(hierarchy)']).toBe('subtotal rows');
  });
  it('a single suspicious row is kept but flagged (it may be a coincidence)', () => {
    const x = imp([['Component', 'Mass [g]'], ['Frame', 123], ['EPS', 560], ['Battery', 310], ['Solar', 250], ['Camera', 77]]);
    expect(x.kg).toBeCloseTo(1.32, 9);
    expect(x.warn).toMatch(/"EPS".*sum of the 2 rows below/);
  });
  it('NASA-style WBS "1.0" is the parent of "1.1"', () => {
    const x = imp([['WBS', 'Component', 'Mass [g]'], ['1.0', 'EPS', 560], ['1.1', 'Battery', 310], ['1.2', 'Solar', 250], ['2.0', 'ADCS', 300], ['2.1', 'Wheel', 200], ['2.2', 'MTQ', 100]]);
    expect(x.kg).toBeCloseTo(0.86, 9);
  });
  it('a child written as "2*150 g" counts when testing for a subtotal', () => {
    const x = imp([['WBS', 'Component', 'Mass [g]'], ['1', 'EPS', 610], ['1.1', 'Battery', 310], ['1.2', 'Solar', '2*150 g']]);
    expect(x.kg).toBeCloseTo(0.61, 9);
  });
});

describe('the sheet total is used as a cross-check', () => {
  it('Mass column already includes quantity: 0.5 kg in the sheet, 1.7 kg imported → says so', () => {
    const x = imp([['Component', 'Qty', 'Mass [g]'], ['A', 4, 400], ['B', 1, 100], ['Total', null, 500]]);
    expect(x.warn).toMatch(/total.*0\.5 kg.*1\.7 kg.*already include the quantity/i);
  });
  it('a total in the wrong unit or with a missing row is reported', () => {
    const x = imp([['Component', 'Mass [g]'], ['A', 400], ['B', 'about 100'], ['TOTAL', 500]]);
    expect(x.warn).toMatch(/0\.5 kg.*0\.4 kg/);
  });
  it('silent when it agrees, also when a second total includes margin', () => {
    const x = imp([['Component', 'Qty', 'Mass [g]'], ['A', 4, 100], ['B', 1, 100], ['Total', null, 500], ['Total with margin', null, 600]]);
    expect(x.warn).not.toMatch(/does not match/);
  });
});
