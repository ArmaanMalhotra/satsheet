import { describe, expect, test } from 'vitest';
import type { Project, Requirement } from '../model/types';
import { evaluateProject } from '../engine';
import { createBlankProject } from '../samples';
import { closeOut, csvText, matrixRows } from './verification';
import { importRequirements, importSheets, type Cell } from './importRequirements';
import { parseCsv } from '../ui/lib/csv';
import { buildReportModel } from '../export/shape';

const base = (reqs: Partial<Requirement>[], limit = '4 kg'): Project => {
  const p = createBlankProject();
  p.parameters.push({ id: 'pl', slug: 'lim_x', name: 'Limit', expr: limit } as Project['parameters'][number]);
  p.requirements = reqs.map((r, i) => ({ id: `r${i}`, identifier: `SYS-00${i + 1}`, title: `Req ${i + 1}`, text: 'Mass shall not exceed {{lim_x}}.', status: 'draft', verification: ['test'], check: { left: '1 kg', op: '<=', right: 'lim_x' }, ...r }));
  return p;
};
/** Energy values exist only once something uses power. */
const loaded = (p: Project): Project => {
  p.components[0].values.power = { expr: '0.1 W' };
  return p;
};
const run = (p: Project) => closeOut(p, evaluateProject(p, {}), {});
const T = { id: 'v', method: 'test' as const, result: 'pass' as const, evidence: 'TR-1', limitAtRecord: { si: 4, unit: 'kg' } };
let k = 0;
const id = () => `n${++k}`;
const imp = (rows: Cell[][], p: Project) => importRequirements(rows, p, evaluateProject(p, {}), id);

describe('close-out', () => {
  test('a test requirement is open until a passed result with evidence exists', () => {
    const rows = run(base([{}, { records: [{ ...T, evidence: undefined }] }, { records: [T] }, { records: [T, { ...T, result: 'fail' }] }]));
    expect(rows.map((r) => r.state)).toEqual(['open', 'open', 'verified', 'failed']);
  });
  test('tightening the limit reopens a requirement whose measured value no longer meets it', () => {
    const rec = { records: [{ ...T, measured: '3.9 kg' }] };
    expect(run(base([rec], '4 kg'))[0].state).toBe('verified');
    const r = run(base([rec], '3.8 kg'))[0];
    expect(r.state).toBe('recheck');
    expect(r.detail).toMatch(/3\.9 kg <= 3\.8 kg/);
  });
  test('without a measured value, any change of the limit asks for a recheck', () => {
    const rec = { records: [{ ...T, limitAtRecord: { si: 4, unit: 'kg' } }] };
    expect(run(base([rec], '4000 g'))[0].state).toBe('verified');
    expect(run(base([rec], '5 kg'))[0].state).toBe('recheck');
  });
  test('wrong units and model formulas are never accepted as measurements', () => {
    expect(run(base([{ records: [{ ...T, measured: '3.9 W' }] }]))[0].state).toBe('recheck');
    expect(run(base([{ records: [{ ...T, measured: 'lim_x' }] }]))[0].state).toBe('recheck');
    expect(run(base([{ records: [{ ...T, measured: 'about 4' }] }]))[0].state).toBe('recheck');
  });
  test('every method must close; the worst one decides', () => {
    const r = run(base([{ verification: ['auto', 'test'] }, { verification: ['auto', 'test'], records: [T] }, { verification: ['analysis'], check: { left: '5 kg', op: '<=', right: 'lim_x' } }]));
    expect(r.map((x) => x.state)).toEqual(['open', 'verified', 'failed']);
  });
  test('a passed test does not hide a failing live check; missing data and missing methods stay open', () => {
    const r = run(base([{ records: [T], check: { left: '5 kg', op: '<=', right: 'lim_x' } }, { verification: ['auto'], check: { left: 'nope', op: '<=', right: 'lim_x' } }, { verification: [] }]));
    expect(r.map((x) => x.state)).toEqual(['recheck', 'open', 'open']);
  });
  test('a waiver counts only with a reference and an approver', () => {
    const r = run(base([{ waiver: { reference: 'W-1', approvedBy: '' } }, { waiver: { reference: 'W-1', approvedBy: 'Lead' } }, { records: [T], waiver: { reference: 'W-1', approvedBy: 'Lead' } }]));
    expect(r.map((x) => x.state)).toEqual(['open', 'waived', 'verified']);
  });
});

