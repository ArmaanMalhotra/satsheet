/**
 * Baseline comparison ("Changes since <baseline>") sections and the standalone
 * design change report model. Pure.
 */
import type { CheckStatus, FieldChange, MetricDelta, ReportContext } from '../model/types';
import { fmtDate, fmtDateTime } from './format';
import { kvTable, n, statusCell, t, type Cell, type Kpi, type ReportModel, type Section, type Table } from './report-model';
import { applyConversion, conversionFor, decimalsForQuantity } from './units';

/** Severity rank: lower is better. */
const RANK: Record<CheckStatus, number> = { pass: 0, warn: 1, unchecked: 2, error: 3, fail: 4 };

export function statusChange(before: CheckStatus, after: CheckStatus): 'improved' | 'regressed' | 'unchanged' {
  if (RANK[after] < RANK[before]) return 'improved';
  if (RANK[after] > RANK[before]) return 'regressed';
  return 'unchanged';
}

/** Metric delta converted to display units (same factor for before, after and Δ). */
export function displayMetric(m: MetricDelta): { before: number | null; after: number | null; delta: number | null; unit: string; decimals: number } {
  const ref = Math.max(Math.abs(m.before), Math.abs(m.after));
  // Link margins are stored as plain dB numbers; label them.
  const unit = !m.unit && !m.displayUnit && /^link\.[a-z0-9_]+\.(margin|ebn0|eirp)$/.test(m.ref) ? 'dB' : m.unit;
  const c = conversionFor(unit, m.displayUnit, ref);
  const before = applyConversion(m.before, c);
  const after = applyConversion(m.after, c);
  const delta = applyConversion(m.delta, c, true);
  const decimals = decimalsForQuantity(c.unit, [before, after, delta]);
  return { before, after, delta, unit: c.unit, decimals };
}

function metricsTable(id: string, title: string, metrics: MetricDelta[], maxPdf?: number): Table {
  return {
    id,
    title,
    pdfMaxRows: maxPdf,
    columns: [
      { header: 'Metric', width: 36 },
      { header: 'Before', align: 'right', width: 12 },
      { header: 'After', align: 'right', width: 12 },
      { header: 'Δ', align: 'right', width: 12 },
      { header: 'Δ %', align: 'right', decimals: 1, width: 9 },
      { header: 'Unit', width: 9 },
    ],
    rows: metrics.map((m) => {
      const d = displayMetric(m);
      const big = Number.isFinite(m.deltaPct) && Math.abs(m.deltaPct) >= 10;
      return [
        t(m.label),
        n(d.before, d.decimals),
        n(d.after, d.decimals, { bold: true }),
        n(d.delta, d.decimals, { bold: big }),
        n(Number.isFinite(m.deltaPct) ? m.deltaPct : null, 1, { bold: big }),
        t(d.unit),
      ];
    }),
  };
}

function changeCell(c: 'improved' | 'regressed' | 'unchanged'): Cell {
  if (c === 'improved') return { v: 'improved', status: 'pass', bold: true };
  if (c === 'regressed') return { v: 'regressed', status: 'fail', bold: true };
  return { v: 'unchanged' };
}

function requirementChangesTable(ctx: ReportContext): Table | null {
  const rc = ctx.comparison?.impact.requirementChanges ?? [];
  if (rc.length === 0) return null;
  const sorted = [...rc].sort((a, b) => RANK[b.after] - RANK[b.before] - (RANK[a.after] - RANK[a.before]));
  return {
    id: 'cmp_requirements',
    title: 'Requirement status changes',
    columns: [
      { header: 'ID', width: 10 },
      { header: 'Title', width: 30 },
      { header: 'Before', align: 'center', width: 11 },
      { header: 'After', align: 'center', width: 11 },
      { header: 'Change', align: 'center', width: 11 },
      { header: 'Margin before (%)', align: 'right', decimals: 1, width: 13 },
      { header: 'Margin after (%)', align: 'right', decimals: 1, width: 13 },
    ],
    rows: sorted.map((r) => [
      t(r.identifier, { bold: true }),
      t(r.title),
      statusCell(r.before),
      statusCell(r.after),
      changeCell(statusChange(r.before, r.after)),
      n(r.beforeMarginPct ?? null),
      n(r.afterMarginPct ?? null, 1, { bold: true }),
    ]),
  };
}

