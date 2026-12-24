/**
 * Phase 2 report sections: thermal, delta-v, lifetime, imaging targets, trade studies,
 * verification appendix and charts. Each builder returns null when its data is absent.
 */
import { evaluateExpression, isFeasible } from '../engine';
import { disposalPlan } from '../engine/consistency';
import type { CheckStatus, GoldenResult, ReportContext, TradeStudy } from '../model/types';
import { fmtDateTime, fmtNumber } from './format';
import {
  kvTable,
  n,
  pct,
  statusCell,
  t,
  warningsTable,
  type Cell,
  type ChartSpec,
  type Kpi,
  type Section,
  type Table,
} from './report-model';
import { applyConversion, conversionFor, decimalsFor, decimalsForQuantity } from './units';

export const CHART_COLORS = {
  load: '#C0392B',
  generation: '#2E86C1',
  soc: '#27AE60',
  eclipse: '#D5DBE3',
  beta: '#8E44AD',
  primary: '#1F3A5F',
  secondary: '#E67E22',
  limit: '#C0392B',
  feasible: '#D5F5E3',
};

const SERIES_PALETTE = ['#1F3A5F', '#E67E22', '#27AE60', '#8E44AD', '#C0392B', '#16A085'];

/* ------------------------------------------------------------------ */
/* Charts for existing sections                                        */
/* ------------------------------------------------------------------ */

/** Load vs generation over one orbit (step lines) with eclipse shading. */
export function powerProfileChart(ctx: ReportContext): ChartSpec | null {
  const pw = ctx.evaluation.power;
  const prof = pw?.profile ?? [];
  if (prof.length < 2) return null;
  const end = Number.isFinite(pw.periodMin) && pw.periodMin > prof[prof.length - 1].tMin ? pw.periodMin : prof[prof.length - 1].tMin;
  const load: Array<[number, number]> = prof.map((p) => [p.tMin, p.loadW]);
  const gen: Array<[number, number]> = prof.map((p) => [p.tMin, p.generationW]);
  load.push([end, prof[prof.length - 1].loadW]);
  gen.push([end, prof[prof.length - 1].generationW]);
  const bands: NonNullable<ChartSpec['bands']> = [];
  for (let i = 0; i < prof.length; i++) {
    if (prof[i].sunlit) continue;
    const x0 = prof[i].tMin;
    const x1 = i + 1 < prof.length ? prof[i + 1].tMin : end;
    const last = bands[bands.length - 1];
    if (last && Math.abs(last.x1 - x0) < 1e-9) last.x1 = x1;
    else bands.push({ x0, x1, color: CHART_COLORS.eclipse, label: 'eclipse' });
  }
  return {
    id: 'power_profile_chart',
    title: 'Power over one orbit (nominal scenario)',
    xLabel: 'Time since orbit start (min)',
    yLabel: 'Power (W)',
    series: [
      { name: 'Generation (array)', color: CHART_COLORS.generation, points: gen, step: true },
      { name: 'Load (with margins)', color: CHART_COLORS.load, points: load, step: true },
    ],
    bands,
    xMin: 0,
    xMax: end,
    yMin: 0,
  };
}

/** Battery state of charge over one orbit. */
export function socChart(ctx: ReportContext): ChartSpec | null {
  const prof = ctx.evaluation.power?.profile ?? [];
  if (prof.length < 2 || !prof.some((p) => Number.isFinite(p.socPct))) return null;
  const maxDod = ctx.evaluation.power?.battery?.maxDodPct;
  return {
    id: 'soc_chart',
    title: 'Battery state of charge',
    xLabel: 'Time (min)',
    yLabel: 'SoC (%)',
    series: [{ name: 'State of charge', color: CHART_COLORS.soc, points: prof.map((p) => [p.tMin, p.socPct]) }],
    hLines: Number.isFinite(maxDod) ? [{ y: 100 - maxDod, label: `max DoD ${fmtNumber(maxDod, 0)} %`, color: CHART_COLORS.limit }] : [],
    yMax: 100,
    half: true,
  };
}