describe('close-out never claims proof it does not have', () => {
  test('the exported matrix and the report say Recheck where the app does', () => {
    const p = base([{ records: [T], check: { left: '5 kg', op: '<=', right: 'lim_x' } }]);
    const ev = evaluateProject(p, {});
    const line = matrixRows(closeOut(p, ev, {}), ev)[1];
    expect([line[14], line[15]]).toEqual(['Recheck', expect.stringMatching(/live check fails/)]);
  });
  test('a recorded failure counts even when its method is not ticked', () => {
    const r = run(base([{ verification: ['auto'], records: [{ ...T, result: 'fail' }] }]))[0];
    expect([r.state, r.methods.map((m) => m.method)]).toEqual(['failed', ['analysis', 'test']]);
  });
  test('a limit that cannot be calculated, or was never recorded, reopens the result', () => {
    const gone = base([{ records: [T] }, { verification: ['analysis'], records: [{ ...T, method: 'analysis' }] }]);
    gone.parameters = [];
    expect(run(gone).map((r) => r.state)).toEqual(['recheck', 'recheck']);
    const r = run(base([{ records: [{ ...T, limitAtRecord: undefined }] }]))[0];
    expect([r.state, r.detail]).toEqual(['recheck', expect.stringMatching(/not known/)]);
    expect(run(base([{ check: undefined, records: [T] }]))[0].state).toBe('verified'); // nothing to compare without a check
  });
  test('the latest result by date decides, whatever the order of entry', () => {
    const F = { ...T, result: 'fail' as const, date: '2026-12-20' };
    const states = (...later: object[]) => run(base(later.map((x) => ({ records: [F, { ...T, ...x }] })))).map((r) => r.state);
    expect(states({ date: '2026-12-01' }, { date: '2026-12-20' }, { date: '2026-12-21' })).toEqual(['failed', 'verified', 'verified']);
    expect(states({}, { date: '12/21/2026' })).toEqual(['failed', 'failed']); // no clear date: a failure is not replaced
    const at = (h: string) => ({ date: '2026-12-20', recordedAt: `2026-12-20T${h}:00:00Z` });
    expect(run(base([{ records: [{ ...F, ...at('15') }, { ...T, ...at('09') }] }]))[0].state).toBe('failed');
  });
  test('a failing live check is mentioned while another method is still open', () => {
    const check = { left: '5 kg', op: '<=' as const, right: 'lim_x' };
    const r = run(base([{ verification: ['test', 'review'], records: [T], check }, { check }]));
    expect(r.map((x) => [x.state, /live check fails/i.test(x.detail)])).toEqual([['recheck', true], ['open', true]]);
    const ev = evaluateProject(base([{ verification: ['test', 'review'], records: [T], check }]), {});
    expect(matrixRows([r[0]], ev).slice(1).map((l) => l[14])).toEqual(['Recheck', 'Open']);
  });
  test('"0" and "0 Wh" are the same limit', () => {
    const p = loaded(base([]));
    const r = importRequirements([['ID', 'Title', 'Check', 'Method', 'Result', 'Evidence'], ['E-1', 'e', 'power.energy_balance >= 0', 'Test', 'Pass', 'TR']], p, evaluateProject(p, {}), id);
    const q = { ...p, requirements: r.requirements };
    q.power = { ...q.power, sunlitGenerationW: '10 W' };
    expect(run(q)[0].state).toBe('verified');
  });
  test('measured values need the right unit: against a bare 0, and for angles and percentages', () => {
    const m = (check: Requirement['check'], measured: string) => run(loaded(base([{ check, records: [{ ...T, measured }] }])))[0].state;
    const zero = { left: 'power.energy_balance', op: '>=' as const, right: '0' };
    expect([m(zero, '5 kg'), m(zero, '5 Wh'), m(zero, '-5 Wh')]).toEqual(['recheck', 'verified', 'recheck']);
    const angle = { left: '3 deg', op: '>=' as const, right: '2 deg' };
    expect([m(angle, '1.5'), m(angle, '2.5'), m(angle, '2.5 deg'), m(angle, '1.5 deg')]).toEqual(['recheck', 'recheck', 'verified', 'recheck']);
    const pct = { left: '20 %', op: '>=' as const, right: '10 %' };
    expect([m(pct, '0.5'), m(pct, '50 %')]).toEqual(['recheck', 'verified']);
    expect(m({ left: '3', op: '>=', right: '2' }, '2.5')).toBe('verified');
  });
});

