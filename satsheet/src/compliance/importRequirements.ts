/**
 * Read requirements and verification results from spreadsheet rows. Three layouts, told apart by their header row:
 *  - a requirements list (ID, title, text, source, method, check …), from any tool that exports a table;
 *  - the matrix this app exports, edited and read back;
 *  - a run exported as CSV from Armaan's Ingenium (steps named by requirement ID, as `toVerificationProcedure` writes them).
 * Pure: the caller supplies ids and applies the result.
 */
import type { ComparisonOp, Evaluation, ExternalInputs, Project, Requirement, VerificationRecord } from '../model/types';
import { evaluateExpression, evaluateProject, parseExpression } from '../engine';
import { label } from '../interop/ingenium';
import { closeOut, isIso, measuredProblem, RECORD_METHODS, waiverComplete, waiverCovers } from './verification';

export type Cell = string | number | boolean | Date | null | undefined;
type Field = 'id' | 'title' | 'text' | 'rationale' | 'document' | 'clause' | 'check' | 'method' | 'result' | 'measured' | 'evidence' | 'date' | 'by' | 'note' | 'waiver' | 'waiverBy' | 'waiverReason' | 'parent';

const HEADERS: Record<Field, string[]> = {
  id: ['id', 'identifier', 'req id', 'requirement id', 'req', 'req no', 'number', 'no', 'key', 'ref'],
  title: ['title', 'name', 'short title', 'summary', 'heading'],
  text: ['requirement', 'text', 'requirement text', 'description', 'statement', 'shall statement', 'primary text', 'object text'],
  rationale: ['rationale', 'justification', 'reason'],
  document: ['source document', 'source', 'document', 'origin', 'reference document'],
  clause: ['clause', 'section', 'paragraph', 'source clause'],
  check: ['check', 'automatic check', 'formula'],
  method: ['method', 'verification method', 'verification', 'verif method', 'v method', 'verification methods'],
  result: ['result', 'test result', 'verification result', 'outcome'],
  measured: ['measured', 'measured value', 'actual', 'value', 'as measured'],
  evidence: ['evidence', 'report', 'evidence reference', 'verification evidence', 'document number'],
  date: ['date', 'verification date', 'test date'],
  by: ['by', 'verified by', 'owner', 'responsible', 'tested by'],
  note: ['note', 'notes', 'comment', 'comments', 'remarks'],
  waiver: ['waiver', 'waiver reference', 'waiver no'],
  waiverBy: ['waiver approved by', 'waiver approver'],
  waiverReason: ['waiver reason', 'waiver rationale'],
  parent: ['parent', 'parent id', 'parent requirement'],
};
const norm = (c: Cell) => String(c ?? '').toLowerCase().replace(/[_./-]+/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const str = (c: Cell): string => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)).trim().replace(/^'(?=[=+\-@])/, '');

export interface RequirementImport {
  /** The full new requirement list (existing ones kept, in order; new ones added at the end). */
  requirements: Requirement[];
  added: string[];
  changed: string[];
  records: number;
  warnings: string[];
  kind: 'table' | 'ingenium';
}

export interface SheetImport {
  /** Every sheet with a requirements table, in file order. */
  sheets: { name: string; used: boolean; rows: number; /** Why it is not ticked at first. */ why?: string }[];
  /** Sheets with content that is not a requirements table. */
  skipped: string[];
  result: RequirementImport;
}

const METHOD_WORDS: [RegExp, VerificationRecord['method']][] = [
  [/^(t|test|testing)$/, 'test'],
  [/^(a|analysis|analyse|analyze|similarity|s|simulation|auto)$/, 'analysis'],
  [/^(d|demo|demonstration|demonstrate)$/, 'demonstration'],
  [/^(i|inspection|inspect)$/, 'inspection'],
  [/^(r|rod|review|review of design|design review)$/, 'review'],
];
function parseMethods(s: string): { methods: VerificationRecord['method'][]; unknown: string[] } {
  const methods: VerificationRecord['method'][] = [];
  const unknown: string[] = [];
  for (const w of s.toLowerCase().split(/[,;/+&|\n]| and /).map((x) => x.trim()).filter(Boolean)) {
    const m = METHOD_WORDS.find(([re]) => re.test(w))?.[1];
    if (!m) unknown.push(w);
    else if (!methods.includes(m)) methods.push(m);
  }
  return { methods: RECORD_METHODS.filter((m) => methods.includes(m)), unknown };
}

function parseCheck(s: string): Requirement['check'] | null {
  const m = s.replace(/≤/g, '<=').replace(/≥/g, '>=').match(/^([^<>=]+)(<=|>=|==|<|>|=)([^<>=]+)$/);
  if (!m) return null;
  const left = m[1].trim();
  const right = m[3].trim();
  try {
    parseExpression(left);
    parseExpression(right);
  } catch {
    return null;
  }
  return { left, op: (m[2] === '=' ? '==' : m[2]) as ComparisonOp, right };
}

function findHeader(rows: Cell[][]): { row: number; cols: Partial<Record<Field, number>> } | null {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const cols: Partial<Record<Field, number>> = {};
    const cells = rows[i].map(norm);
    for (const f of Object.keys(HEADERS) as Field[]) {
      let best = Infinity;
      let col = -1;
      cells.forEach((c, j) => {
        const k = c ? HEADERS[f].indexOf(c) : -1;
        if (k >= 0 && k < best) (best = k), (col = j);
      });
      if (col >= 0) cols[f] = col;
    }
    if (cols.id !== undefined && (cols.text !== undefined || cols.title !== undefined || cols.result !== undefined)) return { row: i, cols };
  }
  return null;
}

