/**
 * Requirement close-out: is each requirement proven, by which method, and does the proof still hold today?
 * A measured value is compared with the live limit using the engine's own requirement check, so tightening a limit after
 * the test reopens the requirement. Method names follow the usual test / analysis / inspection / review split
 * (NASA/SP-2016-6105 Rev 2, section 5.3; ECSS-E-ST-10-02C, clause 5.2.2).
 */
import type { CheckStatus, Evaluation, ExternalInputs, Project, Requirement, VerificationRecord } from '../model/types';
import { collectRefs, evaluateProject, formatQuantity, parseExpression } from '../engine';

export type CloseOut = 'verified' | 'waived' | 'open' | 'recheck' | 'failed';
export const CLOSEOUT_LABEL: Record<CloseOut, string> = { verified: 'Verified', waived: 'Waived', open: 'Open', recheck: 'Recheck', failed: 'Failed' };
export const CLOSEOUT_STATUS: Record<CloseOut, CheckStatus> = { verified: 'pass', waived: 'warn', open: 'unchecked', recheck: 'warn', failed: 'fail' };

type Method = VerificationRecord['method'];
export const RECORD_METHODS: Method[] = ['analysis', 'test', 'demonstration', 'inspection', 'review'];

export interface MethodState {
  method: Method;
  state: Exclude<CloseOut, 'waived'>;
  detail: string;
  record?: VerificationRecord;
}
export interface CloseOutRow {
  requirement: Requirement;
  state: CloseOut;
  methods: MethodState[];
  /** What to do next, or why it is closed. */
  detail: string;
}

/** Null when `measured` is a plain value such as "3.86 kg"; otherwise what is wrong with it. */
export function measuredProblem(measured: string): string | null {
  try {
    return collectRefs(parseExpression(measured)).length ? 'Enter the measured number and unit, not a formula that uses the model' : null;
  } catch {
    return `“${measured}” is not a number with a unit`;
  }
}

/** Methods to close. "auto" is the live check, which is a form of analysis. A recorded result counts even if its method is no longer ticked: a failure must not disappear. */
export function methodsOf(r: Requirement): Method[] {
  const set = new Set<Method>([...r.verification.map((m) => (m === 'auto' ? 'analysis' : m)), ...(r.records ?? []).map((x) => x.method)]);
  return RECORD_METHODS.filter((m) => set.has(m));
}

export const isIso = (d?: string) => /^\d{4}-\d\d-\d\d/.test(d ?? '');
const when = (x: VerificationRecord) => (x.recordedAt && x.recordedAt.slice(0, 10) === x.date ? x.recordedAt : (x.date ?? ''));

/** The latest result by date; without dates to tell, the one entered last. A pass without a clear date never replaces a dated failure. */
const lastRecord = (r: Requirement, m: Method) =>
  (r.records ?? []).filter((x) => x.method === m).reduce<VerificationRecord | undefined>((a, b) => {
    if (!a || !isIso(a.date)) return b;
    if (!isIso(b.date)) return a.result === 'fail' ? a : b;
    const n = Math.min(when(a).length, when(b).length); // compare days when one has no time
    return when(a).slice(0, n) > when(b).slice(0, n) ? a : b;
  }, undefined);

type Live = { left?: number; right?: number; unit?: string; status?: string; message?: string };
const notMet = (methods: MethodState[]) => methods.flatMap((m) => (m.record && (m.state === 'failed' || m.state === 'recheck') ? [m.record.id] : []));

/** What a waiver granted today accepts: the live value and limit, and the results that are not met. */
export function waiverCovers(live: Live | undefined, methods: MethodState[]): NonNullable<NonNullable<Requirement['waiver']>['covers']> {
  const failed = notMet(methods);
  return {
    ...(live?.left !== undefined && live.right !== undefined && Number.isFinite(live.left) && Number.isFinite(live.right) ? { left: live.left, right: live.right, unit: live.unit ?? '' } : {}),
    ...(failed.length ? { failed } : {}),
  };
}

export const waiverComplete = (w: Requirement['waiver']) => !!w && !!w.reference.trim() && !!w.approvedBy.trim();

