/** Mission simulation and launch compliance sections (PDF chapters and XLSX sheets). */
import { checkLaunch, GUIDES_CHECKED_ON, LAUNCH_GUIDES, launchCg } from '../compliance/launch';
import type { CheckStatus, ReportContext } from '../model/types';
import { describeSimulation, simTimeIso, simulate, worstEclipse, type Finding } from '../sim';
import { CHART_COLORS } from './phase2';
import { n, statusCell, t, warningsTable, type ChartSpec, type Section, type Table } from './report-model';

const LEVEL: Record<Finding['level'], [CheckStatus, string]> = { ok: ['pass', 'OK'], info: ['unchecked', 'NOTE'], warn: ['warn', 'CHECK'], fail: ['fail', 'PROBLEM'] };

export function buildSimulation(ctx: ReportContext): Section | null {
  const sim = ctx.evaluation.sim;
  if (!sim) return null;
  const { inputs, result: r } = sim;
  const days = inputs.timeline.durationSec / 86400;
  const findings: Table = {
    id: 'sim_findings',
    title: `Battery and data over ${Number(days.toFixed(1))} days from ${simTimeIso(inputs.timeline, 0).slice(0, 10)}`,
    columns: [{ header: '', align: 'center', width: 11 }, { header: 'Result', width: 40 }, { header: 'Detail', width: 74 }],
    rows: describeSimulation(inputs, r, worstEclipse(ctx.orbit)).map((f) => [statusCell(...LEVEL[f.level]), t(f.title, { bold: true }), t(f.text)]),
    note: 'Reference case: battery full at the start, every pass works, no failures. Loads include margins, as in the power budget.',
  };
  const daily: Table = {
    id: 'sim_days',
    title: 'Day by day',
    columns: [
      { header: 'Day', align: 'right', decimals: 0, width: 6 },
      { header: 'Lowest charge (%)', align: 'right', decimals: 1, width: 16 },
      { header: 'Highest charge (%)', align: 'right', decimals: 1, width: 16 },
      { header: 'Captured (Mbit)', align: 'right', decimals: 1, width: 15 },
      { header: 'Delivered (Mbit)', align: 'right', decimals: 1, width: 15 },
      { header: 'Peak on board (Mbit)', align: 'right', decimals: 1, width: 18 },
      { header: 'Lost (Mbit)', align: 'right', decimals: 1, width: 12 },
    ],
    pdfMaxRows: 14,
    rows: r.days.map((d, i) => [n(i + 1), n(d.minSoc * 100), n(d.maxSoc * 100), n(d.capturedBits / 1e6), n(d.deliveredBits / 1e6), n(d.peakStorageBits / 1e6), n(d.lostBits / 1e6)]),
  };
  // Half a day either side of the deepest discharge.
  const x0 = Math.max(0, Math.min(r.minSocAt - 43200, inputs.timeline.durationSec - 86400));
  const pts = (simulate(inputs, {}, { series: true }).series ?? []).filter((p) => p.t >= x0 && p.t <= x0 + 86400);
  const charts: ChartSpec[] =
    pts.length > 1
      ? [{
          id: 'sim_soc', title: `Battery charge in the day around the deepest discharge (from ${simTimeIso(inputs.timeline, x0).slice(0, 16).replace('T', ' ')} UTC)`,
          xLabel: 'Hours', yLabel: 'State of charge (%)', xMin: 0, xMax: 24, yMin: 0, yMax: 100,
          series: [{ name: 'State of charge', color: CHART_COLORS.soc, points: pts.map((p) => [(p.t - x0) / 3600, p.soc * 100]) }],
          hLines: [{ y: (1 - inputs.maxDod) * 100, label: 'lowest allowed', color: CHART_COLORS.limit }],
        }]
      : [];
  return { id: 'simulation', sheetName: 'Mission simulation', title: 'Mission simulation', tables: [findings, ...warningsTable('sim_warnings', r.warnings), daily], charts };
}

const WORD: Record<CheckStatus, string> = { pass: 'MET', warn: 'DISCUSS', fail: 'NOT MET', unchecked: 'OPEN', error: 'ERROR' };

export function buildLaunch(ctx: ReportContext): Section | null {
  const cfg = ctx.project.launch;
  if (!cfg?.guides.length) return null;
  const rows = checkLaunch(ctx.project, ctx.evaluation, ctx.links, launchCg(ctx.evaluation));
  return {
    id: 'launch',
    sheetName: 'Launch compliance',
    title: 'Launch compliance',
    tables: LAUNCH_GUIDES.filter((g) => cfg.guides.includes(g.id)).map((g): Table => ({
      id: `launch_${g.id}`,
      title: `${g.name}, ${g.revision}`,
      columns: [{ header: 'Status', align: 'center', width: 11 }, { header: 'Clause', width: 12 }, { header: 'Requirement', width: 44 }, { header: 'Limit', width: 26 }, { header: 'This design', width: 26 }, { header: 'Note', width: 44 }],
      rows: rows.filter((r) => r.guide === g.id).map((r) => [statusCell(r.status, WORD[r.status]), t(r.clause), t(r.requirement), t(r.confirm ? '' : r.limit), t(r.confirm ? (r.status === 'pass' ? 'Confirmed by the team' : r.status === 'fail' ? 'Not met' : 'Not confirmed') : r.value), t(r.note ?? '')]),
      note: `Limits read from the document on ${GUIDES_CHECKED_ON}. OPEN = no value or confirmation yet. The launch agreement takes precedence.`,
    })),
  };
}
