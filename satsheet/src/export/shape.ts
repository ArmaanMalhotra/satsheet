/**
 * Data shaping for exports: pure functions turning a ReportContext into a renderer-neutral
 * ReportModel (sections → tables → cells, numbers already in display units).
 * Both the XLSX and the PDF renderer consume the same model, so the two exports always agree.
 */
import { closeOut, CLOSEOUT_LABEL, CLOSEOUT_STATUS, lineState, type CloseOut } from '../compliance/verification';
import type {
  CheckStatus,
  LinkBudgetInput,
  LinkResult,
  Project,
  ReportContext,
  RequirementEval,
} from '../model/types';
import { fileSlug, fmtDate, fmtDateTime, fmtDisplay, fmtNumber, toDisplay, STATUS_LABEL } from './format';
import { budgetProblem } from '../model/incomplete';
import { adcsIssues, adcsKpis, buildMassProperties, buildPointing } from './adcs';
import { buildChanges } from './comparison';
import {
  buildDeltaV,
  buildLifetime,
  buildTargets,
  buildThermal,
  buildTradeStudies,
  buildVerification,
  envelopeCharts,
  phase2Issues,
  phase2Kpis,
  powerProfileChart,
  socChart,
} from './phase2';
import { buildPayload } from './payload';
import { buildLaunch, buildSimulation } from './operations';

import {
  GENERATOR,
  LINK_MARGIN_GUIDELINE_DB,
  cell,
  kvTable,
  n,
  pct,
  sheetName,
  statusCell,
  t,
  warningsTable,
  type Cell,
  type CellValue,
  type ChartSpec,
  type Column,
  type Kpi,
  type ReportModel,
  type ReviewMeta,
  type Section,
  type Table,
} from './report-model';
export * from './report-model';

/* ------------------------------------------------------------------ */
/* KPIs                                                                */
/* ------------------------------------------------------------------ */

export function linkStatus(marginDb: number): CheckStatus {
  if (!Number.isFinite(marginDb)) return 'error';
  if (marginDb < 0) return 'fail';
  if (marginDb < LINK_MARGIN_GUIDELINE_DB) return 'warn';
  return 'pass';
}

export function requirementCounts(ctx: ReportContext): Record<CheckStatus, number> {
  const counts: Record<CheckStatus, number> = { pass: 0, warn: 0, fail: 0, error: 0, unchecked: 0 };
  for (const r of ctx.project.requirements) {
    const s = ctx.evaluation.requirements?.[r.id]?.status ?? 'unchecked';
    counts[s] += 1;
  }
  return counts;
}

function linkName(project: Project, res: LinkResult): string {
  return project.links.find((l) => l.id === res.linkId)?.name ?? res.slug;
}

/** Gbit once either daily volume reaches 10 Gbit, else Mbit. */
function dailyVolumeUnit(d: { generatedBitsPerDay: number; downlinkCapacityBitsPerDay: number }): { unit: string; bits: number } {
  return Math.max(d.generatedBitsPerDay, d.downlinkCapacityBitsPerDay) >= 1e10 ? { unit: 'Gbit', bits: 1e9 } : { unit: 'Mbit', bits: 1e6 };
}

/** Detail text of a key figure whose inputs did not all evaluate (the reason is in the open issues). */
const NO_LOAD = 'No power loads entered';
/** "no mass entered for A, B", or null when every part has one. */
const blankMass = (ctx: ReportContext): string | null => {
  const m = ctx.evaluation.mass?.missing;
  return m?.length ? `no mass entered for ${m.slice(0, 6).join(', ')}${m.length > 6 ? ` and ${m.length - 6} more` : ''}` : null;
};
const INCOMPLETE = 'Incomplete: a value could not be read; see open issues';

