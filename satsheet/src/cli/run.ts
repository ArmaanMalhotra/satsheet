/**
 * `satsheet` command line: check a project file in CI, compare two versions, export for other tools.
 * Pure apart from the injected `io`, so it is unit-tested without touching the disk.
 */
import type { CheckStatus, Project } from '../model/types';
import { compareEvaluations, countChanges, diffProjects, formatQuantity } from '../engine';
import { readProject } from '../ui/state/repair';
import { InteropError, toBasiliskScenario } from '../interop/basilisk';
import { toMassMeasurementProcedure, toVerificationProcedure } from '../interop/ingenium';
import { validateProjectFile } from '../model/validateProject';
import { closeOut } from '../compliance/verification';
import { evaluateFully, type FullEvaluation } from './evaluateFile';

export interface CliIo {
  readText(path: string): string;
  write(path: string, data: string | Uint8Array): void;
  out(line: string): void;
  err(line: string): void;
  nowIso(): string;
}

export const USAGE = `Satsheet command line

  satsheet check <project.json> [--strict] [--json]
      Evaluate every budget and requirement.
      Exit code 0: all checks pass. 1: a requirement or a recorded test fails, or a formula, orbit or link has an error.
      --strict also fails on "near limit", "not checked" and "recheck", when a part has no mass, and when there are no requirements.
  satsheet diff <old.json> <new.json> [--json]
      Markdown summary of what changed and which requirements it affected (for pull requests).
      Exit code 1 if a requirement got worse or a new formula, orbit or link error appeared.
  satsheet report <project.json> --pdf <file> | --xlsx <file>
      Write the design-review pack or the workbook.
  satsheet export <project.json> --basilisk <file> | --procedure <file> | --weigh <file>
      Simulator scenario, requirement test procedure, or as-built weighing procedure.

  Exit code 2: wrong usage, or a file that cannot be read.`;

class UsageError extends Error {}

const MARK: Record<CheckStatus, string> = { pass: 'PASS', warn: 'NEAR LIMIT', fail: 'FAIL', error: 'ERROR', unchecked: 'NOT CHECKED' };
const RANK: Record<CheckStatus, number> = { pass: 0, warn: 1, unchecked: 2, fail: 3, error: 4 };