describe('import', () => {
  const MATRIX = ['ID', 'Title', 'Requirement', 'Clause', 'Check', 'Method', 'Result', 'Measured', 'Evidence', 'Date', 'Note'];
  test('a new note on a known result does not clear a recheck', () => {
    const p = base([{ records: [{ ...T, limitAtRecord: { si: 5, unit: 'kg' }, date: '2026-12-01' }] }]);
    expect(run(p)[0].state).toBe('recheck');
    const r = imp([MATRIX, ['SYS-001', '', '', '', '', 'Test', 'Pass', '', 'TR-1', '01/12/2026', 'retest needed']], p);
    expect(r.requirements[0].records).toEqual([{ ...T, limitAtRecord: { si: 5, unit: 'kg' }, date: '2026-12-01', note: 'retest needed' }]);
    expect(r.records).toBe(0);
    expect(run({ ...p, requirements: r.requirements })[0].state).toBe('recheck');
  });
  test('a result that arrives with a new or changed check remembers that limit', () => {
    const p = base([{}]);
    const r = imp([MATRIX, ['NEW-1', 'n', '', '', '1 kg <= lim_x', 'Test', 'Pass', '', 'TR', '', ''], ['SYS-001', '', '', '', '1 kg <= 2 * lim_x', 'Test', 'Pass', '', 'TR', '', '']], p);
    expect(r.requirements.map((x) => x.records![0].limitAtRecord)).toEqual([{ si: 8, unit: 'kg' }, { si: 4, unit: 'kg' }]);
    const q = { ...base([], '2 kg'), requirements: r.requirements };
    expect(run(q).map((x) => x.state)).toEqual(['recheck', 'recheck']);
  });
  test('live text stays live when a matrix comes back after the design changed; a real edit is taken with a warning', () => {
    const p = base([{ text: 'Mass {{lim_x}} (now {{system.mass.total}}). ' }]);
    const same = imp([MATRIX, ['SYS-001', '', 'Mass 5 kg (now 2.1 kg).', '', '', '', '', '', '', '', '']], p);
    expect([same.changed, same.requirements[0].text]).toEqual([[], 'Mass {{lim_x}} (now {{system.mass.total}}). ']);
    expect(same.warnings).toEqual([expect.stringMatching(/other numbers than the project today[\s\S]*file: “Mass 5 kg/)]);
    const edited = imp([MATRIX, ['SYS-001', '', 'Wet mass 5 kg (now 2.1 kg).', '', '', '', '', '', '', '', '']], p);
    expect([edited.requirements[0].text, edited.warnings.length]).toEqual(['Wet mass 5 kg (now 2.1 kg).', 1]);
  });
  test('IDs and clauses such as 3.10 stay text; one ID with two titles is reported', () => {
    const csv = 'ID,Title,Clause\r\n3.1,First,4.1\r\n3.10,Tenth,4.10\r\n001,Zero,1\r\n001,Other,1\r\n';
    const r = imp(parseCsv(csv, true), base([]));
    expect(r.added).toEqual(['3.1', '3.10', '001']);
    expect(r.requirements[1].source!.clause).toBe('4.10');
    expect(r.warnings).toEqual([expect.stringMatching(/001 \(row 5\): this ID was used before/)]);
  });
  test('Ingenium: any failed step or serial in a run fails the requirement; passes record the value nearest the limit', () => {
    const h = ['run', 'procedure', 'version', 'unit_serial', 'step', 'step_title', 'attempt', 'field', 'value', 'unit', 'limits', 'result', 'current', 'recorded_by', 'recorded_at_utc', 'correction_reason'];
    const row = (run: string, step: string, v: number, res: string, day: string, id = 'SYS-001') => [run, 'TP-1', 2, 'FM1', step, `${id} Req`, 1, 'Req', v, 'kg', '', res, 'yes', 'Kim', `2026-12-${day}T10:00:00Z`, ''];
    const p = base([{}, {}]);
    const r = imp([h, row('RUN-1', '1.1', 4.5, 'FAIL', '20'), row('RUN-1', '1.2', 3.5, 'PASS', '21'), row('RUN-1', '2.1', 3.2, 'PASS', '20', 'SYS-002'), row('RUN-1', '2.2', 3.8, 'PASS', '20', 'SYS-002')], p);
    expect(r.requirements.map((x) => x.records!.map((y) => [y.result, y.measured]))).toEqual([[['fail', '4.5 kg']], [['pass', '3.8 kg']]]);
    expect(r.warnings).toHaveLength(2);
    const older = imp([h, row('RUN-0', '1.1', 3.5, 'PASS', '01')], { ...p, requirements: r.requirements });
    expect(run({ ...p, requirements: older.requirements })[0].state).toBe('failed');
    const open = imp([h, row('RUN-2', '1.1', 3.5, 'PASS', '22'), row('RUN-2', '1.2', 3.5, 'recorded', '22')], p);
    expect([open.requirements[0].records, open.warnings.length]).toEqual([undefined, 1]);
  });
  test('spaces around stored text are not a change', () => {
    const p = base([{ title: 'Req 1 ', text: 'Plain.\n', rationale: 'why ', source: { document: 'D ', clause: '1' }, check: { left: '1 kg ', op: '<=', right: 'lim_x' }, verification: ['auto'], records: [T] }]);
    const ev = evaluateProject(p, {});
    expect(importRequirements(parseCsv(csvText(matrixRows(closeOut(p, ev, {}), ev)), true), p, ev, id).changed).toEqual([]);
  });
  test('reads a plain requirements list with other header names, title rows and parents', () => {
    const p = base([]);
    const r = imp([['Mission X requirements'], [], ['Req ID', 'Description', 'Source', 'Section', 'V-Method', 'Parent', 'Check'],
      ['MIS-1', 'Shall fly.', 'ICD', '3.1', 'T, A', null, null], ['MIS-2', 'Mass.', null, null, 'I', 'mis-1', 'system.mass.total ≤ 4 kg'], [null, 'stray'], ['MIS-3', 'x', null, null, 'magic', 'zzz', 'a b c']], p);
    expect(r.added).toEqual(['MIS-1', 'MIS-2', 'MIS-3']);
    const [a, b] = r.requirements;
    expect(a).toMatchObject({ verification: ['analysis', 'test'], source: { document: 'ICD', clause: '3.1' }, title: 'Shall fly.' });
    expect(b).toMatchObject({ verification: ['inspection'], parentId: a.id, check: { left: 'system.mass.total', op: '<=', right: '4 kg' } });
    expect(r.warnings.join('\n')).toMatch(/Row 6 has no ID[\s\S]*magic[\s\S]*could not read the check[\s\S]*zzz/);
  });
  test('the exported matrix reads back without changing anything', () => {
    const p = base([{ verification: ['analysis', 'test'], rationale: '-5 °C is "cold", they say', source: { document: 'D', clause: '1' }, records: [{ ...T, measured: '3.9 kg', date: '2026-12-01', by: 'A', note: '=1+1' }], waiver: { reference: 'W', approvedBy: 'L' } }]);
    const ev = evaluateProject(p, {});
    const csv = csvText(matrixRows(closeOut(p, ev, {}), ev));
    expect(csv).toContain(`"'=1+1"`);
    const r = importRequirements(parseCsv(csv), p, ev, id);
    expect(r).toMatchObject({ added: [], changed: [], records: 0, warnings: [] });
    expect(r.requirements).toEqual(p.requirements);
  });
  test('results: new ones are added with the limit of the day, unclear ones are refused', () => {
    const p = base([{}, {}]);
    const r = imp([['ID', 'Method', 'Result', 'Measured', 'Evidence'], ['SYS-001', 'Test', 'PASS', '3.7 kg', 'TR-9'], ['SYS-002', 'Test', 'mostly', '', ''], ['SYS-002', '', 'pass', '', 'x']], p);
    expect(r.records).toBe(1);
    expect(r.requirements[0].records![0]).toMatchObject({ measured: '3.7 kg', evidence: 'TR-9', limitAtRecord: { si: 4, unit: 'kg' } });
    expect(r.warnings).toHaveLength(2);
    expect(p.requirements[0].records).toBeUndefined();
  });
  test('Ingenium run CSV: current values only, FAIL wins, evidence names run, step and serial', () => {
    const p = base([{}, {}, {}]);
    const h = ['run', 'procedure', 'version', 'unit_serial', 'step', 'step_title', 'attempt', 'field', 'value', 'unit', 'limits', 'result', 'current', 'recorded_by', 'recorded_at_utc', 'correction_reason'];
    const row = (step: string, title: string, field: string, v: Cell, unit: string, res: string, cur = 'yes') => ['RUN-0007', 'TP-1', 2, 'FM1', step, title, 1, field, v, unit, '', res, cur, 'Kim', '2026-12-20T10:00:00Z', ''];
    const r = imp([h, row('1.1', 'SYS-001 Req 1', 'Req 1', 4.6, 'kg', 'FAIL', 'no'), row('1.1', 'SYS-001 Req 1', 'Req 1', 3.6, 'kg', 'PASS'), row('1.2', 'SYS-002 Req 2', 'Requirement met', 'No', '', 'FAIL'), row('1.3', 'SYS-003 Req 3', 'Note', 'ok', '', 'recorded'), row('1.4', 'Set up', 'Temp', 20, 'degC', 'PASS')], p);
    expect(r.kind).toBe('ingenium');
    expect(r.requirements.map((x) => x.records?.[0]?.result)).toEqual(['pass', 'fail', undefined]);
    expect(r.requirements[0].records![0]).toMatchObject({ measured: '3.6 kg', evidence: 'RUN-0007, TP-1 v2, step 1.1, serial FM1', date: '2026-12-20', by: 'Kim' });
    expect(r.warnings).toHaveLength(2);
  });
  test('a sheet without an ID column is refused', () => expect(() => imp([['a', 'b'], [1, 2]], base([]))).toThrow(/ID/));
});

