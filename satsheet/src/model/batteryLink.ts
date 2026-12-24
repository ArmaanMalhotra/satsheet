/**
 * Battery capacity taken from the parts tree: each battery part carries its capacity as a component property, and the
 * power budget uses the total (quantities included). Swapping the part then moves the depth of discharge as well.
 */
import type { Component, Id, Project } from './types';

export const BATTERY_PROP = 'battery_capacity';
export const BATTERY_REF = `system.${BATTERY_PROP}`;

export const batteryLinked = (p: Project): boolean => p.power.batteryCapacityWh.includes(BATTERY_REF);

/** Things named after the battery they serve. */
const ACCESSORY = /heater|harness|cable|charg|bracket|holder|mount|monitor|switch|thermostat|strap/i;

/** Leaf parts whose name says they are a battery. */
export function batteryParts(p: Project): Component[] {
  const parents = new Set(p.components.map((c) => c.parentId));
  return p.components.filter((c) => c.parentId !== null && !parents.has(c.id) && /\bbatter(y|ies)\b/i.test(c.name) && !ACCESSORY.test(c.name));
}

/** Parts that already carry a capacity. */
export const countedBatteries = (p: Project): Component[] => p.components.filter((c) => c.values[BATTERY_PROP]?.expr?.trim());

/** Give `componentId` this capacity (one unit) and make the power budget use the sum over the tree. Mutates `p`. */
export function linkBattery(p: Project, componentId: Id, capacityPerUnit: string): void {
  const c = p.components.find((x) => x.id === componentId);
  if (!c) throw new Error(`Unknown component ${componentId}`);
  if (!p.properties.some((x) => x.key === BATTERY_PROP))
    p.properties.push({ key: BATTERY_PROP, label: 'Battery capacity', unit: 'J', displayUnit: 'Wh', modeDependent: false, applyMargin: false, aggregation: 'sum' });
  c.values[BATTERY_PROP] = { expr: capacityPerUnit };
  p.power.batteryCapacityWh = BATTERY_REF;
}

/** Link the only battery part to the capacity entered so far. Null when there is not exactly one such part. */
export function linkExistingBattery(p: Project): string | null {
  const parts = batteryParts(p);
  if (batteryLinked(p) || parts.length !== 1) return null;
  const c = parts[0];
  const total = p.power.batteryCapacityWh;
  // Every assembly above it multiplies too: one pack in each of two modules is two packs.
  let units = 1;
  for (let x: Component | undefined = c; x; x = p.components.find((y) => y.id === x!.parentId)) units *= x.quantity;
  if (!(units > 0)) return null;
  linkBattery(p, c.id, units === 1 ? total : `(${total}) / ${units}`);
  return c.name;
}