/** Why a table only looks like requirements (a revision history also has a number and a description), or null. */
function weakTable(name: string, rows: Cell[][]): string | null {
  const h = findHeader(rows);
  if (!h) return null; // an Ingenium run
  const idHead = norm(rows[h.row][h.cols.id!]);
  if ((['check', 'method', 'result'] as const).some((f) => h.cols[f] !== undefined)) return null; // no history has these
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.\d]+/g, ' ').trim(); // Revision_History, CoverPage2
  if (/^(cover|revisions?)$|\b(cover (sheet|page)|rev(ision)?s? (log|list|table|record)|history|change ?log|read ?me|legend|glossary|abbrev\w*)\b/i.test(words)) return 'not ticked because of its name';
  return /^(no|number|key|ref)$/.test(idHead) && h.cols.clause === undefined ? `not ticked because its ID column is called “${str(rows[h.row][h.cols.id!])}”` : null;
}

/** What earlier sheets of the same file said about an ID. */
type Earlier = Map<string, { sheet: string; title: string; text: string; check: string }>;
const FAIL = /^(fail|failed|not met|no|non-?compliant|nc)$/;
/** The same check written with ≤ or other spaces. */
const checkText = (s: string) => {
  const c = parseCheck(s);
  return c ? `${c.left} ${c.op} ${c.right}` : s;
};
const plain = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Import every sheet of a workbook that holds requirements, or only the named ones. Later sheets see the earlier ones. */
export function importSheets(sheets: { name: string; rows: Cell[][] }[], project: Project, ev: Evaluation, newId: () => string, ext: ExternalInputs = {}, use?: Set<string>): SheetImport {
  const tables: typeof sheets = [];
  const skipped: string[] = [];
  let firstError: unknown;
  for (const s of sheets) {
    try {
      importRequirements(s.rows, project, ev, () => 'x', ext);
      tables.push(s);
    } catch (e) {
      firstError ??= e;
      skipped.push(s.name);
    }
  }
  if (!tables.length) throw firstError;
  const strong = tables.filter((s) => !weakTable(s.name, s.rows));
  const chosen = tables.filter((s) => (use ? use.has(s.name) : (strong.length ? strong : tables).includes(s)));
  const total: RequirementImport = { requirements: project.requirements, added: [], changed: [], records: 0, warnings: [], kind: 'table' };
  let p = project;
  let now = ev;
  const earlier: Earlier = new Map();
  for (const s of chosen) {
    if (p !== project) now = evaluateProject(p, ext);
    const r = importRequirements(s.rows, p, now, newId, ext, { sheet: s.name, earlier });
    p = { ...p, requirements: r.requirements };
    total.requirements = r.requirements;
    total.added.push(...r.added);
    total.changed.push(...r.changed.filter((x) => !total.added.includes(x) && !total.changed.includes(x)));
    total.records += r.records;
    total.warnings.push(...r.warnings.map((w) => (chosen.length > 1 ? `${s.name}: ${w}` : w)));
    total.kind = r.kind;
  }
  return { sheets: tables.map((s) => {
    const why = chosen.includes(s) ? null : weakTable(s.name, s.rows);
    return { name: s.name, used: chosen.includes(s), rows: s.rows.length, ...(why && !use ? { why } : {}) };
  }), skipped, result: total };
}