test('reports: the close-out section appears only when verification is tracked, and shows a reopened requirement', () => {
  const build = (p: Project) => buildReportModel({ project: p, evaluation: evaluateProject(p, {}), links: [], ext: {}, generatedAt: '2026-01-01T00:00:00Z', appVersion: 't' }).sections.find((s) => s.id === 'closeout');
  expect(build(base([{}]))).toBeUndefined();
  const s = build(base([{ records: [{ ...T, measured: '3.9 kg' }] }, { records: [{ ...T, limitAtRecord: { si: 3.8, unit: 'kg' } }] }], '3.8 kg'))!;
  expect(s.tables[0].rows.map((r) => r[4].v)).toEqual(['RECHECK', 'VERIFIED']);
  expect(s.tables[0].note).toMatch(/^1 verified, 0 waived, 0 open, 1 recheck/);
});

describe('waivers, demonstrations and broken checks', () => {
  const w = { reference: 'W-1', approvedBy: 'Lead', reason: 'Launcher agreed', covers: { left: 5, right: 4, unit: 'kg' } };
  const state = (left: string, limit: string) => run(base([{ waiver: w, verification: ['auto'], check: { left, op: '<=', right: 'lim_x' } }], limit))[0];
  test('a waiver covers the values it was granted for, or better, never worse', () => {
    expect(['5 kg', '4.5 kg'].map((v) => state(v, '4 kg').state)).toEqual(['waived', 'waived']);
    expect(state('5 kg', '4.5 kg').state).toBe('waived'); // a looser limit
    expect([state('5.1 kg', '4 kg').state, state('5 kg', '3 kg').state]).toEqual(['failed', 'failed']);
    expect(state('5 kg', '3 kg').detail).toMatch(/Waiver W-1 was granted for 5 kg against 4 kg and does not cover/);
    expect(state('3 kg', '4 kg').state).toBe('verified');
    const min = (left: string) => run(base([{ waiver: { ...w, covers: { left: 3, right: 4, unit: 'kg' } }, verification: ['auto'], check: { left, op: '>=', right: 'lim_x' } }]))[0].state;
    expect(['3 kg', '3.5 kg', '2 kg'].map(min)).toEqual(['waived', 'waived', 'failed']);
  });
  test('the reason is exported, reads back, and an imported waiver is tied to the values of that day', () => {
    const p = base([{ waiver: w, verification: ['auto'], check: { left: '5 kg', op: '<=', right: 'lim_x' } }]);
    const m = matrixRows(run(p), evaluateProject(p, {}));
    expect(m[1][m[0].indexOf('Waiver reason')]).toBe('Launcher agreed');
    expect(m[1].join()).toContain('approved by Lead (Launcher agreed)');
    expect(importRequirements(parseCsv(csvText(m), true), p, evaluateProject(p, {}), id).changed).toEqual([]);
    const r = imp([['ID', 'Title', 'Check', 'Waiver', 'Waiver approved by', 'Waiver reason'], ['N-1', 'New', '6 kg <= lim_x', 'W-2', 'Boss', 'ok']], p);
    expect(r.requirements[1].waiver).toEqual({ reference: 'W-2', approvedBy: 'Boss', reason: 'ok', covers: { left: 6, right: 4, unit: 'kg' } });
  });
  test('a waiver never covers what was not there when it was granted', () => {
    const check = { left: '5 kg', op: '<=' as const, right: 'lim_x' };
    const failed = { ...T, id: 'f1', result: 'fail' as const };
    const one = (r: Parameters<typeof base>[0][number], limit = '4 kg') => run(base([r], limit))[0];
    expect(one({ waiver: { reference: 'W-1', approvedBy: 'Lead' }, check, verification: ['auto'] })).toMatchObject({ state: 'failed', detail: expect.stringMatching(/does not say which value/) });
    expect(one({ waiver: w, check, verification: ['auto'], records: [failed] })).toMatchObject({ state: 'failed', detail: expect.stringMatching(/before the test result/) });
    expect(one({ waiver: { ...w, covers: { ...w.covers, failed: ['f1'] } }, check, verification: ['auto'], records: [failed] }).state).toBe('waived');
    expect(one({ waiver: w, check: { ...check, left: 'nothing_here' }, verification: ['auto'] })).toMatchObject({ state: 'open', detail: expect.stringMatching(/check has an error/) });
    // Granted while a test is still open: it holds until that test fails.
    expect(one({ waiver: { ...w, covers: {} }, check: undefined, verification: ['test'] }).state).toBe('waived');
    expect(one({ waiver: { ...w, covers: {} }, check: undefined, verification: ['test'], records: [failed] }).state).toBe('failed');
    // The limit is tightened after a failed or too high measurement was waived, although the model itself passes.
    const light = { left: '3.4 kg', op: '<=' as const, right: 'lim_x' };
    for (const rec of [failed, { ...T, id: 'f1', measured: '4.2 kg' }]) {
      const waived = { waiver: { ...w, covers: { left: 3.4, right: 4, unit: 'kg', failed: ['f1'] } }, check: light, verification: ['test' as const], records: [rec] };
      expect([one(waived, '4 kg').state, one(waived, '3.5 kg').state === 'waived']).toEqual(['waived', false]);
    }
    // A limit that moves while the live check still passes changes nothing.
    expect(one({ waiver: { ...w, covers: { left: 5, right: 10, unit: 'kg' } }, check, verification: ['test'] }, '9.99 kg').state).toBe('waived');
  });
  test('demonstration is a method of its own', () => {
    const r = imp([['ID', 'Title', 'Method', 'Result', 'Evidence'], ['X-3', 'Deploy', 'Demonstration', 'Pass', 'E4']], base([]));
    expect(r.warnings).toEqual([]);
    expect(run({ ...base([]), requirements: r.requirements })[0]).toMatchObject({ state: 'verified', methods: [{ method: 'demonstration' }] });
  });
  test('an imported check that breaks a working one is reported', () => {
    const p = base([{}, {}]);
    const r = imp([['ID', 'Title', 'Check'], ['SYS-001', 'Req 1', 'system.mass.totl <= lim_x'], ['SYS-002', 'Req 2', 'system.mass.total <= lim_x']], p);
    expect(r.warnings).toEqual([expect.stringMatching(/SYS-001.*unknown.*works today.*no result/i)]);
  });
});

