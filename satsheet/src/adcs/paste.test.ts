import { describe, expect, test } from 'vitest';
import { cellToExpr, looksNamed, parseBlock, parseLayoutTable, type PasteTarget } from './paste';

const T: PasteTarget[] = [
  { id: 'b', name: 'Battery pack', slug: 'battery_pack', units: 1 },
  { id: 'w', name: 'Reaction wheel', slug: 'reaction_wheel', units: 3 },
  { id: 'p1', name: 'Panel', slug: 'panel', units: 1 },
  { id: 'p2', name: 'Panel', slug: 'panel_2', units: 1 },
];

describe('layout table paste', () => {
  test('header with units, sizes, ignored columns', () => {
    const r = parseLayoutTable('Component\tMass (g)\tX [cm]\tY [cm]\tZ [cm]\tSize X (mm)\tSize Y (mm)\tSize Z (mm)\tShape\nBattery Pack\t320\t1.5\t0\t-3\t90\t90\t25\tbox', T);
    expect(r.problems).toEqual([]);
    expect(r.ignoredColumns).toEqual(['Mass (g)']);
    expect(r.rows).toEqual([{ componentId: 'b', name: 'Battery pack', unit: 0, position: { x: '1.5 cm', y: '0 cm', z: '-3 cm' }, size: { x: '90 mm', y: '90 mm', z: '25 mm' }, shape: 'box' }]);
  });
  test('no header: name, X, Y, Z in mm; repeated names fill unit after unit', () => {
    const r = parseLayoutTable('reaction_wheel\t1\t2\t3\nReaction wheel\t4\t5\t6\nReaction wheel #3\t7 cm\t8\t9\tcylinder z\n', T);
    expect(r.problems).toEqual([]);
    expect(r.rows.map((x) => [x.unit, x.position!.x, x.shape])).toEqual([[0, '1 mm', undefined], [1, '4 mm', undefined], [2, '7 cm', 'cyl-z']]);
  });
  test('CAD style: empty name header, x bar', () => {
    const r = parseLayoutTable('\tXcg (m)\tYcg (m)\tZcg (m)\nBattery pack\t0.01\t0\t0', T);
    expect(r.rows[0].position).toEqual({ x: '0.01 m', y: '0 m', z: '0 m' });
  });
  test.each([
    ['Antenna\t1\t2\t3', /no component with this name/],
    ['Panel\t1\t2\t3', /2 components have this name/],
    ['Battery pack\t1\t2', /all needed/],
    ['Battery pack #2\t1\t2\t3', /one position only/],
    ['Battery pack\t1,250\t2\t3', /thousands or a decimal comma/],
    ['Battery pack\t1\t2\t3\t4\t5\t6\t7', /header row/],
    ['\t1\t2\t3', /no component name/],
  ])('reports %j', (t, re) => {
    const r = parseLayoutTable(t, T);
    expect(r.rows).toEqual([]);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0].reason).toMatch(re);
  });
  test('more rows than units are reported', () => {
    const r = parseLayoutTable(Array.from({ length: 4 }, () => 'Reaction wheel\t1\t1\t1').join('\n'), T);
    expect(r.rows).toHaveLength(3);
    expect(r.problems[0]).toMatchObject({ line: 4, reason: 'this component has 3 units only' });
  });
});

describe('cells and blocks', () => {
  test('numbers', () => {
    expect(cellToExpr('12.5', 'mm')).toBe('12.5 mm');
    expect(cellToExpr('0,125', 'm')).toBe('0.125 m');
    expect(cellToExpr('\u22123'.replace('\u2212', '-'), 'mm')).toBe('-3 mm');
    expect(cellToExpr('12 cm', 'mm')).toBe('12 cm');
    expect(cellToExpr('—', 'mm')).toBeNull();
    expect(() => cellToExpr('1,250', 'mm')).toThrow();
  });
  test('block keeps blanks and ignores the trailing newline', () => {
    expect(parseBlock('1\t\t3\n4\t5\t6\n')).toEqual([['1 mm', null, '3 mm'], ['4 mm', '5 mm', '6 mm']]);
    expect(looksNamed('1\t2\t3')).toBe(false);
    expect(looksNamed('Battery\t1\t2\t3')).toBe(true);
  });
});

describe('units written out in the header', () => {
  const x = (h: string) => parseLayoutTable(`Component\tX ${h}\tY ${h}\tZ ${h}\nBattery pack\t1\t2\t-3`, T);
  test.each([['(inch)', '25.4 mm', '-76.2 mm'], ['[inches]', '25.4 mm', '-76.2 mm'], ['(in)', '25.4 mm', '-76.2 mm'], ['[meters]', '1 m', '-3 m'], ['(metres)', '1 m', '-3 m'], ['(ft)', '304.8 mm', '-914.4 mm'], ['(millimetres)', '1 mm', '-3 mm']])('%s', (h, a, c) => {
    const r = x(h);
    expect([r.problems, r.rows[0].position!.x, r.rows[0].position!.z]).toEqual([[], a, c]);
  });
  test('an unknown unit stops the paste instead of being read as mm', () => {
    const r = x('(mil)');
    expect([r.rows, r.problems[0].reason]).toEqual([[], expect.stringContaining('"mil" is not known')]);
  });
});

describe('headers with more than a unit', () => {
  const x = (...h: string[]) => parseLayoutTable(`Component\t${h.join('\t')}\nBattery pack\t1\t2\t-3\t9`, T);
  test.each([
    [['X (body) [cm]', 'Y (body) [cm]', 'Z (body) [cm]'], '1 cm'],
    [['X [cm] (stowed)', 'Y [cm] (stowed)', 'Z [cm] (stowed)'], '1 cm'],
    [['CG X (mm)', 'CG Y (mm)', 'CG Z (mm)'], '1 mm'],
    [['X (in body frame)', 'Y (in body frame)', 'Z (in body frame)'], '1 mm'],
    [['X (cm)', 'Y', 'Z', 'Height (in)'], '1 cm'],
    ...['X (CG in body frame) [mm]', 'X (relative to CG in body frame) [mm]', 'X (measured in mm)'].map((h): [string[], string] => [[h, 'Y', 'Z'], '1 mm']),
    [['X (CG in m)', 'Y', 'Z'], '1 m'],
    [['X (body frame in cm)', 'Y', 'Z'], '1 cm'],
    [['X (in, body)', 'Y', 'Z'], '25.4 mm'],
    [['X (stowed; in)', 'Y', 'Z'], '25.4 mm'],
    ...['X (CG in)', 'X (stowed in)', 'X (CG, in, stowed)', 'X (body frame, in; stowed)'].map((h): [string[], string] => [[h, 'Y', 'Z'], '25.4 mm']),
    [['X', 'Y', 'Z', 'Mast (m)'], '1 mm'], // another column's unit says nothing about the positions
  ])('%j', (h, want) => {
    const r = x(...h);
    expect([r.problems, r.rows[0]?.position?.x]).toEqual([[], want]);
  });
  test.each(['thou', 'km', 'dm', 'mil', '0.1 mm', '1/10 mm', '10^-3 m', 'mm or in'])('%s is still refused', (u) => expect(x(`X (body) [${u}]`, 'Y', 'Z').problems[0].reason).toContain(`"${u}" is not known`));
});