export function buildKpis(ctx: ReportContext): Kpi[] {
  const { evaluation: ev, project } = ctx;
  const kpis: Kpi[] = [];
  const mass = ev.mass;
  const massProblem = budgetProblem(ev, 'mass');
  const blank = blankMass(ctx);
  const powerProblem = budgetProblem(ev, 'power');
  const dataProblem = budgetProblem(ev, 'data');
  kpis.push({
    id: 'mass_total',
    label: 'Total mass (with system margin)',
    value: mass?.totalWithSystemMargin ?? null,
    unit: 'kg',
    decimals: 3,
    ...(massProblem ? { status: 'error' as const } : blank ? { status: 'unchecked' as const } : {}),
    detail: massProblem ? INCOMPLETE : blank ? `Not final: ${blank}` : mass ? `CBE ${fmtNumber(mass.totalCbe, 3)} kg · MEV ${fmtNumber(mass.totalMev, 3)} kg · +${fmtNumber(mass.systemMarginPct, 0)} % system` : undefined,
  });
  const sc = ev.power?.scenario;
  const noLoad = !powerProblem && sc?.energyConsumedWh === 0;
  if (sc) {
    kpis.push({
      id: 'power_margin',
      label: 'Power margin (orbit scenario)',
      value: noLoad ? null : sc.marginPct,
      unit: '%',
      decimals: 1,
      status: powerProblem ? 'error' : noLoad ? 'unchecked' : sc.positive && sc.energyBalanceWh >= 0 ? 'pass' : 'fail',
      detail: powerProblem ? INCOMPLETE : noLoad ? NO_LOAD : `Energy balance ${fmtNumber(sc.energyBalanceWh, 2)} Wh/orbit`,
    });
    const maxDod = ev.power.battery?.maxDodPct;
    kpis.push({
      id: 'dod',
      label: 'Battery depth of discharge',
      value: noLoad || !Number.isFinite(sc.dodPct) ? null : sc.dodPct,
      unit: '%',
      decimals: 1,
      status: powerProblem ? 'error' : noLoad ? 'unchecked' : Number.isFinite(maxDod) ? (sc.dodPct <= maxDod ? 'pass' : 'fail') : undefined,
      detail: powerProblem ? INCOMPLETE : noLoad ? NO_LOAD : Number.isFinite(maxDod) ? `limit ${fmtNumber(maxDod, 0)} %` : undefined,
    });
  }
  const data = ev.data;
  if (data) {
    const vol = dailyVolumeUnit(data);
    kpis.push({
      id: 'data_margin',
      label: 'Data margin (per day)',
      value: data.generatedBitsPerDay === 0 ? null : data.marginPct,
      unit: '%',
      decimals: 1,
      status: dataProblem ? 'error' : data.generatedBitsPerDay === 0 ? 'unchecked' : !Number.isFinite(data.marginPct) ? 'error' : data.marginPct >= 0 ? 'pass' : 'fail',
      detail: dataProblem ? INCOMPLETE : data.generatedBitsPerDay === 0 ? 'No data generation entered' : `${fmtNumber(data.generatedBitsPerDay / vol.bits, 1)} ${vol.unit} generated / ${fmtNumber(
        data.downlinkCapacityBitsPerDay / vol.bits,
        1,
      )} ${vol.unit} capacity`,
    });
  }
  for (const l of ctx.links) {
    kpis.push({
      id: `link_${l.slug}`,
      label: `Link margin: ${linkName(project, l)}`,
      value: Number.isFinite(l.marginDb) ? l.marginDb : null,
      unit: 'dB',
      decimals: 1,
      status: linkStatus(l.marginDb),
      detail: `Eb/N0 ${fmtNumber(l.ebn0Db, 1)} dB at ${fmtNumber(l.slantRangeKm, 0)} km`,
    });
  }
  if (ctx.orbit) {
    kpis.push({
      id: 'eclipse_max',
      label: 'Max eclipse fraction',
      value: pct(ctx.orbit.envelope?.eclipseFractionMax),
      unit: '%',
      decimals: 1,
      detail: `max ${fmtNumber(ctx.orbit.envelope?.eclipseDurationMaxMin, 1)} min per orbit`,
    });
    kpis.push({
      id: 'contact',
      label: 'Ground contact',
      value: ctx.orbit.contactMinPerDay,
      unit: 'min/day',
      decimals: 1,
      detail: `${fmtNumber(ctx.orbit.passesPerDay, 1)} passes/day · max gap ${fmtNumber(ctx.orbit.maxGapHours, 1)} h`,
    });
  }
  kpis.push(...phase2Kpis(ctx), ...adcsKpis(ctx));
  const counts = requirementCounts(ctx);
  const total = project.requirements.length;
  kpis.push({
    id: 'requirements',
    label: 'Requirements passing',
    value: counts.pass,
    unit: `of ${total}`,
    decimals: 0,
    status: counts.fail > 0 || counts.error > 0 ? 'fail' : counts.warn > 0 ? 'warn' : total > 0 ? 'pass' : 'unchecked',
    detail: `${counts.warn} warn · ${counts.fail} fail · ${counts.error} error · ${counts.unchecked} unchecked`,
  });
  return kpis;
}

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */

const POLICY_LABEL: Record<string, string> = {
  'cubesat-simple': 'CubeSat simple (maturity classes)',
  'esa-sre-pa': 'ESA SRE-PA (maturity margins)',
  'aiaa-s120a-like': 'AIAA S-120A-like (mass growth allowance)',
  none: 'None',
};

export function buildSummary(ctx: ReportContext, kpis = buildKpis(ctx)): Section {
  const p = ctx.project;
  const counts = requirementCounts(ctx);
  const info = kvTable('project', 'Project', [
    ['Project', t(p.name)],
    ['Description', t(p.description ?? '')],
    ['Margin policy', t(POLICY_LABEL[p.marginPolicy] ?? p.marginPolicy)],
    ['System margin', n(p.systemMarginPct, 1), '%'],
    ['Components', n(p.components.length, 0)],
    ['Operating modes', n(p.modes.length, 0)],
    ['Requirements', n(p.requirements.length, 0)],
  ]);
  const kpiTable: Table = {
    id: 'kpis',
    title: 'Key figures',
    columns: [
      { header: 'Metric', width: 36 },
      { header: 'Value', align: 'right', width: 14 },
      { header: 'Unit', width: 10 },
      { header: 'Status', align: 'center', width: 12 },
      { header: 'Detail', width: 60 },
    ],
    rows: kpis.map((k) => [
      t(k.label),
      n(k.value, k.decimals, { bold: true }),
      t(k.unit),
      k.status ? statusCell(k.status) : t(''),
      t(k.detail ?? ''),
    ]),
  };
  const m = ctx.evaluation.mass;
  const massKv = kvTable('mass_totals', 'Mass totals', [
    ['Total CBE', n(m?.totalCbe, 3), 'kg'],
    ['Total MEV (with equipment margins)', n(m?.totalMev, 3), 'kg'],
    ['System margin', n(m?.systemMarginPct, 1), '%'],
    ['Total with system margin', n(m?.totalWithSystemMargin, 3, { bold: true }), 'kg'],
    ['Effective margin over CBE', n(m?.effectiveMarginPct, 1), '%'],
  ]);
  const reqTable: Table = {
    id: 'req_counts',
    title: 'Requirements status',
    columns: [
      { header: 'Status', width: 14 },
      { header: 'Count', align: 'right', width: 10 },
    ],
    rows: (['pass', 'warn', 'fail', 'error', 'unchecked'] as CheckStatus[]).map((s) => [statusCell(s), n(counts[s], 0)]),
  };
  return { id: 'summary', sheetName: 'Summary', title: 'Summary', tables: [info, kpiTable, massKv, reqTable, buildOpenIssues(ctx)] };
}

/**
 * Open issues for reviewers: failing/erroring/warning requirements, non-closing links and every
 * warning raised by the power, data, orbit and link calculations, plus evaluation errors.
 */