/** Why the waiver does not fit today's results, or null. A worse value, a tighter limit or another failed result is a different non-compliance. */
function waiverOutdated(r: Requirement, live: Live | undefined, methods: MethodState[]): string | null {
  const was = r.waiver?.covers;
  const fresh = notMet(methods).filter((id) => !was?.failed?.includes(id));
  if (fresh.length) return `was granted before the ${methods.find((m) => m.record && fresh.includes(m.record.id))!.method} result and does not cover it`;
  if (!r.check || !live) return null;
  if (live.status === 'error') return 'cannot be compared with the design, because the live check has an error';
  const met = live.status === 'pass' || live.status === 'warn';
  if (met && !notMet(methods).length) return null; // only a result is still open, so a moving limit changes nothing
  if (!was || was.left === undefined || was.right === undefined) return live.status === 'fail' ? 'does not say which value and limit it covers' : null;
  const { left, right } = live;
  if (left === undefined || right === undefined) return null;
  const tol = 1e-9 * Math.max(Math.abs(was.left), Math.abs(was.right), Math.abs(left), Math.abs(right));
  const dir = r.check.op.startsWith('<') ? 1 : r.check.op.startsWith('>') ? -1 : 0;
  const worse = !met && (dir ? dir * (left - was.left) > tol : Math.abs(left - right) > Math.abs(was.left - was.right) + tol);
  const tighter = dir ? dir * (was.right - right) > tol : Math.abs(was.right - right) > tol;
  return (live.unit ?? '') !== (was.unit ?? '') || worse || tighter ? `was granted for ${formatQuantity(was.left, was.unit ?? '')} against ${formatQuantity(was.right, was.unit ?? '')} and does not cover today's values` : null;
}
const isBareNumber = (s: string) => /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s.trim()) && Number(s) !== 0; // a lone 0 has no unit to mistake
const ORDER: CloseOut[] = ['failed', 'recheck', 'open', 'verified'];

export function closeOut(project: Project, ev: Evaluation, ext: ExternalInputs): CloseOutRow[] {
  // One extra evaluation answers "does each measured value meet today's limit?" with the engine's own rules.
  const synthetic: Requirement[] = [];
  for (const r of project.requirements)
    for (const m of methodsOf(r)) {
      const rec = lastRecord(r, m);
      if (r.check && rec?.measured?.trim() && !measuredProblem(rec.measured))
        synthetic.push({ ...r, id: `${r.id}/${m}`, text: '', check: { ...r.check, left: rec.measured } });
    }
  const measured = synthetic.length ? evaluateProject({ ...project, requirements: synthetic }, ext).requirements : {};

  return project.requirements.map((r) => {
    const live = ev.requirements[r.id];
    const methods = methodsOf(r).map((m): MethodState => {
      const rec = lastRecord(r, m);
      const out = (state: MethodState['state'], detail: string): MethodState => ({ method: m, state, detail, ...(rec ? { record: rec } : {}) });
      if (!rec) {
        if (m !== 'analysis') return out('open', `No ${m} result recorded`);
        if (!r.check || !live) return out('open', 'No live check and no analysis recorded');
        if (live.status === 'pass' || live.status === 'warn') return out('verified', `Live check: ${live.message ?? 'met'}`);
        return live.status === 'fail' ? out('failed', `Live check: ${live.message ?? 'not met'}`) : out('open', live.message ?? 'The live check has no value');
      }
      if (rec.result === 'fail') return out('failed', `Recorded as failed${rec.evidence ? ` (${rec.evidence})` : ''}`);
      if (rec.measured?.trim()) {
        const problem = measuredProblem(rec.measured);
        if (problem) return out('recheck', problem);
        const e = measured[`${r.id}/${m}`];
        if (r.check && (!e || e.status === 'error')) return out('recheck', `The measured value cannot be compared with the limit: ${e?.message ?? 'no result'}`);
        const shown = live?.displayUnit ?? e?.displayUnit;
        if (r.check && shown && isBareNumber(rec.measured.replace(/[()]/g, ''))) return out('recheck', `Write the unit of the measured value: “${rec.measured.trim()}” could be ${shown} or a plain number`);
        // A bare 0 as the limit takes on any unit, so the measured unit is compared with the model's.
        if (e && live?.unit !== undefined && e.unit !== live.unit) return out('recheck', `The measured value is in ${e.unit || 'no unit'}, but the requirement is about ${live.unit || 'a plain number'}`);
        if (e && live?.unit === undefined && e.right === 0) return out('recheck', `The unit of the measured value cannot be checked: ${live?.message ?? 'the live check has no value'}`);
        if (e?.status === 'fail') return out('recheck', `The recorded value does not meet today's limit: ${e.message}`);
      } else if (r.check) {
        if (live?.right === undefined) return out('recheck', `The limit cannot be calculated any more: ${live?.message ?? 'the live check has no value'}`);
        if (!rec.limitAtRecord) return out('recheck', 'The limit at the time of this result is not known. Enter the measured value');
        const { si, unit } = rec.limitAtRecord;
        const zero = si === 0 && live.right === 0; // "0" and "0 Wh" are the same limit
        if ((unit !== live.unit && !zero) || Math.abs(si - live.right) > 1e-9 * Math.max(Math.abs(si), Math.abs(live.right)))
          return out('recheck', `The limit was ${formatQuantity(si, unit)} when this was recorded and is now ${formatQuantity(live.right, live.unit ?? '')}`);
      }
      if (m === 'analysis' && live?.status === 'fail') return out('recheck', `The recorded analysis passed, but the live check fails: ${live.message ?? ''}`);
      if (!rec.evidence?.trim()) return out('open', 'Passed, but no evidence is given');
      return out('verified', [rec.measured, rec.evidence].filter(Boolean).join(', '));
    });
    let state: CloseOut = methods.length ? ORDER.find((s) => methods.some((m) => m.state === s))! : 'open';
    let detail = methods.length ? methods.find((m) => m.state === state)!.detail : 'No verification method chosen';
    // A passed test does not hide a model that says the opposite, whatever the methods are.
    const proven = methods.filter((m) => m.state === 'verified').map((m) => m.method);
    if ((state === 'verified' || state === 'open') && live?.status === 'fail') {
      if (!proven.length) detail = `${detail}. The live check fails: ${live.message ?? ''}`;
      else state = 'recheck';
    }
    if (state === 'recheck' && proven.length && live?.status === 'fail' && !methods.some((m) => m.state === 'recheck')) {
      detail = `Proven by ${proven.join(' and ')}, but the live check fails: ${live.message ?? ''}. Update the design with the measured value`;
    }
    if (state !== 'verified' && r.waiver) {
      const outdated = waiverOutdated(r, live, methods);
      const complete = waiverComplete(r.waiver);
      if (complete && outdated) detail = `Waiver ${r.waiver.reference} ${outdated}. ${detail}`;
      else if (complete) {
        detail = `Waiver ${r.waiver.reference}, approved by ${r.waiver.approvedBy}${r.waiver.reason?.trim() ? ` (${r.waiver.reason.trim()})` : ''}. ${CLOSEOUT_LABEL[state]}: ${detail}`;
        state = 'waived';
      } else detail = `The waiver needs a reference and an approver. ${detail}`;
    }
    return { requirement: r, state, methods, detail };
  });
}

