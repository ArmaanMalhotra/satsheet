import { describe, expect, it } from 'vitest';
import { importComponentsFromRows } from '../../engine/import';
import { createBlankProject } from '../../samples';
import { parseCsv } from './csv';

describe('parseCsv numbers', () => {
  it('reads dots as thousands separators when a semicolon file uses decimal commas', () => {
    expect(parseCsv('Name;Mass [g]\nTank;1.900,5\nFrame;1.900\nRadio;94,5')).toEqual([
      ['Name', 'Mass [g]'],
      ['Tank', 1900.5],
      ['Frame', 1900],
      ['Radio', 94.5],
    ]);
  });
  it('keeps a decimal point in a semicolon file without decimal commas, and in comma files', () => {
    expect(parseCsv('Name;Mass [kg]\nFrame;1.900')[1]).toEqual(['Frame', 1.9]);
    expect(parseCsv('Name,Mass [kg]\nFrame,1.900')[1]).toEqual(['Frame', 1.9]);
  });
});

describe('decimal commas in pasted (tab-separated) cells', () => {
  const read = (text: string) => importComponentsFromRows(parseCsv(text, false, '\t') as (string | number | null)[][], createBlankProject());
  const mass = (text: string) => read(text).components.map((c) => c.values.mass?.expr);
  it('numbers with a comma or a dot stay text, so nothing is decided too early', () => {
    expect(parseCsv('Name\tMass [g]\tQty\nPanel\t1.310\t2\nRod\t1,250\t3\n', false, '\t').slice(1)).toEqual([['Panel', '1.310', 2], ['Rod', '1,250', 3]]);
  });
  it('one clear decimal comma settles the thousands dots of the sheet', () => {
    expect(mass('Name\tMass [g]\nBattery\t1.310,25\nPanel\t1.310\nRod\t1,250\n')).toEqual(['1310.25 g', '1310 g', '1.25 g']);
    expect(mass('Name\tMass [g]\tPower [W]\nA\t1.310\t1,5\nB\t2.150\t2\n')).toEqual(['1310 g', '2150 g']);
  });
  it('versions, dates and notes do not change how the masses are read', () => {
    expect(mass('Name\tMass [kg]\tNotes\nA\t1.310\t12.03.2026\nB\t2.150\t1.2.345\nC\t0.5\tRev 1,5\n')).toEqual(['1.31 kg', '2.15 kg', '0.5 kg']);
    expect(mass('Name\tMass [g]\tWBS\nA\t1.310,5\t1.1\nB\t2.150\t1.10\n')).toEqual(['1310.5 g', '2150 g']);
  });
  it('columns with different styles decide for themselves', () => {
    expect(mass('Name\tMass [g]\tPower [W]\nA\t1.310\t0.5\nB\t2,5\t1.5\n')).toEqual(['1310 g', '2.5 g']);
  });
  it('a comma-separated file with quoted decimal commas is read the same way', () => {
    const csv = (t: string) => importComponentsFromRows(parseCsv(t) as (string | number | null)[][], createBlankProject()).components.map((c) => c.values.mass?.expr);
    expect(csv('Name,Mass [g]\nBattery,"1.310,25"\nPanel,1.310\n')).toEqual(['1310.25 g', '1310 g']);
    expect(csv('Name,Mass [g],Power [W]\nBattery,1.310,"1,5"\nPanel,2.150,"2,5"\n')).toEqual(['1310 g', '2150 g']);
    expect(csv('Name,Mass [g]\nBattery,"1,310.25"\nPanel,1.310\n')).toEqual(['1310.25 g', '1.31 g']);
  });
  it('quantity, TRL and temperature columns read the text too', () => {
    const r = read('Name\tQty\tMass [g]\tTRL\tMin op temp [°C]\nBolt\t2,000\t1,5\t6.0\t-1.5E+01\nNut\t4\t2,5\t9.0\t-10,5\n');
    expect(r.components.map((c) => [c.quantity, c.maturity, c.thermal?.opMinC])).toEqual([[2, 'modified', -15], [4, 'measured', -10.5]]);
  });
  it('columns that settle their own style cause no false warning', () => {
    expect(read('Name\tMass [g]\tPower [W]\nA\t1.310\t0.5\nB\t2,5\t1.5\nC\t1,250\t1.5\n').warnings.join()).not.toMatch(/was read as/);
  });
  it('without evidence the reading is stated', () => {
    const r = read('Name\tMass [kg]\nA\t1.310\n');
    expect(r.components[0].values.mass?.expr).toBe('1.31 kg');
    expect(r.warnings.join()).toMatch(/"1\.310" was read as 1\.31 \(dot = decimal point\)/);
    expect(read('Name\tMass [kg]\nA\t1.310\nB\t0.5\n').warnings.join()).not.toMatch(/was read as/);
  });
});