export function buildOpenIssues(ctx: ReportContext): Table {
  const rows: Cell[][] = [];
  const add = (area: string, item: string, status: CheckStatus, detail: string) =>
    rows.push([t(area, { bold: true }), t(item), statusCell(status), t(detail)]);
  const order: CheckStatus[] = ['fail', 'error', 'warn'];
  for (const st of order) {
    for (const r of ctx.project.requirements) {
      const ev = ctx.evaluation.requirements?.[r.id];
      if (ev?.status === st) {
        const detail =
          ev.message ??
          (ev.marginPct !== undefined && Number.isFinite(ev.marginPct) ? `margin ${fmtNumber(ev.marginPct, 1)} %` : ev.renderedText);
        add('Requirement', `${r.identifier} ${r.title}`, st, detail);
      }
    }
  }
  for (const l of ctx.links) {
    const name = linkName(ctx.project, l);
    for (const w of l.warnings) add('Link', name, linkStatus(l.marginDb) === 'fail' ? 'fail' : 'warn', w);
  }
  const blank = blankMass(ctx);
  if (blank) add('Mass', 'Mass budget', 'unchecked', `${blank}. The totals are too low`);
  for (const w of ctx.evaluation.power?.warnings ?? []) add('Power', 'Power budget', 'warn', w);
  for (const w of ctx.evaluation.data?.warnings ?? []) add('Data', 'Data budget', 'warn', w);
  for (const w of ctx.orbit?.warnings ?? []) add('Orbit', 'Orbit analysis', 'warn', w);
  if (!ctx.orbit) add('Orbit', 'Orbit analysis', 'unchecked', 'Orbit not computed for this report; budgets use entered values.');
  for (const [area, item, st, detail] of [...phase2Issues(ctx), ...adcsIssues(ctx)]) add(area, item, st, detail);
  for (const e of ctx.evaluation.errors ?? []) add('Model', e.where, 'error', e.message);
  return {
    id: 'open_issues',
    title: 'Open issues and warnings',
    columns: [
      { header: 'Area', width: 12 },
      { header: 'Item', width: 30 },
      { header: 'Status', align: 'center', width: 11 },
      { header: 'Detail', width: 80 },
    ],
    rows: rows.length ? rows : [[t('-'), t('No open issues'), statusCell('pass'), t('All checks pass and no warnings were raised.')]],
  };
}

export function buildMassBudget(ctx: ReportContext): Section {
  const m = ctx.evaluation.mass;
  const rows: Cell[][] = (m?.rows ?? []).map((r) => [
    t(r.name, { indent: r.depth, bold: r.depth === 0 }),
    n(r.quantity, 0),
    n(r.cbe, 3),
    n(r.marginPct, 1),
    n(r.mev, 3),
    n(r.percentOfTotal, 1),
  ]);
  if (m) {
    rows.push([t('Total CBE', { bold: true }), n(null), n(m.totalCbe, 3, { bold: true }), n(null), n(null), n(null)]);
    rows.push([t('Total MEV (equipment margins)', { bold: true }), n(null), n(null), n(null), n(m.totalMev, 3, { bold: true }), n(null)]);
    rows.push([t(`System margin`, { bold: true }), n(null), n(null), n(m.systemMarginPct, 1, { bold: true }), n(null), n(null)]);
    rows.push([
      t('Total with system margin', { bold: true }),
      n(null),
      n(null),
      n(m.effectiveMarginPct, 1, { bold: true }),
      n(m.totalWithSystemMargin, 3, { bold: true }),
      n(null),
    ]);
  }
  return {
    id: 'mass',
    sheetName: 'Mass budget',
    title: 'Mass budget',
    tables: [
      {
        id: 'mass_rows',
        columns: [
          { header: 'Component', width: 40 },
          { header: 'Qty', align: 'right', width: 6 },
          { header: 'CBE (kg)', align: 'right', decimals: 3, width: 12 },
          { header: 'Margin (%)', align: 'right', decimals: 1, width: 11 },
          { header: 'MEV (kg)', align: 'right', decimals: 3, width: 12 },
          { header: '% of total', align: 'right', decimals: 1, width: 11 },
        ],
        rows,
        note:
          'CBE = current best estimate; MEV = maximum expected value (CBE + maturity margin). Totals include quantities and children. ' +
          'The "Total with system margin" row shows the effective margin over CBE.',
      },
    ],
  };
}

function modeName(project: Project, id: string, fallback?: string): string {
  return project.modes.find((m) => m.id === id)?.name ?? fallback ?? id;
}

export function buildPowerByMode(ctx: ReportContext): Section {
  const pw = ctx.evaluation.power;
  const maxDod = pw?.battery?.maxDodPct;
  const problem = budgetProblem(ctx.evaluation, 'power');
  const rows: Cell[][] = (pw?.perMode ?? []).map((m) => {
    const ok = m.continuous.positive && (!Number.isFinite(maxDod) || m.continuous.dodPct <= maxDod);
    return [
      t(modeName(ctx.project, m.modeId, m.name)),
      n(m.loadCbeW, 2),
      n(m.loadMevW, 2),
      n(m.loadWithSystemMarginW, 2),
      n(pct(m.orbitFraction), 1),
      n(pct(m.eclipseFraction), 1),
      n(m.continuous.avgGenerationW, 2),
      n(m.continuous.marginW, 2),
      n(m.continuous.marginPct, 1),
      n(m.continuous.eclipseEnergyWh, 2),
      n(m.continuous.dodPct, 1),
      statusCell(problem ? 'error' : ok ? 'pass' : 'fail'),
    ];
  });
  return {
    id: 'power_modes',
    sheetName: 'Power by mode',
    title: 'Power by operating mode',
    tables: [
      {
        id: 'power_modes_table',
        columns: [
          { header: 'Mode', width: 22 },
          { header: 'Load CBE (W)', align: 'right', width: 12 },
          { header: 'Load MEV (W)', align: 'right', width: 12 },
          { header: 'Load + sys. margin (W)', align: 'right', width: 14 },
          { header: 'Orbit fraction (%)', align: 'right', width: 12 },
          { header: 'In eclipse (%)', align: 'right', width: 11 },
          { header: 'Avg generation (W)', align: 'right', width: 13 },
          { header: 'Continuous margin (W)', align: 'right', width: 14 },
          { header: 'Continuous margin (%)', align: 'right', width: 14 },
          { header: 'Eclipse energy (Wh)', align: 'right', width: 13 },
          { header: 'DoD (%)', align: 'right', width: 9 },
          { header: 'Status', align: 'center', width: 10 },
        ],
        rows,
        note:
          '"Continuous" columns assume the spacecraft stays in that mode for a whole orbit (worst case per mode). ' +
          'Orbit fraction is the share of each orbit in the nominal scenario. Status: power-positive and DoD within the battery limit.',
      },
    ],
  };
}