describe('workbooks and test runs with more than one of something', () => {
  const sheet = (name: string, rows: Cell[][]) => ({ name, rows });
  const sys = sheet('System', [['ID', 'Title'], ['S-1', 'One']]);
  const pay = sheet('Payload', [['ID', 'Title', 'Check'], ['P-1', 'Two', '1 kg <= 2 kg']]);
  const history = sheet('Revision history', [['No.', 'Description', 'Date'], ['1', 'First issue', '2026-01-01'], ['2', 'Update', '2026-02-01']]);
  const cover = sheet('Cover', [['Project X'], ['Rev B']]);
  const go = (s: (typeof sys)[], use?: Set<string>) => {
    const p = base([]);
    return importSheets(s, p, evaluateProject(p, {}), id, {}, use);
  };
  test('every requirements sheet is read; a revision history is offered but not used', () => {
    const r = go([cover, history, sys, pay]);
    expect(r.result.added).toEqual(['S-1', 'P-1']);
    expect(r.result.requirements.map((x) => x.identifier)).toEqual(['S-1', 'P-1']);
    expect([r.skipped, r.sheets.map((s) => [s.name, s.used])]).toEqual([['Cover'], [['Revision history', false], ['System', true], ['Payload', true]]]);
    expect(go([history, sys, pay], new Set(['Payload'])).result.added).toEqual(['P-1']);
  });
  test('one ID on two sheets: the same requirement is merged, a different one is refused and named', () => {
    const other = sheet('Ground', [['ID', 'Title', 'Method'], ['S-1', 'Antenna', 'Test'], ['S-1', '', 'Inspection'], ['G-2', 'Dish', '']]);
    const r = go([sys, other]);
    expect(r.result.requirements.map((x) => [x.identifier, x.title, x.verification])).toEqual([['S-1', 'One', []], ['G-2', 'Dish', []]]);
    expect(r.result.warnings).toEqual([expect.stringMatching(/^Ground: S-1 \(row 2\): sheet “System” already uses this ID with another title/)]);
    const status = sheet('Status', [['ID', 'Title', 'Method', 'Result', 'Evidence'], ['s-1', 'one', 'Test', 'Pass', 'TR-1']]);
    const m = go([sys, status]);
    expect([m.result.requirements.length, m.result.records, m.result.warnings]).toEqual([1, 1, []]);
    // The same check written differently, and a test description in the text column, must not lose a failure.
    const need = ['ID', 'Requirement', 'Method', 'Result', 'Evidence', 'Date'];
    const eps = (res: string) => sheet('EPS', [need, ['R-1', 'The battery shall store at least 40 Wh.', 'Test', res, 'TR-3', '2026-10-02']]);
    const cam = sheet('Payload', [need, ['R-1', 'The camera shall resolve 5 m on ground.', 'Test', 'Pass', 'TR-9', '2026-11-02'], ['R-1', '', 'Test', 'Pass', 'TR-10', '2026-11-03']]);
    for (const res of ['Fail', '']) {
      const x = go([eps(res), cam]).result; // a pass for another text never closes a requirement
      expect([x.requirements[0].records?.map((y) => y.result), x.warnings.length]).toEqual([res ? ['fail'] : undefined, 2]);
    }
    const spec = sheet('Spec', [['ID', 'Title', 'Text', 'Check'], ['S-1', 'Mass', 'The mass shall be low.', 'system.mass.total <= 4 kg']]);
    const tests = sheet('Tests', [['ID', 'Description', 'Check', 'Method', 'Result', 'Evidence'], ['S-1', 'Weigh the satellite', 'system.mass.total≤4 kg', 'Test', 'Fail', 'TR-2']]);
    const f = go([spec, tests]).result;
    expect([f.requirements[0].text, f.requirements[0].records?.map((x) => x.result), f.warnings]).toEqual(['The mass shall be low.', ['fail'], [expect.stringMatching(/^Tests: .*failure was added/)]]);
  });
  test('coverage and recovery are not cover pages, and an unticked sheet says why', () => {
    const list = sheet('x', [['ID', 'Title', 'Section'], ['1', 'First issue', '2']]);
    const cov = { ...pay, name: 'Coverage & recovery' };
    expect(go([sys, cov]).sheets.map((s) => s.used)).toEqual([true, true]);
    for (const name of ['Revision_History', 'RevisionHistory', 'Cover_Page', 'README_1', 'Abbrev']) expect(go([sys, { ...list, name }]).sheets[1].used, name).toBe(false);
    for (const name of ['SRD_Revision_B', 'Battery_Cover', 'Cover_Glass']) expect(go([sys, { ...list, name }]).sheets[1].used, name).toBe(true);
    expect(go([sys, { ...pay, name: 'Revision history' }]).sheets[1].used).toBe(true); // it has checks
    const r = go([sys, history, { ...list, name: 'Cover page' }]);
    expect(r.sheets.map((s) => s.why ?? '')).toEqual(['', expect.stringMatching(/its name/), expect.stringMatching(/its name/)]);
  });
  test('one odd-looking sheet alone is still read, and a file without a table is an error', () => {
    expect(go([sheet('List', [['No.', 'Description'], ['7', 'Seven']])]).result.added).toEqual(['7']);
    expect(() => go([cover])).toThrow(/header row/);
  });
  test('Ingenium: the value named like the requirement is recorded, other numbers are not guessed', () => {
    const h = ['run', 'procedure', 'version', 'unit_serial', 'step', 'step_title', 'attempt', 'field', 'value', 'unit', 'limits', 'result', 'current', 'recorded_by', 'recorded_at_utc', 'correction_reason'];
    const row = (field: string, v: string | number, unit: string, res = 'PASS', serial = 'FM1') => ['RUN-1', 'TP-1', 2, serial, '1.1', 'SYS-001 Req 1', 1, field, v, unit, '', res, 'yes', 'Kim', '2026-12-20T10:00:00Z', ''];
    const p = base([{}]);
    const rec = (...rows: Cell[][]) => {
      const r = imp([h, ...rows], p);
      return [r.requirements[0].records?.map((x) => x.measured), r.warnings.length];
    };
    expect(rec(row('Req 1', 3.9, 'kg'), row('Room temperature', 21, 'degC', 'recorded'))).toEqual([['3.9 kg'], 0]);
    expect(rec(row('Req 1', '3,9', 'kg'))).toEqual([['3.9 kg'], 0]);
    expect(rec(row('Mass', 3.9, 'kg'), row('Room temperature', 21, 'degC'))).toEqual([[undefined], 1]);
    expect(rec(row('Req 1', 3.5, 'kg'), row('Req 1', 3.8, 'kg', 'PASS', 'FM2'))).toEqual([['3.8 kg'], 1]); // two serials: the one nearest the limit
  });
});
