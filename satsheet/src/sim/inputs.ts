/** Assemble simulation inputs from the evaluated budgets. No formula is repeated here: loads, array output and rates are read as they are. */
import type { DataBudget, PowerBudget, Project } from '../model/types';
import type { SimInputs, SimTimeline } from './types';

export function simInputs(project: Project, power: PowerBudget, data: DataBudget, timeline: SimTimeline): SimInputs {
  const rate = new Map(data.perMode.map((m) => [m.modeId, m.rateBps]));
  const load = new Map(power.perMode.map((m) => [m.modeId, m.loadWithSystemMarginW]));
  const eff = power.efficiency ?? { eclipsePath: NaN, daylightPath: NaN, battery: NaN };
  return {
    timeline,
    modes: project.modes.map((m) => ({ id: m.id, name: m.name, slug: m.slug, duty: m.duty ?? { kind: 'none' }, loadW: load.get(m.id) ?? NaN, dataBps: rate.get(m.id) ?? NaN })),
    periodSec: power.periodMin * 60,
    arrayW: power.sunlitGenerationW,
    eclipsePathEfficiency: eff.eclipsePath,
    daylightPathEfficiency: eff.daylightPath,
    usableBatteryJ: power.battery.capacityWh * 3600 * eff.battery,
    maxDod: power.battery.maxDodPct / 100,
    downlinkBps: data.downlinkRateBps * data.usableContactFraction,
    storageBits: data.storageBits ?? null,
    stations: project.groundStations.filter((g) => g.useForData !== false).map((g) => ({ id: g.id, name: g.name })),
  };
}