export function buildPowerBalance(ctx: ReportContext): Section {
  const pw = ctx.evaluation.power;
  if (!pw) return { id: 'power_balance', sheetName: 'Power balance', title: 'Power balance', tables: [], paragraphs: ['No power budget.'] };
  const sc = pw.scenario;
  const okDod = !Number.isFinite(pw.battery?.maxDodPct) || sc.dodPct <= pw.battery.maxDodPct;
  const status: CheckStatus = budgetProblem(ctx.evaluation, 'power') ? 'error' : sc.energyConsumedWh === 0 ? 'unchecked' : sc.positive && okDod ? 'pass' : 'fail';
  const kv = kvTable('power_scenario', 'Orbit scenario (nominal mode mix)', [
    ['Orbit period', n(pw.periodMin, 2), 'min'],
    ['Eclipse fraction used for sizing', n(pct(pw.eclipseFractionUsed), 2), '%'],
    ['Eclipse duration', n(pw.eclipseMin, 2), 'min'],
    ['Sunlit duration', n(pw.sunlitMin, 2), 'min'],
    ['Array output while sunlit (EOL)', n(pw.sunlitGenerationW, 2), 'W'],
    ['Required array output (SMAD)', n(sc.requiredSunlitGenerationW, 2), 'W'],
    ['Orbit-average load', n(sc.avgLoadW, 2), 'W'],
    ['Orbit-average generation', n(sc.avgGenerationW, 2), 'W'],
    ['Energy generated per orbit', n(sc.energyGeneratedWh, 2), 'Wh'],
    ['Energy consumed per orbit', n(sc.energyConsumedWh, 2), 'Wh'],
    ['Energy balance per orbit', n(sc.energyBalanceWh, 2, { bold: true }), 'Wh'],
    ['Power margin', n(sc.marginPct, 1, { bold: true }), '%'],
    ['Eclipse energy drawn from battery', n(sc.eclipseEnergyWh, 2), 'Wh'],
    ['Battery capacity', n(pw.battery?.capacityWh, 2), 'Wh'],
    ['Depth of discharge', n(sc.dodPct, 1, { bold: true }), '%'],
    ['Maximum allowed depth of discharge', n(pw.battery?.maxDodPct, 1), '%'],
    ['Status', statusCell(status), ''],
  ]);
  const profile: Table = {
    id: 'power_profile',
    title: 'Load / generation profile over one orbit',
    pdf: false,
    columns: [
      { header: 'Time (min)', align: 'right', decimals: 2, width: 11 },
      { header: 'Mode', width: 20 },
      { header: 'Sunlit', align: 'center', width: 8 },
      { header: 'Load (W)', align: 'right', decimals: 2, width: 11 },
      { header: 'Generation (W)', align: 'right', decimals: 2, width: 14 },
      { header: 'State of charge (%)', align: 'right', decimals: 1, width: 16 },
    ],
    rows: (pw.profile ?? []).map((p) => [
      n(p.tMin, 2),
      t(modeName(ctx.project, p.modeId)),
      t(p.sunlit ? 'yes' : 'no'),
      n(p.loadW, 2),
      n(p.generationW, 2),
      n(p.socPct, 1),
    ]),
  };
  const tables = [kv, ...warningsTable('power_warnings', pw.warnings)];
  if (profile.rows.length > 0) tables.push(profile);
  const charts = [powerProfileChart(ctx), socChart(ctx)].filter((c): c is ChartSpec => !!c);
  return { id: 'power_balance', sheetName: 'Power balance', title: 'Power balance per orbit', tables, charts };
}

export function buildDataBudget(ctx: ReportContext): Section {
  const d = ctx.evaluation.data;
  if (!d) return { id: 'data', sheetName: 'Data budget', title: 'Data budget', tables: [], paragraphs: ['No data budget.'] };
  const status: CheckStatus = budgetProblem(ctx.evaluation, 'data') ? 'error' : d.generatedBitsPerDay === 0 ? 'unchecked' : !Number.isFinite(d.marginPct) ? 'error' : d.marginPct >= 0 ? 'pass' : 'fail';
  // One unit for both volumes: an imaging mission generates hundreds of thousands of Mbit a day.
  const vol = dailyVolumeUnit(d);
  const kv = kvTable('data_kv', 'Daily data budget', [
    ['Data generated per day', n(d.generatedBitsPerDay / vol.bits, 2), vol.unit],
    ['Downlink data rate', n(d.downlinkRateBps / 1e3, 2), 'kbit/s'],
    ['Ground contact per day', n(d.contactMinPerDay, 1), 'min'],
    ['Usable fraction of contact', n(pct(d.usableContactFraction), 1), '%'],
    ['Downlink capacity per day', n(d.downlinkCapacityBitsPerDay / vol.bits, 2), vol.unit],
    ['Data margin', n(d.marginPct, 1, { bold: true }), '%'],
    ['Onboard storage', n(d.storageBits !== undefined ? d.storageBits / 8e6 : null, 1), 'MB'],
    ['Days of storage at generation rate', n(d.daysOfStorage ?? null, 1), 'days'],
    ['Status', statusCell(status), ''],
  ]);
  const perMode: Table = {
    id: 'data_modes',
    title: 'Data generation by mode',
    columns: [
      { header: 'Mode', width: 22 },
      { header: 'Data rate (kbit/s)', align: 'right', decimals: 3, width: 14 },
      { header: 'Orbit fraction (%)', align: 'right', decimals: 1, width: 14 },
      { header: `Data per day (${vol.unit})`, align: 'right', decimals: 2, width: 15 },
    ],
    rows: d.perMode.map((m) => [
      t(modeName(ctx.project, m.modeId)),
      n(m.rateBps / 1e3, 3),
      n(pct(m.orbitFraction), 1),
      n(m.bitsPerDay / vol.bits, 2),
    ]),
  };
  return {
    id: 'data',
    sheetName: 'Data budget',
    title: 'Data budget',
    tables: [kv, perMode, ...warningsTable('data_warnings', d.warnings)],
  };
}