/** Beta angle and eclipse duration over the mission (daily samples). */
export function envelopeCharts(ctx: ReportContext): ChartSpec[] {
  const s = ctx.orbit?.envelope?.samples ?? [];
  if (s.length < 2) return [];
  const t0 = Date.parse(s[0].t);
  const day = (iso: string, i: number) => {
    const ti = Date.parse(iso);
    return Number.isFinite(ti) && Number.isFinite(t0) ? (ti - t0) / 86400_000 : i;
  };
  return [
    {
      id: 'beta_chart',
      title: 'Beta angle over the mission',
      xLabel: `Days since ${fmtDateTime(s[0].t).slice(0, 10)}`,
      yLabel: 'Beta (deg)',
      series: [{ name: 'Beta angle', color: CHART_COLORS.beta, points: s.map((p, i) => [day(p.t, i), p.betaDeg]) }],
      half: true,
    },
    {
      id: 'eclipse_chart',
      title: 'Eclipse duration per orbit',
      xLabel: `Days since ${fmtDateTime(s[0].t).slice(0, 10)}`,
      yLabel: 'Eclipse (min)',
      series: [{ name: 'Eclipse duration', color: CHART_COLORS.primary, points: s.map((p, i) => [day(p.t, i), p.eclipseMin]) }],
      yMin: 0,
      half: true,
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Thermal                                                             */
/* ------------------------------------------------------------------ */

export function buildThermal(ctx: ReportContext): Section | null {
  const th = ctx.evaluation.thermal;
  if (!th) return null;
  const heaterStatus: CheckStatus = !Number.isFinite(th.heaterRequiredW) ? 'error' : th.heaterRequiredW > 0 ? 'warn' : 'pass';
  const kv = kvTable('thermal_kv', 'Whole-spacecraft orbit-average temperatures', [
    ['Hot case (predicted)', n(th.hotCaseC, 1, { bold: true }), '°C'],
    ['Cold case (predicted)', n(th.coldCaseC, 1, { bold: true }), '°C'],
    ['Cold case at end of longest eclipse', n(th.coldEclipseC ?? null, 1), '°C'],
    ['Uncertainty margin applied', n(th.uncertaintyC, 1), '°C'],
    ['Hot case with uncertainty', n(th.hotCaseC + th.uncertaintyC, 1), '°C'],
    ['Cold case with uncertainty', n((th.coldEclipseC ?? th.coldCaseC) - th.uncertaintyC, 1), '°C'],
    ['Internal dissipation, hot case', n(th.hotDissipationW, 2), 'W'],
    ['Internal dissipation, cold case', n(th.coldDissipationW, 2), 'W'],
    ['Heater power required (cold case)', n(th.heaterRequiredW, 2, { bold: true }), 'W'],
    ['Heater status', statusCell(heaterStatus), ''],
  ], `Model: ${th.model}`);
  const comp: Table = {
    id: 'thermal_components',
    title: 'Component temperature compliance',
    columns: [
      { header: 'Component', width: 32 },
      { header: 'Op. min (°C)', align: 'right', decimals: 1, width: 11 },
      { header: 'Op. max (°C)', align: 'right', decimals: 1, width: 11 },
      { header: 'Pred. min (°C)', align: 'right', decimals: 1, width: 12 },
      { header: 'Pred. max (°C)', align: 'right', decimals: 1, width: 12 },
      { header: 'Cold margin (°C)', align: 'right', decimals: 1, width: 13 },
      { header: 'Hot margin (°C)', align: 'right', decimals: 1, width: 13 },
      { header: 'Status', align: 'center', width: 11 },
    ],
    rows: th.perComponent.map((c) => [
      t(c.name),
      n(c.opMinC ?? null),
      n(c.opMaxC ?? null),
      n(c.predictedMinC),
      n(c.predictedMaxC),
      n(c.marginColdC ?? null, 1, c.marginColdC !== undefined && c.marginColdC < 0 ? { status: 'fail' } : {}),
      n(c.marginHotC ?? null, 1, c.marginHotC !== undefined && c.marginHotC < 0 ? { status: 'fail' } : {}),
      statusCell(c.status),
    ]),
    note: 'Predicted range = cold case − uncertainty … hot case + uncertainty (single-node model; every component assumed at the spacecraft temperature). Margin = distance to the operating limit; negative = out of range.',
  };
  return {
    id: 'thermal',
    sheetName: 'Thermal',
    title: 'Thermal budget',
    tables: [kv, ...(comp.rows.length ? [comp] : []), ...warningsTable('thermal_warnings', th.warnings)],
  };
}

/* ------------------------------------------------------------------ */
/* Delta-v                                                             */
/* ------------------------------------------------------------------ */

export function buildDeltaV(ctx: ReportContext): Section | null {
  const dv = ctx.evaluation.deltaV;
  if (!dv) return null;
  const prop = ctx.project.propulsion;
  const margin = dv.propellantMarginPct;
  const status: CheckStatus | null = margin === undefined ? null : !Number.isFinite(margin) ? 'error' : margin >= 0 ? 'pass' : 'fail';
  const man: Table = {
    id: 'deltav_maneuvers',
    title: 'Manoeuvres',
    columns: [
      { header: 'Manoeuvre', width: 30 },
      { header: 'Type', width: 12 },
      { header: 'Margin (%)', align: 'right', decimals: 1, width: 10 },
      { header: 'Delta-v (m/s)', align: 'right', decimals: 2, width: 11 },
      { header: 'Delta-v with margin (m/s)', align: 'right', decimals: 2, width: 16 },
      { header: 'Propellant (g)', align: 'right', decimals: 1, width: 13 },
    ],
    rows: [
      ...dv.maneuvers.map((m) => {
        const def = prop?.maneuvers.find((x) => x.id === m.id);
        return [t(m.name), t(def?.kind ?? ''), n(def?.marginPct ?? null), n(m.dvMs), n(m.dvWithMarginMs), n(m.propellantKg * 1000)];
      }),
      [t('Total', { bold: true }), t(''), n(null), n(dv.totalDvMs, 2, { bold: true }), n(dv.totalDvWithMarginMs, 2, { bold: true }), n(dv.requiredPropellantKg * 1000, 1, { bold: true })],
    ],
  };
  const loaded = prop?.propellantMassExpr?.trim() ? evaluateExpression(prop.propellantMassExpr, ctx.project, ctx.ext ?? { links: ctx.links }) : null;
  const rows: Array<[string, Cell, string?]> = [
    ['Specific impulse', t(prop?.ispS ?? '-')],
    ['Total delta-v (no margin)', n(dv.totalDvMs, 2), 'm/s'],
    ['Total delta-v with margins', n(dv.totalDvWithMarginMs, 2, { bold: true }), 'm/s'],
    ['Propellant required', n(dv.requiredPropellantKg * 1000, 1, { bold: true }), 'g'],
    ['Propellant loaded', loaded && 'si' in loaded && loaded.unit === 'kg' ? n(loaded.si * 1000, 1) : t(prop?.propellantMassExpr ?? 'not specified'), loaded && 'si' in loaded && loaded.unit === 'kg' ? 'g' : ''],
    ['Delta-v available with loaded propellant', n(dv.availableDvMs ?? null, 2), 'm/s'],
    ['Propellant margin', n(margin ?? null, 1, { bold: true }), '%'],
  ];
  if (status) rows.push(['Status', statusCell(status), '']);
  return {
    id: 'deltav',
    sheetName: 'Delta-v',
    title: 'Delta-v and propellant budget',
    tables: [kvTable('deltav_kv', 'Summary', rows, 'Propellant from the rocket equation, m_p = m0·(1 − exp(−Δv/(Isp·g0))), applied manoeuvre by manoeuvre.'), man, ...warningsTable('deltav_warnings', dv.warnings)],
  };
}

/* ------------------------------------------------------------------ */
/* Lifetime                                                            */
/* ------------------------------------------------------------------ */

export function buildLifetime(ctx: ReportContext): Section | null {
  const lt = ctx.evaluation.lifetime;
  if (!lt) return null;
  const cfg = ctx.project.lifetime;
  const limit = cfg?.limitYears;
  const plan = disposalPlan(ctx.project, ctx.ext ?? { links: ctx.links }, ctx.evaluation);
  const kv = kvTable('lifetime_kv', 'Orbital lifetime and disposal', [
    ['Predicted orbital lifetime', n(lt.lifetimeYears, 2, { bold: true }), 'years'],
    ['Disposal limit', n(limit ?? null, 1), 'years'],
    [plan.planned ? 'Compliance by drag alone' : 'Compliance', statusCell(plan.drag === 'fail' && plan.planned ? 'warn' : plan.drag), ''],
    ...(plan.planned ? [['Re-entry after the deorbit burn', plan.years === null ? t('Not calculated') : n(plan.years, 2, { bold: true }), plan.years === null ? '' : 'years'] as [string, Cell, string]] : []),
    ...(plan.burn ? [['Compliance with the burn', statusCell(plan.burn), ''] as [string, Cell, string]] : []),
    ...(plan.problem ? [['Still open', t(plan.problem), ''] as [string, Cell, string]] : []),
    ['Ballistic coefficient m/(Cd·A)', n(lt.ballisticCoefficientKgM2, 1), 'kg/m^2'],
    ['Drag area', t(cfg?.dragAreaM2 ?? '-')],
    ['Drag coefficient', t(cfg?.cd ?? '-')],
    ['Solar activity assumption', t(cfg?.solarActivity ?? '-')],
    ['Model', t(lt.model)],
  ], 'FCC (2022) requires LEO disposal within 5 years of end of mission; the older guideline (ISO 24113 / IADC) is 25 years.');
  const samples: Table = {
    id: 'lifetime_samples',
    title: 'Altitude decay',
    pdf: false,
    columns: [
      { header: 'Time (years)', align: 'right', decimals: 3, width: 12 },
      { header: 'Altitude (km)', align: 'right', decimals: 1, width: 13 },
    ],
    rows: lt.samples.map((s) => [n(s.tYears), n(s.altitudeKm)]),
  };
  const charts: ChartSpec[] = [];
  if (lt.samples.length >= 2) {
    charts.push({
      id: 'lifetime_chart',
      title: 'Altitude decay',
      xLabel: 'Years from analysis start',
      yLabel: 'Altitude (km)',
      series: [{ name: 'Mean altitude', color: CHART_COLORS.primary, points: lt.samples.map((s) => [s.tYears, s.altitudeKm]) }],
      vLines: Number.isFinite(limit) ? [{ x: limit as number, label: `limit ${limit} y`, color: CHART_COLORS.limit }] : [],
      xMin: 0,
      xMax: Math.max(lt.samples[lt.samples.length - 1].tYears, Number.isFinite(limit) ? (limit as number) * 1.05 : 0),
      yMin: 0,
    });
  }
  return {
    id: 'lifetime',
    sheetName: 'Lifetime',
    title: 'Orbital lifetime',
    tables: [kv, ...warningsTable('lifetime_warnings', lt.warnings), ...(samples.rows.length ? [samples] : [])],
    charts,
  };
}

/* ------------------------------------------------------------------ */
/* Imaging targets                                                     */
/* ------------------------------------------------------------------ */

export function buildTargets(ctx: ReportContext): Section | null {
  const res = ctx.orbit?.targets;
  if (!res || res.length === 0) return null;
  const targets = ctx.project.targets ?? [];
  const summary: Table = {
    id: 'targets_summary',
    title: 'Target access and revisit',
    columns: [
      { header: 'Target', width: 24 },
      { header: 'Lat (deg)', align: 'right', decimals: 3, width: 10 },
      { header: 'Lon (deg)', align: 'right', decimals: 3, width: 10 },
      { header: 'Max off-nadir (deg)', align: 'right', decimals: 1, width: 13 },
      { header: 'Min Sun el. (deg)', align: 'right', decimals: 1, width: 12 },
      { header: 'Accesses in window', align: 'right', decimals: 0, width: 12 },
      { header: 'Accesses/day', align: 'right', decimals: 2, width: 11 },
      { header: 'Mean revisit (h)', align: 'right', decimals: 1, width: 12 },
      { header: 'Max revisit (h)', align: 'right', decimals: 1, width: 12 },
    ],
    rows: res.map((r) => {
      const tg = targets.find((x) => x.id === r.targetId);
      return [
        t(tg?.name ?? r.targetId),
        n(tg?.latDeg ?? null),
        n(tg?.lonDeg ?? null),
        n(tg?.maxOffNadirDeg ?? null),
        n(tg?.minSunElevationDeg ?? null),
        n(r.accesses.length),
        n(r.accessesPerDay),
        n(r.meanRevisitHours),
        n(r.maxRevisitHours),
      ];
    }),
    note: 'Revisit = time from the end of one access to the start of the next. The maximum also counts the waits at the start and end of the analysis window, so with few accesses it can be much longer than the mean.',
  };
  const list: Table = {
    id: 'targets_accesses',
    title: 'All accesses',
    pdf: false,
    columns: [
      { header: 'Target', width: 24 },
      { header: 'Start (UTC)', width: 20 },
      { header: 'End (UTC)', width: 20 },
      { header: 'Min off-nadir (deg)', align: 'right', decimals: 1, width: 14 },
      { header: 'Sun elevation (deg)', align: 'right', decimals: 1, width: 14 },
    ],
    rows: res.flatMap((r) => {
      const name = targets.find((x) => x.id === r.targetId)?.name ?? r.targetId;
      return r.accesses.map((a) => [t(name), t(fmtDateTime(a.start)), t(fmtDateTime(a.end)), n(a.minOffNadirDeg), n(a.sunElevationDeg)]);
    }),
  };
  return {
    id: 'targets',
    sheetName: 'Imaging targets',
    title: 'Imaging targets',
    tables: [summary, ...(list.rows.length ? [list] : [])],
  };
}

/* ------------------------------------------------------------------ */
/* Trade studies                                                       */
/* ------------------------------------------------------------------ */

function variableLabel(study: TradeStudy, ctx: ReportContext): string {
  const v = study.variable;
  if (v.kind === 'parameter') return `parameter ${v.slug}`;
  if (v.kind === 'config') return v.path;
  const c = ctx.project.components.find((x) => x.id === v.componentId);
  const mode = v.modeId ? ctx.project.modes.find((m) => m.id === v.modeId)?.name : undefined;
  return `${c?.name ?? v.componentId} · ${v.property}${mode ? ` (${mode})` : ''}`;
}

export function buildTradeStudies(ctx: ReportContext): Section | null {
  const studies = ctx.tradeStudies ?? [];
  if (studies.length === 0) return null;
  const tables: Table[] = [];
  const charts: ChartSpec[] = [];
  for (const { study, result } of studies) {
    const pts = result.points;
    const inMax = Math.max(0, ...pts.map((p) => Math.abs(p.input)).filter(Number.isFinite));
    const inConv = conversionFor(pts[0]?.inputUnit ?? '', undefined, inMax);
    const outs = study.outputs.filter((o) => pts.some((p) => o in p.outputs));
    const outConv = outs.map((o) => {
      const mx = Math.max(0, ...pts.map((p) => Math.abs(p.outputs[o])).filter(Number.isFinite));
      const u = result.outputUnits[o] ?? '';
      // Dimensionless ratios such as DoD or margins read better as percentages.
      const asPct = (u === '' || u === '1') && /dod|margin|fraction|efficiency|ratio/i.test(o);
      return { ref: o, conv: conversionFor(u, asPct ? '%' : undefined, mx), mx };
    });
    const unitLabel = (u: string) => (u ? ` (${u})` : '');
    const inVals = pts.map((p) => applyConversion(p.input, inConv));
    // Sweep inputs are usually round numbers (20, 30, ... Wh): show them without trailing zeros.
    const allInts = inVals.every((v) => v === null || Math.abs(v - Math.round(v)) < 1e-9);
    const inDec = allInts ? 0 : decimalsForQuantity(inConv.unit, inVals);
    tables.push({
      id: `trade_${study.id}`,
      title: `${study.name}: varying ${variableLabel(study, ctx)} from ${study.range.from} to ${study.range.to}`,
      columns: [
        { header: `Input${unitLabel(inConv.unit)}`, align: 'right', decimals: inDec, width: 12 },
        ...outConv.map((o) => ({ header: `${o.ref}${unitLabel(o.conv.unit)}`, align: 'right' as const, decimals: decimalsForQuantity(o.conv.unit, pts.map((p) => applyConversion(p.outputs[o.ref], o.conv))), width: 16 })),
        { header: 'Pass', align: 'right', decimals: 0, width: 6 },
        { header: 'Warn', align: 'right', decimals: 0, width: 6 },
        { header: 'Fail', align: 'right', decimals: 0, width: 6 },
        { header: 'Feasible', align: 'center', width: 10 },
      ],
      rows: pts.map((p) => [
        n(applyConversion(p.input, inConv)),
        ...outConv.map((o) => n(applyConversion(p.outputs[o.ref], o.conv))),
        n(p.pass),
        n(p.warn, 0, p.warn > 0 ? { status: 'warn' } : {}),
        n(p.fail, 0, p.fail > 0 ? { status: 'fail' } : {}),
        statusCell(isFeasible(p) ? 'pass' : p.fail ? 'fail' : 'unchecked'),
      ]),
      note:
        result.feasibleMin !== undefined && result.feasibleMax !== undefined
          ? `All checked requirements pass for inputs from ${fmtNumber(applyConversion(result.feasibleMin, inConv), inDec)} to ${fmtNumber(applyConversion(result.feasibleMax, inConv), inDec)}${unitLabel(inConv.unit)}.`
          : 'No input value in the range satisfies every checked requirement.',
    });
    // One chart per output (first two), feasible region shaded.
    for (const [i, o] of outConv.slice(0, 2).entries()) {
      const series = pts
        .map((p) => [applyConversion(p.input, inConv), applyConversion(p.outputs[o.ref], o.conv)] as const)
        .filter((xy): xy is readonly [number, number] => xy[0] !== null && xy[1] !== null)
        .map((xy) => [xy[0], xy[1]] as [number, number]);
      if (series.length < 2) continue;
      const bands =
        result.feasibleMin !== undefined && result.feasibleMax !== undefined
          ? [{ x0: applyConversion(result.feasibleMin, inConv)!, x1: applyConversion(result.feasibleMax, inConv)!, color: CHART_COLORS.feasible, label: 'feasible' }]
          : [];
      charts.push({
        id: `trade_chart_${study.id}_${i}`,
        title: `${study.name}: ${o.ref}`,
        xLabel: `${variableLabel(study, ctx)}${unitLabel(inConv.unit)}`,
        yLabel: `${o.ref}${unitLabel(o.conv.unit)}`,
        series: [{ name: o.ref, color: SERIES_PALETTE[i % SERIES_PALETTE.length], points: series }],
        bands,
        half: outConv.length > 1,
      });
    }
  }
  return { id: 'trades', sheetName: 'Trade studies', title: 'Trade studies', tables, charts };
}

/* ------------------------------------------------------------------ */
/* Verification appendix                                               */
/* ------------------------------------------------------------------ */

const AREA_LABEL: Record<GoldenResult['area'], string> = { engine: 'Engine', orbit: 'Orbit', payload: 'Imaging payload', link: 'Link', power: 'Power', adcs: 'Pointing' };

export function buildVerification(ctx: ReportContext): Section | null {
  const v = ctx.validation;
  if (!v || v.length === 0) return null;
  const sources: string[] = [];
  const srcIdx = (s: string) => {
    let i = sources.indexOf(s);
    if (i < 0) {
      sources.push(s);
      i = sources.length - 1;
    }
    return i + 1;
  };
  const areas = Array.from(new Set(v.map((r) => r.area)));
  const summary: Table = {
    id: 'verification_summary',
    title: 'Summary',
    columns: [
      { header: 'Area', width: 12 },
      { header: 'Cases', align: 'right', decimals: 0, width: 8 },
      { header: 'Passed', align: 'right', decimals: 0, width: 8 },
      { header: 'Failed', align: 'right', decimals: 0, width: 8 },
      { header: 'Status', align: 'center', width: 10 },
    ],
    rows: [
      ...areas.map((a) => {
        const rs = v.filter((r) => r.area === a);
        const failed = rs.filter((r) => !r.pass).length;
        return [t(AREA_LABEL[a] ?? a, { bold: true }), n(rs.length), n(rs.length - failed), n(failed), statusCell(failed ? 'fail' : 'pass')];
      }),
      (() => {
        const failed = v.filter((r) => !r.pass).length;
        return [t('All', { bold: true }), n(v.length, 0, { bold: true }), n(v.length - failed, 0, { bold: true }), n(failed, 0, { bold: true }), statusCell(failed ? 'fail' : 'pass')];
      })(),
    ],
  };
  const sorted = [...v].sort((a, b) => Number(a.pass) - Number(b.pass) || a.area.localeCompare(b.area));
  const detail: Table = {
    id: 'verification_cases',
    title: 'Golden cases',
    columns: [
      { header: 'Area', width: 8 },
      { header: 'Case', width: 34 },
      { header: 'Quantity', width: 24 },
      { header: 'Expected', align: 'right', width: 12 },
      { header: 'Actual', align: 'right', width: 12 },
      { header: '|Δ|', align: 'right', width: 10 },
      { header: 'Tolerance', align: 'right', width: 10 },
      { header: 'Unit', width: 8 },
      { header: 'Status', align: 'center', width: 9 },
      { header: 'Src', align: 'right', width: 5 },
    ],
    rows: sorted.map((r) => {
      const dec = Math.max(decimalsFor(r.expected), decimalsFor(r.tolerance));
      return [
        t(AREA_LABEL[r.area] ?? r.area),
        t(r.id),
        t(r.quantity),
        n(r.expected, dec),
        n(r.actual, dec + 1),
        n(Math.abs(r.actual - r.expected), dec + 1),
        n(r.tolerance, dec),
        t(r.unit),
        statusCell(r.pass ? 'pass' : 'fail'),
        n(srcIdx(r.source), 0),
      ];
    }),
  };
  const src: Table = {
    id: 'verification_sources',
    title: 'Sources',
    columns: [
      { header: '#', align: 'right', decimals: 0, width: 5 },
      { header: 'Reference', width: 110 },
    ],
    rows: sources.map((s, i) => [n(i + 1), t(s)]),
  };
  return {
    id: 'verification',
    sheetName: 'Verification',
    title: 'Verification summary',
    paragraphs: [
      'The calculation modules are checked against published reference values (golden cases) each time the app runs. ' +
        'A case passes when |actual − expected| ≤ tolerance; tolerances reflect the rounding of the published value.',
    ],
    tables: [summary, detail, src],
  };
}

/* ------------------------------------------------------------------ */
/* KPIs and open issues for phase 2 data                               */
/* ------------------------------------------------------------------ */

const WORST: CheckStatus[] = ['fail', 'error', 'warn', 'unchecked', 'pass'];
export function worstStatus(list: CheckStatus[]): CheckStatus {
  for (const s of WORST) if (list.includes(s)) return s;
  return 'pass';
}

export function phase2Kpis(ctx: ReportContext): Kpi[] {
  const out: Kpi[] = [];
  const th = ctx.evaluation.thermal;
  if (th) {
    const comp = th.perComponent.map((c) => c.status);
    out.push({
      id: 'thermal',
      label: 'Thermal range (incl. uncertainty)',
      value: th.hotCaseC + th.uncertaintyC,
      unit: '°C hot',
      decimals: 1,
      status: comp.length ? worstStatus(comp) : th.heaterRequiredW > 0 ? 'warn' : 'pass',
      detail: `cold ${fmtNumber((th.coldEclipseC ?? th.coldCaseC) - th.uncertaintyC, 1)} °C · heater ${fmtNumber(th.heaterRequiredW, 1)} W`,
    });
  }
  const lt = ctx.evaluation.lifetime;
  const plan = lt ? disposalPlan(ctx.project, ctx.ext ?? { links: ctx.links }, ctx.evaluation) : null;
  const limit = ctx.project.lifetime?.limitYears ?? 5;
  if (lt) {
    out.push({
      id: 'lifetime',
      label: plan?.planned ? 'Orbital lifetime by drag alone' : 'Orbital lifetime',
      value: lt.lifetimeYears,
      unit: 'years',
      decimals: 1,
      status: plan!.drag === 'pass' || plan!.burn === 'pass' ? 'pass' : plan!.drag === 'unchecked' || plan!.burn === 'unchecked' ? 'unchecked' : 'fail',
      detail: ctx.project.lifetime ? `${plan?.planned && plan.years !== null ? `${fmtNumber(plan.years, 1)} years after the deorbit burn · ` : ''}${plan?.problem ? `${plan.problem} · ` : ''}limit ${ctx.project.lifetime.limitYears} years` : undefined,
    });
  }
  const dv = ctx.evaluation.deltaV;
  if (dv) {
    out.push({
      id: 'deltav',
      label: 'Delta-v (with margins)',
      value: dv.totalDvWithMarginMs,
      unit: 'm/s',
      decimals: 1,
      status: dv.propellantMarginPct === undefined ? undefined : dv.propellantMarginPct < 0 ? 'fail' : ctx.evaluation.mass.missing ? 'unchecked' : 'pass',
      detail: `propellant ${fmtNumber(dv.requiredPropellantKg * 1000, 0)} g` + (dv.propellantMarginPct !== undefined ? ` · margin ${fmtNumber(dv.propellantMarginPct, 1)} %` : ''),
    });
  }
  const tg = ctx.orbit?.targets;
  if (tg && tg.length) {
    const worst = Math.max(...tg.map((r) => r.maxRevisitHours).filter(Number.isFinite));
    out.push({
      id: 'revisit',
      label: 'Worst target revisit',
      value: Number.isFinite(worst) ? worst : null,
      unit: 'h',
      decimals: 1,
      detail: `${tg.length} target${tg.length > 1 ? 's' : ''} · ${fmtNumber(tg.reduce((a, r) => a + r.accessesPerDay, 0), 1)} accesses/day total`,
    });
  }
  return out;
}

/** Extra open-issue rows: [area, item, status, detail]. */
export function phase2Issues(ctx: ReportContext): Array<[string, string, CheckStatus, string]> {
  const out: Array<[string, string, CheckStatus, string]> = [];
  const th = ctx.evaluation.thermal;
  if (th) {
    for (const c of th.perComponent)
      if (c.status === 'fail' || c.status === 'warn')
        out.push(['Thermal', c.name, c.status, `predicted ${fmtNumber(c.predictedMinC, 1)} … ${fmtNumber(c.predictedMaxC, 1)} °C vs operating ${fmtNumber(c.opMinC ?? null, 0)} … ${fmtNumber(c.opMaxC ?? null, 0)} °C`]);
    if (th.heaterRequiredW > 0) out.push(['Thermal', 'Heater', 'warn', `${fmtNumber(th.heaterRequiredW, 2)} W of heater power needed in the cold case`]);
    for (const w of th.warnings) out.push(['Thermal', 'Thermal budget', 'warn', w]);
  }
  const lt = ctx.evaluation.lifetime;
  if (lt) {
    const plan = disposalPlan(ctx.project, ctx.ext ?? { links: ctx.links }, ctx.evaluation);
    const limit = ctx.project.lifetime?.limitYears ?? 5;
    const drag = `lifetime ${fmtNumber(lt.lifetimeYears, 1)} years by drag alone exceeds the ${limit}-year limit`;
    if (!lt.compliant) {
      if (plan.burn === 'pass') out.push(['Lifetime', 'Disposal', 'warn', `depends on the deorbit burn (${fmtNumber(plan.years ?? null, 1)} years after it): ${drag}`]);
      else if (plan.burn === 'unchecked') out.push(['Lifetime', 'Disposal', 'unchecked', `${drag}. ${plan.problem}`]);
      else out.push(['Lifetime', 'Disposal', 'fail', plan.problem ? `${drag}. ${plan.problem}` : plan.years === null ? drag : `${fmtNumber(plan.years, 1)} years after the deorbit burn, over the ${limit}-year limit`]);
    } else if (plan.drag === 'unchecked') out.push(['Lifetime', 'Disposal', 'unchecked', `lifetime is not final. ${plan.problem ?? ''}`]);
    for (const w of lt.warnings) out.push(['Lifetime', 'Orbital lifetime', 'warn', w]);
  }
  const dv = ctx.evaluation.deltaV;
  if (dv) {
    if (dv.propellantMarginPct !== undefined && dv.propellantMarginPct < 0)
      out.push(['Propulsion', 'Propellant', 'fail', `propellant margin ${fmtNumber(dv.propellantMarginPct, 1)} %`]);
    for (const w of dv.warnings) out.push(['Propulsion', 'Delta-v budget', 'warn', w]);
  }
  const v = ctx.validation;
  if (v) for (const r of v.filter((x) => !x.pass)) out.push(['Validation', r.id, 'fail', `${r.quantity}: expected ${r.expected} ${r.unit}, got ${fmtNumber(r.actual, 4)}`]);
  return out;
}

