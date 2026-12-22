/**
 * Engine/power golden cases: loaded from validation/golden/engine-*.json and computed
 * live through the real engine code paths.
 */
import type { Component, GoldenResult, MarginPolicyId, MaturityClass, OrbitSummary, Project } from '../model/types';
import { createBlankProject } from '../samples';
import massCases from '../../validation/golden/engine-mass.json';
import powerCases from '../../validation/golden/engine-power.json';
import unitCases from '../../validation/golden/engine-units.json';
import thermalCases from '../../validation/golden/engine-thermal.json';
import { evaluateProjectImpl, EngineContext } from './evaluate';
import { requiredBatteryCapacityWh } from './power';
import { convertFromSI, unitStringOf } from './units';

export interface GoldenCase {
  id: string;
  area: GoldenResult['area'];
  title: string;
  source: string;
  quantity: string;
  inputs: Record<string, any>;
  expected: number;
  unit: string;
  tolerance: number;
  notes?: string;
}

export const ENGINE_GOLDEN_CASES: GoldenCase[] = [
  ...(massCases as GoldenCase[]),
  ...(powerCases as GoldenCase[]),
  ...(unitCases as GoldenCase[]),
  ...(thermalCases as GoldenCase[]),
];

function fakeOrbit(periodMin: number, eclipseFraction: number): OrbitSummary {
  return {
    periodMin,
    altitudeKm: 500,
    inclinationDeg: 0,
    eclipseFractionMax: eclipseFraction,
    eclipseFractionMean: eclipseFraction,
    eclipseFractionMin: eclipseFraction,
    eclipseDurationMaxMin: eclipseFraction * periodMin,
    betaMinDeg: 0,
    betaMaxDeg: 0,
    noEclipseDays: 0,
    contactMinPerDay: 0,
    passesPerDay: 0,
    maxGapHours: 0,
    model: 'golden-case fixture',
  };
}

function computeMass(inp: Record<string, any>): number {
  const p: Project = createBlankProject();
  p.marginPolicy = inp.policy as MarginPolicyId;
  p.systemMarginPct = inp.systemMarginPct ?? 0;
  const root = p.components[0];
  if (inp.rootOwn) {
    root.values = { mass: { expr: inp.rootOwn.mass } };
    root.maturity = inp.rootOwn.maturity as MaturityClass;
  }
  (inp.items as any[]).forEach((it, i) => {
    const c: Component = {
      id: `c_${i}`,
      parentId: root.id,
      name: it.name,
      slug: `item_${i}`,
      quantity: it.quantity ?? 1,
      maturity: it.maturity,
      sort: i,
      values: { mass: { expr: it.mass } },
    };
    p.components.push(c);
  });
  const ev = evaluateProjectImpl(p, {});
  if (ev.errors.length) throw new Error(ev.errors.map((e) => e.message).join('; '));
  const si = inp.output === 'mev' ? ev.mass.totalMev : inp.output === 'total' ? ev.mass.totalWithSystemMargin : ev.mass.totalCbe;
  return convertFromSI(si, 'kg', inp.outputUnit);
}

function computePower(inp: Record<string, any>): number {
  const p: Project = createBlankProject();
  p.marginPolicy = 'none';
  p.systemMarginPct = 0;
  p.modes = [{ id: 'm_only', slug: 'only', name: 'Only', duty: { kind: 'remainder' } }];
  p.components[0].values = { power: { expr: `${inp.loadW} W` } };
  p.power = {
    arrayMode: 'direct',
    sunlitGenerationW: '100 W',
    batteryCapacityWh: `${inp.batteryWh} Wh`,
    maxDodPct: '100 %',
    eclipsePathEfficiency: String(inp.xe),
    daylightPathEfficiency: String(inp.xd),
    eclipseCase: 'max',
  };
  const ev = evaluateProjectImpl(p, { orbit: fakeOrbit(inp.periodMin, inp.eclipseMin / inp.periodMin) });
  if (ev.errors.length) throw new Error(ev.errors.map((e) => e.message).join('; '));
  const s = ev.power.scenario as unknown as Record<string, number>;
  return s[inp.output];
}

function computeThermalCase(inp: Record<string, any>): number {
  const p: Project = createBlankProject();
  p.marginPolicy = 'none';
  p.systemMarginPct = 0;
  p.modes = [{ id: 'm_only', slug: 'only', name: 'Only', duty: { kind: 'remainder' } }];
  p.components[0].values = { power: { expr: `${inp.internalW} W` } };
  p.thermal = {
    absorptivity: inp.absorptivity,
    emissivity: inp.emissivity,
    sunAreaM2: inp.sunAreaM2,
    earthAreaM2: inp.earthAreaM2,
    radiatingAreaM2: inp.radiatingAreaM2,
    solarFluxHot: inp.solarFlux,
    solarFluxCold: inp.solarFlux,
    albedoHot: inp.albedo,
    albedoCold: inp.albedo,
    earthIrHot: inp.earthIr,
    earthIrCold: inp.earthIr,
    dissipationFraction: '1',
    uncertaintyC: 0,
  };
  const orbit = { ...fakeOrbit(94.6, inp.eclipseFraction), altitudeKm: inp.altitudeKm, eclipseFractionMin: inp.eclipseFraction };
  const ev = evaluateProjectImpl(p, { orbit });
  if (ev.errors.length) throw new Error(ev.errors.map((e) => e.message).join('; '));
  if (!ev.thermal) throw new Error('no thermal result');
  return inp.case === 'cold' ? ev.thermal.coldCaseC : ev.thermal.hotCaseC;
}

function computeUnit(inp: Record<string, any>): number {
  const ctx = new EngineContext(createBlankProject(), {});
  const q = ctx.evalExpr(inp.expr, '__golden__');
  return convertFromSI(q.v, unitStringOf(q.d), inp.outputUnit);
}

export function computeGoldenActual(c: GoldenCase): number {
  switch (c.inputs.calc) {
    case 'mass-rollup':
      return computeMass(c.inputs);
    case 'power-scenario':
      return computePower(c.inputs);
    case 'battery-capacity':
      return requiredBatteryCapacityWh(c.inputs.eclipseLoadW, c.inputs.eclipseMin, c.inputs.dod, c.inputs.n, c.inputs.batteries ?? 1);
    case 'unit':
      return computeUnit(c.inputs);
    case 'thermal':
      return computeThermalCase(c.inputs);
    default:
      throw new Error(`Unknown golden calc "${c.inputs.calc}"`);
  }
}

export function runEngineGoldenCasesImpl(): GoldenResult[] {
  return ENGINE_GOLDEN_CASES.map((c) => {
    let actual = NaN;
    let notes = c.notes;
    try {
      actual = computeGoldenActual(c);
    } catch (e) {
      notes = `ERROR: ${e instanceof Error ? e.message : String(e)}`;
    }
    const pass = Number.isFinite(actual) && Math.abs(actual - c.expected) <= c.tolerance;
    const r: GoldenResult = {
      id: c.id,
      area: c.area,
      title: c.title,
      source: c.source,
      quantity: c.quantity,
      expected: c.expected,
      actual,
      unit: c.unit,
      tolerance: c.tolerance,
      pass,
    };
    if (notes) r.notes = notes;
    return r;
  });
}
