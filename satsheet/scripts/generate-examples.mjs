#!/usr/bin/env node
/**
 * Generate example review documents from the built-in samples using the REAL modules
 * (samples → orbit → link → engine → export). Output: public/examples/.
 *
 *   npm run examples                 (dated today)
 *   EXAMPLES_DATE=2026-12-22 npm run examples
 *
 * For each sample this writes:
 *   <id>-cdr-pack.pdf        CDR design review data pack (current design, with "Changes since PDR")
 *   <id>-budgets.xlsx        the same content as a workbook
 *   <id>-change-report.pdf   design change report (PDR → CDR)
 *   <id>-change-report.xlsx
 *
 * The "PDR" baseline is the sample as shipped; the "CDR" design applies a realistic change
 * (see DESIGN_CHANGES). TypeScript sources are loaded through Vite's SSR module loader, so no
 * extra runner (tsx, vite-node) is needed.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'public/examples');

const dateArg = process.env.EXAMPLES_DATE;
const generatedAt = dateArg ? new Date(`${dateArg.slice(0, 10)}T12:00:00Z`).toISOString() : new Date().toISOString();
const baselineAt = new Date(Date.parse(generatedAt) - 90 * 86400e3).toISOString(); // PDR ~3 months earlier

const ORGANISATION = 'Demo Space Co.';
const AUTHOR = 'Systems engineering';

/** Realistic PDR → CDR design changes per sample (anything else: battery upgrade if possible). */
const DESIGN_CHANGES = {
  'demo-3u': {
    summary: 'Swap the 1 W UHF transceiver for the 2 W model and raise the UHF downlink Tx power to 2 W.',
    apply(p, m) {
      let q = m.applyCatalogItem(p, 'c_uhf_trx', mustFind(m, 'comms-uhf-transceiver-2w'));
      const idx = q.links.findIndex((l) => l.id === 'l_uhf_down');
      if (idx >= 0) q = m.setVariable(q, { kind: 'config', path: `links.${idx}.txPowerW` }, '2 W');
      return q;
    },
  },
  'demo-6u-eo': {
    summary: 'Imager delivered 15 % heavier than estimated; X-band amplifier draws 15 W in downlink (was 13 W).',
    apply(p, m) {
      const imager = p.components.find((c) => c.id === 'c_imager');
      let q = p;
      if (imager?.values?.mass?.expr) {
        const lit = m.parseLiteral(imager.values.mass.expr);
        q = m.setVariable(q, { kind: 'componentValue', componentId: 'c_imager', property: 'mass' }, `${round(lit.value * 1.15, 3)} ${lit.unit}`);
      }
      if (q.components.some((c) => c.id === 'c_xband') && q.modes.some((md) => md.id === 'm_downlink'))
        q = m.setVariable(q, { kind: 'componentValue', componentId: 'c_xband', property: 'power', modeId: 'm_downlink' }, '15 W');
      return q;
    },
  },
  'estcube-1': {
    summary: 'Hypothetical CDR change: add a third 18650 cell (battery 15.5 -> 23.25 Wh, EPS +46 g).',
    apply(p, m) {
      const eps = p.components.find((c) => c.id === 'c_eps');
      let q = p;
      if (eps?.values?.mass?.expr) {
        const lit = m.parseLiteral(eps.values.mass.expr);
        const addKg = 0.046;
        const grams = lit.unit === 'g' ? lit.value + addKg * 1000 : null;
        q = m.setVariable(q, { kind: 'componentValue', componentId: 'c_eps', property: 'mass' }, grams !== null ? `${round(grams, 1)} g` : `${round(lit.si + addKg, 4)} kg`);
      }
      const wh = Number((p.power?.batteryCapacityWh ?? '').match(/[\d.]+/)?.[0] ?? NaN);
      if (Number.isFinite(wh)) q = m.setVariable(q, { kind: 'config', path: 'power.batteryCapacityWh' }, `${round(wh * 1.5, 2)} Wh`);
      return q;
    },
  },
};

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
function mustFind(m, id) {
  const item = m.findCatalogItem(id);
  if (!item) throw new Error(`catalogue item ${id} not found`);
  return item;
}

/** Fallback change: next-larger catalogue battery. */
function batteryUpgrade(p, m) {
  const bat = p.components.find((c) => /battery/i.test(c.slug) || /battery/i.test(c.name));
  const items = m.listCatalog().filter((i) => /^eps-battery-/.test(i.id));
  const cur = Number((p.power?.batteryCapacityWh ?? '').match(/[\d.]+/)?.[0] ?? NaN);
  const next = items.map((i) => ({ i, wh: Number(i.id.match(/(\d+)wh/)?.[1]) })).filter((x) => x.wh > cur).sort((a, b) => a.wh - b.wh)[0];
  if (!next) return null;
  let q = bat ? m.applyCatalogItem(p, bat.id, next.i) : p;
  q = m.setVariable(q, { kind: 'config', path: 'power.batteryCapacityWh' }, `${next.wh} Wh`);
  return { summary: `Upgrade the battery to ${next.wh} Wh.`, project: q };
}