export function buildOrbit(ctx: ReportContext): Section {
  const o = ctx.orbit;
  if (!o) {
    return {
      id: 'orbit',
      sheetName: 'Orbit',
      title: 'Orbit',
      tables: [],
      paragraphs: ['Orbit results not available: the orbit has not been computed for this report. Power and data budgets use the values entered in the project.'],
    };
  }
  const e = o.envelope;
  const kv = kvTable(
    'orbit_kv',
    'Orbit summary',
    [
      ['Epoch', t(fmtDateTime(o.epoch))],
      ['Period', n(o.periodMin, 2), 'min'],
      ['Mean altitude', n(o.meanAltitudeKm, 1), 'km'],
      ['Perigee altitude', n(o.perigeeAltitudeKm, 1), 'km'],
      ['Apogee altitude', n(o.apogeeAltitudeKm, 1), 'km'],
      ['Inclination', n(o.inclinationDeg, 2), 'deg'],
      ['RAAN', n(o.raanDeg, 2), 'deg'],
      ['RAAN drift', n(o.raanRateDegPerDay, 4), 'deg/day'],
      ['Eclipse fraction (min / mean / max)', t(`${fmtNumber(pct(e?.eclipseFractionMin), 1)} / ${fmtNumber(pct(e?.eclipseFractionMean), 1)} / ${fmtNumber(pct(e?.eclipseFractionMax), 1)}`), '%'],
      ['Eclipse fraction, maximum', n(pct(e?.eclipseFractionMax), 2), '%'],
      ['Eclipse duration, maximum', n(e?.eclipseDurationMaxMin, 2), 'min'],
      ['Eclipse duration, mean', n(e?.eclipseDurationMeanMin, 2), 'min'],
      ['Beta angle range', t(`${fmtNumber(e?.betaMinDeg, 1)} to ${fmtNumber(e?.betaMaxDeg, 1)}`), 'deg'],
      ['Days without eclipse', n(e?.noEclipseDays, 0), 'days'],
      ['Ground contact (stations used for data)', n(o.contactMinPerDay, 1), 'min/day'],
      ['Passes per day', n(o.passesPerDay, 2), ''],
      ['Longest gap between contacts', n(o.maxGapHours, 2), 'h'],
      ['Model', t(o.model)],
      ['Computed at', t(fmtDateTime(o.computedAt))],
    ],
    `Envelope over ${e?.samples?.length ?? 0} daily samples.`,
  );
  const stations: Table = {
    id: 'orbit_stations',
    title: 'Ground stations',
    columns: [
      { header: 'Station', width: 22 },
      { header: 'Lat (deg)', align: 'right', decimals: 3, width: 10 },
      { header: 'Lon (deg)', align: 'right', decimals: 3, width: 10 },
      { header: 'Min el. (deg)', align: 'right', decimals: 1, width: 10 },
      { header: 'Passes/day', align: 'right', decimals: 2, width: 10 },
      { header: 'Mean pass (min)', align: 'right', decimals: 1, width: 12 },
      { header: 'Contact (min/day)', align: 'right', decimals: 1, width: 13 },
      { header: 'Max gap (h)', align: 'right', decimals: 1, width: 10 },
    ],
    rows: o.stations.map((s) => {
      const gs = ctx.project.groundStations.find((g) => g.id === s.stationId);
      return [
        t(gs?.name ?? s.stationId),
        n(gs?.latDeg ?? null, 3),
        n(gs?.lonDeg ?? null, 3),
        n(gs?.minElevationDeg ?? null, 1),
        n(s.passesPerDay, 2),
        n(s.meanPassMin, 1),
        n(s.contactMinPerDay, 1),
        n(s.maxGapHours, 1),
      ];
    }),
  };
  const envelope: Table = {
    id: 'orbit_envelope',
    title: 'Beta angle / eclipse envelope (daily)',
    pdf: false,
    columns: [
      { header: 'Date (UTC)', width: 20 },
      { header: 'Beta (deg)', align: 'right', decimals: 2, width: 10 },
      { header: 'Eclipse fraction (%)', align: 'right', decimals: 2, width: 16 },
      { header: 'Eclipse (min)', align: 'right', decimals: 2, width: 12 },
    ],
    rows: (e?.samples ?? []).map((s) => [t(fmtDateTime(s.t)), n(s.betaDeg, 2), n(pct(s.eclipseFraction), 2), n(s.eclipseMin, 2)]),
  };
  const tables: Table[] = [kv, stations, ...warningsTable('orbit_warnings', o.warnings)];
  if (envelope.rows.length) tables.push(envelope);
  return { id: 'orbit', sheetName: 'Orbit', title: 'Orbit, eclipse and ground contact', tables, charts: envelopeCharts(ctx) };
}

export const PDF_PASSES_PER_STATION = 12;

export function buildPasses(ctx: ReportContext): Section {
  const o = ctx.orbit;
  if (!o) {
    return { id: 'passes', sheetName: 'Passes', title: 'Ground-station passes', tables: [], paragraphs: ['Orbit results not available: no passes computed.'] };
  }
  const tables: Table[] = o.stations.map((s) => {
    const gs = ctx.project.groundStations.find((g) => g.id === s.stationId);
    return {
      id: `passes_${s.stationId}`,
      title: `${gs?.name ?? s.stationId} (${s.passes.length} passes, min elevation ${fmtNumber(gs?.minElevationDeg ?? null, 0)} deg)`,
      pdfMaxRows: PDF_PASSES_PER_STATION,
      columns: [
        { header: 'AOS (UTC)', width: 20 },
        { header: 'LOS (UTC)', width: 20 },
        { header: 'Max elevation at (UTC)', width: 20 },
        { header: 'Duration (min)', align: 'right', decimals: 1, width: 12 },
        { header: 'Max el. (deg)', align: 'right', decimals: 1, width: 11 },
        { header: 'Sat. sunlit (%)', align: 'right', decimals: 0, width: 12 },
        { header: 'Station dark', align: 'center', width: 11 },
      ],
      rows: [...s.passes].sort((a, b) => Date.parse(a.aos) - Date.parse(b.aos)).map((p) => [
        t(fmtDateTime(p.aos)),
        t(fmtDateTime(p.los)),
        t(fmtDateTime(p.tca)),
        n(p.durationSec / 60, 1),
        n(p.maxElevationDeg, 1),
        n(pct(p.sunlitFraction), 0),
        t(p.stationDark ? 'yes' : 'no'),
      ]),
    };
  });
  return {
    id: 'passes',
    sheetName: 'Passes',
    title: 'Ground-station passes',
    tables,
    paragraphs:
      o.stations.length === 0 ? ['No ground stations defined.'] : [`Analysis window passes; times in UTC. Model: ${o.model}.`],
  };
}

