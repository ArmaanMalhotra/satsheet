import { expect, test } from 'vitest';
import { evaluateProject } from '../engine';
import { applyCatalogItem, listCatalog } from '../samples/catalog';
import { listSamples } from '../samples';
import { batteryLinked, linkBattery, linkExistingBattery } from './batteryLink';

const demo = () => listSamples()[0].build();
const cap = (p: ReturnType<typeof demo>) => evaluateProject(p, {}).power.battery.capacityWh;
const item = (wh: number) => listCatalog().find((i) => i.specs?.capacityWh === wh)!;

test('linking keeps every result; a later swap moves capacity and depth of discharge', () => {
  const p = demo();
  const before = evaluateProject(p, {});
  expect(linkExistingBattery(p)).toMatch(/Battery/);
  const after = evaluateProject(p, {});
  expect(after.power.scenario).toEqual(before.power.scenario);
  expect(after.errors).toEqual(before.errors);
  const q = applyCatalogItem(p, 'c_battery', item(77));
  expect(cap(q)).toBeCloseTo(77, 9);
  const byHand = applyCatalogItem(demo(), 'c_battery', item(77)); // same swap, capacity typed on the power page
  byHand.power.batteryCapacityWh = '77 Wh';
  expect(evaluateProject(q, {}).power.scenario).toEqual(evaluateProject(byHand, {}).power.scenario);
  expect(evaluateProject(q, {}).power.scenario.dodPct).toBeLessThan(0.51 * before.power.scenario.dodPct);
});
test('quantities count, and a replaced battery stops counting', () => {
  const p = demo();
  p.components.find((c) => c.id === 'c_battery')!.quantity = 2;
  linkExistingBattery(p);
  expect(cap(p)).toBeCloseTo(38.5, 9);
  linkBattery(p, 'c_battery', '20 Wh');
  expect(cap(p)).toBeCloseTo(40, 9);
  const q = applyCatalogItem(p, 'c_battery', listCatalog().find((i) => i.category === 'cdh')!);
  expect(cap(q)).toBe(0);
});
test('no or several battery parts: nothing is guessed', () => {
  const p = demo();
  p.components.push({ ...p.components.find((c) => c.id === 'c_battery')!, id: 'c_b2', slug: 'battery_2' });
  expect(linkExistingBattery(p)).toBeNull();
  expect(batteryLinked(p)).toBe(false);
});
test('a battery inside an assembly flown twice: linking keeps the capacity and the depth of discharge', () => {
  const p = demo();
  const b = p.components.find((c) => c.id === 'c_battery')!;
  p.components.push({ ...b, id: 'c_mod', slug: 'module', name: 'Module', quantity: 2, values: {} });
  b.parentId = 'c_mod';
  const before = evaluateProject(p, {}).power.scenario.dodPct;
  linkExistingBattery(p);
  expect(cap(p)).toBeCloseTo(38.5, 9);
  expect(evaluateProject(p, {}).power.scenario.dodPct).toBeCloseTo(before, 9);
});