function componentTables(ctx: ReportContext): Table[] {
  const c = ctx.comparison?.diff.components;
  if (!c) return [];
  const rows: Cell[][] = [
    ...c.added.map((x) => [t('Added', { status: 'pass', bold: true }), t(x.name), t(''), t(''), t('')]),
    ...c.removed.map((x) => [t('Removed', { status: 'fail', bold: true }), t(x.name), t(''), t(''), t('')]),
    ...c.changed.flatMap((x) =>
      x.changes.map((f, i) => [
        i === 0 ? t('Changed', { status: 'warn', bold: true }) : t(''),
        t(i === 0 ? x.name : ''),
        t(f.label),
        t(f.before),
        t(f.after, { bold: true }),
      ]),
    ),
  ];
  if (rows.length === 0) return [];
  return [
    {
      id: 'cmp_components',
      title: `Product tree changes (${c.added.length} added, ${c.removed.length} removed, ${c.changed.length} changed)`,
      columns: [
        { header: 'Change', align: 'center', width: 10 },
        { header: 'Component', width: 30 },
        { header: 'Field', width: 22 },
        { header: 'Before', width: 22 },
        { header: 'After', width: 22 },
      ],
      rows,
    },
  ];
}

function fieldChangesTable(ctx: ReportContext): Table | null {
  const d = ctx.comparison?.diff;
  if (!d) return null;
  const groups: Array<[string, FieldChange[]]> = [
    ['Parameters', d.parameters],
    ['Modes', d.modes],
    ['Orbit', d.orbit],
    ['Links', d.links],
    ['Requirements', d.requirements],
    ['Other', d.other],
  ];
  const rows: Cell[][] = groups.flatMap(([g, fs]) => fs.map((f, i) => [t(i === 0 ? g : '', { bold: true }), t(f.label), t(f.before), t(f.after, { bold: true })]));
  if (rows.length === 0) return null;
  return {
    id: 'cmp_fields',
    title: 'Other input changes',
    columns: [
      { header: 'Area', width: 14 },
      { header: 'Item', width: 36 },
      { header: 'Before', width: 26 },
      { header: 'After', width: 26 },
    ],
    rows,
  };
}

export function comparisonCounts(ctx: ReportContext): { improved: number; regressed: number; inputs: number } {
  const cmp = ctx.comparison;
  if (!cmp) return { improved: 0, regressed: 0, inputs: 0 };
  const rc = cmp.impact.requirementChanges;
  const d = cmp.diff;
  const inputs =
    d.components.added.length + d.components.removed.length + d.components.changed.reduce((a, c) => a + c.changes.length, 0) +
    d.parameters.length + d.modes.length + d.orbit.length + d.links.length + d.requirements.length + d.other.length;
  return {
    improved: rc.filter((r) => statusChange(r.before, r.after) === 'improved').length,
    regressed: rc.filter((r) => statusChange(r.before, r.after) === 'regressed').length,
    inputs,
  };
}

function summaryTable(ctx: ReportContext): Table {
  const cmp = ctx.comparison!;
  const k = comparisonCounts(ctx);
  const d = cmp.diff.components;
  return kvTable('cmp_summary', 'Summary of changes', [
    ['Baseline', t(cmp.baselineName, { bold: true })],
    ['Baseline created', t(fmtDateTime(cmp.baselineCreatedAt))],
    ['Compared with', t(`current design (${fmtDateTime(ctx.generatedAt)})`)],
    ['Input changes', n(k.inputs, 0)],
    ['Components added / removed / changed', t(`${d.added.length} / ${d.removed.length} / ${d.changed.length}`)],
    ['Requirements improved', n(k.improved, 0, k.improved ? { status: 'pass' } : {})],
    ['Requirements regressed', n(k.regressed, 0, k.regressed ? { status: 'fail' } : {})],
  ]);
}