/* ---------------- Table out ---------------- */

export const MATRIX_COLUMNS = ['ID', 'Title', 'Requirement', 'Rationale', 'Source document', 'Clause', 'Check', 'Method', 'Result', 'Measured', 'Evidence', 'Date', 'By', 'Note', 'Close-out', 'Close-out detail', 'Waiver', 'Waiver approved by', 'Waiver reason'] as const;

/** What one line of the matrix says. A method never reads "Verified" while the requirement as a whole must be rechecked. */
export function lineState(row: CloseOutRow, m: MethodState | null): { state: CloseOut; detail: string } {
  return m && row.state !== 'waived' && !(m.state === 'verified' && row.state === 'recheck') ? { state: m.state, detail: m.detail } : { state: row.state, detail: row.detail };
}

/** One line per requirement and method. Reads back in with `importRequirements`. */
export function matrixRows(rows: CloseOutRow[], ev: Evaluation): string[][] {
  const out: string[][] = [[...MATRIX_COLUMNS]];
  for (const row of rows) {
    const { requirement: r, methods } = row;
    const lines: (MethodState | null)[] = methods.length ? methods : [null];
    for (const m of lines) {
      const rec = m?.record;
      const { state, detail } = lineState(row, m);
      out.push([
        r.identifier, r.title, ev.requirements[r.id]?.renderedText || r.text, r.rationale ?? '', r.source?.document ?? '', r.source?.clause ?? '',
        r.check ? `${r.check.left} ${r.check.op} ${r.check.right}` : '', m?.method ?? '', rec ? (rec.result === 'pass' ? 'Pass' : 'Fail') : '',
        rec?.measured ?? '', rec?.evidence ?? '', rec?.date ?? '', rec?.by ?? '', rec?.note ?? '',
        CLOSEOUT_LABEL[state], detail, r.waiver?.reference ?? '', r.waiver?.approvedBy ?? '', r.waiver?.reason ?? '',
      ]);
    }
  }
  return out;
}

/** CSV text; cells that a spreadsheet would run as a formula get a leading apostrophe. */
export function csvText(rows: string[][]): string {
  const q = (s: string) => `"${(/^[=+\-@\t]/.test(s) && !/^[+-]?[\d.]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  return rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}