const UNIT_DECIMALS: Record<string, number> = {
  dB: 2,
  dBW: 2,
  dBi: 2,
  'dB/K': 2,
  dBHz: 2,
  'dBW/K/Hz': 1,
  K: 1,
  km: 1,
  MHz: 3,
  'bit/s': 0,
  W: 3,
  deg: 1,
};

export function buildLinks(ctx: ReportContext): Section {
  const p = ctx.project;
  const summary: Table = {
    id: 'links_summary',
    title: 'Link summary',
    columns: [
      { header: 'Link', width: 28 },
      { header: 'Direction', width: 10 },
      { header: 'Freq. (MHz)', align: 'right', decimals: 3, width: 11 },
      { header: 'Rate (kbit/s)', align: 'right', decimals: 2, width: 11 },
      { header: 'Elev. (deg)', align: 'right', decimals: 1, width: 9 },
      { header: 'Slant range (km)', align: 'right', decimals: 1, width: 12 },
      { header: 'EIRP (dBW)', align: 'right', decimals: 2, width: 10 },
      { header: 'FSPL (dB)', align: 'right', decimals: 2, width: 10 },
      { header: 'G/T (dB/K)', align: 'right', decimals: 2, width: 10 },
      { header: 'C/N0 (dBHz)', align: 'right', decimals: 2, width: 11 },
      { header: 'Eb/N0 (dB)', align: 'right', decimals: 2, width: 10 },
      { header: 'Margin (dB)', align: 'right', decimals: 2, width: 10 },
      { header: 'Status', align: 'center', width: 10 },
    ],
    rows: ctx.links.map((l) => {
      const input: LinkBudgetInput | undefined = p.links.find((x) => x.id === l.linkId);
      return [
        t(input?.name ?? l.slug),
        t(input?.direction ?? ''),
        n(input?.frequencyMHz ?? null),
        n(input ? input.dataRateBps / 1e3 : null),
        n(input?.elevationDeg ?? null),
        n(l.slantRangeKm),
        n(l.eirpDbw),
        n(l.fsplDb),
        n(l.gOverTDbK),
        n(l.cn0DbHz),
        n(l.ebn0Db),
        n(l.marginDb, 2, { bold: true }),
        statusCell(linkStatus(l.marginDb)),
      ];
    }),
    note: `Status: PASS >= ${LINK_MARGIN_GUIDELINE_DB} dB (GSFC-STD-1000 Rev I guideline), WARN 0-${LINK_MARGIN_GUIDELINE_DB} dB, FAIL < 0 dB. Eb/N0 method; Boltzmann constant -228.6 dBW/K/Hz.`,
  };
  const tables: Table[] = [summary];
  for (const l of ctx.links) {
    const input = p.links.find((x) => x.id === l.linkId);
    tables.push({
      id: `link_${l.slug}`,
      title: `${input?.name ?? l.slug} (${input?.direction ?? 'link'})`,
      columns: [
        { header: 'Parameter', width: 36 },
        { header: '+/-', align: 'center', width: 5 },
        { header: 'Value', align: 'right', width: 12 },
        { header: 'Unit', width: 10 },
        { header: 'Note', width: 60 },
      ],
      rows: [
        ...l.items.map((it) => {
          const isResult = it.sign === '=';
          const isMargin = it.key === 'margin';
          return [
            t(it.label, { bold: isResult }),
            t(it.sign === '=' ? '=' : it.sign),
            n(it.value, UNIT_DECIMALS[it.unit] ?? 2, isMargin ? { bold: true, status: linkStatus(it.value) } : { bold: isResult }),
            t(it.unit),
            t(it.note ?? ''),
          ];
        }),
        ...l.warnings.map((w) => [t('Warning', { status: 'warn' }), t(''), n(null), t(''), t(w)]),
      ],
      note: input?.notes,
    });
  }
  return {
    id: 'links',
    sheetName: 'Link budgets',
    title: 'RF link budgets',
    tables,
    paragraphs: ctx.links.length === 0 ? ['No link budgets defined.'] : undefined,
  };
}

/** Angles are dimensionless (radians) inside the engine: units per radian. */
const ANGLE: Record<string, number> = { deg: 180 / Math.PI, arcmin: (180 / Math.PI) * 60, arcsec: (180 / Math.PI) * 3600, mrad: 1000 };

/** Put both sides of a requirement in the same display unit (chosen from the limit). */
export function requirementSides(ev: RequirementEval | undefined): { left: number | null; right: number | null; unit: string; decimals: number } {
  if (!ev || (ev.left === undefined && ev.right === undefined)) return { left: null, right: null, unit: '', decimals: 2 };
  const ref = ev.right !== undefined && Number.isFinite(ev.right) && ev.right !== 0 ? ev.right : ev.left ?? 0;
  const d = toDisplay(ref, ev.unit);
  const factor = ref !== 0 ? d.value / ref : toDisplay(1, ev.unit).value;
  const conv = (x: number | undefined) => (x === undefined || !Number.isFinite(x) ? null : x * factor);
  // A bare ratio is unreadable in a compliance matrix: print it in the unit the check is written in.
  if (d.unit === '' && ev.displayUnit === '%') return { left: conv(ev.left && ev.left * 100), right: conv(ev.right && ev.right * 100), unit: '%', decimals: 1 };
  if (d.unit === '' && ev.displayUnit?.startsWith('dB')) return { left: conv(ev.left), right: conv(ev.right), unit: ev.displayUnit, decimals: 2 };
  const angle = d.unit === '' && ev.displayUnit ? ANGLE[ev.displayUnit] : undefined;
  if (angle) return { left: conv(ev.left && ev.left * angle), right: conv(ev.right && ev.right * angle), unit: ev.displayUnit!, decimals: 3 };
  return { left: conv(ev.left), right: conv(ev.right), unit: d.unit, decimals: d.decimals };
}