/** "Changes since <baseline>" section for the main review pack; null without a comparison. */
export function buildChanges(ctx: ReportContext): Section | null {
  const cmp = ctx.comparison;
  if (!cmp) return null;
  const tables: Table[] = [summaryTable(ctx)];
  if (cmp.impact.metrics.length) tables.push(metricsTable('cmp_metrics', 'Key budget metrics', cmp.impact.metrics));
  const rq = requirementChangesTable(ctx);
  if (rq) tables.push(rq);
  tables.push(...componentTables(ctx));
  const f = fieldChangesTable(ctx);
  if (f) tables.push(f);
  if (cmp.impact.changedRefs.length)
    tables.push({ ...metricsTable('cmp_refs', 'All changed values', cmp.impact.changedRefs, 25), pdf: true });
  return { id: 'changes', sheetName: 'Changes', title: `Changes since ${cmp.baselineName}`, tables };
}

/** Title of the standalone change report, e.g. "Design change report (PDR → CDR)". */
export function comparisonTitle(ctx: ReportContext): string {
  const from = ctx.comparison?.baselineName ?? 'baseline';
  const to = ctx.review?.phase && ctx.review.phase !== 'other' ? ctx.review.phase : 'current';
  return `Design change report (${from} → ${to})`;
}

/** Report model for the standalone design change report (2–4 pages). */
export function buildComparisonModel(ctx: ReportContext, base: Pick<ReportModel, 'review' | 'requirementCounts'>): ReportModel {
  const cmp = ctx.comparison;
  if (!cmp) throw new Error('No baseline comparison in the report context (ctx.comparison is empty).');
  const k = comparisonCounts(ctx);
  const kpis: Kpi[] = [
    { id: 'inputs', label: 'Input changes', value: k.inputs, unit: '', decimals: 0 },
    { id: 'improved', label: 'Requirements improved', value: k.improved, unit: '', decimals: 0, status: k.improved ? 'pass' : undefined },
    { id: 'regressed', label: 'Requirements regressed', value: k.regressed, unit: '', decimals: 0, status: k.regressed ? 'fail' : 'pass' },
  ];
  const sections: Section[] = [
    { id: 'cmp_overview', sheetName: 'Summary', title: 'Summary', tables: [summaryTable(ctx)] },
  ];
  if (cmp.impact.metrics.length)
    sections.push({ id: 'cmp_metrics', sheetName: 'Key metrics', title: 'Key budget metrics', tables: [metricsTable('cmp_metrics', '', cmp.impact.metrics)].map((x) => ({ ...x, title: undefined })) });
  const rq = requirementChangesTable(ctx);
  sections.push({
    id: 'cmp_requirements',
    sheetName: 'Requirements',
    title: 'Requirement status changes',
    tables: rq ? [{ ...rq, title: undefined }] : [],
    paragraphs: rq ? undefined : ['No requirement changed status.'],
  });
  const comp = componentTables(ctx);
  const f = fieldChangesTable(ctx);
  sections.push({
    id: 'cmp_inputs',
    sheetName: 'Input changes',
    title: 'Design input changes',
    tables: [...comp, ...(f ? [f] : [])],
    paragraphs: comp.length || f ? undefined : ['No design inputs changed.'],
  });
  if (cmp.impact.changedRefs.length)
    sections.push({
      id: 'cmp_refs',
      sheetName: 'All changed values',
      title: 'All changed values',
      tables: [{ ...metricsTable('cmp_refs', '', cmp.impact.changedRefs, 30), title: undefined }],
    });
  return {
    title: comparisonTitle(ctx),
    projectName: ctx.project.name,
    projectDescription: `Changes between baseline "${cmp.baselineName}" (${fmtDate(cmp.baselineCreatedAt)}) and the current design.`,
    generatedAt: ctx.generatedAt,
    appVersion: ctx.appVersion,
    kpis,
    requirementCounts: base.requirementCounts,
    sections,
    review: { ...base.review, documentId: base.review.documentId.includes('-DRP') ? base.review.documentId.replace('-DRP', '-DCR') : `${base.review.documentId}-DCR` },
  };
}