function load(io: CliIo, path: string): FullEvaluation {
  let text: string;
  try {
    text = io.readText(path);
  } catch (e) {
    throw new UsageError(`Cannot read ${path}: ${e instanceof Error ? e.message : String(e)}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new UsageError(`${path} is not valid JSON`);
  }
  const problems = validateProjectFile(data);
  if (problems.length) throw new UsageError(`${path} is not a Satsheet project: ${problems.join('; ')}`);
  const read = readProject(data); // the same repairs as when the app opens the file
  if (!read.ok) throw new UsageError(`${path}: ${read.error}`);
  for (const n of read.notes) io.err(`${path}: ${n}`);
  return evaluateFully(read.project, io.nowIso());
}

function rows(f: FullEvaluation) {
  const proof = new Map(closeOut(f.project, f.evaluation, f.ext).map((x) => [x.requirement.id, x]));
  return f.project.requirements.map((r) => {
    const e = f.evaluation.requirements[r.id];
    const c = proof.get(r.id)!;
    // A failed test outweighs a model that passes, unless a waiver accepts it.
    if (r.records?.length && e && e.status !== 'error' && (c.state === 'failed' || c.state === 'recheck') && e.status !== 'fail')
      return { id: r.id, identifier: r.identifier, title: r.title, status: (c.state === 'failed' ? 'fail' : e.status) as CheckStatus, marginPct: undefined, text: e.renderedText, message: c.detail, recheck: c.state === 'recheck' };
    return { id: r.id, identifier: r.identifier, title: r.title, status: e?.status ?? ('error' as CheckStatus), marginPct: e?.marginPct, text: e?.renderedText ?? r.text, message: e?.message };
  });
}

function check(io: CliIo, path: string, strict: boolean, json: boolean): number {
  const f = load(io, path);
  const reqs = rows(f);
  const errors = [...f.problems, ...f.evaluation.errors.map((e) => `${e.where}: ${e.message}`)];
  const bad = reqs.filter((r) => r.status === 'fail' || r.status === 'error');
  const soft = reqs.filter((r) => r.status === 'warn' || r.status === 'unchecked');
  const ok = !bad.length && !errors.length && !(strict && (soft.length || f.evaluation.mass.missing || !reqs.length || reqs.some((r) => r.recheck)));
  const { mass, power } = f.evaluation;
  const noLoad = power.scenario.energyConsumedWh === 0;
  const pct = (x: number) => (Number.isFinite(x) ? `${x.toFixed(1)} %` : 'not available');
  if (json) {
    io.out(JSON.stringify({ ok, project: f.project.name, requirements: reqs.map(({ id: _id, ...r }) => r), errors, missingMass: mass.missing ?? [], metrics: Object.fromEntries(f.evaluation.references.filter((r) => Number.isFinite(r.si)).map((r) => [r.ref, { value: r.si, unit: r.unit }])) }, null, 2));
    return ok ? 0 : 1;
  }
  io.out(`${f.project.name}`);
  io.out(`Mass ${formatQuantity(mass.totalWithSystemMargin, 'kg')} with margins, ${noLoad ? 'no power loads entered' : `power margin ${pct(power.scenario.marginPct)}, battery discharge ${pct(power.scenario.dodPct)}`}`);
  if (mass.missing) io.out(`Not final: no mass entered for ${mass.missing.slice(0, 6).join(', ')}${mass.missing.length > 6 ? ` and ${mass.missing.length - 6} more` : ''}`);
  io.out('');
  const w = Math.max(0, ...reqs.map((r) => r.identifier.length));
  for (const r of reqs) {
    const margin = r.marginPct !== undefined && Number.isFinite(r.marginPct) ? `  (margin ${r.marginPct.toFixed(1)} %)` : '';
    io.out(`${MARK[r.status].padEnd(11)}  ${r.identifier.padEnd(w)}  ${r.title}${margin}${r.message && (r.status === 'error' || r.recheck !== undefined || (r.status === 'unchecked' && mass.missing)) ? `  ${r.recheck ? 'RECHECK: ' : ''}${r.message}` : ''}`);
  }
  if (errors.length) {
    io.out('');
    for (const e of errors) io.out(`ERROR        ${e}`);
  }
  io.out('');
  const n = (s: CheckStatus) => reqs.filter((r) => r.status === s).length;
  if (!reqs.length) io.out('This project has no requirements, so nothing was checked.');
  io.out(`${n('pass')} pass, ${n('warn')} near limit, ${n('fail')} fail, ${n('error')} error, ${n('unchecked')} not checked`);
  return ok ? 0 : 1;
}

function save(io: CliIo, path: string, data: string | Uint8Array) {
  try {
    io.write(path, data);
  } catch (e) {
    throw new UsageError(`Cannot write ${path}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');

function diff(io: CliIo, a: string, b: string, json: boolean): number {
  const before = load(io, a);
  const after = load(io, b);
  const d = diffProjects(before.project, after.project);
  const impact = compareEvaluations(before.evaluation, after.evaluation, after.project, before.project);
  // Recorded test failures are not in the live comparison, so they are added here.
  const [was, is] = [rows(before), rows(after)].map((x) => new Map(x.map((r) => [r.id, r])));
  for (const r of after.project.requirements) {
    const before = was.get(r.id)?.status ?? 'unchecked'; // a new requirement
    const a = is.get(r.id);
    if (a?.recheck !== false || a.status !== 'fail' || before === 'fail') continue;
    impact.requirementChanges = impact.requirementChanges.filter((x) => x.requirementId !== r.id);
    impact.requirementChanges.push({ requirementId: r.id, identifier: r.identifier, title: r.title, before, after: 'fail' });
  }
  const list = (f: FullEvaluation) => [...f.problems, ...f.evaluation.errors.map((e) => `${e.where}: ${e.message}`)];
  const old = new Set(list(before));
  const newErrors = list(after).filter((e) => !old.has(e));
  const worse = impact.requirementChanges.filter((r) => RANK[r.after] > RANK[r.before]);
  if (json) {
    io.out(JSON.stringify({ worse: worse.map((r) => r.identifier), newErrors, diff: d, impact }, null, 2));
    return worse.length || newErrors.length ? 1 : 0;
  }
  io.out(`### Satsheet: ${cell(after.project.name)}`);
  io.out('');
  const n = countChanges(d);
  if (!n && !impact.requirementChanges.length && !list(before).length && !list(after).length) {
    io.out('No design changes.');
    return 0;
  }
  for (const p of [...list(before).map((x) => `Before: ${x}`), ...list(after).map((x) => `After: ${x}`)]) io.out(`**Problem:** ${cell(p)}`);
  if (impact.requirementChanges.length) {
    io.out('| Requirement | Before | After |');
    io.out('|---|---|---|');
    for (const r of impact.requirementChanges) io.out(`| ${cell(r.identifier)} ${cell(r.title)} | ${MARK[r.before]} | **${MARK[r.after]}** |`);
  } else io.out('No requirement changed status.');
  const moved = impact.metrics.filter((m) => Math.abs(m.delta) > 1e-9 * Math.max(1, Math.abs(m.before)));
  if (moved.length) {
    io.out('');
    io.out('| Budget | Before | After |');
    io.out('|---|---|---|');
    for (const m of moved) io.out(`| ${cell(m.label)} | ${formatQuantity(m.before, m.unit, m.displayUnit)} | ${formatQuantity(m.after, m.unit, m.displayUnit)} |`);
  }
  io.out('');
  io.out(`<details><summary>${n} input change${n === 1 ? '' : 's'}</summary>`);
  io.out('');
  for (const c of d.components.added) io.out(`- Added ${c.name}`);
  for (const c of d.components.removed) io.out(`- Removed ${c.name}`);
  for (const c of d.components.changed) for (const x of c.changes) io.out(`- ${c.name}, ${x.label}: ${x.before || '(empty)'} → ${x.after || '(empty)'}`);
  for (const x of [...d.parameters, ...d.modes, ...d.orbit, ...d.links, ...d.requirements, ...d.other]) io.out(`- ${x.label}: ${x.before || '(empty)'} → ${x.after || '(empty)'}`);
  io.out('');
  io.out('</details>');
  return worse.length || newErrors.length ? 1 : 0;
}

export async function runCli(argv: string[], io: CliIo, version: string): Promise<number> {
  try {
    const [cmd, ...rest] = argv;
    if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
      io.out(USAGE);
      return cmd ? 0 : 2;
    }
    if (cmd === '--version') {
      io.out(version);
      return 0;
    }
    const valued: Record<string, string[]> = { report: ['--pdf', '--xlsx'], export: ['--basilisk', '--procedure', '--weigh'] };
    const plain: Record<string, string[]> = { check: ['--strict', '--json'], diff: ['--json'] };
    if (!(cmd in valued) && !(cmd in plain)) throw new UsageError(`Unknown command "${cmd}"`);
    const flags = new Set<string>();
    const files: Record<string, string> = {};
    const pos: string[] = [];
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (valued[cmd]?.includes(a)) {
        const v = rest[++i];
        if (!v || v.startsWith('--')) throw new UsageError(`${a} needs a file name`);
        files[a] = v;
      } else if (plain[cmd]?.includes(a)) flags.add(a);
      else if (a.startsWith('-')) throw new UsageError(`Unknown option "${a}" for ${cmd}`);
      else pos.push(a);
    }
    if (pos.length !== (cmd === 'diff' ? 2 : 1)) throw new UsageError(cmd === 'diff' ? 'diff needs two project files' : `${cmd} needs one project file`);
    if (cmd === 'check') return check(io, pos[0], flags.has('--strict'), flags.has('--json'));
    if (cmd === 'diff') return diff(io, pos[0], pos[1], flags.has('--json'));
    if (!Object.keys(files).length) throw new UsageError(`${cmd} needs one of ${valued[cmd].join(', ')}`);

    const f = load(io, pos[0]);
    for (const p of f.problems) io.err(`Warning: ${p}`);
    if (cmd === 'report') {
      const { exportPdf, exportWorkbook } = await import('../export');
      const ctx = { project: f.project, evaluation: f.evaluation, orbit: f.orbit, links: f.links, ext: f.ext, generatedAt: io.nowIso(), appVersion: version };
      for (const [flag, path] of Object.entries(files)) {
        const blob = flag === '--pdf' ? await exportPdf(ctx) : await exportWorkbook(ctx);
        save(io, path, new Uint8Array(await blob.arrayBuffer()));
        io.out(`Wrote ${path}`);
      }
      return 0;
    }
    for (const [flag, path] of Object.entries(files)) {
      const r = flag === '--basilisk' ? (({ scenario, notes }) => ({ text: JSON.stringify(scenario, null, 2), warnings: notes }))(toBasiliskScenario(f.project, f.evaluation, f.ext))
        : flag === '--procedure' ? toVerificationProcedure(f.project, f.evaluation) : toMassMeasurementProcedure(f.project, f.evaluation);
      save(io, path, r.text);
      for (const x of r.warnings) io.err(`Note: ${x}`);
      io.out(`Wrote ${path}`);
    }
    return 0;
  } catch (e) {
    if (e instanceof UsageError || e instanceof InteropError) {
      io.err(e.message);
      return 2;
    }
    throw e;
  }
}