export function buildRequirements(ctx: ReportContext): Section {
  const rows: Cell[][] = ctx.project.requirements.map((r) => {
    const ev = ctx.evaluation.requirements?.[r.id];
    const status: CheckStatus = ev?.status ?? 'unchecked';
    const sides = requirementSides(ev);
    const check = r.check ? `${r.check.left} ${r.check.op} ${r.check.right}` : '';
    return [
      t(r.identifier, { bold: true }),
      t(r.title),
      t(ev?.renderedText ?? r.text),
      t(check),
      n(sides.left, sides.decimals),
      n(sides.right, sides.decimals),
      t(sides.unit),
      n(ev?.marginPct ?? null, 1),
      statusCell(status),
      t([r.verification.join(', '), ev?.message].filter(Boolean).join(' · ')),
    ];
  });
  return {
    id: 'requirements',
    sheetName: 'Requirements',
    title: 'Requirements compliance',
    tables: [
      {
        id: 'requirements_table',
        columns: [
          { header: 'ID', width: 10 },
          { header: 'Title', width: 24 },
          { header: 'Requirement', width: 60 },
          { header: 'Check', width: 30 },
          { header: 'Actual', align: 'right', width: 11 },
          { header: 'Limit', align: 'right', width: 11 },
          { header: 'Unit', width: 8 },
          { header: 'Margin (%)', align: 'right', decimals: 1, width: 10 },
          { header: 'Status', align: 'center', width: 11 },
          { header: 'Verification / message', width: 30 },
        ],
        rows,
        note: 'Margin is the headroom to the limit as a percentage of the limit (positive = compliant). WARN = passing but within the warning band.',
      },
    ],
  };
}

/** Close-out per requirement and method. Only when the project tracks verification (a result, source or waiver exists). */
export function buildCloseout(ctx: ReportContext): Section | null {
  if (!ctx.project.requirements.some((r) => r.records?.length || r.source || r.waiver)) return null;
  const rows = closeOut(ctx.project, ctx.evaluation, ctx.ext ?? { links: ctx.links });
  const count = (s: CloseOut) => rows.filter((r) => r.state === s).length;
  const cells: Cell[][] = rows.flatMap((r) =>
    (r.methods.length && r.state !== 'waived' ? r.methods : [null]).map((m) => {
      const { state, detail } = lineState(r, m);
      return [
        t(r.requirement.identifier, { bold: true }),
        t(r.requirement.title),
        t([r.requirement.source?.document, r.requirement.source?.clause].filter(Boolean).join(', ')),
        t(m?.method ?? r.requirement.verification.join(', ')),
        statusCell(CLOSEOUT_STATUS[state], CLOSEOUT_LABEL[state].toUpperCase()),
        t(detail),
        t(m?.record?.date ?? ''),
        t(m?.record?.by ?? ''),
      ];
    }),
  );
  return {
    id: 'closeout',
    sheetName: 'Close-out',
    title: 'Verification close-out',
    tables: [
      {
        id: 'closeout_table',
        columns: [
          { header: 'ID', width: 10 },
          { header: 'Title', width: 26 },
          { header: 'Source', width: 24 },
          { header: 'Method', width: 11 },
          { header: 'Close-out', align: 'center', width: 11 },
          { header: 'Proof or open point', width: 52 },
          { header: 'Date', width: 11 },
          { header: 'By', width: 14 },
        ],
        rows: cells,
        note:
          `${(['verified', 'waived', 'open', 'recheck', 'failed'] as const).map((s) => `${count(s)} ${CLOSEOUT_LABEL[s].toLowerCase()}`).join(', ')}. ` +
          'A live check counts as analysis. RECHECK = a passed result that no longer matches the current limit or design.',
      },
    ],
  };
}

export function buildParameters(ctx: ReportContext): Section {
  const rows: Cell[][] = ctx.project.parameters.map((p) => {
    const ev = ctx.evaluation.params?.[p.id];
    const d = ev && !ev.error ? toDisplay(ev.si, ev.unit) : null;
    return [
      t(p.name),
      t(p.slug),
      t(p.expr),
      n(d ? d.value : null, d?.decimals ?? 3),
      t(d ? d.unit : ''),
      t(ev?.error ? `Error: ${ev.error}` : p.notes ?? '', ev?.error ? { status: 'error' } : {}),
    ];
  });
  return {
    id: 'parameters',
    sheetName: 'Parameters',
    title: 'Parameters',
    tables: [
      {
        id: 'parameters_table',
        columns: [
          { header: 'Name', width: 30 },
          { header: 'Identifier', width: 18 },
          { header: 'Expression', width: 28 },
          { header: 'Value', align: 'right', width: 12 },
          { header: 'Unit', width: 8 },
          { header: 'Notes', width: 40 },
        ],
        rows,
      },
    ],
    paragraphs: rows.length === 0 ? ['No parameters defined.'] : undefined,
  };
}