const sameResult = (a: VerificationRecord, b: VerificationRecord) => (['method', 'result', 'measured', 'evidence'] as const).every((k) => (a[k] ?? '').trim() === (b[k] ?? '').trim());

/** Is `shown` this text with its live {{…}} values filled in, whatever they were at the time? */
function isRendering(text: string, shown: string): boolean {
  const re = text.trim().split(/\{\{[^}]*\}\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('[^\\n]*?');
  return new RegExp(`^${re}$`).test(shown.trim());
}

export function importRequirements(rows: Cell[][], project: Project, ev: Evaluation, newId: () => string, ext: ExternalInputs = {}, file?: { sheet: string; earlier: Earlier }): RequirementImport {
  const reqs = structuredClone(project.requirements);
  const byIdent = new Map(reqs.map((r) => [r.identifier.toLowerCase(), r]));
  const before = new Map(reqs.map((r) => [r.id, JSON.stringify(r)]));
  const warnings: string[] = [];
  const added: string[] = [];
  let records = 0;

  /** The limit in the project, or the one that comes with the file when the check is new or changed. */
  const limitNow = (r: Requirement): VerificationRecord['limitAtRecord'] => {
    const old = project.requirements.find((x) => x.id === r.id)?.check;
    const live = ev.requirements[r.id];
    if (old && r.check && old.left === r.check.left && old.right === r.check.right) return live?.right !== undefined && Number.isFinite(live.right) ? { si: live.right, unit: live.unit ?? '' } : undefined;
    if (!r.check) return undefined;
    const v = evaluateExpression(r.check.right, project, {});
    return 'si' in v && Number.isFinite(v.si) ? { si: v.si, unit: v.unit } : undefined;
  };

  const addRecord = (r: Requirement, rec: Omit<VerificationRecord, 'id'>) => {
    const clean = Object.fromEntries(Object.entries(rec).filter(([, v]) => v !== '' && v !== undefined)) as Omit<VerificationRecord, 'id'>;
    const full: VerificationRecord = { id: newId(), ...clean };
    // The same result with a new note, name or date format: update it, and keep the limit it was judged against.
    const known = (r.records ?? []).find((x) => sameResult(x, full));
    if (known) {
      if (full.recordedAt && !known.recordedAt) known.recordedAt = full.recordedAt;
      for (const k of ['date', 'by', 'note'] as const) if (full[k] && !(k === 'date' && isIso(known.date) && !isIso(full.date))) known[k] = full[k];
      return;
    }
    if (full.measured) {
      const problem = measuredProblem(full.measured);
      if (problem) warnings.push(`${r.identifier}: ${problem}.`);
    }
    if (full.date && !isIso(full.date)) warnings.push(`${r.identifier}: the date “${full.date}” is not clear. Write it as 2026-12-31; until then this result does not replace a dated failure.`);
    const limit = limitNow(r);
    if (limit) full.limitAtRecord = limit;
    (r.records ??= []).push(full);
    if (!r.verification.includes(full.method)) r.verification.push(full.method);
    records++;
  };

  const head = rows[0]?.map(norm) ?? [];
  const isRun = ['run', 'step title', 'attempt', 'field', 'current'].every((h) => head.includes(h));
  if (isRun) {
    importRun(rows, head, byIdent, addRecord, warnings, project);
  } else {
    const h = findHeader(rows);
    if (!h) throw new Error('No header row found. The sheet needs a column named ID and one named Title, Requirement or Result.');
    const parents: [Requirement, string][] = [];
    const otherNumbers: string[] = [];
    const seen = new Map<Requirement, { title: string; text: string }>();
    const clash = new Set<string>();
    const unsure = new Map<string, string>();
    const here: Earlier = new Map();
    for (let i = h.row + 1; i < rows.length; i++) {
      const get = (f: Field) => (h.cols[f] === undefined ? '' : str(rows[i][h.cols[f]!]));
      const ident = get('id');
      if (!ident) {
        if (rows[i].some((c) => str(c))) warnings.push(`Row ${i + 1} has no ID and was skipped.`);
        continue;
      }
      const where = `${ident} (row ${i + 1})`;
      // The same ID on an earlier sheet is the same requirement only when the two rows do not contradict each other.
      const key = ident.toLowerCase();
      const old = file?.earlier.get(key);
      if (clash.has(key)) continue;
      let keepText = false;
      if (old && !here.has(key)) {
        const other = (['title', 'text', 'check'] as const).filter((f) => get(f) && old[f] && plain(f === 'check' ? checkText(get(f)) : get(f)) !== plain(f === 'check' ? checkText(old[f]) : old[f]) && !(f === 'text' && (isRendering(old.text, get(f)) || isRendering(get(f), old.text))));
        // A verification sheet often describes the test in this column. The same title confirms that it is the same requirement;
        // without one only a failure is taken over, because a pass could belong to something else.
        const sameTitle = !!get('title') && plain(get('title')) === plain(old.title);
        if (other.join() === 'text' && !sameTitle) unsure.set(key, old.sheet);
        else if (other.join() === 'text') keepText = true;
        if (keepText) warnings.push(`${where}: sheet “${old.sheet}” has another text for this ID. That text was kept, and the result was added to it.`);
        else if (other.length && !unsure.has(key)) {
          clash.add(key);
          warnings.push(`${where}: sheet “${old.sheet}” already uses this ID with another ${other.join(' and ')}, so this one was not imported${get('result') ? ', nor was its result' : ''}. Give one of them a new ID.`);
          continue;
        }
      }
      const doubt = unsure.get(key);
      if (doubt !== undefined) {
        keepText = true;
        if (!FAIL.test(get('result').toLowerCase())) {
          warnings.push(`${where}: sheet “${doubt}” already uses this ID with another text, so this one was not imported${get('result') ? ', nor was its result' : ''}. If it is the same requirement, give both the same title; if not, a new ID.`);
          continue;
        }
        warnings.push(`${where}: sheet “${doubt}” has another text for this ID. The failure was added to it to be safe: check that it belongs there.`);
      }
      if (!here.has(key)) here.set(key, { sheet: old?.sheet ?? file?.sheet ?? '', title: old?.title || get('title'), text: old?.text || get('text'), check: old?.check || get('check') });
      let r = byIdent.get(ident.toLowerCase());
      const isNew = !r;
      if (!r) {
        r = { id: newId(), identifier: ident, title: get('title') || get('text').slice(0, 60) || ident, text: get('text'), status: 'draft', verification: [] };
        reqs.push(r);
        byIdent.set(ident.toLowerCase(), r);
        added.push(ident);
      }
      const { methods, unknown } = parseMethods(get('method'));
      if (unknown.length) warnings.push(`${where}: method “${unknown.join(', ')}” is not test, analysis, demonstration, inspection or review.`);
      if (!seen.has(r)) {
        seen.set(r, { title: get('title'), text: get('text') });
        const put = <T extends object, K extends keyof T>(o: T, k: K, v: string) => {
          if (v && v !== String(o[k] ?? '').trim()) o[k] = v as T[K];
        };
        put(r, 'title', get('title'));
        // An exported matrix holds the text with its live values filled in: do not replace the {{…}} source with it.
        const text = keepText ? '' : get('text');
        if (text && !isNew && !isRendering(r.text, text)) {
          if (r.text.includes('{{') && !text.includes('{{')) warnings.push(`${where}: the text was edited, so its live values are now fixed numbers. Put the {{…}} back to keep them live.`);
          r.text = text;
        } else if (text && !isNew && r.text.includes('{{')) {
          const today = (ev.requirements[r.id]?.renderedText ?? '').trim();
          if (today && text.replace(/\s+/g, ' ') !== today.replace(/\s+/g, ' ')) otherNumbers.push(`${ident} (file: “${text}”; project: “${today}”)`);
        }
        put(r, 'rationale', get('rationale'));
        if (get('document') || get('clause')) {
          r.source ??= { document: '' };
          put(r.source, 'document', get('document'));
          put(r.source, 'clause', get('clause'));
        }
        if (get('check')) {
          const c = parseCheck(get('check'));
          if (!c) warnings.push(`${where}: could not read the check “${get('check')}”. Write it like: system.mass.total <= 4 kg.`);
          else if (!r.check || c.left !== r.check.left.trim() || c.op !== r.check.op || c.right !== r.check.right.trim()) r.check = { ...r.check, ...c };
        }
        if (get('waiver') || get('waiverBy')) r.waiver = { ...r.waiver, reference: get('waiver') || r.waiver?.reference || '', approvedBy: get('waiverBy') || r.waiver?.approvedBy || '' };
        if (get('waiverReason') && r.waiver && get('waiverReason') !== (r.waiver.reason ?? '').trim()) r.waiver.reason = get('waiverReason');
        if (get('parent')) parents.push([r, get('parent')]);
      } else {
        // The exported matrix repeats a requirement once per method; anything else is two requirements with one ID.
        const first = seen.get(r)!;
        if ((['title', 'text'] as const).some((f) => get(f) && first[f] && get(f) !== first[f])) warnings.push(`${where}: this ID was used before with another title or text, so this row's title and text were not imported.`);
      }
      for (const m of methods) if (!r.verification.includes(m) && !(r.records ?? []).some((x) => x.method === m) && !(m === 'analysis' && r.verification.includes('auto'))) r.verification.push(m);
      const res = get('result').toLowerCase();
      if (res) {
        const result = /^(pass|passed|ok|met|yes|compliant|c)$/.test(res) ? 'pass' : FAIL.test(res) ? 'fail' : null;
        if (!result) {
          if (!/^(open|tbd|pending|planned|n\/?a|-)$/.test(res)) warnings.push(`${where}: result “${get('result')}” is not Pass or Fail, so it was not recorded.`);
        } else if (methods.length !== 1) warnings.push(`${where}: a result needs exactly one method on its row, so it was not recorded.`);
        else addRecord(r, { method: methods[0], result, measured: get('measured'), evidence: get('evidence'), date: get('date'), by: get('by'), note: get('note') });
      }
    }
    if (otherNumbers.length)
      warnings.push(`The text of ${otherNumbers.length} requirement${otherNumbers.length > 1 ? 's has' : ' has'} other numbers than the project today. The live values were kept, so if the file is right, change the design or the limit: ${otherNumbers.slice(0, 5).join('; ')}${otherNumbers.length > 5 ? '; …' : ''}.`);
    if (file) for (const [k, v] of here) file.earlier.set(k, v);
    for (const [r, p] of parents) {
      const parent = byIdent.get(p.toLowerCase());
      if (!parent || parent === r) warnings.push(`${r.identifier}: parent “${p}” was not found.`);
      else r.parentId = parent.id;
    }
  }
  // What the imported checks give today: a check that stops working is reported, and a waiver is tied to the values it covers.
  const was = new Map(project.requirements.map((r) => [r.id, r]));
  const checked = reqs.filter((r) => r.check && JSON.stringify(r.check) !== JSON.stringify(was.get(r.id)?.check));
  const waived = reqs.filter((r) => r.waiver && !r.waiver.covers);
  if (checked.length || waived.length) {
    const now = evaluateProject({ ...project, requirements: reqs }, ext);
    for (const r of checked) if (now.requirements[r.id]?.status === 'error' && /unknown/i.test(now.requirements[r.id].message ?? '')) warnings.push(`${r.identifier}: ${now.requirements[r.id].message}, so its check${was.get(r.id)?.check ? ', which works today,' : ''} will have no result.`);
    for (const r of waived) {
      if (!waiverComplete(r.waiver) || waiverComplete(was.get(r.id)?.waiver)) continue;
      const row = closeOut({ ...project, requirements: [r] }, now, ext)[0];
      r.waiver!.covers = waiverCovers(now.requirements[r.id], row.methods);
    }
  }
  const changed = reqs.filter((r) => before.has(r.id) && before.get(r.id) !== JSON.stringify(r)).map((r) => r.identifier);
  return { requirements: reqs, added, changed, records, warnings, kind: isRun ? 'ingenium' : 'table' };
}

/**
 * Ingenium run CSV: only current values count (a retest replaces the attempt before it). One record per requirement and run:
 * one failed value fails it, whichever step or serial it came from, and several measured values are recorded as the worst one.
 */
function importRun(rows: Cell[][], head: string[], byIdent: Map<string, Requirement>, addRecord: (r: Requirement, rec: Omit<VerificationRecord, 'id'>) => void, warnings: string[], project: Project) {
  const col = (n: string) => head.indexOf(n);
  const steps = new Map<string, { r: Requirement; lines: Cell[][] }>();
  const idents = [...byIdent.entries()].map(([id, r]) => [label(id).toLowerCase(), r] as const).sort((a, b) => b[0].length - a[0].length);
  const unmatched = new Set<string>();
  for (const row of rows.slice(1)) {
    if (norm(row[col('current')]) !== 'yes') continue;
    const title = str(row[col('step title')]);
    const hit = idents.find(([id]) => title.toLowerCase() === id || title.toLowerCase().startsWith(`${id} `));
    if (!hit) {
      if (title) unmatched.add(title);
      continue;
    }
    const key = `${str(row[col('run')])}/${str(row[col('step')])}/${col('unit serial') < 0 ? '' : str(row[col('unit serial')])}`;
    if (!steps.has(key)) steps.set(key, { r: hit[1], lines: [] });
    steps.get(key)!.lines.push(row);
  }
  const unfinished = new Set<string>();
  const found = new Map<string, { r: Requirement; recs: Omit<VerificationRecord, 'id'>[] }>();
  for (const { r, lines } of steps.values()) {
    const get = (row: Cell[], n: string) => (col(n) < 0 ? '' : str(row[col(n)]));
    const answer = lines.find((l) => /^requirement met$/i.test(get(l, 'field')));
    const verdicts = lines.map((l) => norm(l[col('result')])).filter((x) => x === 'pass' || x === 'fail');
    if (!verdicts.length) {
      unfinished.add(`${get(lines[0], 'run')}/${r.id}`);
      warnings.push(`${r.identifier}: step ${get(lines[0], 'step')} has no pass or fail result, so this run does not count as passed.`);
      continue;
    }
    // The step asks for one number: the value whose label is the requirement title.
    const value = (l: Cell[]) => get(l, 'value').replace(/^([-+]?\d+),(\d{1,2})$/, '$1.$2');
    const numeric = lines.filter((l) => l !== answer && value(l) !== '' && Number.isFinite(Number(value(l))));
    const named = numeric.filter((l) => get(l, 'field').toLowerCase() === label(r.title).toLowerCase());
    const main = named.length === 1 ? named[0] : numeric.length === 1 ? numeric[0] : undefined;
    const written = lines.filter((l) => l !== answer && /\d/.test(get(l, 'value')));
    if (!main && (numeric.length > 1 || (r.check && written.length))) warnings.push(`${r.identifier}: step ${get(lines[0], 'step')} has ${numeric.length > 1 ? `${numeric.length} numbers and none is called “${label(r.title)}”` : `the value “${get(written[0], 'value')}”, which is not a plain number`}, so no measured value was recorded. Enter it by hand.`);
    const l0 = main ?? answer ?? lines[0];
    const serial = get(l0, 'unit serial');
    const group = `${get(l0, 'run')}/${r.id}`;
    if (!found.has(group)) found.set(group, { r, recs: [] });
    found.get(group)!.recs.push({
      method: (['test', 'demonstration', 'inspection'] as const).find((m) => r.verification.includes(m)) ?? 'test',
      result: verdicts.includes('fail') ? 'fail' : 'pass',
      measured: main ? `${value(main)} ${get(main, 'unit')}`.trim() : '',
      evidence: `${get(l0, 'run')}, ${get(l0, 'procedure')} v${get(l0, 'version')}, step ${get(l0, 'step')}${serial ? `, serial ${serial}` : ''}`,
      date: get(l0, 'recorded at utc').slice(0, 10),
      recordedAt: isIso(get(l0, 'recorded at utc')) ? get(l0, 'recorded at utc') : '',
      by: get(l0, 'recorded by'),
      note: '',
    });
  }
  for (const [group, { r, recs }] of found) {
    const failed = recs.filter((x) => x.result === 'fail');
    if (!failed.length && unfinished.has(group)) continue;
    const pool = failed.length ? failed : recs;
    if (recs.length > 1) warnings.push(`${r.identifier}: ${recs.length} steps in this run${failed.length ? `, ${failed.length} failed, so it is recorded as failed` : ', all passed; the value closest to the limit is recorded'}.`);
    addRecord(r, pool.length === 1 ? pool[0] : { ...(worst(r, pool, project) ?? { ...pool[0], measured: '' }), evidence: pool.map((x) => x.evidence).join('; ') });
  }
  if (unmatched.size) warnings.push(`${unmatched.size} step${unmatched.size > 1 ? 's do' : ' does'} not start with a requirement ID and ${unmatched.size > 1 ? 'were' : 'was'} skipped: ${[...unmatched].slice(0, 5).join('; ')}.`);
}

/** The measured value nearest to breaking the limit, when that can be told: same unit, and a limit with a direction. */
function worst(r: Requirement, recs: Omit<VerificationRecord, 'id'>[], project: Project): Omit<VerificationRecord, 'id'> | null {
  const op = r.check?.op;
  if (!op || op === '==') return null;
  const vals = recs.map((x) => (x.measured ? evaluateExpression(x.measured, project, {}) : null));
  if (!vals.every((v): v is { si: number; unit: string } => !!v && 'si' in v && v.unit === (vals[0] as { unit?: string } | null)?.unit)) return null;
  const sign = op.startsWith('<') ? 1 : -1;
  return recs[vals.reduce((k, v, i) => (sign * v.si > sign * vals[k]!.si ? i : k), 0)];
}
