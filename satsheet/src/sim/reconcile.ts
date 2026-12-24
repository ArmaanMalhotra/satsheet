/**
 * Compare the simulation with the per-orbit budget. The budget sizes against one eclipse fraction for the whole
 * mission; the simulated window has its own. So the budget is also re-run (same functions) with the eclipse and
 * contact time that really occur in the window: what still differs then is the effect of timing.
 */
import { allocateModes, computePowerBudget } from '../engine/power';
import type { DataBudget, Mode, PowerBudget } from '../model/types';
import { mergeIntervals } from './schedule';
import type { Interval, SimInputs, SimResult } from './types';

export interface ReconcileRow {
  key: 'load' | 'array' | 'dod' | 'captured' | 'capacity';
  label: string;
  /** SI unit ('' = fraction). */
  unit: string;
  budget: number;
  budgetForWindow: number;
  simulated: number;
}

export interface Reconciliation {
  rows: ReconcileRow[];
  eclipseFractionBudget: number;
  eclipseFractionWindow: number;
  modes: { modeId: string; name: string; budget: number; budgetForWindow: number; simulated: number }[];
}

const total = (iv: Interval[]) => iv.reduce((s, i) => s + i.end - i.start, 0);

export function reconcile(inp: SimInputs, res: SimResult, power: PowerBudget, data: DataBudget): Reconciliation {
  const D = inp.timeline.durationSec;
  const T = inp.periodSec / 60;
  const fe = total(mergeIntervals(inp.timeline.eclipses)) / D;
  const ids = new Set(inp.stations.map((s) => s.id));
  const contactSec = total(mergeIntervals(inp.timeline.passes.filter((p) => ids.has(p.stationId))));
  const contactMinPerDay = contactSec / 60 / (D / 86400);
  const modes: Mode[] = inp.modes.map((m) => ({ id: m.id, name: m.name, slug: m.slug, duty: m.duty }));
  const alloc = allocateModes(modes, T, fe, contactMinPerDay);
  const w = computePowerBudget({
    periodMin: T,
    eclipseFraction: fe,
    sunlitGenerationW: inp.arrayW,
    capacityWh: inp.usableBatteryJ / 3600,
    batteryEfficiency: 1,
    maxDodPct: inp.maxDod * 100,
    Xe: inp.eclipsePathEfficiency,
    Xd: inp.daylightPathEfficiency,
    modes,
    loads: inp.modes.map((m) => ({ modeId: m.id, name: m.name, loadCbeW: m.loadW, loadMevW: m.loadW, loadW: m.loadW })),
    alloc,
    warnings: [],
  });
  const frac = new Map(w.perMode.map((m) => [m.modeId, m.orbitFraction]));
  const days = D / 86400;
  const rows: ReconcileRow[] = [
    { key: 'load', label: 'Average load', unit: 'W', budget: power.scenario.avgLoadW, budgetForWindow: w.scenario.avgLoadW, simulated: res.energy.loadJ / D },
    { key: 'array', label: 'Average array output', unit: 'W', budget: power.scenario.avgGenerationW, budgetForWindow: w.scenario.avgGenerationW, simulated: res.energy.arrayJ / D },
    { key: 'dod', label: 'Depth of discharge', unit: '', budget: power.scenario.dodPct / 100, budgetForWindow: w.scenario.dodPct / 100, simulated: res.maxDod },
    { key: 'captured', label: 'Data captured per day', unit: 'bit', budget: data.generatedBitsPerDay, budgetForWindow: inp.modes.reduce((s, m) => s + m.dataBps * (frac.get(m.id) ?? 0) * 86400, 0), simulated: res.data.capturedBits / days },
    { key: 'capacity', label: 'Downlink capacity per day', unit: 'bit', budget: data.downlinkCapacityBitsPerDay, budgetForWindow: inp.downlinkBps * contactMinPerDay * 60, simulated: res.capacityBitsPerDay },
  ];
  const budgetFrac = new Map(power.perMode.map((m) => [m.modeId, m.orbitFraction]));
  return {
    rows,
    eclipseFractionBudget: power.eclipseFractionUsed,
    eclipseFractionWindow: fe,
    modes: inp.modes.map((m) => ({ modeId: m.id, name: m.name, budget: budgetFrac.get(m.id) ?? 0, budgetForWindow: frac.get(m.id) ?? 0, simulated: (res.modeTime[m.id]?.scheduledSec ?? 0) / D })),
  };
}