export function buildProvenance(ctx: ReportContext): Section {
  const p = ctx.project;
  const kv = kvTable('provenance_kv', 'Provenance', [
    ['Generated by', t(GENERATOR)],
    ['App version', t(ctx.appVersion)],
    ['Generated at', t(fmtDateTime(ctx.generatedAt))],
    ['Project', t(p.name)],
    ['Project id', t(p.id)],
    ['Project schema version', n(p.schemaVersion, 0)],
    ['Project created', t(fmtDateTime(p.createdAt))],
    ['Project last updated', t(fmtDateTime(p.updatedAt))],
    ['Margin policy', t(POLICY_LABEL[p.marginPolicy] ?? p.marginPolicy)],
    ['System margin', n(p.systemMarginPct, 1), '%'],
    ['Power sizing case', t(`${p.power.eclipseCase} eclipse fraction`)],
    ['Orbit model', t(ctx.orbit?.model ?? 'not computed')],
    ['Orbit computed at', t(ctx.orbit ? fmtDateTime(ctx.orbit.computedAt) : '-')],
    ['Shadow model', t(p.orbit.analysis.shadowModel)],
    ['Orbit source', t(p.orbit.source + (p.orbit.noradId ? ` (NORAD ${p.orbit.noradId})` : ''))],
    ['Engine evaluation time', n(ctx.evaluation.durationMs, 1), 'ms'],
  ]);
  const models: Table = {
    id: 'provenance_models',
    title: 'Models and assumptions',
    columns: [
      { header: 'Area', width: 18 },
      { header: 'Model / assumption', width: 100 },
    ],
    rows: [
      ['Mass', 'Roll-up: total = quantity x (own + sum of children). MEV = CBE x (1 + maturity margin). System margin applied on top of the rolled-up MEV.'],
      ['Power', 'Per-orbit energy balance over the mode scenario; array sizing per SMAD: P_sa = (Pe·Te/Xe + Pd·Td/Xd)/Td with path efficiencies Xe, Xd. DoD = eclipse energy / battery capacity.'],
      ['Data', 'Generated = sum over modes of rate x orbit fraction x 86400 s. Capacity = downlink rate x contact time per day x usable fraction.'],
      ['Orbit', ctx.orbit?.model ?? 'Orbit not computed for this report.'],
      ...(ctx.evaluation.massProperties ? [['Mass properties', 'CG and inertia by the parallel-axis theorem from component positions and uniform solids. Pointing: New SMAD section 19.1 torques and sizing; ECSS-E-HB-60-10A error combination.']] : []),
      ['Link', 'Eb/N0 method in AMSAT/IARU Link Model order: EIRP - pointing - polarization - FSPL - atmospheric - ionospheric - rain = isotropic level; C/N0 = level - Rx pointing + G/T + 228.6; margin = Eb/N0 - required - implementation loss. FSPL = 20 log10(4 pi d / lambda); slant range on a spherical Earth (R = 6378.137 km).'],
      ['Atmosphere', 'When not entered, atmospheric loss is an approximate elevation table (Ippolito via AMSAT/IARU), roughly scaled above 2 GHz; not ITU-R P.676/P.618.'],
      ['Link margin', `Guideline >= ${LINK_MARGIN_GUIDELINE_DB} dB (GSFC-STD-1000 Rev I).`],
      ['Validation', 'Link maths reproduces the AMSAT/IARU Link Model v2.5.5 NEUTRON-1 budget within 0.1 dB; see the in-app Validation page for all golden cases.'],
    ].map(([a, b]) => [t(a, { bold: true }), t(b)]),
  };
  const errs = ctx.evaluation.errors ?? [];
  const tables: Table[] = [kv, models];
  if (errs.length) {
    tables.push({
      id: 'provenance_errors',
      title: 'Evaluation errors',
      columns: [
        { header: 'Where', width: 30 },
        { header: 'Message', width: 80 },
      ],
      rows: errs.map((e) => [t(e.where), t(e.message, { status: 'error' })]),
    });
  }
  return {
    id: 'provenance',
    sheetName: 'Provenance',
    title: 'Provenance, models and assumptions',
    tables,
    paragraphs: [
      'This pack was generated automatically from the project model. Numbers are only as good as the inputs; check warnings and errors before using them for decisions.',
    ],
  };
}

/** The full report model, in workbook/PDF order. */
/** Document identifier, e.g. "DEMO-3U-DRP-20261221" (or the user's own from ctx.review). */
export function documentId(ctx: Pick<ReportContext, 'project' | 'generatedAt' | 'review'>): string {
  if (ctx.review?.documentId?.trim()) return ctx.review.documentId.trim();
  const slug = fileSlug(ctx.project.name).toUpperCase().slice(0, 24);
  const date = fmtDate(ctx.generatedAt).replace(/-/g, '');
  return `${slug}-DRP${/^\d{8}$/.test(date) ? '-' + date : ''}`;
}

export function reviewMeta(ctx: ReportContext): ReviewMeta {
  const r = ctx.review ?? {};
  return {
    phase: r.phase && r.phase !== 'other' ? r.phase : undefined,
    documentId: documentId(ctx),
    revision: r.revision?.trim() || undefined,
    author: r.author?.trim() || undefined,
    organisation: r.organisation?.trim() || undefined,
  };
}

export function buildReportModel(ctx: ReportContext): ReportModel {
  const kpis = buildKpis(ctx);
  const sections = [
    buildSummary(ctx, kpis),
    buildMassBudget(ctx),
    buildMassProperties(ctx),
    buildPowerByMode(ctx),
    buildPowerBalance(ctx),
    buildDataBudget(ctx),
    buildSimulation(ctx),
    buildPayload(ctx),
    buildThermal(ctx),
    buildOrbit(ctx),
    buildPasses(ctx),
    buildTargets(ctx),
    buildLifetime(ctx),
    buildDeltaV(ctx),
    buildPointing(ctx),
    buildLinks(ctx),
    buildTradeStudies(ctx),
    buildChanges(ctx),
    buildRequirements(ctx),
    buildCloseout(ctx),
    buildLaunch(ctx),
    buildParameters(ctx),
    buildProvenance(ctx),
    buildVerification(ctx),
  ]
    .filter((s): s is Section => s !== null)
    .map((s) => ({ ...s, sheetName: sheetName(s.sheetName) }));
  const review = reviewMeta(ctx);
  return {
    title: review.phase ? `${review.phase} design review data pack` : 'Design review data pack',
    projectName: ctx.project.name,
    projectDescription: ctx.project.description,
    generatedAt: ctx.generatedAt,
    appVersion: ctx.appVersion,
    kpis,
    requirementCounts: requirementCounts(ctx),
    sections,
    review,
  };
}

/** Text for a cell as shown in the PDF / previews. */
export function cellText(c: Cell, col?: Column): string {
  if (c.v === null) return '';
  if (typeof c.v === 'number') return fmtNumber(c.v, c.decimals ?? col?.decimals ?? 2);
  return c.v;
}

export { fmtDisplay };