/** Full pipeline for one design version: orbit → summary → links → evaluation. */
function analyse(project, m) {
  const orbit = m.computeOrbit(project.orbit, project.groundStations, {
    targets: project.targets?.length ? project.targets : undefined,
    nowIso: generatedAt,
  });
  const summary = m.summarizeOrbit(orbit);
  const altitudeKm = summary?.altitudeKm ?? orbit.meanAltitudeKm ?? project.orbit.elements?.altitudeKm ?? null;
  const links = [];
  for (const l of project.links) links.push(m.computeLink(l, { altitudeKm }));
  const evaluation = m.evaluateProject(project, { orbit: summary, links });
  return { orbit, summary, links, evaluation };
}

function batteryTrade(project, ext, m, evaluation) {
  const refs = new Set(evaluation.references.map((r) => r.ref));
  // Battery capacity is a power-config input (it does not drive component mass), so record DoD.
  const outputs = ['power.dod'].filter((r) => refs.has(r));
  if (!project.power?.batteryCapacityWh || outputs.length === 0) return [];
  const study = { id: 'ts_battery', name: 'Battery capacity', variable: { kind: 'config', path: 'power.batteryCapacityWh' }, range: { from: '20 Wh', to: '100 Wh', steps: 9 }, outputs };
  const result = m.runTradeStudy(project, ext, study);
  const { warnings: _w, ...plain } = result;
  return result.points.length ? [{ study, result: plain }] : [];
}

async function main() {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const load = (p) => server.ssrLoadModule(p);
    const m = {
      ...(await load('/src/samples/index.ts')),
      ...(await load('/src/engine/index.ts')),
      ...(await load('/src/orbit/index.ts')),
      ...(await load('/src/link/index.ts')),
    };
    const x = await load('/src/export/index.ts');
    const validation = [...m.runEngineGoldenCases(), ...m.runOrbitGoldenCases(), ...m.runLinkGoldenCases()];
    const failing = validation.filter((v) => !v.pass);
    console.log(`Golden cases: ${validation.length - failing.length}/${validation.length} pass`);

    mkdirSync(outDir, { recursive: true });
    const written = [];
    for (const sample of m.listSamples()) {
      const pdr = sample.build();
      const before = analyse(pdr, m);
      const change = DESIGN_CHANGES[sample.id]
        ? { summary: DESIGN_CHANGES[sample.id].summary, project: DESIGN_CHANGES[sample.id].apply(pdr, m) }
        : batteryUpgrade(pdr, m);
      if (!change) throw new Error(`no design change defined for ${sample.id}`);
      const baseline = m.createBaseline(pdr, 'PDR', 'Preliminary design review baseline', before.summary, { createdAt: baselineAt });
      const cdr = { ...change.project, baselines: [baseline], updatedAt: generatedAt };
      const after = analyse(cdr, m);
      const diff = m.diffProjects(baseline.snapshot, cdr);
      const impact = m.compareEvaluations(before.evaluation, after.evaluation, cdr, baseline.snapshot);
      const ID = sample.id.replace(/^demo-/, '').toUpperCase();
      const ctx = {
        project: cdr,
        evaluation: after.evaluation,
        orbit: after.orbit,
        links: after.links,
        generatedAt,
        appVersion: '0.1.0',
        comparison: { baselineName: 'PDR', baselineCreatedAt: baseline.createdAt, diff, impact },
        tradeStudies: batteryTrade(cdr, { orbit: after.summary, links: after.links }, m, after.evaluation),
        review: { phase: 'CDR', documentId: `SAT-${ID}-CDR-001`, revision: 'A', author: AUTHOR, organisation: ORGANISATION },
        validation,
      };
      const files = [
        [`${sample.id}-cdr-pack.pdf`, await x.renderPdf(ctx)],
        [`${sample.id}-budgets.xlsx`, await x.renderWorkbook(ctx)],
        [`${sample.id}-change-report.pdf`, await x.renderComparisonPdf(ctx)],
        [`${sample.id}-change-report.xlsx`, await x.renderComparisonWorkbook(ctx)],
      ];
      for (const [name, buf] of files) {
        writeFileSync(resolve(outDir, name), new Uint8Array(buf));
        written.push(`public/examples/${name}`);
      }
      const rs = Object.values(after.evaluation.requirements);
      const count = (s) => rs.filter((r) => r.status === s).length;
      console.log(`${sample.id}: ${change.summary}`);
      console.log(`  requirements pass ${count('pass')} / warn ${count('warn')} / fail ${count('fail')} / error ${count('error')}; ${impact.requirementChanges.length} status change(s)`);
    }
    console.log(written.map((f) => `  ${f}`).join('\n'));
  } finally {
    await server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
